import { prisma } from '../lib/prisma';
import { AppError } from '../middleware/errorHandler';
import { roundMoney } from '@fatani/shared';
import { logAudit } from '../middleware/audit';

export class SupplierService {
  static async getSuppliers(search?: string) {
    const where: any = { isActive: true };

    if (search) {
      where.OR = [
        { name: { contains: search, mode: 'insensitive' } },
        { companyName: { contains: search, mode: 'insensitive' } },
        { phone: { contains: search, mode: 'insensitive' } },
      ];
    }

    const suppliers = await prisma.supplier.findMany({
      where,
      orderBy: { name: 'asc' },
    });

    return suppliers;
  }

  static async getSupplierById(id: string) {
    const supplier = await prisma.supplier.findUnique({
      where: { id },
      include: {
        purchases: {
          orderBy: { purchaseDate: 'desc' },
          take: 10,
          include: {
            lots: { include: { product: true } },
          },
        },
        payments: {
          orderBy: { paymentDate: 'desc' },
          take: 10,
          include: { account: true },
        },
        purchaseReturns: {
          orderBy: { returnDate: 'desc' },
          take: 5,
        },
        ledgerEntries: {
          orderBy: { date: 'asc' },
        },
      },
    });

    if (!supplier) {
      throw new AppError('Supplier not found', 404);
    }

    const [purchasesAgg, paymentsAgg, returnsAgg] = await Promise.all([
      prisma.purchase.aggregate({
        where: { supplierId: id },
        _sum: { baseCost: true, paidAmount: true, balanceAmount: true },
      }),
      prisma.payment.aggregate({
        where: { supplierId: id },
        _sum: { amount: true },
      }),
      prisma.purchaseReturn.aggregate({
        where: { supplierId: id },
        _sum: { totalAmount: true },
      }),
    ]);

    const totalPurchased = roundMoney(purchasesAgg._sum.baseCost || 0);
    const totalPaymentsMade = roundMoney(paymentsAgg._sum.amount || 0);
    const totalReturns = roundMoney(returnsAgg._sum.totalAmount || 0);
    const currentPayable = roundMoney(supplier.currentBalance);

    return {
      ...supplier,
      summary: {
        totalPurchased,
        totalPaymentsMade,
        totalReturns,
        currentPayable: Math.max(0, currentPayable),
        advanceGiven: currentPayable < 0 ? Math.abs(currentPayable) : 0,
        netBalance: currentPayable,
      },
    };
  }

  static async createSupplier(data: {
    name: string;
    companyName?: string;
    phone: string;
    alternatePhone?: string;
    address?: string;
    openingBalance?: number;
    notes?: string;
    userId?: string;
  }) {
    const openingBal = roundMoney(data.openingBalance || 0);

    const supplier = await prisma.$transaction(async (tx) => {
      const created = await tx.supplier.create({
        data: {
          name: data.name.trim(),
          companyName: data.companyName?.trim(),
          phone: data.phone.trim(),
          alternatePhone: data.alternatePhone?.trim(),
          address: data.address?.trim(),
          openingBalance: openingBal,
          currentBalance: openingBal,
          notes: data.notes,
        },
      });

      if (openingBal !== 0) {
        await tx.supplierLedgerEntry.create({
          data: {
            supplierId: created.id,
            date: new Date(),
            type: 'ADJUSTMENT',
            referenceNumber: 'OPENING',
            description: 'Opening Balance',
            debit: openingBal < 0 ? Math.abs(openingBal) : 0,
            credit: openingBal > 0 ? openingBal : 0,
            runningBalance: openingBal,
          },
        });
      }

      return created;
    });

    await logAudit(data.userId, 'CREATE_SUPPLIER', 'Supplier', supplier.id, {
      name: supplier.name,
      phone: supplier.phone,
      openingBalance: openingBal,
    });

    return supplier;
  }

  static async updateSupplier(
    id: string,
    data: {
      name?: string;
      companyName?: string;
      phone?: string;
      alternatePhone?: string;
      address?: string;
      notes?: string;
      isActive?: boolean;
      userId?: string;
    }
  ) {
    const supplier = await prisma.supplier.update({
      where: { id },
      data: {
        name: data.name?.trim(),
        companyName: data.companyName?.trim(),
        phone: data.phone?.trim(),
        alternatePhone: data.alternatePhone?.trim(),
        address: data.address?.trim(),
        notes: data.notes,
        isActive: data.isActive,
      },
    });

    await logAudit(data.userId, 'UPDATE_SUPPLIER', 'Supplier', supplier.id, data);
    return supplier;
  }

