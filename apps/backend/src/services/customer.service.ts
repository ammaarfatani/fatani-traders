import { prisma } from '../lib/prisma';
import { AppError } from '../middleware/errorHandler';
import { roundMoney } from '@fatani/shared';
import { logAudit } from '../middleware/audit';

export class CustomerService {
  static async getCustomers(search?: string) {
    const where: any = { isActive: true };

    if (search) {
      where.OR = [
        { name: { contains: search, mode: 'insensitive' } },
        { shopName: { contains: search, mode: 'insensitive' } },
        { phone: { contains: search, mode: 'insensitive' } },
      ];
    }

    const customers = await prisma.customer.findMany({
      where,
      orderBy: { name: 'asc' },
    });

    return customers;
  }

  static async getCustomerById(id: string) {
    const customer = await prisma.customer.findUnique({
      where: { id },
      include: {
        sales: {
          orderBy: { invoiceDate: 'desc' },
          take: 10,
          include: {
            items: {
              include: { product: true },
            },
          },
        },
        payments: {
          orderBy: { paymentDate: 'desc' },
          take: 10,
          include: { account: true },
        },
        salesReturns: {
          orderBy: { returnDate: 'desc' },
          take: 5,
        },
        ledgerEntries: {
          orderBy: { date: 'asc' },
        },
      },
    });

    if (!customer) {
      throw new AppError('Customer not found', 404);
    }

    // Calculate aggregated metrics
    const [salesAgg, paymentsAgg, returnsAgg] = await Promise.all([
      prisma.sale.aggregate({
        where: { customerId: id },
        _sum: { grandTotal: true, paidAmount: true, balanceAmount: true },
      }),
      prisma.payment.aggregate({
        where: { customerId: id },
        _sum: { amount: true },
      }),
      prisma.salesReturn.aggregate({
        where: { customerId: id },
        _sum: { totalRefundAmount: true },
      }),
    ]);

    const totalInvoiced = roundMoney(salesAgg._sum.grandTotal || 0);
    const totalPaymentsReceived = roundMoney(paymentsAgg._sum.amount || 0);
    const totalReturns = roundMoney(returnsAgg._sum.totalRefundAmount || 0);
    const outstandingBalance = roundMoney(customer.currentBalance);
    const advanceBalance = outstandingBalance < 0 ? Math.abs(outstandingBalance) : 0;

    return {
      ...customer,
      summary: {
        totalInvoiced,
        totalPaymentsReceived,
        totalReturns,
        outstandingBalance: Math.max(0, outstandingBalance),
        advanceBalance,
        netBalance: outstandingBalance,
      },
    };
  }

  static async createCustomer(data: {
    name: string;
    shopName?: string;
    phone: string;
    alternatePhone?: string;
    address?: string;
    creditLimit?: number;
    openingBalance?: number;
    notes?: string;
    userId?: string;
  }) {
    const openingBal = roundMoney(data.openingBalance || 0);

    const customer = await prisma.$transaction(async (tx) => {
      const created = await tx.customer.create({
        data: {
          name: data.name.trim(),
          shopName: data.shopName?.trim(),
          phone: data.phone.trim(),
          alternatePhone: data.alternatePhone?.trim(),
          address: data.address?.trim(),
          creditLimit: data.creditLimit,
          openingBalance: openingBal,
          currentBalance: openingBal,
          notes: data.notes,
        },
      });

      if (openingBal !== 0) {
        await tx.customerLedgerEntry.create({
          data: {
            customerId: created.id,
            date: new Date(),
            type: 'ADJUSTMENT',
            referenceNumber: 'OPENING',
            description: 'Opening Balance',
            debit: openingBal > 0 ? openingBal : 0,
            credit: openingBal < 0 ? Math.abs(openingBal) : 0,
            runningBalance: openingBal,
          },
        });
      }

      return created;
    });

    await logAudit(data.userId, 'CREATE_CUSTOMER', 'Customer', customer.id, {
      name: customer.name,
      phone: customer.phone,
      openingBalance: openingBal,
    });

    return customer;
  }

  static async updateCustomer(
    id: string,
    data: {
      name?: string;
      shopName?: string;
      phone?: string;
      alternatePhone?: string;
      address?: string;
      creditLimit?: number;
      notes?: string;
      isActive?: boolean;
      userId?: string;
    }
  ) {
    const customer = await prisma.customer.update({
      where: { id },
      data: {
        name: data.name?.trim(),
        shopName: data.shopName?.trim(),
        phone: data.phone?.trim(),
        alternatePhone: data.alternatePhone?.trim(),
        address: data.address?.trim(),
        creditLimit: data.creditLimit,
        notes: data.notes,
        isActive: data.isActive,
      },
    });

    await logAudit(data.userId, 'UPDATE_CUSTOMER', 'Customer', customer.id, data);
    return customer;
  }

