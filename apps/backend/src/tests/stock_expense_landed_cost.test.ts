import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { prisma } from '../lib/prisma';
import { PurchaseService } from '../services/purchase.service';
import { InventoryService } from '../services/inventory.service';
import { SaleService } from '../services/sale.service';
import { ReturnsService } from '../services/returns.service';
import { CustomerService } from '../services/customer.service';
import { SupplierService } from '../services/supplier.service';
import { ReportService } from '../services/report.service';
import { PurchaseController } from '../controllers/purchase.controller';
import { PostPurchaseExpenseSchema, LotExpenseUpdateSchema } from '@fatani/shared';

function mockReqRes(body: any, params: Record<string, string> = {}) {
  const req: any = { body, params, user: { id: undefined } };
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

describe('Stock Expense Bug Fix, Wastage & Actual Landed Cost E2E Suite', { timeout: 60000 }, () => {
  let supplierId: string;
  let customerId: string;
  const createdPurchaseIds: string[] = [];
  const createdSaleIds: string[] = [];

  beforeAll(async () => {
    const sup = await SupplierService.createSupplier({
      name: `Landed Cost Mill ${Date.now()}`,
      phone: `0300${String(Date.now()).slice(-7)}`,
      openingBalance: 0,
    });
    supplierId = sup.id;

    const cust = await CustomerService.createCustomer({
      name: `Landed Cost Buyer ${Date.now()}`,
      phone: `0311${String(Date.now()).slice(-7)}`,
      openingBalance: 0,
    });
    customerId = cust.id;
  });

  afterAll(async () => {
    try {
      for (const sid of createdSaleIds) {
        await prisma.salesReturnItem.deleteMany({ where: { salesReturn: { saleId: sid } } });
        await prisma.salesReturn.deleteMany({ where: { saleId: sid } });
        await prisma.paymentAllocation.deleteMany({ where: { saleId: sid } });
        await prisma.saleItem.deleteMany({ where: { saleId: sid } });
        await prisma.sale.deleteMany({ where: { id: sid } });
      }
      for (const pid of createdPurchaseIds) {
        const lots = await prisma.purchaseLot.findMany({ where: { purchaseId: pid } });
        for (const lot of lots) {
          await prisma.purchaseReturn.deleteMany({ where: { lotId: lot.id } });
          await prisma.inventoryMovement.deleteMany({ where: { lotId: lot.id } });
          await prisma.inventoryAdjustment.deleteMany({ where: { lotId: lot.id } });
          await prisma.costAdjustment.deleteMany({ where: { lotId: lot.id } });
          await prisma.lotExpense.deleteMany({ where: { lotId: lot.id } });
          await prisma.purchaseLot.deleteMany({ where: { id: lot.id } });
        }
        await prisma.supplierLedgerEntry.deleteMany({ where: { referenceId: pid } });
        await prisma.purchase.deleteMany({ where: { id: pid } });
      }
      if (customerId) {
        await prisma.customerLedgerEntry.deleteMany({ where: { customerId } });
        await prisma.customer.deleteMany({ where: { id: customerId } });
      }
      if (supplierId) {
        await prisma.supplierLedgerEntry.deleteMany({ where: { supplierId } });
        await prisma.supplier.deleteMany({ where: { id: supplierId } });
      }
    } finally {
      await prisma.$disconnect();
    }
  });

  it('1. Rejects missing date / invalid inputs in PostPurchaseExpenseSchema and accepts full valid payload via Controller', async () => {
    // Missing date (reproduces original frontend bug)
    const missingDate = PostPurchaseExpenseSchema.safeParse({
      category: 'Transportation',
      amount: 7000,
    });
    expect(missingDate.success).toBe(false);

    // Non-positive amount
    const zeroAmount = PostPurchaseExpenseSchema.safeParse({
      category: 'Transportation',
      amount: 0,
      date: new Date().toISOString(),
    });
    expect(zeroAmount.success).toBe(false);

    // Invalid lotId format returns clean AppError 400 rather than Prisma crash
    const invalidIdCtx = mockReqRes(
      { category: 'Transportation', amount: 1000, date: new Date().toISOString() },
      { lotId: 'not-an-object-id' }
    );
    await PurchaseController.addExpense(invalidIdCtx.req, invalidIdCtx.res, invalidIdCtx.next);
    expect(invalidIdCtx.getResult().nextErr?.statusCode).toBe(400);
  });

  it('2. Executes full real business scenario: lot without expenses -> wastage edit -> transport expense -> partial sale -> post-sale expense -> edit -> void', async () => {
    const supplierBefore = await prisma.supplier.findUniqueOrThrow({ where: { id: supplierId } });
    const initialSupplierBalance = supplierBefore.currentBalance;

    // Step 1: Create stock lot WITHOUT expenses (3,670 KG @ PKR 1,015/KG)
    const created = await PurchaseService.createPurchase({
      fabricName: `Lucky Diet Test ${Date.now()}`,
      supplierId,
      purchaseDate: new Date('2026-11-30T10:00:00Z'),
      weightKg: 3670,
      purchaseRatePerKg: 1015,
      expenses: [],
      supplierPaymentAmount: 0,
    });
    createdPurchaseIds.push(created.purchase.id);
    const purchaseId = created.purchase.id;
    const lotId = created.lot.id;

    expect(created.purchase.baseCost).toBe(3725050);
    expect(created.purchase.totalExpenses).toBe(0);
    expect(created.purchase.totalLandedCost).toBe(3725050);
    expect(created.purchase.balanceAmount).toBe(3725050);
    expect(created.lot.purchaseRatePerKg).toBe(1015);
    expect(created.lot.landedCostPerKg).toBe(1015);

    // Supplier Khata credited with original purchase amount (3,725,050)
    const supAfterPurchase = await prisma.supplier.findUniqueOrThrow({ where: { id: supplierId } });
    expect(supAfterPurchase.currentBalance).toBe(initialSupplierBalance + 3725050);

    // Step 2: Edit existing stock lot to add Packaging & Wastage = 282 KG
    const updatedLotPurchase = await PurchaseService.updatePurchase(purchaseId, {
      wastageKg: 282,
      wastageGrams: 0,
    });
    expect(updatedLotPurchase.baseCost).toBe(3725050); // Never subtracts wastage from purchase payable!
    expect(updatedLotPurchase.balanceAmount).toBe(3725050);
    const lotAfterWastage = await InventoryService.getLotById(lotId);
    expect(lotAfterWastage.purchasedGrams).toBe(3670000);
    expect(lotAfterWastage.wastageGrams).toBe(282000);
    expect(lotAfterWastage.usableGrams).toBe(3388000);
    expect(lotAfterWastage.availableGrams).toBe(3388000);
    expect(lotAfterWastage.purchaseRatePerKg).toBe(1015); // Original rate unchanged
    expect(lotAfterWastage.landedCostPerKg).toBeCloseTo(3725050 / 3388, 2); // 1099.48

    // Step 3: Add Transportation expense of PKR 7,000 through PurchaseController (including duplicate protection)
    const clientRequestId = `req-${Date.now()}`;
    const ctx1 = mockReqRes(
      {
        category: 'Transportation',
        customName: 'Karachi Goods Transport',
        amount: 7000,
        isCapitalized: true,
        date: '2026-11-30T12:00:00.000Z',
        notes: 'Bilty #442',
        clientRequestId,
      },
      { lotId }
    );
    await PurchaseController.addExpense(ctx1.req, ctx1.res, ctx1.next);
    expect(ctx1.getResult().nextErr).toBeNull();
    expect(ctx1.getResult().statusCode).toBe(200);
    const expense1 = ctx1.getResult().jsonBody.data.expense;

    // Retry with same clientRequestId must NOT create a duplicate expense!
    const ctxDup = mockReqRes(
      {
        category: 'Transportation',
        customName: 'Karachi Goods Transport',
        amount: 7000,
        isCapitalized: true,
        date: '2026-11-30T12:00:00.000Z',
        clientRequestId,
      },
      { lotId }
    );
    await PurchaseController.addExpense(ctxDup.req, ctxDup.res, ctxDup.next);
    expect(ctxDup.getResult().jsonBody.data.deduplicated).toBe(true);
    expect(await prisma.lotExpense.count({ where: { lotId, isVoided: false } })).toBe(1);

    const lotAfterTransport = await InventoryService.getLotById(lotId);
    expect(lotAfterTransport.purchase.baseCost).toBe(3725050);
    expect(lotAfterTransport.purchase.totalExpenses).toBe(7000);
    expect(lotAfterTransport.purchase.totalLandedCost).toBe(3732050);
    expect(lotAfterTransport.purchaseRatePerKg).toBe(1015);
    expect(lotAfterTransport.landedCostPerKg).toBe(1101.55); // 3,732,050 / 3,388 = 1101.55

    // Verify Supplier Khata & Purchase Balance Payable were NOT increased by transport expense!
    expect(lotAfterTransport.purchase.balanceAmount).toBe(3725050);
    const supAfterExpense = await prisma.supplier.findUniqueOrThrow({ where: { id: supplierId } });
    expect(supAfterExpense.currentBalance).toBe(initialSupplierBalance + 3725050);

    // Step 4: Sell 1,000 KG at PKR 1,200/KG and verify actual landed cost & profit (~98.45/KG)
    const saleRes = await SaleService.createSale({
      customerId,
      invoiceDate: new Date('2026-11-30T14:00:00Z'),
      items: [
        {
          lotId,
          productId: lotAfterTransport.productId,
          weightKg: 1000,
          weightGrams: 0,
          totalGrams: 1000000,
          sellingRatePerKg: 1200,
        },
      ],
      discount: 0,
      immediatePayment: 0,
    });
    createdSaleIds.push(saleRes.sale.id);

    expect(saleRes.sale.grandTotal).toBe(1200000);
    expect(saleRes.items[0].costPerKg).toBe(1101.55);
    expect(saleRes.sale.totalCogs).toBe(1101550);
    expect(saleRes.sale.grossProfit).toBe(98450); // 1,200,000 - 1,101,550 = 98,450 (PKR 98.45/KG, NOT 185/KG!)

    // Selling fabric must NOT change lot landedCostPerKg
    const lotAfterPartialSale = await InventoryService.getLotById(lotId);
    expect(lotAfterPartialSale.availableGrams).toBe(2388000); // 3,388 - 1,000 = 2,388 KG
    expect(lotAfterPartialSale.soldGrams).toBe(1000000);
    expect(lotAfterPartialSale.landedCostPerKg).toBe(1101.55);

    // Step 5: Add second expense of PKR 3,000 AFTER partial sale
    const plBeforeLateExpense = await ReportService.getProfitLoss();
    const addLateCtx = mockReqRes(
      {
        category: 'Labour charges',
        customName: 'Mazdoor unloading',
        amount: 3000,
        isCapitalized: true,
        date: '2026-11-30T16:00:00.000Z',
      },
      { lotId }
    );
    await PurchaseController.addExpense(addLateCtx.req, addLateCtx.res, addLateCtx.next);
    expect(addLateCtx.getResult().nextErr).toBeNull();
    const expense2 = addLateCtx.getResult().jsonBody.data.expense;

    const lotAfterSecondExpense = await InventoryService.getLotById(lotId);
    expect(lotAfterSecondExpense.purchase.totalExpenses).toBe(10000);
    expect(lotAfterSecondExpense.purchase.totalLandedCost).toBe(3735050);
    expect(lotAfterSecondExpense.landedCostPerKg).toBe(1102.44); // 3,735,050 / 3,388 = 1102.44 (NOT divided by remaining 2,388 KG!)
    expect(lotAfterSecondExpense.purchaseRatePerKg).toBe(1015);

    // Historical sale invoice remains immutable
    const historicalSale = await prisma.sale.findUniqueOrThrow({
      where: { id: saleRes.sale.id },
      include: { items: true },
    });
    expect(historicalSale.totalCogs).toBe(1101550);
    expect(historicalSale.grossProfit).toBe(98450);
    expect(historicalSale.items[0].costPerKg).toBe(1101.55);

    // CostAdjustment proportionally allocated between sold (1000/3388) and unsold (2388/3388)
    const lateAdjustment = await prisma.costAdjustment.findFirstOrThrow({
      where: { lotId, expenseId: expense2.id },
    });
    expect(lateAdjustment.soldGramsAtTime).toBe(1000000);
    expect(lateAdjustment.usableGramsAtTime).toBe(3388000);
    expect(lateAdjustment.soldPortionAmount).toBe(885.48); // 3000 * 1000 / 3388
    expect(lateAdjustment.unsoldPortionAmount).toBe(2114.52);

    // Profit & Loss incorporates the sold portion adjustment without touching operating expenses
    const plAfterLateExpense = await ReportService.getProfitLoss();
    expect(round2(plAfterLateExpense.costOfGoodsSold.postSaleCostAdjustments - plBeforeLateExpense.costOfGoodsSold.postSaleCostAdjustments)).toBe(885.48);
    expect(round2(plAfterLateExpense.grossProfit! - plBeforeLateExpense.grossProfit!)).toBe(-885.48);
    expect(plAfterLateExpense.operatingExpenses.total).toBe(plBeforeLateExpense.operatingExpenses.total);

    // Step 6: Edit second expense from 3,000 -> 4,500 using LotExpenseUpdateSchema + Controller
    const editSchemaCheck = LotExpenseUpdateSchema.safeParse({ amount: -10 });
    expect(editSchemaCheck.success).toBe(false);

    const editCtx = mockReqRes(
      {
        category: 'Labour charges',
        amount: 4500,
        date: '2026-11-30T16:30:00.000Z',
        notes: 'Updated labour bill',
      },
      { expenseId: expense2.id }
    );
    await PurchaseController.updateExpense(editCtx.req, editCtx.res, editCtx.next);
    expect(editCtx.getResult().nextErr).toBeNull();

    const lotAfterEditExp = await InventoryService.getLotById(lotId);
    expect(lotAfterEditExp.purchase.totalExpenses).toBe(11500);
    expect(lotAfterEditExp.purchase.totalLandedCost).toBe(3736550);
    expect(lotAfterEditExp.landedCostPerKg).toBe(1102.88); // 3,736,550 / 3,388 = 1102.8778 -> 1102.88

    // Step 7: Void second expense (4,500) -> reverts back to 7,000 expenses & 1,101.55/KG, keeping audit row
    const delCtx = mockReqRes({}, { expenseId: expense2.id });
    await PurchaseController.deleteExpense(delCtx.req, delCtx.res, delCtx.next);
    expect(delCtx.getResult().nextErr).toBeNull();

    const voidedRow = await prisma.lotExpense.findUniqueOrThrow({ where: { id: expense2.id } });
    expect(voidedRow.isVoided).toBe(true);

    const lotAfterVoid = await InventoryService.getLotById(lotId);
    expect(lotAfterVoid.purchase.totalExpenses).toBe(7000);
    expect(lotAfterVoid.purchase.totalLandedCost).toBe(3732050);
    expect(lotAfterVoid.landedCostPerKg).toBe(1101.55);

    // Future sale uses current landed cost (1,101.55)
    const sale2Res = await SaleService.createSale({
      customerId,
      invoiceDate: new Date('2026-11-30T18:00:00Z'),
      items: [
        {
          lotId,
          productId: lotAfterVoid.productId,
          weightKg: 100,
          weightGrams: 0,
          totalGrams: 100000,
          sellingRatePerKg: 1200,
        },
      ],
    });
    createdSaleIds.push(sale2Res.sale.id);
    expect(sale2Res.items[0].costPerKg).toBe(1101.55);
    expect(sale2Res.sale.grossProfit).toBe(9845); // 100 * (1200 - 1101.55)

    // Sales Return restores stock and reverses COGS accurately
    const sale2Item = await prisma.saleItem.findFirstOrThrow({ where: { saleId: sale2Res.sale.id } });
    const ret = await ReturnsService.createSalesReturn({
      saleId: sale2Res.sale.id,
      customerId,
      returnDate: new Date('2026-11-30T19:00:00Z'),
      items: [{ saleItemId: sale2Item.id, lotId, returnedGrams: 20000, ratePerKg: 1200, isRestocked: true }],
    });
    expect(ret.totalCogsReversed).toBe(round2(20 * 1101.55));
    const lotAfterReturn = await InventoryService.getLotById(lotId);
    expect(lotAfterReturn.availableGrams).toBe(2308000); // 2388 - 100 + 20 = 2308 KG
  });

  it('3. Multi-lot sale allocates COGS from each lot actual landed cost & wastage validation blocks invalid reductions', async () => {
    const pA = await PurchaseService.createPurchase({
      fabricName: `MultiLot A ${Date.now()}`,
      weightKg: 100,
      wastageKg: 10, // usable 90 KG
      purchaseRatePerKg: 900, // base = 90,000
      expenses: [{ category: 'Transportation', amount: 9000 }], // total = 99,000 -> 1,100/KG
    });
    createdPurchaseIds.push(pA.purchase.id);

    const pB = await PurchaseService.createPurchase({
      fabricName: `MultiLot B ${Date.now()}`,
      weightKg: 50,
      wastageKg: 0,
      purchaseRatePerKg: 500, // base = 25,000
      expenses: [{ category: 'Packing charges', amount: 5000 }], // total = 30,000 -> 600/KG
    });
    createdPurchaseIds.push(pB.purchase.id);

    expect(pA.lot.landedCostPerKg).toBe(1100);
    expect(pB.lot.landedCostPerKg).toBe(600);

    // Reject setting wastage >= gross weight
    await expect(
      PurchaseService.updatePurchase(pA.purchase.id, { wastageKg: 100 })
    ).rejects.toThrow(/usable fabric weight/i);

    const sale = await SaleService.createSale({
      customerId,
      items: [
        { lotId: pA.lot.id, productId: pA.lot.productId, weightKg: 20, totalGrams: 20000, sellingRatePerKg: 1300 },
        { lotId: pB.lot.id, productId: pB.lot.productId, weightKg: 10, totalGrams: 10000, sellingRatePerKg: 800 },
      ],
    });
    createdSaleIds.push(sale.sale.id);

    // COGS = 20 * 1100 + 10 * 600 = 22,000 + 6,000 = 28,000
    // Revenue = 20 * 1300 + 10 * 800 = 26,000 + 8,000 = 34,000
    // Gross Profit = 34,000 - 28,000 = 6,000
    expect(sale.sale.totalCogs).toBe(28000);
    expect(sale.sale.grandTotal).toBe(34000);
    expect(sale.sale.grossProfit).toBe(6000);

    // Reject reducing usable weight below sold weight (20 KG sold)
    await expect(
      PurchaseService.updatePurchase(pA.purchase.id, { wastageKg: 85 }) // usable = 15 < 20 sold
    ).rejects.toThrow(/Cannot reduce usable weight/);
  });

  it('4. Deletes an unsold purchase with post-purchase expenses cleanly without corrupting supplier balance', async () => {
    const beforeSup = await prisma.supplier.findUniqueOrThrow({ where: { id: supplierId } });
    const p = await PurchaseService.createPurchase({
      fabricName: `Delete With PostExpense ${Date.now()}`,
      supplierId,
      weightKg: 100,
      purchaseRatePerKg: 500, // 50,000 owed to supplier
    });
    await PurchaseService.addPostPurchaseExpense({
      lotId: p.lot.id,
      category: 'Transportation',
      amount: 2500,
      date: new Date(),
    });

    const midSup = await prisma.supplier.findUniqueOrThrow({ where: { id: supplierId } });
    expect(midSup.currentBalance).toBe(beforeSup.currentBalance + 50000);

    await PurchaseService.deletePurchase(p.purchase.id);
    const afterSup = await prisma.supplier.findUniqueOrThrow({ where: { id: supplierId } });
    expect(afterSup.currentBalance).toBe(beforeSup.currentBalance);
  });
});

function round2(n: number) {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}