  static async deleteSupplier(id: string, userId?: string) {
    const supplier = await prisma.supplier.findUnique({
      where: { id },
      include: {
        _count: {
          select: {
            purchases: true,
            payments: true,
            purchaseReturns: true,
          },
        },
      },
    });

    if (!supplier) throw new AppError('Supplier not found', 404);

    if (supplier.openingBalance !== 0 || supplier.currentBalance !== 0) throw new AppError('Cannot delete supplier with an opening or outstanding balance', 400);

    const { purchases, payments, purchaseReturns } = supplier._count;
    if (purchases > 0 || payments > 0 || purchaseReturns > 0) {
      throw new AppError(
        `Cannot delete supplier "${supplier.name}" because they have ${purchases} purchase(s), ${payments} payment(s), and ${purchaseReturns} return(s). To disable this supplier, deactivate them instead.`,
        400
      );
    }

    await prisma.$transaction(async (tx) => {
      await tx.supplierLedgerEntry.deleteMany({ where: { supplierId: id } });
      await tx.supplier.delete({ where: { id } });
    });

    await logAudit(userId, 'DELETE_SUPPLIER', 'Supplier', id, { name: supplier.name });
    return { success: true, message: `Supplier "${supplier.name}" deleted successfully` };
  }

  static async getSupplierStatement(
    id: string,
    startDate?: string | Date,
    endDate?: string | Date
  ) {
    const supplier = await prisma.supplier.findUnique({
      where: { id },
    });

    if (!supplier) {
      throw new AppError('Supplier not found', 404);
    }

    const startBound = startDate ? new Date(startDate) : null;
    if (startBound && typeof startDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(startDate.trim())) {
      startBound.setHours(0, 0, 0, 0);
    }
    const endBound = endDate ? new Date(endDate) : null;
    if (endBound && typeof endDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(endDate.trim())) {
      endBound.setHours(23, 59, 59, 999);
    }

    const allEntries = await prisma.supplierLedgerEntry.findMany({
      where: { supplierId: id },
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

    // Supplier credit increases payable, debit decreases payable
    let openingBalance = 0;
    if (beforeEntries.length > 0) {
      openingBalance = roundMoney(beforeEntries[beforeEntries.length - 1].runningBalance);
    } else if (entries.length > 0) {
      const first = entries[0];
      openingBalance = roundMoney(first.runningBalance - (first.credit - first.debit));
    } else if (allEntries.length === 0) {
      openingBalance = roundMoney(supplier.currentBalance);
    }

    const totalDebit = roundMoney(entries.reduce((acc, e) => acc + e.debit, 0));
    const totalCredit = roundMoney(entries.reduce((acc, e) => acc + e.credit, 0));
    const closingBalance =
      entries.length > 0
        ? roundMoney(entries[entries.length - 1].runningBalance)
        : openingBalance;

    const totalPurchases = roundMoney(
      entries.filter((e) => e.type === 'PURCHASE').reduce((sum, e) => sum + e.credit, 0)
    );
    const totalPayments = roundMoney(
      entries.filter((e) => e.type === 'PAYMENT').reduce((sum, e) => sum + e.debit, 0)
    );
    const totalReturns = roundMoney(
      entries.filter((e) => e.type === 'RETURN').reduce((sum, e) => sum + e.debit, 0)
    );
    const totalAdjustments = roundMoney(
      entries
        .filter((e) => !['PURCHASE', 'PAYMENT', 'RETURN'].includes(e.type))
        .reduce((sum, e) => sum + (e.credit - e.debit), 0)
    );

    return {
      supplier: {
        id: supplier.id,
        name: supplier.name,
        companyName: supplier.companyName,
        phone: supplier.phone,
        address: supplier.address,
        openingBalance: supplier.openingBalance,
        currentBalance: supplier.currentBalance,
      },
      dateRange: {
        startDate: startBound ? startBound.toISOString() : null,
        endDate: endBound ? endBound.toISOString() : null,
      },
      totals: {
        openingBalance,
        totalPurchases,
        totalPayments,
        totalReturns,
        totalAdjustments,
        totalDebit,
        totalCredit,
        closingBalance,
        currentBalance: supplier.currentBalance,
      },
      entries,
    };
  }
}
