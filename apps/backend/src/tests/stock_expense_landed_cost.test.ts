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
          await prisma.lotWeightDeduction.deleteMany({ where: { lotId: lot.id } });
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

  it('5. Supports itemized Weight Deductions CRUD, idempotent clientRequestId, and rejects exceeding sellable stock', async () => {
    const p = await PurchaseService.createPurchase({
      fabricName: `Itemized Deductions ${Date.now()}`,
      supplierId,
      weightKg: 1000,
      purchaseRatePerKg: 800, // 800,000
    });
    createdPurchaseIds.push(p.purchase.id);

    const dedupKey = `ded-req-${Date.now()}`;
    const add1 = mockReqRes(
      {
        type: 'Cardboard (Gatta)',
        weightKg: 250,
        weightGrams: 500,
        description: 'Heavy inner cores',
        date: new Date().toISOString(),
        clientRequestId: dedupKey,
      },
      { lotId: p.lot.id }
    );
    await PurchaseController.addWeightDeduction(add1.req, add1.res, add1.next);
    expect(add1.getResult().nextErr).toBeNull();
    expect(add1.getResult().statusCode).toBe(200);
    expect(add1.getResult().jsonBody.data.landedCost.wastageGrams).toBe(250500);
    expect(add1.getResult().jsonBody.data.landedCost.usableGrams).toBe(749500);
    const lotAfterAdd1 = await InventoryService.getLotById(p.lot.id);
    expect(lotAfterAdd1.wastageGrams).toBe(250500);
    expect(lotAfterAdd1.availableGrams).toBe(749500);

    // Duplicate retry with same clientRequestId must not double-deduct
    const retry1 = mockReqRes(
      {
        type: 'Cardboard (Gatta)',
        weightKg: 250,
        weightGrams: 500,
        date: new Date().toISOString(),
        clientRequestId: dedupKey,
      },
      { lotId: p.lot.id }
    );
    await PurchaseController.addWeightDeduction(retry1.req, retry1.res, retry1.next);
    expect(retry1.getResult().nextErr).toBeNull();
    expect(retry1.getResult().jsonBody.data.deduplicated).toBe(true);
    const lotAfterRetry = await InventoryService.getLotById(p.lot.id);
    expect(lotAfterRetry.wastageGrams).toBe(250500);

    // Add second deduction: Plastic Shopper 31 KG 500 g (Total = 282 KG)
    const add2 = mockReqRes(
      {
        type: 'Plastic Shopper',
        weightKg: 31,
        weightGrams: 500,
        description: 'Outer bags',
        date: new Date().toISOString(),
      },
      { lotId: p.lot.id }
    );
    await PurchaseController.addWeightDeduction(add2.req, add2.res, add2.next);
    expect(add2.getResult().nextErr).toBeNull();
    const lotAfterAdd2 = await InventoryService.getLotById(p.lot.id);
    expect(lotAfterAdd2.wastageGrams).toBe(282000);
    expect(lotAfterAdd2.availableGrams).toBe(718000);
    expect(lotAfterAdd2.landedCostPerKg).toBe(round2(800000 / 718));

    const ded1Id = add1.getResult().jsonBody.data.deduction.id;
    const ded2Id = add2.getResult().jsonBody.data.deduction.id;

    // Update deduction 1 to 200 KG
    const upd1 = mockReqRes(
      {
        type: 'Cardboard (Gatta)',
        weightKg: 200,
        weightGrams: 0,
        description: 'Recounted cores',
      },
      { deductionId: ded1Id }
    );
    await PurchaseController.updateWeightDeduction(upd1.req, upd1.res, upd1.next);
    expect(upd1.getResult().nextErr).toBeNull();
    const lotAfterUpd1 = await InventoryService.getLotById(p.lot.id);
    expect(lotAfterUpd1.wastageGrams).toBe(231500);
    expect(lotAfterUpd1.availableGrams).toBe(768500);

    // Reject deduction exceeding remaining available grams (768.5 KG remaining)
    const tooLarge = mockReqRes(
      {
        type: 'Damaged Fabric',
        weightKg: 800,
        weightGrams: 0,
        date: new Date().toISOString(),
      },
      { lotId: p.lot.id }
    );
    await PurchaseController.addWeightDeduction(tooLarge.req, tooLarge.res, tooLarge.next);
    expect(tooLarge.getResult().nextErr).toBeTruthy();

    // Delete deduction 2 -> only 200 KG remains deducted, landedCostPerKg = 800,000 / 800 = 1,000
    const del2 = mockReqRes({}, { deductionId: ded2Id });
    await PurchaseController.deleteWeightDeduction(del2.req, del2.res, del2.next);
    expect(del2.getResult().nextErr).toBeNull();
    const lotAfterDel2 = await InventoryService.getLotById(p.lot.id);
    expect(lotAfterDel2.wastageGrams).toBe(200000);
    expect(lotAfterDel2.availableGrams).toBe(800000);
    expect(lotAfterDel2.landedCostPerKg).toBe(1000);
  });

  it('6. Real Business Case Recovery: converts erroneous PKR 286,230 packaging expense into 282 KG weight deduction to yield PKR 1,101.55/KG', async () => {
    const p = await PurchaseService.createPurchase({
      fabricName: `Fleece Business Case ${Date.now()}`,
      supplierId,
      weightKg: 3670,
      purchaseRatePerKg: 1015, // Total Purchase Amount = 3,725,050
      expenses: [
        { category: 'Transportation', amount: 7000, date: new Date() },
        {
          category: 'Packing',
          customName: 'Cardboard & Shopper (mistaken monetary entry)',
          amount: 286230, // 282 KG * 1,015 erroneously entered as expense
          date: new Date(),
        },
      ],
    });
    createdPurchaseIds.push(p.purchase.id);

    // Verify the erroneous calculation BEFORE conversion: (3,725,050 + 293,230) / 3,670 = 1,094.90
    const wrongLot = await InventoryService.getLotById(p.lot.id);
    expect(wrongLot.purchase.totalExpenses).toBe(293230);
    expect(wrongLot.purchase.totalLandedCost).toBe(4018280);
    expect(wrongLot.landedCostPerKg).toBe(1094.9);

    const wrongExpense = wrongLot.expenses.find((e: any) => e.amount === 286230);
    expect(wrongExpense).toBeTruthy();

    // Admin explicitly confirms conversion from monetary packaging expense -> 282 KG weight deduction
    const conv = mockReqRes(
      {
        type: 'Cardboard (Gatta)',
        weightKg: 282,
        weightGrams: 0,
        date: new Date().toISOString(),
        description: 'Converted packaging tare weight (Gatta & Plastic Shopper)',
      },
      { expenseId: wrongExpense!.id }
    );
    await PurchaseController.convertExpenseToDeduction(conv.req, conv.res, conv.next);
    expect(conv.getResult().nextErr).toBeNull();
    expect(conv.getResult().statusCode).toBe(200);

    // Verify exact mandatory test case outputs after conversion
    const fixedLot = await InventoryService.getLotById(p.lot.id);
    expect(fixedLot.purchasedGrams).toBe(3670000);
    expect(fixedLot.purchaseRatePerKg).toBe(1015);
    expect(fixedLot.purchase.baseCost).toBe(3725050);
    expect(fixedLot.wastageGrams).toBe(282000);
    expect(fixedLot.wastageKg).toBe(282);
    expect(fixedLot.usableGrams).toBe(3388000);
    expect(fixedLot.usableKg).toBe(3388);
    expect(fixedLot.availableGrams).toBe(3388000);
    expect(fixedLot.purchase.totalExpenses).toBe(7000);
    expect(fixedLot.purchase.totalLandedCost).toBe(3732050);
    expect(fixedLot.landedCostPerKg).toBe(1101.55);
    expect(fixedLot.weightDeductions.length).toBe(1);
    expect(fixedLot.weightDeductions[0].type).toBe('Cardboard (Gatta)');

    const voidedOldExpense = fixedLot.expenses.find((e: any) => e.id === wrongExpense!.id);
    expect(voidedOldExpense?.isVoided).toBe(true);
  });

  it('7. Preserves supplier Khata, validates post-sale deductions, and works cleanly with returns & P&L', async () => {
    const beforeSup = await prisma.supplier.findUniqueOrThrow({ where: { id: supplierId } });

    const p = await PurchaseService.createPurchase({
      fabricName: `Sales & Returns Deduction ${Date.now()}`,
      supplierId,
      weightKg: 500,
      purchaseRatePerKg: 1000, // 500,000 payable
    });
    createdPurchaseIds.push(p.purchase.id);

    const midSup = await prisma.supplier.findUniqueOrThrow({ where: { id: supplierId } });
    expect(midSup.currentBalance).toBe(beforeSup.currentBalance + 500000);

    // Sell 200 KG @ 1,500/KG before post-purchase adjustments
    const sale = await SaleService.createSale({
      customerId,
      invoiceDate: new Date(),
      items: [
        { lotId: p.lot.id, productId: p.lot.productId, weightKg: 200, sellingRatePerKg: 1500 },
      ],
    });
    createdSaleIds.push(sale.sale.id);
    expect(sale.sale.totalCogs).toBe(200000);

    // Add 10,000 Transport + 100 KG Weight Deduction (Cardboard/Gatta)
    await PurchaseService.addPostPurchaseExpense({
      lotId: p.lot.id,
      category: 'Transportation',
      amount: 10000,
      date: new Date(),
    });
    const dedRes = await PurchaseService.addWeightDeduction({
      lotId: p.lot.id,
      type: 'Cardboard (Gatta)',
      weightKg: 100,
      weightGrams: 0,
      date: new Date(),
    });

    // Usable = 400 KG, Total Landed Cost = 510,000 => 1,275 / KG; Available = 400 - 200 = 200 KG
    expect(dedRes.newCostPerKg).toBe(1275);
    const lotAfterDed = await InventoryService.getLotById(p.lot.id);
    expect(lotAfterDed.wastageGrams).toBe(100000);
    expect(lotAfterDed.availableGrams).toBe(200000);
    expect(lotAfterDed.landedCostPerKg).toBe(1275);

    // Supplier Khata must NOT be altered by stock expenses or weight deductions
    const afterAdjustSup = await prisma.supplier.findUniqueOrThrow({ where: { id: supplierId } });
    expect(afterAdjustSup.currentBalance).toBe(midSup.currentBalance);

    // Reject adding weight deduction larger than remaining 200 KG available stock
    await expect(
      PurchaseService.addWeightDeduction({
        lotId: p.lot.id,
        type: 'Plastic Shopper',
        weightKg: 250,
        weightGrams: 0,
        date: new Date(),
      })
    ).rejects.toThrow();

    // Purchase Return of 50 KG on remaining stock
    const pr = await ReturnsService.createPurchaseReturn({
      purchaseId: p.purchase.id,
      lotId: p.lot.id,
      supplierId,
      returnDate: new Date(),
      returnedGrams: 50000,
      ratePerKg: 1000,
      notes: 'Defective roll',
    });
    const lotAfterPR = await InventoryService.getLotById(p.lot.id);
    expect(lotAfterPR.availableGrams).toBe(150000);

    // Undo Purchase Return before finishing
    await ReturnsService.deletePurchaseReturn(pr.purchaseReturn.id);
    const lotAfterPRDelete = await InventoryService.getLotById(p.lot.id);
    expect(lotAfterPRDelete.availableGrams).toBe(200000);

    // Sales Return of 20 KG back into stock
    const saleItems = await prisma.saleItem.findMany({ where: { saleId: sale.sale.id } });
    const sr = await ReturnsService.createSalesReturn({
      saleId: sale.sale.id,
      customerId,
      returnDate: new Date(),
      items: [
        {
          saleItemId: saleItems[0].id,
          returnedGrams: 20000,
          ratePerKg: 1500,
          isRestocked: true,
        },
      ],
      notes: 'Color mismatch',
    });
    const lotAfterSR = await InventoryService.getLotById(p.lot.id);
    expect(lotAfterSR.availableGrams).toBe(220000);

    // P&L still succeeds and includes postSaleCostAdjustments
    const pnl = await ReportService.getProfitLoss();
    expect(typeof pnl.costOfGoodsSold.postSaleCostAdjustments).toBe('number');
    expect(pnl.costOfGoodsSold.postSaleCostAdjustments).toBeGreaterThanOrEqual(0);

    // Clean up sales return cleanly
    await ReturnsService.deleteSalesReturn(sr.salesReturn.id);
  });
});

function round2(n: number) {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}
