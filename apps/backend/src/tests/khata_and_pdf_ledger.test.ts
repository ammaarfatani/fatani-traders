import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { prisma } from '../lib/prisma';
import { KhataService } from '../services/khata.service';
import { KhataController } from '../controllers/khata.controller';
import { SupplierService } from '../services/supplier.service';
import { CustomerService } from '../services/customer.service';
import { PurchaseService } from '../services/purchase.service';
import { PaymentService } from '../services/payment.service';
import { SaleService } from '../services/sale.service';
import { SettingsController } from '../controllers/settings.controller';
import { ReportService } from '../services/report.service';
import { recalculateKhataLedger } from '@fatani/shared';

function mockReqRes(body: any = {}, params: Record<string, string> = {}, query: Record<string, string> = {}) {
  const req: any = { body, params, query, user: { id: undefined } };
  let statusCode = 200;
  let jsonBody: any = null;
  const res: any = {
    status(code: number) {
      statusCode = code;
      return this;
    },
    json(payload: any) {
      jsonBody = payload;
      return this;
    },
  };
  let nextErr: any = null;
  const next = (err?: any) => {
    if (err) nextErr = err;
  };
  return { req, res, next, getResult: () => ({ statusCode, jsonBody, nextErr }) };
}

describe('Independent Khata Register & Ledger Statement System E2E Suite', { timeout: 60000 }, () => {
  let supplierId: string;
  let customerId: string;
  const createdKhataIds: string[] = [];
  const createdPurchaseIds: string[] = [];
  const createdSaleIds: string[] = [];
  const createdPaymentIds: string[] = [];

  beforeAll(async () => {
    const sup = await SupplierService.createSupplier({
      name: `Khata Test Mill ${Date.now()}`,
      phone: `0301${String(Date.now()).slice(-7)}`,
      openingBalance: 10000,
    });
    supplierId = sup.id;

    const cust = await CustomerService.createCustomer({
      name: `Khata Test Buyer ${Date.now()}`,
      phone: `0312${String(Date.now()).slice(-7)}`,
      openingBalance: 0,
    });
    customerId = cust.id;
  });

  afterAll(async () => {
    try {
      for (const kid of createdKhataIds) {
        await prisma.khataBalanceTransfer.deleteMany({ where: { khataId: kid } });
        await prisma.khataTransaction.deleteMany({ where: { khataId: kid } });
        await prisma.khataAccount.deleteMany({ where: { id: kid } });
      }
      for (const pid of createdPaymentIds) {
        await prisma.paymentAllocation.deleteMany({ where: { paymentId: pid } });
        await prisma.payment.deleteMany({ where: { id: pid } });
      }
      for (const sid of createdSaleIds) {
        await prisma.saleItem.deleteMany({ where: { saleId: sid } });
        await prisma.sale.deleteMany({ where: { id: sid } });
      }
      for (const pid of createdPurchaseIds) {
        const lots = await prisma.purchaseLot.findMany({ where: { purchaseId: pid } });
        for (const lot of lots) {
          await prisma.inventoryMovement.deleteMany({ where: { lotId: lot.id } });
          await prisma.purchaseLot.deleteMany({ where: { id: lot.id } });
        }
        await prisma.purchase.deleteMany({ where: { id: pid } });
      }
      if (supplierId) {
        await prisma.supplierLedgerEntry.deleteMany({ where: { supplierId } });
        await prisma.supplier.deleteMany({ where: { id: supplierId } });
      }
      if (customerId) {
        await prisma.customerLedgerEntry.deleteMany({ where: { customerId } });
        await prisma.customer.deleteMany({ where: { id: customerId } });
      }
    } catch (e) {
      console.error('Khata test cleanup error:', e);
    }
  });

  it('1. Mandatory Real Historical Register Case: computes exact PKR 150 remaining balance, isolates live ERP, and supports explicit NIL adjustment', async () => {
    const [beforePurchasesCount, beforeLotsCount, beforeMovementsCount, beforeSupplier, beforePnl] =
      await Promise.all([
        prisma.purchase.count(),
        prisma.purchaseLot.count(),
        prisma.inventoryMovement.count(),
        prisma.supplier.findUniqueOrThrow({ where: { id: supplierId } }),
        ReportService.getProfitLoss(),
      ]);

    const khata = await KhataService.createKhata({
      name: `Old Register Mill #1 ${Date.now()}`,
      accountType: 'SUPPLIER',
      partyName: 'Bismillah Weaving Old Register',
      phone: '03009998888',
      registerRef: 'Reg-2026 / Pg 14',
      openingBalance: 0,
      openingBalanceType: 'PAYABLE',
      linkedSupplierId: supplierId,
    });
    createdKhataIds.push(khata.id);

    const entries = [
      { date: '2026-09-27', type: 'HISTORICAL_PURCHASE' as const, particulars: 'Historical Fabric Purchase', folioNumber: '101', credit: 1679150, debit: 0 },
      { date: '2026-09-28', type: 'CASH_PAYMENT' as const, particulars: 'Cash Payment', folioNumber: '102', debit: 400000, credit: 0, paymentMethod: 'CASH' },
      { date: '2026-10-03', type: 'ONLINE_PAYMENT' as const, particulars: 'Online Payment', folioNumber: '103', debit: 150000, credit: 0, paymentMethod: 'ONLINE_TRANSFER' },
      { date: '2026-10-08', type: 'CASH_PAYMENT' as const, particulars: 'Cash Payment', folioNumber: '104', debit: 300000, credit: 0, paymentMethod: 'CASH' },
      { date: '2026-10-13', type: 'ONLINE_PAYMENT' as const, particulars: 'Online Payment #1', folioNumber: '105', debit: 125000, credit: 0, paymentMethod: 'ONLINE_TRANSFER' },
      { date: '2026-10-13', type: 'ONLINE_PAYMENT' as const, particulars: 'Online Payment #2', folioNumber: '106', debit: 100000, credit: 0, paymentMethod: 'ONLINE_TRANSFER' },
      { date: '2026-10-16', type: 'CASH_PAYMENT' as const, particulars: 'Cash Payment', folioNumber: '107', debit: 300000, credit: 0, paymentMethod: 'CASH' },
      { date: '2026-10-21', type: 'CASH_PAYMENT' as const, particulars: 'Cash Payment', folioNumber: '108', debit: 304000, credit: 0, paymentMethod: 'CASH' },
    ];

    const bulk = await KhataService.bulkAddTransactions(khata.id, { transactions: entries });
    expect(bulk.insertedCount).toBe(8);

    const detail = await KhataService.getKhataById(khata.id);
    expect(detail.currentBalance).toBe(150);
    expect(detail.currentBalanceSide).toBe('PAYABLE');
    expect(detail.totalCredit).toBe(1679150);
    expect(detail.totalDebit).toBe(1679000);
    expect(detail.transactions).toHaveLength(8);
    expect(detail.transactions[4].runningBalance).toBe(704150); // Oct 13 first payment
    expect(detail.transactions[5].runningBalance).toBe(604150); // Oct 13 second payment
    expect(detail.transactions[7].runningBalance).toBe(150); // Exact 150 PKR preserved!

    // Verify complete isolation from live inventory, purchases, supplier balance & P&L
    const [afterPurchasesCount, afterLotsCount, afterMovementsCount, afterSupplier, afterPnl] =
      await Promise.all([
        prisma.purchase.count(),
        prisma.purchaseLot.count(),
        prisma.inventoryMovement.count(),
        prisma.supplier.findUniqueOrThrow({ where: { id: supplierId } }),
        ReportService.getProfitLoss(),
      ]);
    expect(afterPurchasesCount).toBe(beforePurchasesCount);
    expect(afterLotsCount).toBe(beforeLotsCount);
    expect(afterMovementsCount).toBe(beforeMovementsCount);
    expect(afterSupplier.currentBalance).toBe(beforeSupplier.currentBalance);
    expect(afterPnl.revenue.netSales).toBe(beforePnl.revenue.netSales);

    // Explicit user-confirmed Balance Adjustment of PKR 150 -> NIL (Settled)
    await KhataService.addTransaction(khata.id, {
      date: '2026-10-22',
      type: 'BALANCE_ADJUSTMENT',
      particulars: 'Rounding adjustment confirmed with party to settle register NIL',
      debit: 150,
      credit: 0,
    });
    const settled = await KhataService.getKhataById(khata.id);
    expect(settled.currentBalance).toBe(0);
    expect(settled.currentBalanceSide).toBe('SETTLED');
  });

  it('2. Recalculates running balances on backdated insert, edit, delete, and protects duplicate submissions', async () => {
    const khata = await KhataService.createKhata({
      name: `Customer Historical Khata ${Date.now()}`,
      accountType: 'CUSTOMER',
      partyName: 'Tariq Cloth Old Khata',
      openingBalance: 50000,
      openingBalanceType: 'RECEIVABLE',
      openingDate: '2025-01-01',
    });
    createdKhataIds.push(khata.id);

    const reqId = `tx-idemp-${Date.now()}`;
    const t1 = await KhataService.addTransaction(khata.id, {
      date: '2025-01-10',
      type: 'HISTORICAL_SALE',
      particulars: 'Cotton Lawn Old Bale',
      fabricName: 'Cotton Lawn',
      weightKg: 80,
      weightGrams: 0,
      ratePerKg: 1000,
      debit: 80000,
      credit: 0,
      clientRequestId: reqId,
    });
    expect(t1.account?.currentBalance).toBe(130000);

    // Duplicate retry does not duplicate row
    const retry = await KhataService.addTransaction(khata.id, {
      date: '2025-01-10',
      type: 'HISTORICAL_SALE',
      particulars: 'Cotton Lawn Old Bale',
      debit: 80000,
      credit: 0,
      clientRequestId: reqId,
    });
    expect(retry.deduplicated).toBe(true);

    // Add receipt on Jan 20 -> 130,000 - 150,000 = -20,000 (Advance Held / Payable)
    const t2 = await KhataService.addTransaction(khata.id, {
      date: '2025-01-20',
      type: 'CASH_RECEIVED',
      particulars: 'Advance cash receipt',
      debit: 0,
      credit: 150000,
      paymentMethod: 'CASH',
    });
    expect(t2.account?.currentBalance).toBe(-20000);
    expect(t2.account?.currentBalanceSide).toBe('PAYABLE');

    // Backdated sale on Jan 05 (+30,000) shifts everything forward cleanly: 50k -> 80k -> 160k -> 10k!
    const tBack = await KhataService.addTransaction(khata.id, {
      date: '2025-01-05',
      type: 'HISTORICAL_SALE',
      particulars: 'Backdated earlier slip',
      debit: 30000,
      credit: 0,
    });
    expect(tBack.account?.currentBalance).toBe(10000);
    expect(tBack.account?.currentBalanceSide).toBe('RECEIVABLE');

    // Edit Jan 10 sale from 80,000 -> 90,000 => closing becomes 20,000
    const upd = await KhataService.updateTransaction(t1.transaction.id, { debit: 90000, credit: 0 });
    expect(upd.account.currentBalance).toBe(20000);

    // Delete backdated entry -> 50k + 90k - 150k = -10,000 (PAYABLE)
    const del = await KhataService.deleteTransaction(tBack.transaction.id);
    expect(del.account.currentBalance).toBe(-10000);
    expect(del.account.currentBalanceSide).toBe('PAYABLE');

    // Date-filtered query returns accurate period opening balance from prior Jan 10 entry!
    const filtered = await KhataService.getKhataById(khata.id, {
      startDate: '2025-01-15',
      endDate: '2025-01-31',
    });
    expect(filtered.statementSummary.openingBalance).toBe(140000); // 50k open + 90k Jan 10 sale
    expect(filtered.statementSummary.totalCredit).toBe(150000);
    expect(filtered.statementSummary.closingBalance).toBe(-10000);
  });

  it('3. Confirmed historical balance transfer posts only ledger transfer without creating stock or duplicates', async () => {
    const startSup = await prisma.supplier.findUniqueOrThrow({ where: { id: supplierId } });

    const khata = await KhataService.createKhata({
      name: `Transfer Source Khata ${Date.now()}`,
      accountType: 'SUPPLIER',
      partyName: 'Mill Transfer Khata',
      openingBalance: 150000,
      openingBalanceType: 'PAYABLE',
      linkedSupplierId: supplierId,
    });
    createdKhataIds.push(khata.id);

    // Partial transfer 100,000 with deduplication
    const trfReq = `trf-${Date.now()}`;
    const res1 = await KhataService.transferBalanceToOperational(khata.id, {
      targetType: 'SUPPLIER',
      targetId: supplierId,
      amount: 100000,
      date: '2026-11-01',
      confirmTransfer: true,
      clientRequestId: trfReq,
    });
    expect(res1.deduplicated).toBe(false);
    expect(res1.account.transferredAmount).toBe(100000);
    expect(res1.account.remainingTransferableBalance).toBe(50000);

    const midSup = await prisma.supplier.findUniqueOrThrow({ where: { id: supplierId } });
    expect(midSup.currentBalance).toBe(startSup.currentBalance + 100000);

    // Duplicate retry must be idempotent
    const resDup = await KhataService.transferBalanceToOperational(khata.id, {
      targetType: 'SUPPLIER',
      targetId: supplierId,
      amount: 100000,
      confirmTransfer: true,
      clientRequestId: trfReq,
    });
    expect(resDup.deduplicated).toBe(true);
    const supAfterDup = await prisma.supplier.findUniqueOrThrow({ where: { id: supplierId } });
    expect(supAfterDup.currentBalance).toBe(startSup.currentBalance + 100000);

    // Reject over-transfer above remaining 50,000
    await expect(
      KhataService.transferBalanceToOperational(khata.id, {
        targetType: 'SUPPLIER',
        targetId: supplierId,
        amount: 60000,
        confirmTransfer: true,
      })
    ).rejects.toThrow(/exceeds remaining untransferred/i);

    // Block deletion of Khata once transfers exist; archiving succeeds
    await expect(KhataService.deleteKhata(khata.id)).rejects.toThrow(/Archive it instead/i);
    const archived = await KhataService.archiveKhata(khata.id, true);
    expect(archived.isArchived).toBe(true);
  });

  it('4. Computes exact pre-period opening balances for date-filtered Supplier and Customer statements', async () => {
    const stmtSup = await SupplierService.createSupplier({
      name: `Stmt Period Mill ${Date.now()}`,
      phone: `0309${String(Date.now()).slice(-7)}`,
      openingBalance: 0,
    });
    const stmtCust = await CustomerService.createCustomer({
      name: `Stmt Period Buyer ${Date.now()}`,
      phone: `0319${String(Date.now()).slice(-7)}`,
      openingBalance: 0,
    });

    try {
      const p1 = await PurchaseService.createPurchase({
        fabricName: `Stmt Sup Oct ${Date.now()}`,
        supplierId: stmtSup.id,
        weightKg: 100,
        purchaseRatePerKg: 1000, // +100,000 on Oct 10
        purchaseDate: new Date('2026-10-10T10:00:00.000Z'),
      });
      createdPurchaseIds.push(p1.purchase.id);

      const p2 = await PurchaseService.createPurchase({
        fabricName: `Stmt Sup Nov ${Date.now()}`,
        supplierId: stmtSup.id,
        weightKg: 50,
        purchaseRatePerKg: 1000, // +50,000 on Nov 05
        purchaseDate: new Date('2026-11-05T10:00:00.000Z'),
      });
      createdPurchaseIds.push(p2.purchase.id);

      const payNov = await PaymentService.recordSupplierPayment({
        supplierId: stmtSup.id,
        amount: 20000,
        paymentDate: new Date('2026-11-15T10:00:00.000Z'),
        referenceNumber: 'PAY-NOV-1',
      });
      createdPaymentIds.push(payNov.payment.id);

      const supStmtNov = await SupplierService.getSupplierStatement(stmtSup.id, '2026-11-01', '2026-11-30');
      expect(supStmtNov.totals.openingBalance).toBe(100000);
      expect(supStmtNov.totals.totalPurchases).toBe(50000);
      expect(supStmtNov.totals.totalPayments).toBe(20000);
      expect(supStmtNov.totals.closingBalance).toBe(130000);
      expect(supStmtNov.entries.length).toBe(2);

      // Customer statement period opening check
      const saleOct = await SaleService.createSale({
        customerId: stmtCust.id,
        invoiceDate: new Date('2026-10-12T10:00:00.000Z'),
        items: [{ lotId: p1.lot.id, productId: p1.lot.productId, weightKg: 30, sellingRatePerKg: 1500 }], // +45,000
      });
      createdSaleIds.push(saleOct.sale.id);

      const saleNov = await SaleService.createSale({
        customerId: stmtCust.id,
        invoiceDate: new Date('2026-11-08T10:00:00.000Z'),
        items: [{ lotId: p1.lot.id, productId: p1.lot.productId, weightKg: 20, sellingRatePerKg: 1500 }], // +30,000
      });
      createdSaleIds.push(saleNov.sale.id);

      const custPayNov = await PaymentService.recordCustomerPayment({
        customerId: stmtCust.id,
        amount: 10000,
        paymentDate: new Date('2026-11-20T10:00:00.000Z'),
        referenceNumber: 'RCV-NOV-1',
      });
      createdPaymentIds.push(custPayNov.payment.id);

      const custStmtNov = await CustomerService.getCustomerStatement(stmtCust.id, '2026-11-01', '2026-11-30');
      expect(custStmtNov.totals.openingBalance).toBe(45000);
      expect(custStmtNov.totals.totalSales).toBe(30000);
      expect(custStmtNov.totals.totalPayments).toBe(10000);
      expect(custStmtNov.totals.closingBalance).toBe(65000);
      expect(custStmtNov.entries.length).toBe(2);
    } finally {
      await prisma.supplierLedgerEntry.deleteMany({ where: { supplierId: stmtSup.id } });
      await prisma.customerLedgerEntry.deleteMany({ where: { customerId: stmtCust.id } });
      for (const sid of [...createdSaleIds]) {
        await prisma.saleItem.deleteMany({ where: { saleId: sid } });
        await prisma.sale.deleteMany({ where: { id: sid } });
      }
      createdSaleIds.length = 0;
      for (const pid of [...createdPaymentIds]) {
        await prisma.paymentAllocation.deleteMany({ where: { paymentId: pid } });
        await prisma.payment.deleteMany({ where: { id: pid } });
      }
      createdPaymentIds.length = 0;
      for (const pid of [...createdPurchaseIds]) {
        const lots = await prisma.purchaseLot.findMany({ where: { purchaseId: pid } });
        for (const lot of lots) {
          await prisma.inventoryMovement.deleteMany({ where: { lotId: lot.id } });
          await prisma.purchaseLot.deleteMany({ where: { id: lot.id } });
        }
        await prisma.purchase.deleteMany({ where: { id: pid } });
      }
      createdPurchaseIds.length = 0;
      await prisma.supplier.deleteMany({ where: { id: stmtSup.id } });
      await prisma.customer.deleteMany({ where: { id: stmtCust.id } });
    }
  });

  it('5. Persists Business Profile & Document PDF Settings via SettingsController and handles 220-row multi-page ledger calculation cleanly', async () => {
    const upd = mockReqRes({
      businessName: 'Fatani Traders',
      whatsappNumber: '+92 300 5551234',
      email: 'statements@fatanitraders.com',
      authorizedPersonName: 'Hammad Fatani',
      documentFooterText: 'Verified Textile Ledger Statement',
      showSignature: true,
      showStamp: false,
    });
    await SettingsController.updateSettings(upd.req, upd.res, upd.next);
    expect(upd.getResult().nextErr).toBeNull();
    expect(upd.getResult().statusCode).toBe(200);

    const getRes = mockReqRes();
    await SettingsController.getSettings(getRes.req, getRes.res, getRes.next);
    const biz = getRes.getResult().jsonBody.data;
    expect(biz.whatsappNumber).toBe('+92 300 5551234');
    expect(biz.email).toBe('statements@fatanitraders.com');
    expect(biz.authorizedPersonName).toBe('Hammad Fatani');
    expect(biz.showStamp).toBe(false);

    // Controller-level Khata CRUD + 200-row bulk batch verification
    const created = mockReqRes({
      name: `Large Multi-Page Khata ${Date.now()}`,
      accountType: 'PERSONAL',
      partyName: 'Large Ledger Holder',
      openingBalance: 1000,
      openingBalanceType: 'RECEIVABLE',
      openingDate: '2026-01-01',
    });
    await KhataController.create(created.req, created.res, created.next);
    expect(created.getResult().statusCode).toBe(201);
    const kId = created.getResult().jsonBody.data.id;
    createdKhataIds.push(kId);

    const largeRows = Array.from({ length: 200 }, (_, i) => ({
      date: new Date(Date.UTC(2026, 0, 2 + (i % 28))).toISOString(),
      type: i % 2 === 0 ? ('HISTORICAL_SALE' as const) : ('CASH_RECEIVED' as const),
      particulars: `Multi-page historical entry #${i + 1} with longer textile description to verify line wrapping`,
      folioNumber: `F-${i + 1}`,
      debit: i % 2 === 0 ? 1000 : 0,
      credit: i % 2 === 1 ? 500 : 0,
    }));

    const bulkCtrl = mockReqRes({ transactions: largeRows }, { id: kId });
    await KhataController.bulkAddTransactions(bulkCtrl.req, bulkCtrl.res, bulkCtrl.next);
    expect(bulkCtrl.getResult().nextErr).toBeNull();
    expect(bulkCtrl.getResult().statusCode).toBe(201);

    // 100 pairs * (1000 - 500) + 1000 opening = 51,000
    const detail = await KhataService.getKhataById(kId);
    expect(detail.transactions.length).toBe(200);
    expect(detail.currentBalance).toBe(51000);

    // Cross-check against shared pure engine
    const pure = recalculateKhataLedger({
      accountType: 'PERSONAL',
      openingBalance: 1000,
      openingBalanceType: 'RECEIVABLE',
      rows: detail.transactions,
    });
    expect(pure.closingBalance).toBe(51000);
  });
});