  static async deleteCustomer(id: string, userId?: string) {
    const customer = await prisma.customer.findUnique({
      where: { id },
      include: {
        _count: {
          select: {
            sales: true,
            payments: true,
            salesReturns: true,
          },
        },
      },
    });

    if (!customer) throw new AppError('Customer not found', 404);

    if (customer.openingBalance !== 0 || customer.currentBalance !== 0) throw new AppError('Cannot delete customer with an opening or outstanding balance', 400);

    const { sales, payments, salesReturns } = customer._count;
    if (sales > 0 || payments > 0 || salesReturns > 0) {
      throw new AppError(
        `Cannot delete customer "${customer.name}" because they have ${sales} sale(s), ${payments} payment(s), and ${salesReturns} return(s). To disable this customer, deactivate them instead.`,
        400
      );
    }

    await prisma.$transaction(async (tx) => {
      await tx.customerLedgerEntry.deleteMany({ where: { customerId: id } });
      await tx.customer.delete({ where: { id } });
    });

    await logAudit(userId, 'DELETE_CUSTOMER', 'Customer', id, { name: customer.name });
    return { success: true, message: `Customer "${customer.name}" deleted successfully` };
  }

  static async getCustomerStatement(
    id: string,
    startDate?: string | Date,
    endDate?: string | Date
  ) {
    const customer = await prisma.customer.findUnique({
      where: { id },
    });

    if (!customer) {
      throw new AppError('Customer not found', 404);
    }

    const startBound = startDate ? new Date(startDate) : null;
    if (startBound && typeof startDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(startDate.trim())) {
      startBound.setHours(0, 0, 0, 0);
    }
    const endBound = endDate ? new Date(endDate) : null;
    if (endBound && typeof endDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(endDate.trim())) {
      endBound.setHours(23, 59, 59, 999);
    }

    const allEntries = await prisma.customerLedgerEntry.findMany({
      where: { customerId: id },
      orderBy: [{ date: 'asc' }, { createdAt: 'asc' }],
    });

    const beforeEntries = startBound
      ? allEntries.filter((e) => new Date(e.date).getTime() < startBound.getTime())
      : [];

    const entries = allEntries.filter((e) => {
      const t = new Date(e.date).getTime();
      if (startBound && t < startBound.getTime()) return false;
      if (endBound && t > endBound.getTime()) return false;
      return true;
    });

    // Customer debit increases receivable, credit decreases receivable
    let openingBalance = 0;
    if (beforeEntries.length > 0) {
      openingBalance = roundMoney(beforeEntries[beforeEntries.length - 1].runningBalance);
    } else if (entries.length > 0) {
      const first = entries[0];
      openingBalance = roundMoney(first.runningBalance - (first.debit - first.credit));
    } else if (allEntries.length === 0) {
      openingBalance = roundMoney(customer.currentBalance);
    }

    const totalDebit = roundMoney(entries.reduce((acc, e) => acc + e.debit, 0));
    const totalCredit = roundMoney(entries.reduce((acc, e) => acc + e.credit, 0));
    const closingBalance =
      entries.length > 0
        ? roundMoney(entries[entries.length - 1].runningBalance)
        : openingBalance;

    const totalSales = roundMoney(
      entries.filter((e) => e.type === 'SALE' || e.type === 'INVOICE').reduce((sum, e) => sum + e.debit, 0)
    );
    const totalPayments = roundMoney(
      entries.filter((e) => e.type === 'PAYMENT').reduce((sum, e) => sum + e.credit, 0)
    );
    const totalReturns = roundMoney(
      entries.filter((e) => e.type === 'RETURN').reduce((sum, e) => sum + e.credit, 0)
    );
    const totalAdjustments = roundMoney(
      entries
        .filter((e) => !['SALE', 'INVOICE', 'PAYMENT', 'RETURN'].includes(e.type))
        .reduce((sum, e) => sum + (e.debit - e.credit), 0)
    );

    return {
      customer: {
        id: customer.id,
        name: customer.name,
        shopName: customer.shopName,
        phone: customer.phone,
        address: customer.address,
        openingBalance: customer.openingBalance,
        currentBalance: customer.currentBalance,
      },
      dateRange: {
        startDate: startBound ? startBound.toISOString() : null,
        endDate: endBound ? endBound.toISOString() : null,
      },
      totals: {
        openingBalance,
        totalSales,
        totalPayments,
        totalReturns,
        totalAdjustments,
        totalDebit,
        totalCredit,
        closingBalance,
        currentBalance: customer.currentBalance,
      },
      entries,
    };
  }
}
