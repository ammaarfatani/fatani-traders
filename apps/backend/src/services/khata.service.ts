import { Prisma } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { AppError } from '../middleware/errorHandler';
import { logAudit } from '../middleware/audit';
import {
  roundMoney,
  kgAndGramsToGrams,
  recalculateKhataLedger,
  getInitialSignedBalance,
  resolveBalanceSide,
  usesCreditNormalBalance,
  KhataAccountType,
  KhataBalanceSide,
  KhataTransactionType,
} from '@fatani/shared';

function assertObjectId(id: string, label: string): string {
  if (!id || !/^[0-9a-fA-F]{24}$/.test(id)) {
    throw new AppError(`Invalid ${label} ID format`, 400);
  }
  return id;
}

function parseDateBound(raw: string | Date | undefined, endOfDay: boolean): Date | null {
  if (!raw) return null;
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return null;
  if (typeof raw === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(raw.trim())) {
    if (endOfDay) d.setHours(23, 59, 59, 999);
    else d.setHours(0, 0, 0, 0);
  }
  return d;
}

export class KhataService {
  private static async generateTransferNumber(tx: Prisma.TransactionClient): Promise<string> {
    const now = new Date();
    const prefix = `KTRF-${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}`;
    const existing = await tx.khataBalanceTransfer.findMany({
      where: { transferNumber: { startsWith: prefix } },
      select: { transferNumber: true },
    });
    let maxSeq = 0;
    for (const row of existing) {
      const m = row.transferNumber.match(/-(\d+)$/);
      if (m) {
        const n = parseInt(m[1], 10);
        if (n > maxSeq) maxSeq = n;
      }
    }
    return `${prefix}-${String(maxSeq + 1).padStart(4, '0')}`;
  }

  private static async recalculateAndSyncAccount(
    tx: Prisma.TransactionClient,
    khataId: string
  ) {
    const account = await tx.khataAccount.findUnique({ where: { id: khataId } });
    if (!account) throw new AppError('Khata account not found', 404);

    const rows = await tx.khataTransaction.findMany({
      where: { khataId },
      orderBy: [{ date: 'asc' }, { sequenceOrder: 'asc' }, { createdAt: 'asc' }],
    });

    const calc = recalculateKhataLedger({
      accountType: account.accountType,
      openingBalance: account.openingBalance,
      openingBalanceType: account.openingBalanceType,
      rows,
    });

    for (const entry of calc.calculatedRows) {
      if (
        entry.row.runningBalance !== entry.runningBalance ||
        entry.row.balanceSide !== entry.balanceSide
      ) {
        await tx.khataTransaction.update({
          where: { id: entry.row.id },
          data: {
            runningBalance: entry.runningBalance,
            balanceSide: entry.balanceSide,
          },
        });
      }
    }

    const updatedAccount = await tx.khataAccount.update({
      where: { id: khataId },
      data: {
        currentBalance: calc.closingBalance,
        currentBalanceSide: calc.closingBalanceSide,
        totalDebit: calc.totalDebit,
        totalCredit: calc.totalCredit,
        transactionCount: rows.length,
      },
    });

    return {
      account: updatedAccount,
      calculation: calc,
    };
  }

  static async listKhatas(params: {
    search?: string;
    accountType?: string;
    includeArchived?: boolean;
    onlyArchived?: boolean;
  } = {}) {
    const where: any = {};

    if (params.onlyArchived) {
      where.isArchived = true;
    } else if (!params.includeArchived) {
      where.isArchived = false;
    }

    if (params.accountType && params.accountType !== 'ALL') {
      where.accountType = params.accountType;
    }

    if (params.search?.trim()) {
      const q = params.search.trim();
      where.OR = [
        { name: { contains: q, mode: 'insensitive' } },
        { partyName: { contains: q, mode: 'insensitive' } },
        { phone: { contains: q, mode: 'insensitive' } },
        { registerRef: { contains: q, mode: 'insensitive' } },
        { address: { contains: q, mode: 'insensitive' } },
      ];
    }

    const [items, allActive] = await Promise.all([
      prisma.khataAccount.findMany({
        where,
        orderBy: [{ isArchived: 'asc' }, { updatedAt: 'desc' }],
        include: {
          linkedSupplier: { select: { id: true, name: true, phone: true } },
          linkedCustomer: { select: { id: true, name: true, shopName: true, phone: true } },
        },
      }),
      prisma.khataAccount.findMany({
        select: {
          currentBalance: true,
          currentBalanceSide: true,
          isArchived: true,
        },
      }),
    ]);

    let totalPayable = 0;
    let totalReceivable = 0;
    let activeCount = 0;
    let archivedCount = 0;

    for (const row of allActive) {
      if (row.isArchived) {
        archivedCount += 1;
        continue;
      }
      activeCount += 1;
      const abs = roundMoney(Math.abs(row.currentBalance || 0));
      if (row.currentBalanceSide === 'PAYABLE') totalPayable = roundMoney(totalPayable + abs);
      else if (row.currentBalanceSide === 'RECEIVABLE') totalReceivable = roundMoney(totalReceivable + abs);
    }

    return {
      items: items.map((k) => ({
        ...k,
        remainingTransferableBalance: roundMoney(
          Math.max(0, Math.abs(k.currentBalance) - (k.transferredAmount || 0))
        ),
      })),
      summary: {
        activeCount,
        archivedCount,
        totalPayable,
        totalReceivable,
      },
    };
  }

  static async getKhataById(
    id: string,
    filters: {
      search?: string;
      type?: string;
      startDate?: string;
      endDate?: string;
    } = {}
  ) {
    assertObjectId(id, 'khata account');

    const account = await prisma.khataAccount.findUnique({
      where: { id },
      include: {
        linkedSupplier: { select: { id: true, name: true, companyName: true, phone: true, currentBalance: true } },
        linkedCustomer: { select: { id: true, name: true, shopName: true, phone: true, currentBalance: true } },
        transfers: {
          orderBy: { date: 'desc' },
          include: {
            supplier: { select: { id: true, name: true } },
            customer: { select: { id: true, name: true, shopName: true } },
          },
        },
        transactions: {
          orderBy: [{ date: 'asc' }, { sequenceOrder: 'asc' }, { createdAt: 'asc' }],
        },
      },
    });

    if (!account) throw new AppError('Khata account not found', 404);

    // Run canonical calculation to ensure deterministic rows & summary
    const calc = recalculateKhataLedger({
      accountType: account.accountType,
      openingBalance: account.openingBalance,
      openingBalanceType: account.openingBalanceType,
      rows: account.transactions,
    });

    const startBound = parseDateBound(filters.startDate, false);
    const endBound = parseDateBound(filters.endDate, true);

    const allCalculated = calc.calculatedRows.map((entry) => ({
      ...entry.row,
      runningBalance: entry.runningBalance,
      balanceSide: entry.balanceSide,
    }));

    // Opening balance for filtered date range comes strictly from prior chronological activity
    const beforeStart = startBound
      ? allCalculated.filter((t) => new Date(t.date).getTime() < startBound.getTime())
      : [];

    const periodOpeningBalance =
      beforeStart.length > 0
        ? beforeStart[beforeStart.length - 1].runningBalance
        : calc.initialSignedBalance;
    const periodOpeningBalanceSide = resolveBalanceSide(
      periodOpeningBalance,
      account.accountType,
      account.openingBalanceType
    );

    const filteredTransactions = allCalculated.filter((t) => {
      const time = new Date(t.date).getTime();
      if (startBound && time < startBound.getTime()) return false;
      if (endBound && time > endBound.getTime()) return false;
      if (filters.type && filters.type !== 'ALL' && t.type !== filters.type) return false;
      if (filters.search?.trim()) {
        const q = filters.search.trim().toLowerCase();
        const hay = `${t.particulars || ''} ${t.folioNumber || ''} ${t.fabricName || ''} ${t.notes || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const periodDebit = roundMoney(filteredTransactions.reduce((s, r) => s + r.debit, 0));
    const periodCredit = roundMoney(filteredTransactions.reduce((s, r) => s + r.credit, 0));
    const periodClosingBalance =
      filteredTransactions.length > 0
        ? filteredTransactions[filteredTransactions.length - 1].runningBalance
        : periodOpeningBalance;
    const periodClosingBalanceSide = resolveBalanceSide(
      periodClosingBalance,
      account.accountType,
      account.openingBalanceType
    );

    const purchaseTypes = new Set<string>(['HISTORICAL_PURCHASE']);
    const saleTypes = new Set<string>(['HISTORICAL_SALE']);
    const paymentTypes = new Set<string>([
      'CASH_PAYMENT',
      'CASH_RECEIVED',
      'ONLINE_PAYMENT',
      'ONLINE_RECEIPT',
      'CHEQUE_PAYMENT',
      'CHEQUE_RECEIVED',
    ]);
    const returnTypes = new Set<string>(['PURCHASE_RETURN', 'SALES_RETURN']);
    const adjustmentTypes = new Set<string>(['DISCOUNT', 'BALANCE_ADJUSTMENT', 'OTHER']);

    const totalPurchases = roundMoney(
      filteredTransactions
        .filter((t) => purchaseTypes.has(t.type))
        .reduce((s, t) => s + (t.credit || t.debit), 0)
    );
    const totalSales = roundMoney(
      filteredTransactions
        .filter((t) => saleTypes.has(t.type))
        .reduce((s, t) => s + (t.debit || t.credit), 0)
    );
    const totalPayments = roundMoney(
      filteredTransactions
        .filter((t) => paymentTypes.has(t.type))
        .reduce((s, t) => s + (t.debit || t.credit), 0)
    );
    const totalReturns = roundMoney(
      filteredTransactions
        .filter((t) => returnTypes.has(t.type))
        .reduce((s, t) => s + (t.debit || t.credit), 0)
    );
    const totalAdjustments = roundMoney(
      filteredTransactions
        .filter((t) => adjustmentTypes.has(t.type))
        .reduce((s, t) => s + (t.credit - t.debit), 0)
    );

    const remainingTransferableBalance = roundMoney(
      Math.max(0, Math.abs(calc.closingBalance) - (account.transferredAmount || 0))
    );

    return {
      ...account,
      currentBalance: calc.closingBalance,
      currentBalanceSide: calc.closingBalanceSide,
      totalDebit: calc.totalDebit,
      totalCredit: calc.totalCredit,
      remainingTransferableBalance,
      transactions: filteredTransactions,
      allTransactionCount: allCalculated.length,
      dateRange: {
        startDate: startBound ? startBound.toISOString() : null,
        endDate: endBound ? endBound.toISOString() : null,
      },
      statementSummary: {
        openingBalance: periodOpeningBalance,
        openingBalanceSide: periodOpeningBalanceSide,
        totalPurchases,
        totalSales,
        totalPayments,
        totalReturns,
        totalAdjustments,
        totalDebit: periodDebit,
        totalCredit: periodCredit,
        closingBalance: periodClosingBalance,
        closingBalanceSide: periodClosingBalanceSide,
      },
    };
  }

  static async createKhata(
    data: {
      name: string;
      accountType: KhataAccountType;
      partyName: string;
      phone?: string | null;
      address?: string | null;
      registerRef?: string | null;
      openingBalance?: number;
      openingBalanceType?: KhataBalanceSide;
      openingDate?: string | Date;
      linkedSupplierId?: string | null;
      linkedCustomerId?: string | null;
      notes?: string | null;
    },
    userId?: string
  ) {
    if (data.linkedSupplierId) {
      assertObjectId(data.linkedSupplierId, 'linked supplier');
      const sup = await prisma.supplier.findUnique({ where: { id: data.linkedSupplierId } });
      if (!sup) throw new AppError('Linked supplier not found', 404);
    }
    if (data.linkedCustomerId) {
      assertObjectId(data.linkedCustomerId, 'linked customer');
      const cust = await prisma.customer.findUnique({ where: { id: data.linkedCustomerId } });
      if (!cust) throw new AppError('Linked customer not found', 404);
    }

    const openingAmount = roundMoney(Math.max(0, data.openingBalance || 0));
    const openingType = (data.openingBalanceType || 'PAYABLE') as KhataBalanceSide;
    const initialSigned = getInitialSignedBalance(data.accountType, openingAmount, openingType);
    const initialSide = resolveBalanceSide(initialSigned, data.accountType, openingType);
    const openingDateObj = data.openingDate ? new Date(data.openingDate) : new Date();

    const created = await prisma.khataAccount.create({
      data: {
        name: data.name.trim(),
        accountType: data.accountType,
        partyName: data.partyName.trim(),
        phone: data.phone?.trim() || null,
        address: data.address?.trim() || null,
        registerRef: data.registerRef?.trim() || null,
        openingBalance: openingAmount,
        openingBalanceType: openingType,
        openingDate: openingDateObj,
        currentBalance: initialSigned,
        currentBalanceSide: initialSide,
        totalDebit: 0,
        totalCredit: 0,
        transferredAmount: 0,
        transactionCount: 0,
        linkedSupplierId: data.linkedSupplierId || null,
        linkedCustomerId: data.linkedCustomerId || null,
        notes: data.notes?.trim() || null,
        createdByUserId: userId || null,
      },
    });

    await logAudit(userId, 'CREATE_KHATA', 'KhataAccount', created.id, {
      name: created.name,
      accountType: created.accountType,
      openingBalance: openingAmount,
      openingBalanceType: openingType,
    });

    return created;
  }

  static async updateKhata(
    id: string,
    data: {
      name?: string;
      accountType?: KhataAccountType;
      partyName?: string;
      phone?: string | null;
      address?: string | null;
      registerRef?: string | null;
      openingBalance?: number;
      openingBalanceType?: KhataBalanceSide;
      openingDate?: string | Date;
      linkedSupplierId?: string | null;
      linkedCustomerId?: string | null;
      notes?: string | null;
      isArchived?: boolean;
    },
    userId?: string
  ) {
    assertObjectId(id, 'khata account');
    const existing = await prisma.khataAccount.findUnique({ where: { id } });
    if (!existing) throw new AppError('Khata account not found', 404);

    if (data.linkedSupplierId) {
      assertObjectId(data.linkedSupplierId, 'linked supplier');
      const sup = await prisma.supplier.findUnique({ where: { id: data.linkedSupplierId } });
      if (!sup) throw new AppError('Linked supplier not found', 404);
    }
    if (data.linkedCustomerId) {
      assertObjectId(data.linkedCustomerId, 'linked customer');
      const cust = await prisma.customer.findUnique({ where: { id: data.linkedCustomerId } });
      if (!cust) throw new AppError('Linked customer not found', 404);
    }

    const updated = await prisma.$transaction(async (tx) => {
      await tx.khataAccount.update({
        where: { id },
        data: {
          name: data.name !== undefined ? data.name.trim() : undefined,
          accountType: data.accountType,
          partyName: data.partyName !== undefined ? data.partyName.trim() : undefined,
          phone: data.phone !== undefined ? (data.phone?.trim() || null) : undefined,
          address: data.address !== undefined ? (data.address?.trim() || null) : undefined,
          registerRef: data.registerRef !== undefined ? (data.registerRef?.trim() || null) : undefined,
          openingBalance:
            data.openingBalance !== undefined ? roundMoney(Math.max(0, data.openingBalance)) : undefined,
          openingBalanceType: data.openingBalanceType,
          openingDate: data.openingDate ? new Date(data.openingDate) : undefined,
          linkedSupplierId: data.linkedSupplierId !== undefined ? (data.linkedSupplierId || null) : undefined,
          linkedCustomerId: data.linkedCustomerId !== undefined ? (data.linkedCustomerId || null) : undefined,
          notes: data.notes !== undefined ? (data.notes?.trim() || null) : undefined,
          isArchived: data.isArchived,
        },
      });

      const recalc = await this.recalculateAndSyncAccount(tx, id);
      return recalc.account;
    });

    await logAudit(userId, 'UPDATE_KHATA', 'KhataAccount', id, data);
    return updated;
  }

  static async archiveKhata(id: string, isArchived: boolean, userId?: string) {
    assertObjectId(id, 'khata account');
    const existing = await prisma.khataAccount.findUnique({ where: { id } });
    if (!existing) throw new AppError('Khata account not found', 404);

    const updated = await prisma.khataAccount.update({
      where: { id },
      data: { isArchived },
    });

    await logAudit(
      userId,
      isArchived ? 'ARCHIVE_KHATA' : 'RESTORE_KHATA',
      'KhataAccount',
      id,
      { name: existing.name, isArchived }
    );

    return updated;
  }

  static async deleteKhata(id: string, userId?: string) {
    assertObjectId(id, 'khata account');
    const existing = await prisma.khataAccount.findUnique({
      where: { id },
      include: { _count: { select: { transfers: true, transactions: true } } },
    });
    if (!existing) throw new AppError('Khata account not found', 404);

    if (existing._count.transfers > 0) {
      throw new AppError(
        `Cannot delete Khata "${existing.name}" because balance transfer records already exist in operational ledgers. Archive it instead to preserve accounting history.`,
        400
      );
    }

    await prisma.$transaction(async (tx) => {
      await tx.khataTransaction.deleteMany({ where: { khataId: id } });
      await tx.khataAccount.delete({ where: { id } });
    });

    await logAudit(userId, 'DELETE_KHATA', 'KhataAccount', id, {
      name: existing.name,
      deletedTransactions: existing._count.transactions,
    });

    return {
      success: true,
      message: `Historical Khata "${existing.name}" deleted cleanly`,
    };
  }

  static async addTransaction(
    khataId: string,
    data: {
      date: string | Date;
      type: KhataTransactionType;
      particulars: string;
      folioNumber?: string | null;
      debit?: number;
      credit?: number;
      paymentMethod?: string | null;
      fabricName?: string | null;
      weightKg?: number | null;
      weightGrams?: number | null;
      ratePerKg?: number | null;
      notes?: string | null;
      attachmentData?: string | null;
      attachmentName?: string | null;
      clientRequestId?: string | null;
    },
    userId?: string
  ) {
    assertObjectId(khataId, 'khata account');

    if (data.clientRequestId?.trim()) {
      const existing = await prisma.khataTransaction.findFirst({
        where: { khataId, clientRequestId: data.clientRequestId.trim() },
      });
      if (existing) {
        const account = await prisma.khataAccount.findUnique({ where: { id: khataId } });
        return { transaction: existing, account, deduplicated: true };
      }
    }

    const account = await prisma.khataAccount.findUnique({ where: { id: khataId } });
    if (!account) throw new AppError('Khata account not found', 404);

    const dateObj = new Date(data.date);
    if (Number.isNaN(dateObj.getTime())) {
      throw new AppError('Invalid transaction date', 400);
    }

    const debit = roundMoney(Math.max(0, data.debit || 0));
    const credit = roundMoney(Math.max(0, data.credit || 0));
    if (debit === 0 && credit === 0) {
      throw new AppError('Either debit or credit amount must be greater than zero', 400);
    }
    if (debit > 0 && credit > 0) {
      throw new AppError('Enter debit OR credit on a single row, not both', 400);
    }

    const hasWeight = (data.weightKg && data.weightKg > 0) || (data.weightGrams && data.weightGrams > 0);
    const totalWeightGrams = hasWeight
      ? kgAndGramsToGrams(data.weightKg || 0, data.weightGrams || 0)
      : null;

    const result = await prisma.$transaction(async (tx) => {
      const lastSeq = await tx.khataTransaction.findFirst({
        where: { khataId },
        orderBy: { sequenceOrder: 'desc' },
        select: { sequenceOrder: true },
      });
      const nextSeq = (lastSeq?.sequenceOrder || 0) + 1;

      const created = await tx.khataTransaction.create({
        data: {
          khataId,
          date: dateObj,
          sequenceOrder: nextSeq,
          type: data.type,
          particulars: data.particulars.trim(),
          folioNumber: data.folioNumber?.trim() || null,
          debit,
          credit,
          runningBalance: 0,
          balanceSide: 'SETTLED',
          paymentMethod: data.paymentMethod || null,
          fabricName: data.fabricName?.trim() || null,
          weightGrams: totalWeightGrams,
          ratePerKg: data.ratePerKg !== undefined && data.ratePerKg !== null ? roundMoney(data.ratePerKg) : null,
          notes: data.notes?.trim() || null,
          attachmentData: data.attachmentData || null,
          attachmentName: data.attachmentName?.trim() || null,
          clientRequestId: data.clientRequestId?.trim() || null,
          createdByUserId: userId || null,
        },
      });

      const recalc = await this.recalculateAndSyncAccount(tx, khataId);
      const updatedTx = await tx.khataTransaction.findUniqueOrThrow({ where: { id: created.id } });
      return { transaction: updatedTx, account: recalc.account, deduplicated: false };
    });

    await logAudit(userId, 'ADD_KHATA_TRANSACTION', 'KhataTransaction', result.transaction.id, {
      khataId,
      date: dateObj.toISOString(),
      type: data.type,
      debit,
      credit,
      newBalance: result.account.currentBalance,
    });

    return result;
  }

  static async bulkAddTransactions(
    khataId: string,
    data: {
      transactions: Array<Parameters<typeof KhataService.addTransaction>[1]>;
      batchRequestId?: string;
    },
    userId?: string
  ) {
    assertObjectId(khataId, 'khata account');

    const account = await prisma.khataAccount.findUnique({ where: { id: khataId } });
    if (!account) throw new AppError('Khata account not found', 404);

    if (data.batchRequestId?.trim()) {
      const existingBatch = await prisma.khataTransaction.findFirst({
        where: { khataId, clientRequestId: `${data.batchRequestId.trim()}:0` },
      });
      if (existingBatch) {
        return {
          insertedCount: 0,
          account,
          deduplicated: true,
        };
      }
    }

    const result = await prisma.$transaction(async (tx) => {
      const lastSeq = await tx.khataTransaction.findFirst({
        where: { khataId },
        orderBy: { sequenceOrder: 'desc' },
        select: { sequenceOrder: true },
      });
      let seq = (lastSeq?.sequenceOrder || 0) + 1;

      const createdIds: string[] = [];
      for (let i = 0; i < data.transactions.length; i++) {
        const row = data.transactions[i];
        const dateObj = new Date(row.date);
        const debit = roundMoney(Math.max(0, row.debit || 0));
        const credit = roundMoney(Math.max(0, row.credit || 0));
        const hasWeight = (row.weightKg && row.weightKg > 0) || (row.weightGrams && row.weightGrams > 0);
        const totalWeightGrams = hasWeight
          ? kgAndGramsToGrams(row.weightKg || 0, row.weightGrams || 0)
          : null;

        const created = await tx.khataTransaction.create({
          data: {
            khataId,
            date: dateObj,
            sequenceOrder: seq++,
            type: row.type,
            particulars: row.particulars.trim(),
            folioNumber: row.folioNumber?.trim() || null,
            debit,
            credit,
            runningBalance: 0,
            balanceSide: 'SETTLED',
            paymentMethod: row.paymentMethod || null,
            fabricName: row.fabricName?.trim() || null,
            weightGrams: totalWeightGrams,
            ratePerKg: row.ratePerKg !== undefined && row.ratePerKg !== null ? roundMoney(row.ratePerKg) : null,
            notes: row.notes?.trim() || null,
            attachmentData: row.attachmentData || null,
            attachmentName: row.attachmentName?.trim() || null,
            clientRequestId: data.batchRequestId?.trim()
              ? `${data.batchRequestId.trim()}:${i}`
              : row.clientRequestId?.trim() || null,
            createdByUserId: userId || null,
          },
        });
        createdIds.push(created.id);
      }

      const recalc = await this.recalculateAndSyncAccount(tx, khataId);
      return {
        insertedCount: createdIds.length,
        account: recalc.account,
        deduplicated: false,
      };
    });

    await logAudit(userId, 'BULK_ADD_KHATA_TRANSACTIONS', 'KhataAccount', khataId, {
      insertedCount: result.insertedCount,
      newBalance: result.account.currentBalance,
    });

    return result;
  }

  static async updateTransaction(
    txId: string,
    data: Partial<Parameters<typeof KhataService.addTransaction>[1]>,
    userId?: string
  ) {
    assertObjectId(txId, 'khata transaction');
    const existing = await prisma.khataTransaction.findUnique({ where: { id: txId } });
    if (!existing) throw new AppError('Khata transaction not found', 404);

    const debit = data.debit !== undefined ? roundMoney(Math.max(0, data.debit)) : existing.debit;
    const credit = data.credit !== undefined ? roundMoney(Math.max(0, data.credit)) : existing.credit;
    if (debit === 0 && credit === 0) {
      throw new AppError('Either debit or credit must be greater than zero', 400);
    }
    if (debit > 0 && credit > 0) {
      throw new AppError('Enter debit OR credit per row, not both', 400);
    }

    let updatedWeightGrams: number | null | undefined = undefined;
    if (data.weightKg !== undefined || data.weightGrams !== undefined) {
      const kg = data.weightKg || 0;
      const g = data.weightGrams || 0;
      updatedWeightGrams = kg > 0 || g > 0 ? kgAndGramsToGrams(kg, g) : null;
    }

    const result = await prisma.$transaction(async (tx) => {
      await tx.khataTransaction.update({
        where: { id: txId },
        data: {
          date: data.date ? new Date(data.date) : undefined,
          type: data.type,
          particulars: data.particulars !== undefined ? data.particulars.trim() : undefined,
          folioNumber: data.folioNumber !== undefined ? (data.folioNumber?.trim() || null) : undefined,
          debit,
          credit,
          paymentMethod: data.paymentMethod !== undefined ? (data.paymentMethod || null) : undefined,
          fabricName: data.fabricName !== undefined ? (data.fabricName?.trim() || null) : undefined,
          weightGrams: updatedWeightGrams,
          ratePerKg:
            data.ratePerKg !== undefined
              ? data.ratePerKg !== null
                ? roundMoney(data.ratePerKg)
                : null
              : undefined,
          notes: data.notes !== undefined ? (data.notes?.trim() || null) : undefined,
          attachmentData: data.attachmentData !== undefined ? data.attachmentData : undefined,
          attachmentName: data.attachmentName !== undefined ? (data.attachmentName?.trim() || null) : undefined,
        },
      });

      const recalc = await this.recalculateAndSyncAccount(tx, existing.khataId);
      const updatedTx = await tx.khataTransaction.findUniqueOrThrow({ where: { id: txId } });
      return { transaction: updatedTx, account: recalc.account };
    });

    await logAudit(userId, 'UPDATE_KHATA_TRANSACTION', 'KhataTransaction', txId, {
      khataId: existing.khataId,
      oldDebit: existing.debit,
      oldCredit: existing.credit,
      newDebit: debit,
      newCredit: credit,
      newBalance: result.account.currentBalance,
    });

    return result;
  }

  static async deleteTransaction(txId: string, userId?: string) {
    assertObjectId(txId, 'khata transaction');
    const existing = await prisma.khataTransaction.findUnique({ where: { id: txId } });
    if (!existing) throw new AppError('Khata transaction not found', 404);

    const result = await prisma.$transaction(async (tx) => {
      await tx.khataTransaction.delete({ where: { id: txId } });
      const recalc = await this.recalculateAndSyncAccount(tx, existing.khataId);
      return recalc.account;
    });

    await logAudit(userId, 'DELETE_KHATA_TRANSACTION', 'KhataTransaction', txId, {
      khataId: existing.khataId,
      particulars: existing.particulars,
      deletedDebit: existing.debit,
      deletedCredit: existing.credit,
      recalculatedBalance: result.currentBalance,
    });

    return {
      success: true,
      message: 'Historical transaction deleted and running balances recalculated',
      account: result,
    };
  }

  /**
   * Explicitly confirmed transfer of an outstanding historical balance to a live Supplier or Customer ledger.
   * NEVER creates stock, purchases, sales, or COGS — strictly posts a ledger balance-transfer entry.
   */
  static async transferBalanceToOperational(
    khataId: string,
    data: {
      targetType: 'SUPPLIER' | 'CUSTOMER';
      targetId: string;
      amount: number;
      date?: string | Date;
      referenceNumber?: string | null;
      notes?: string | null;
      confirmTransfer: true;
      clientRequestId?: string;
    },
    userId?: string
  ) {
    assertObjectId(khataId, 'khata account');
    assertObjectId(data.targetId, data.targetType.toLowerCase());

    if (!data.confirmTransfer) {
      throw new AppError('Explicit confirmation is required to transfer balance', 400);
    }

    if (data.clientRequestId?.trim()) {
      const dup = await prisma.khataBalanceTransfer.findFirst({
        where: { khataId, clientRequestId: data.clientRequestId.trim() },
      });
      if (dup) {
        const existingAccount = await prisma.khataAccount.findUnique({ where: { id: khataId } });
        if (!existingAccount) throw new AppError('Khata account not found', 404);
        return {
          transfer: dup,
          account: {
            ...existingAccount,
            remainingTransferableBalance: roundMoney(
              Math.max(0, Math.abs(existingAccount.currentBalance) - existingAccount.transferredAmount)
            ),
          },
          deduplicated: true,
        };
      }
    }

    const account = await prisma.khataAccount.findUnique({ where: { id: khataId } });
    if (!account) throw new AppError('Khata account not found', 404);

    const side = account.currentBalanceSide;
    const absBalance = roundMoney(Math.abs(account.currentBalance));
    if (absBalance <= 0 || side === 'SETTLED') {
      throw new AppError('This Khata account has a zero settled balance — nothing to transfer', 400);
    }

    const remainingTransferable = roundMoney(Math.max(0, absBalance - (account.transferredAmount || 0)));
    const amount = roundMoney(data.amount);
    if (amount <= 0) {
      throw new AppError('Transfer amount must be greater than zero', 400);
    }
    if (amount > remainingTransferable) {
      throw new AppError(
        `Transfer amount (PKR ${amount.toLocaleString()}) exceeds remaining untransferred historical balance (PKR ${remainingTransferable.toLocaleString()})`,
        400
      );
    }

    const dateObj = data.date ? new Date(data.date) : new Date();
    if (Number.isNaN(dateObj.getTime())) {
      throw new AppError('Invalid transfer date', 400);
    }

    const result = await prisma.$transaction(async (tx) => {
      const transferNumber = await this.generateTransferNumber(tx);
      const refLabel = data.referenceNumber?.trim() || account.registerRef || transferNumber;
      const desc = `Historical Khata Balance Transfer from "${account.name}" (Ref: ${refLabel})${data.notes?.trim() ? ` — ${data.notes.trim()}` : ''}`;

      if (data.targetType === 'SUPPLIER') {
        const supplier = await tx.supplier.findUnique({ where: { id: data.targetId } });
        if (!supplier) throw new AppError('Target supplier not found', 404);

        const delta = side === 'PAYABLE' ? amount : -amount;
        const newBal = roundMoney(supplier.currentBalance + delta);
        await tx.supplier.update({
          where: { id: supplier.id },
          data: { currentBalance: newBal },
        });
        await tx.supplierLedgerEntry.create({
          data: {
            supplierId: supplier.id,
            date: dateObj,
            type: 'HISTORICAL_TRANSFER',
            referenceNumber: transferNumber,
            referenceId: khataId,
            description: desc,
            debit: side === 'RECEIVABLE' ? amount : 0,
            credit: side === 'PAYABLE' ? amount : 0,
            runningBalance: newBal,
          },
        });
      } else {
        const customer = await tx.customer.findUnique({ where: { id: data.targetId } });
        if (!customer) throw new AppError('Target customer not found', 404);

        const delta = side === 'RECEIVABLE' ? amount : -amount;
        const newBal = roundMoney(customer.currentBalance + delta);
        await tx.customer.update({
          where: { id: customer.id },
          data: { currentBalance: newBal },
        });
        await tx.customerLedgerEntry.create({
          data: {
            customerId: customer.id,
            date: dateObj,
            type: 'HISTORICAL_TRANSFER',
            referenceNumber: transferNumber,
            referenceId: khataId,
            description: desc,
            debit: side === 'RECEIVABLE' ? amount : 0,
            credit: side === 'PAYABLE' ? amount : 0,
            runningBalance: newBal,
          },
        });
      }

      const transfer = await tx.khataBalanceTransfer.create({
        data: {
          khataId,
          targetType: data.targetType,
          supplierId: data.targetType === 'SUPPLIER' ? data.targetId : null,
          customerId: data.targetType === 'CUSTOMER' ? data.targetId : null,
          transferNumber,
          amount,
          directionSide: side,
          date: dateObj,
          referenceNumber: refLabel,
          notes: data.notes?.trim() || null,
          clientRequestId: data.clientRequestId?.trim() || null,
          transferredByUserId: userId || null,
        },
      });

      const updatedAccount = await tx.khataAccount.update({
        where: { id: khataId },
        data: {
          transferredAmount: roundMoney((account.transferredAmount || 0) + amount),
        },
      });

      return {
        transfer,
        account: {
          ...updatedAccount,
          remainingTransferableBalance: roundMoney(
            Math.max(0, Math.abs(updatedAccount.currentBalance) - updatedAccount.transferredAmount)
          ),
        },
        deduplicated: false,
      };
    });

    await logAudit(userId, 'TRANSFER_KHATA_BALANCE', 'KhataBalanceTransfer', result.transfer.id, {
      khataId,
      targetType: data.targetType,
      targetId: data.targetId,
      amount,
      directionSide: side,
      transferNumber: result.transfer.transferNumber,
    });

    return result;
  }

  static usesCreditNormal(accountType: string, openingBalanceType: string) {
    return usesCreditNormalBalance(accountType, openingBalanceType);
  }
}
