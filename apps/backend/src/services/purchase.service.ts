import { prisma } from '../lib/prisma';
import { AppError } from '../middleware/errorHandler';
import {
  kgAndGramsToGrams,
  calculateLandedCost,
  recalculateLotCostWithAdjustment,
  roundMoney,
  formatWeight,
  formatPKR,
} from '@fatani/shared';
import { logAudit } from '../middleware/audit';

export class PurchaseService {
  public static async generatePurchaseNumber(): Promise<string> {
    const purchases = await prisma.purchase.findMany({
      select: { purchaseNumber: true },
    });
    let maxNum = 0;
    for (const p of purchases) {
      const match = p.purchaseNumber.match(/^PUR-(\d+)$/);
      if (match) {
        const num = parseInt(match[1], 10);
        if (num > maxNum) maxNum = num;
      }
    }
    const nextSeq = maxNum + 1;
    return `PUR-${String(nextSeq).padStart(6, '0')}`;
  }

  private static async generateLotNumber(): Promise<string> {
    const today = new Date();
    const dateParts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Karachi', year: 'numeric', month: '2-digit' }).formatToParts(today);
    const year = dateParts.find(part => part.type === 'year')?.value || String(today.getUTCFullYear());
    const month = dateParts.find(part => part.type === 'month')?.value || String(today.getUTCMonth() + 1).padStart(2, '0');
    const prefix = `LOT-${year}${month}`;
    const lots = await prisma.purchaseLot.findMany({
      where: {
        lotNumber: {
          startsWith: prefix,
        },
      },
      select: { lotNumber: true },
    });
    let maxNum = 0;
    for (const lot of lots) {
      const match = lot.lotNumber.match(/-(\d+)$/);
      if (match) {
        const num = parseInt(match[1], 10);
        if (num > maxNum) maxNum = num;
      }
    }
    return `${prefix}-${String(maxNum + 1).padStart(4, '0')}`;
  }

  static async createPurchase(data: {
    fabricName?: string;
    supplierId?: string | null;
    productId?: string | null;
    purchaseDate?: string | Date;
    purchaseNumber?: string;
    invoiceRefNumber?: string;
    weightKg: number;
    weightGrams?: number;
    wastageKg?: number;
    wastageGrams?: number;
    purchaseRatePerKg: number;
    expenses?: Array<{
      category: string;
      customName?: string;
      amount: number;
      isCapitalized?: boolean;
      isPaid?: boolean;
      paymentAccountId?: string | null;
      date?: string | Date;
      notes?: string;
    }>;
    supplierPaymentAmount?: number;
    paymentAccountId?: string | null;
    notes?: string;
    userId?: string;
  }) {
    const replay = data.purchaseNumber?.trim() ? await this.findIdenticalPurchaseRequest(data) : null;
    if (replay) return replay;

    let attempts = 0;
    while (attempts < 3) {
      try {
        attempts++;
        return await this.executeCreatePurchase(data);
      } catch (err: any) {
        if (err?.code === 'P2002' && data.purchaseNumber?.trim()) {
          const replay = await this.findIdenticalPurchaseRequest(data);
          if (replay) return replay;
        }
        if (
          (err.message?.includes('write conflict') ||
            err.message?.includes('deadlock') ||
            err.message?.includes('TransientTransactionError') ||
            err?.code === 'P2002') &&
          attempts < 3
        ) {
          await new Promise((res) => setTimeout(res, 50 * attempts));
          continue;
        }
        throw err;
      }
    }
    throw new AppError('Purchase creation failed after retries', 500);
  }

  private static async findIdenticalPurchaseRequest(data: {
    fabricName?: string;
    supplierId?: string | null;
    purchaseDate?: string | Date;
    purchaseNumber?: string;
    invoiceRefNumber?: string;
    weightKg: number;
    weightGrams?: number;
    wastageKg?: number;
    wastageGrams?: number;
    purchaseRatePerKg: number;
    expenses?: Array<{ category:string; customName?:string; amount:number; isCapitalized?:boolean }>;
    supplierPaymentAmount?: number;
    paymentAccountId?: string | null;
    notes?: string;
  }) {
    if (!data.purchaseNumber?.trim()) return null;
    const existing = await prisma.purchase.findUnique({
      where: { purchaseNumber: data.purchaseNumber.trim() },
      include: { lots: { include: { product: true } }, expenses: true, payments: { include: { account: true } } },
    });
    if (!existing) return null;

    const expectedGrams = kgAndGramsToGrams(data.weightKg, data.weightGrams || 0);
    const expectedWastageGrams = kgAndGramsToGrams(data.wastageKg || 0, data.wastageGrams || 0);
    const expectedCost = calculateLandedCost(expectedGrams, data.purchaseRatePerKg, data.expenses || [], expectedWastageGrams);
    const lot = existing.lots[0];
    const normalizeExpenses = (rows: Array<{category:string;customName?:string|null;amount:number;isCapitalized?:boolean}>) => rows
      .filter((row) => row.amount > 0)
      .map((row) => `${row.category}|${row.customName || ''}|${roundMoney(row.amount)}|${row.isCapitalized !== false}`)
      .sort();
    const requestedExpenses = normalizeExpenses(data.expenses || []);
    const savedExpenses = normalizeExpenses(existing.expenses);
    const requestedDate = data.purchaseDate ? new Date(data.purchaseDate).getTime() : null;
    const paymentTotal = roundMoney(existing.payments.reduce((sum, payment) => sum + payment.amount, 0));
    const paymentAccountsMatch = existing.payments.every((payment) => payment.accountId === (data.paymentAccountId || null));
    const isSameRequest = Boolean(lot)
      && existing.supplierId === (data.supplierId || null)
      && existing.invoiceRefNumber === (data.invoiceRefNumber || null)
      && existing.notes === (data.notes || null)
      && (requestedDate === null || existing.purchaseDate.getTime() === requestedDate)
      && existing.baseCost === expectedCost.basePurchaseCost
      && existing.totalExpenses === expectedCost.totalAdditionalExpenses
      && existing.totalLandedCost === expectedCost.totalLandedCost
      && existing.paidAmount === roundMoney(data.supplierPaymentAmount || 0)
      && lot.purchasedGrams === expectedGrams
      && (lot.wastageGrams || 0) === expectedWastageGrams
      && lot.purchaseRatePerKg === data.purchaseRatePerKg
      && lot.product.name.toLowerCase() === (data.fabricName || '').trim().toLowerCase()
      && JSON.stringify(requestedExpenses) === JSON.stringify(savedExpenses)
      && paymentTotal === roundMoney(data.supplierPaymentAmount || 0)
      && paymentAccountsMatch;
    if (!isSameRequest) {
      throw new AppError('This purchase number is already in use by a different request. Refresh purchase numbering and review Purchase History before retrying.', 409);
    }
    return { purchase: existing, lot, landedCost: expectedCost, product: lot.product, idempotentReplay: true };
  }

  static async resolveOrCreateProduct(fabricName: string, client: any = prisma) {
    let product = await client.product.findFirst({
      where: {
        name: { equals: fabricName, mode: 'insensitive' },
      },
    });

    if (!product) {
      let category = await client.productCategory.findFirst({
        where: { name: { equals: 'Cotton Lawn', mode: 'insensitive' } },
      });
      if (!category) {
        category = await client.productCategory.findFirst();
      }
      if (!category) {
        category = await client.productCategory.create({
          data: {
            name: 'General Fabrics',
            description: 'Textile fabric rolls and thaan',
          },
        });
      }

      const safeCode = `FAB-${Date.now().toString().slice(-6)}`;
      product = await client.product.create({
        data: {
          name: fabricName,
          code: safeCode,
          categoryId: category.id,
          defaultUnit: 'KG',
          isActive: true,
        },
      });
    }

    return product;
  }

  private static async executeCreatePurchase(data: {
    fabricName?: string;
    supplierId?: string | null;
    productId?: string | null;
    purchaseDate?: string | Date;
    purchaseNumber?: string;
    invoiceRefNumber?: string;
    weightKg: number;
    weightGrams?: number;
    wastageKg?: number;
    wastageGrams?: number;
    purchaseRatePerKg: number;
    expenses?: Array<{
      category: string;
      customName?: string;
      amount: number;
      isCapitalized?: boolean;
      isPaid?: boolean;
      paymentAccountId?: string | null;
      date?: string | Date;
      notes?: string;
    }>;
    supplierPaymentAmount?: number;
    paymentAccountId?: string | null;
    notes?: string;
    userId?: string;
  }) {
    const purchaseDateObj = data.purchaseDate ? new Date(data.purchaseDate) : new Date();

    // 1. Weight in integer grams (supports decimal kg e.g. 2.5 KG + extra grams e.g. 200 g)
    const totalGrams = kgAndGramsToGrams(data.weightKg, data.weightGrams || 0);
    if (totalGrams <= 0) {
      throw new AppError('Total purchased weight must be greater than zero', 400);
    }

    const totalWastageGrams = kgAndGramsToGrams(data.wastageKg || 0, data.wastageGrams || 0);
    if (totalWastageGrams < 0) {
      throw new AppError('Packaging and wastage weight cannot be negative', 400);
    }
    if (totalWastageGrams >= totalGrams) {
      throw new AppError(
        'Actual usable fabric weight must be greater than zero (packaging and wastage cannot equal or exceed gross purchased weight)',
        400
      );
    }
    const usableGrams = totalGrams - totalWastageGrams;

    // 2. Landed Cost Calculation (Single centralized shared utility)
    const landedCost = calculateLandedCost(
      totalGrams,
      data.purchaseRatePerKg,
      data.expenses || [],
      totalWastageGrams
    );

    const purchaseNumber = data.purchaseNumber && data.purchaseNumber.trim()
      ? data.purchaseNumber.trim()
      : await this.generatePurchaseNumber();
    const lotNumber = await this.generateLotNumber();

    const supplierPayment = Math.max(0, data.supplierPaymentAmount || 0);
    if (supplierPayment > landedCost.totalLandedCost) {
      throw new AppError('Immediate payment cannot exceed total landed cost', 400);
    }

    const purchaseBalance = roundMoney(Math.max(0, landedCost.totalLandedCost - supplierPayment));

    // 3. Transactional execution
    const result = await prisma.$transaction(async (tx) => {
      // 3.1 Transparently resolve or create internal Product entity
      let product: { id: string; name: string } | null = null;
      const fabricName = (data.fabricName || '').trim();

      if (data.productId) {
        product = await tx.product.findUnique({ where: { id: data.productId } });
      }

      if (!product && fabricName) {
        product = await tx.product.findFirst({
          where: {
            name: { equals: fabricName, mode: 'insensitive' },
          },
        });

        if (!product) {
          let category = await tx.productCategory.findFirst({
            where: { name: { equals: 'Cotton Lawn', mode: 'insensitive' } },
          });
          if (!category) {
            category = await tx.productCategory.findFirst();
          }
          if (!category) {
            category = await tx.productCategory.create({
              data: {
                name: 'General Fabrics',
                description: 'Textile fabric rolls and thaan',
              },
            });
          }

          const safeCode = `FAB-${Date.now().toString().slice(-6)}`;
          product = await tx.product.create({
            data: {
              name: fabricName,
              code: safeCode,
              categoryId: category.id,
              defaultUnit: 'KG',
              isActive: true,
            },
          });
        }
      }

      if (!product) {
        throw new AppError('Fabric name is required', 400);
      }

      // 3.2 Optional supplier validation
      let supplier: any = null;
      if (data.supplierId && data.supplierId.trim()) {
        supplier = await tx.supplier.findUnique({
          where: { id: data.supplierId },
        });
        if (!supplier || !supplier.isActive) {
          throw new AppError('Selected supplier is invalid or inactive', 400);
        }
      }

      const paymentAccount = supplierPayment > 0 && data.paymentAccountId
        ? await tx.financialAccount.findUnique({where:{id:data.paymentAccountId}})
        : null;
      if (supplierPayment > 0 && data.paymentAccountId && !paymentAccount) {
        throw new AppError('Selected payment account was not found',404);
      }

      // 3.3 Create Purchase
      const purchase = await tx.purchase.create({
        data: {
          purchaseNumber,
          supplierId: supplier ? supplier.id : null,
          purchaseDate: purchaseDateObj,
          invoiceRefNumber: data.invoiceRefNumber,
          baseCost: landedCost.basePurchaseCost,
          totalExpenses: landedCost.totalAdditionalExpenses,
          totalLandedCost: landedCost.totalLandedCost,
          paidAmount: supplierPayment,
          balanceAmount: purchaseBalance,
          notes: data.notes,
        },
      });

      // 3.4 Create Purchase Lot (Each purchase gets its own distinct lot)
      const lot = await tx.purchaseLot.create({
        data: {
          lotNumber,
          purchaseId: purchase.id,
          productId: product.id,
          purchasedGrams: totalGrams,
          wastageGrams: totalWastageGrams,
          availableGrams: usableGrams,
          soldGrams: 0,
          returnedGrams: 0,
          adjustedGrams: 0,
          purchaseRatePerKg: data.purchaseRatePerKg,
          landedCostPerKg: landedCost.actualCostPerKg,
          status: 'ACTIVE',
        },
      });

      // 3.5 Create Lot Expenses
      if (data.expenses && data.expenses.length > 0) {
        for (const exp of data.expenses) {
          if (exp.amount > 0) {
            await tx.lotExpense.create({
              data: {
                purchaseId: purchase.id,
                lotId: lot.id,
                category: exp.category,
                customName: exp.customName,
                amount: exp.amount,
                isCapitalized: exp.isCapitalized !== false,
                isPaid: exp.isPaid || false,
                paymentAccountId: exp.paymentAccountId || null,
                date: exp.date ? new Date(exp.date) : purchaseDateObj,
                notes: exp.notes,
              },
            });
          }
        }
      }

      // 3.55 Create Initial Weight Deduction if packaging/wastage > 0
      if (totalWastageGrams > 0) {
        await tx.lotWeightDeduction.create({
          data: {
            purchaseId: purchase.id,
            lotId: lot.id,
            type: 'Cardboard (Gatta)',
            grams: totalWastageGrams,
            date: purchaseDateObj,
            description: 'Initial packaging / wastage weight recorded on purchase',
          },
        });
      }

      // 3.6 Record Inventory Movement
      await tx.inventoryMovement.create({
        data: {
          lotId: lot.id,
          type: 'PURCHASE',
          gramsChange: usableGrams,
          resultingAvailableGrams: usableGrams,
          referenceType: 'PURCHASE',
          referenceId: purchase.id,
          date: purchaseDateObj,
          notes:
            totalWastageGrams > 0
              ? `Purchase ${purchaseNumber} - ${product.name} (${formatWeight(totalGrams)} gross - ${formatWeight(totalWastageGrams)} wastage = ${formatWeight(usableGrams)} usable @ PKR ${data.purchaseRatePerKg}/KG)`
              : `Purchase ${purchaseNumber} - ${product.name} (${data.weightKg} KG @ PKR ${data.purchaseRatePerKg}/KG)`,
        },
      });

      // 3.7 Handle Immediate Payment if greater than 0
      if (supplierPayment > 0) {
        const paymentNumber = `PAY-${Date.now()}`;
        const payment = await tx.payment.create({
          data: {
            paymentNumber,
            type: 'SUPPLIER_PAYMENT',
            supplierId: supplier ? supplier.id : null,
            purchaseId: purchase.id,
            accountId: paymentAccount?.id || null,
            amount: supplierPayment,
            paymentDate: purchaseDateObj,
            referenceNumber: purchaseNumber,
            notes: `Immediate payment for purchase ${purchaseNumber}`,
          },
        });

        await tx.paymentAllocation.create({
          data: {
            paymentId: payment.id,
            purchaseId: purchase.id,
            amount: supplierPayment,
          },
        });

        if (paymentAccount) {
          const balanceAfter = roundMoney(paymentAccount.currentBalance - supplierPayment);
          await tx.financialAccount.update({where:{id:paymentAccount.id},data:{currentBalance:balanceAfter}});
          await tx.financialTransaction.create({data:{
            accountId:paymentAccount.id,
            type:'OUTFLOW',
            amount:supplierPayment,
            balanceAfter,
            referenceType:'SUPPLIER_PAYMENT',
            referenceId:payment.id,
            date:purchaseDateObj,
            description:`Immediate payment for purchase ${purchaseNumber}`,
          }});
        }

        if (supplier) {
          const balanceAfterPurchase = roundMoney(supplier.currentBalance + landedCost.totalLandedCost);
          await tx.supplierLedgerEntry.create({
            data: {
              supplierId: supplier.id,
              date: purchaseDateObj,
              type: 'PURCHASE',
              referenceNumber: purchaseNumber,
              referenceId: purchase.id,
              description: `Purchase of ${product.name} (${data.weightKg} KG @ ${data.purchaseRatePerKg}/KG)`,
              debit: 0,
              credit: landedCost.totalLandedCost,
              runningBalance: balanceAfterPurchase,
            },
          });

          const finalSupplierBalance = roundMoney(balanceAfterPurchase - supplierPayment);
          await tx.supplierLedgerEntry.create({
            data: {
              supplierId: supplier.id,
              date: purchaseDateObj,
              type: 'PAYMENT',
              referenceNumber: paymentNumber,
              referenceId: payment.id,
              description: `Immediate payment for ${purchaseNumber}`,
              debit: supplierPayment,
              credit: 0,
              runningBalance: finalSupplierBalance,
            },
          });

          await tx.supplier.update({
            where: { id: supplier.id },
            data: { currentBalance: finalSupplierBalance },
          });
        }
      } else if (supplier) {
        // No immediate payment, but supplier exists: update supplier ledger
        const balanceAfterPurchase = roundMoney(supplier.currentBalance + landedCost.totalLandedCost);
        await tx.supplierLedgerEntry.create({
          data: {
            supplierId: supplier.id,
            date: purchaseDateObj,
            type: 'PURCHASE',
            referenceNumber: purchaseNumber,
            referenceId: purchase.id,
            description: `Purchase of ${product.name} (${data.weightKg} KG @ ${data.purchaseRatePerKg}/KG)`,
            debit: 0,
            credit: landedCost.totalLandedCost,
            runningBalance: balanceAfterPurchase,
          },
        });

        await tx.supplier.update({
          where: { id: supplier.id },
          data: { currentBalance: balanceAfterPurchase },
        });
      }

      return {
        purchase,
        lot,
        landedCost,
        product,
      };
    });

    await logAudit(
      data.userId,
      'CREATE_PURCHASE',
      'Purchase',
      result.purchase.id,
      {
        purchaseNumber,
        lotNumber,
        product: result.product.name,
        supplier: data.supplierId || 'Unknown Supplier',
        totalGrams,
        totalLandedCost: landedCost.totalLandedCost,
        immediatePayment: supplierPayment,
        balance: purchaseBalance,
      }
    );

    return result;
  }

  /**
   * Single centralized source of truth for recalculating lot landed cost and purchase totals
   * from active (non-voided) LotExpense records and current lot weights.
   * Does NOT alter supplier payables or historical sale invoices.
   */
  private static async recalculateLotFinancials(
    tx: any,
    lotId: string,
    options?: {
      recordCostAdjustment?: boolean;
      expenseId?: string;
      adjustmentAmount?: number;
      adjustmentDate?: Date;
      reason?: string;
    }
  ) {
    const lot = await tx.purchaseLot.findUniqueOrThrow({
      where: { id: lotId },
      include: { purchase: true },
    });

    const allExpenses = await tx.lotExpense.findMany({
      where: { lotId },
    });
    const activeExpenses = allExpenses.filter((e: any) => !e.isVoided);

    const landedCost = calculateLandedCost(
      lot.purchasedGrams,
      lot.purchaseRatePerKg,
      activeExpenses.map((e: any) => ({
        amount: e.amount,
        isCapitalized: e.isCapitalized,
        isVoided: e.isVoided,
      })),
      lot.wastageGrams || 0
    );

    const oldCostPerKg = lot.landedCostPerKg;
    const oldTotalLandedCost = lot.purchase.totalLandedCost;
    const newCostPerKg = landedCost.actualCostPerKg;
    const newTotalLandedCost = landedCost.totalLandedCost;

    await tx.purchaseLot.update({
      where: { id: lot.id },
      data: { landedCostPerKg: newCostPerKg },
    });

    await tx.purchase.update({
      where: { id: lot.purchaseId },
      data: {
        baseCost: landedCost.basePurchaseCost,
        totalExpenses: landedCost.totalAdditionalExpenses,
        totalLandedCost: newTotalLandedCost,
      },
    });

    if (
      options?.recordCostAdjustment &&
      (Math.abs(newTotalLandedCost - oldTotalLandedCost) >= 0.01 ||
        Math.abs(newCostPerKg - oldCostPerKg) >= 0.01 ||
        (options.adjustmentAmount !== undefined && options.adjustmentAmount !== 0))
    ) {
      const deltaTotal = roundMoney(newTotalLandedCost - oldTotalLandedCost);
      let soldPortionAmount = 0;
      let unsoldPortionAmount = 0;

      if (lot.soldGrams > 0 && landedCost.usableGrams > 0) {
        if (Math.abs(deltaTotal) >= 0.01) {
          const soldFraction = Math.min(1, Math.max(0, lot.soldGrams / landedCost.usableGrams));
          soldPortionAmount = roundMoney(deltaTotal * soldFraction);
          unsoldPortionAmount = roundMoney(deltaTotal - soldPortionAmount);
        } else {
          // Pure wastage/rate shift where totalLandedCost did not change but cost/KG shifted
          soldPortionAmount = roundMoney((newCostPerKg - oldCostPerKg) * (lot.soldGrams / 1000));
          unsoldPortionAmount = roundMoney(-soldPortionAmount);
        }
      } else {
        unsoldPortionAmount = deltaTotal;
      }

      await tx.costAdjustment.create({
        data: {
          lotId: lot.id,
          expenseId: options.expenseId || null,
          previousLandedCostPerKg: oldCostPerKg,
          newLandedCostPerKg: newCostPerKg,
          adjustmentAmount: options.adjustmentAmount ?? deltaTotal,
          soldGramsAtTime: lot.soldGrams,
          usableGramsAtTime: landedCost.usableGrams,
          soldPortionAmount,
          unsoldPortionAmount,
          adjustmentDate: options.adjustmentDate || new Date(),
          reason: options.reason || 'Lot landed cost recalculated',
        },
      });
    }

    return {
      landedCost,
      oldCostPerKg,
      newCostPerKg,
      oldTotalLandedCost,
      newTotalLandedCost,
    };
  }

  static async addPostPurchaseExpense(data: {
    lotId: string;
    category: string;
    customName?: string;
    amount: number;
    isCapitalized?: boolean;
    isPaid?: boolean;
    paymentAccountId?: string | null;
    date?: string | Date;
    notes?: string;
    clientRequestId?: string;
    userId?: string;
  }) {
    if (data.clientRequestId?.trim()) {
      const existingByReq = await prisma.lotExpense.findFirst({
        where: {
          lotId: data.lotId,
          clientRequestId: data.clientRequestId.trim(),
          isVoided: false,
        },
        include: { lot: true, purchase: true },
      });
      if (existingByReq) {
        return {
          expense: existingByReq,
          oldCostPerKg: existingByReq.lot.landedCostPerKg,
          newCostPerKg: existingByReq.lot.landedCostPerKg,
          newTotalLandedCost: existingByReq.purchase.totalLandedCost,
          deduplicated: true,
        };
      }
    }

    const lot = await prisma.purchaseLot.findUnique({
      where: { id: data.lotId },
      include: { purchase: true, expenses: true },
    });

    if (!lot) {
      throw new AppError('Purchase lot not found', 404);
    }

    if (!Number.isFinite(data.amount) || data.amount <= 0) {
      throw new AppError('Expense amount must be greater than zero', 400);
    }

    if (!data.category || !data.category.trim()) {
      throw new AppError('Expense category is required', 400);
    }

    if (data.isPaid && !data.paymentAccountId) {
      throw new AppError('Payment account is required for paid expense', 400);
    }

    const expenseDateObj = data.date ? new Date(data.date) : new Date();
    if (Number.isNaN(expenseDateObj.getTime())) {
      throw new AppError('Invalid expense date provided', 400);
    }

    const isCapitalized = data.isCapitalized !== false;
    const roundedAmount = roundMoney(data.amount);

    const result = await prisma.$transaction(async (tx) => {
      // 1. Create Lot Expense (stock-specific; never increases supplier payable)
      const expense = await tx.lotExpense.create({
        data: {
          purchaseId: lot.purchaseId,
          lotId: lot.id,
          category: data.category.trim(),
          customName: data.customName?.trim() || undefined,
          amount: roundedAmount,
          isCapitalized,
          isPaid: data.isPaid || false,
          paymentAccountId: data.paymentAccountId || null,
          date: expenseDateObj,
          notes: data.notes?.trim() || undefined,
          isVoided: false,
          clientRequestId: data.clientRequestId?.trim() || null,
        },
      });

      // 2. Recalculate landed cost via centralized helper and record auditable CostAdjustment
      let oldCostPerKg = lot.landedCostPerKg;
      let newCostPerKg = lot.landedCostPerKg;
      let newTotalLandedCost = lot.purchase.totalLandedCost;

      if (isCapitalized) {
        const recalc = await this.recalculateLotFinancials(tx, lot.id, {
          recordCostAdjustment: true,
          expenseId: expense.id,
          adjustmentAmount: roundedAmount,
          adjustmentDate: expenseDateObj,
          reason: `Post-purchase landed expense added: ${data.category.trim()} (PKR ${roundedAmount})`,
        });
        oldCostPerKg = recalc.oldCostPerKg;
        newCostPerKg = recalc.newCostPerKg;
        newTotalLandedCost = recalc.newTotalLandedCost;
      }

      // 3. If paid immediately from account, record cash/bank outflow
      if (data.isPaid && data.paymentAccountId) {
        const account = await tx.financialAccount.findUnique({
          where: { id: data.paymentAccountId },
        });
        if (!account) {
          throw new AppError('Selected payment account not found', 404);
        }
        const newBal = roundMoney(account.currentBalance - roundedAmount);
        await tx.financialAccount.update({
          where: { id: account.id },
          data: { currentBalance: newBal },
        });

        await tx.financialTransaction.create({
          data: {
            accountId: account.id,
            type: 'OUTFLOW',
            amount: roundedAmount,
            balanceAfter: newBal,
            referenceType: 'LOT_EXPENSE',
            referenceId: expense.id,
            date: expenseDateObj,
            description: `Landed Expense: ${data.category.trim()} for Lot ${lot.lotNumber}`,
          },
        });
      }

      return {
        expense,
        oldCostPerKg,
        newCostPerKg,
        newTotalLandedCost,
        deduplicated: false,
      };
    });

    await logAudit(
      data.userId,
      'ADD_LOT_EXPENSE',
      'LotExpense',
      result.expense.id,
      {
        lotNumber: lot.lotNumber,
        oldCostPerKg: result.oldCostPerKg,
        newCostPerKg: result.newCostPerKg,
        amount: roundedAmount,
      }
    );

    return result;
  }

  static async getPurchases(
    page: number = 1,
    limit: number = 20,
    search?: string,
    status?: 'ALL' | 'PAID' | 'PARTIAL' | 'UNPAID',
    supplierId?: string,
    unknownSupplier?: boolean
  ) {
    const skip = (page - 1) * limit;
    const where: any = {};

    if (unknownSupplier) {
      where.supplierId = null;
    } else if (supplierId) {
      where.supplierId = supplierId;
    }

    if (status && status !== 'ALL') {
      if (status === 'PAID') {
        where.balanceAmount = 0;
      } else if (status === 'UNPAID') {
        where.paidAmount = 0;
      } else if (status === 'PARTIAL') {
        where.paidAmount = { gt: 0 };
        where.balanceAmount = { gt: 0 };
      }
    }

    if (search) {
      where.OR = [
        { purchaseNumber: { contains: search, mode: 'insensitive' } },
        { invoiceRefNumber: { contains: search, mode: 'insensitive' } },
        { supplier: { name: { contains: search, mode: 'insensitive' } } },
        { lots: { some: { product: { name: { contains: search, mode: 'insensitive' } } } } },
      ];
    }

    const [total, purchases, summaryAgg] = await Promise.all([
      prisma.purchase.count({ where }),
      prisma.purchase.findMany({
        where,
        skip,
        take: limit,
        orderBy: { purchaseDate: 'desc' },
        include: {
          supplier: { select: { id: true, name: true, phone: true } },
          lots: {
            include: {
              product: { select: { id: true, name: true, code: true } },
            },
          },
          expenses: true,
          paymentAllocations: {
            include: { payment: true },
          },
        },
      }),
      prisma.purchase.aggregate({
        where,
        _sum: { totalLandedCost: true, paidAmount: true, balanceAmount: true, baseCost: true },
      }),
    ]);

    // Calculate total purchased KG across matching lots
    const allLots = await prisma.purchaseLot.aggregate({
      where: {
        purchase: where,
      },
      _sum: {
        purchasedGrams: true,
        availableGrams: true,
      },
    });

    const totalWeightKg = (allLots._sum.purchasedGrams || 0) / 1000;

    return {
      purchases,
      summary: {
        totalPurchases: roundMoney(summaryAgg._sum.totalLandedCost || 0),
        totalBaseCost: roundMoney(summaryAgg._sum.baseCost || 0),
        totalPaid: roundMoney(summaryAgg._sum.paidAmount || 0),
        totalBalance: roundMoney(summaryAgg._sum.balanceAmount || 0),
        totalWeightKg,
      },
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  static async getPayablePurchases() {
    const purchases = await prisma.purchase.findMany({
      where: {
        balanceAmount: { gt: 0 },
      },
      orderBy: { purchaseDate: 'desc' },
      include: {
        supplier: { select: { id: true, name: true, phone: true } },
        lots: {
          include: {
            product: { select: { id: true, name: true } },
          },
        },
      },
    });

    return purchases.map((p) => {
      const fabricName = p.lots[0]?.product?.name || 'Fabric';
      const supplierName = p.supplier?.name || 'Unknown Supplier';
      return {
        id: p.id,
        purchaseNumber: p.purchaseNumber,
        purchaseDate: p.purchaseDate,
        fabricName,
        supplierName,
        supplierId: p.supplierId,
        totalLandedCost: p.totalLandedCost,
        baseCost: p.baseCost,
        paidAmount: p.paidAmount,
        balanceAmount: p.balanceAmount,
        displayText: `${p.purchaseNumber} — ${fabricName} — Rs. ${p.balanceAmount.toLocaleString()} Remaining${
          p.supplier ? ` (${p.supplier.name})` : ' (Unknown Supplier)'
        }`,
      };
    });
  }

  static async getPurchaseById(id: string) {
    const purchase = await prisma.purchase.findUnique({
      where: { id },
      include: {
        supplier: true,
        lots: {
          include: {
            product: { include: { category: true } },
            expenses: { include: { paymentAccount: true }, orderBy: { date: 'desc' } },
            weightDeductions: { orderBy: { date: 'desc' } },
            costAdjustments: { orderBy: { createdAt: 'desc' } },
            movements: { orderBy: { date: 'desc' } },
          },
        },
        expenses: {
          include: { paymentAccount: true },
          orderBy: { date: 'desc' },
        },
        weightDeductions: {
          orderBy: { date: 'desc' },
        },
        paymentAllocations: {
          include: { payment: { include: { account: true } } },
        },
        payments: {include:{account:true,allocations:true}},
        purchaseReturns: true,
      },
    });

    if (!purchase) {
      throw new AppError('Purchase record not found', 404);
    }

    return purchase;
  }

  static async updatePurchase(
    id: string,
    data: {
      fabricName?: string;
      supplierId?: string | null;
      purchaseDate?: string | Date;
      invoiceRefNumber?: string | null;
      weightKg?: number;
      weightGrams?: number;
      wastageKg?: number;
      wastageGrams?: number;
      purchaseRatePerKg?: number;
      expenses?: Array<{
        category: string;
        customName?: string;
        amount: number;
        isCapitalized?: boolean;
        notes?: string;
      }>;
      notes?: string | null;
      userId?: string;
    }
  ) {
    const purchase = await prisma.purchase.findUnique({
      where: { id },
      include: {
        supplier: true,
        lots: {
          include: {
            product: true,
            saleItems: true,
            purchaseReturns: true,
            expenses: true,
            weightDeductions: true,
          },
        },
        expenses: true,
      },
    });

    if (!purchase) {
      throw new AppError('Purchase record not found', 404);
    }

    const lot = purchase.lots[0];
    if (!lot) {
      throw new AppError('Associated purchase lot not found', 404);
    }

    if (purchase.lots.length !== 1) throw new AppError('Multi-lot purchases must be corrected by lot; this edit is not supported', 400);
    if (data.expenses !== undefined) throw new AppError('Edit additional expenses individually to preserve their IDs and payment history', 400);
    if (data.supplierId !== undefined && data.supplierId !== purchase.supplierId && (purchase.paidAmount > 0 || lot.purchaseReturns.length > 0)) throw new AppError('Cannot change supplier after payments or returns', 400);
    if ((data.weightKg !== undefined || data.weightGrams !== undefined || data.wastageKg !== undefined || data.wastageGrams !== undefined) && lot.returnedGrams > 0) throw new AppError('Cannot change purchase weight after a purchase return; preserve the return history and correct the lot separately',400);
    if (data.supplierId && !(await prisma.supplier.findUnique({where:{id:data.supplierId}}))) throw new AppError('Supplier not found',404);

    // 1. Calculate new gross weight, wastage weight, and usable weight
    const newTotalGrams =
      data.weightKg !== undefined || data.weightGrams !== undefined
        ? kgAndGramsToGrams(
            data.weightKg !== undefined ? data.weightKg : lot.purchasedGrams / 1000,
            data.weightGrams !== undefined ? data.weightGrams : 0
          )
        : lot.purchasedGrams;

    const wastageExplicitlyChanged =
      (data.wastageKg !== undefined || data.wastageGrams !== undefined) &&
      kgAndGramsToGrams(data.wastageKg || 0, data.wastageGrams || 0) !== (lot.wastageGrams || 0);

    if (wastageExplicitlyChanged && (lot.weightDeductions?.length || 0) > 1) {
      throw new AppError(
        'This lot has multiple itemized weight deductions. Please edit or delete deductions individually in the Weight Deductions section.',
        400
      );
    }

    const newWastageGrams =
      data.wastageKg !== undefined || data.wastageGrams !== undefined
        ? kgAndGramsToGrams(data.wastageKg || 0, data.wastageGrams || 0)
        : (lot.wastageGrams || 0);

    if (newTotalGrams <= 0) {
      throw new AppError('Total purchased weight must be greater than zero', 400);
    }
    if (newWastageGrams < 0) {
      throw new AppError('Packaging and wastage weight cannot be negative', 400);
    }
    if (newWastageGrams >= newTotalGrams) {
      throw new AppError(
        'Actual usable fabric weight must be greater than zero (packaging and wastage cannot equal or exceed gross purchased weight)',
        400
      );
    }

    const newUsableGrams = newTotalGrams - newWastageGrams;
    const minUsableGrams = lot.soldGrams + lot.returnedGrams - lot.adjustedGrams;
    if (newUsableGrams < minUsableGrams) {
      const weightLabel = newWastageGrams > 0 ? 'usable weight' : 'purchase weight';
      throw new AppError(
        `Cannot reduce ${weightLabel} to ${formatWeight(newUsableGrams)} because ${formatWeight(lot.soldGrams)} has already been sold in sales invoices and ${formatWeight(lot.returnedGrams)} returned. Minimum allowed weight is ${formatWeight(minUsableGrams)}.`,
        400
      );
    }

    const purchaseRatePerKg =
      data.purchaseRatePerKg !== undefined ? data.purchaseRatePerKg : lot.purchaseRatePerKg;
    if (purchaseRatePerKg <= 0) {
      throw new AppError('Purchase rate per KG must be greater than zero', 400);
    }

    // 2. Resolve Product if fabricName was updated
    let productId = lot.productId;
    if (data.fabricName && data.fabricName.trim() && data.fabricName.trim() !== lot.product?.name) {
      const product = await this.resolveOrCreateProduct(data.fabricName.trim());
      productId = product.id;
    }

    // 3. Centralized Landed Cost Calculation from active non-voided expenses
    const activeExpenses = (lot.expenses || []).filter((e: any) => !e.isVoided);
    const landedCost = calculateLandedCost(
      newTotalGrams,
      purchaseRatePerKg,
      activeExpenses.map((e: any) => ({
        amount: e.amount,
        isCapitalized: e.isCapitalized,
        isVoided: e.isVoided,
      })),
      newWastageGrams
    );
    const newBaseCost = landedCost.basePurchaseCost;
    const newTotalExpenses = landedCost.totalAdditionalExpenses;
    const newTotalLandedCost = landedCost.totalLandedCost;
    const newLandedCostPerKg = landedCost.actualCostPerKg;

    // Preserve separation of supplier payable vs post-purchase expenses
    const oldPayableTotal = roundMoney(purchase.paidAmount + purchase.balanceAmount);
    const baseCostDelta = roundMoney(newBaseCost - purchase.baseCost);
    const newPayableTotal = roundMoney(oldPayableTotal + baseCostDelta);

    if (purchase.paidAmount > newPayableTotal) {
      throw new AppError(
        `New purchase payable (${formatPKR(newPayableTotal)}) cannot be less than already paid amount (${formatPKR(purchase.paidAmount)}). Please delete or reduce payments first.`,
        400
      );
    }

    const newBalanceAmount = roundMoney(newPayableTotal - purchase.paidAmount);

    const oldSupplierId = purchase.supplierId;
    const newSupplierId =
      data.supplierId !== undefined
        ? data.supplierId === '' || data.supplierId === 'null'
          ? null
          : data.supplierId
        : oldSupplierId;

    const purchaseDate = data.purchaseDate ? new Date(data.purchaseDate) : purchase.purchaseDate;

    // 4. Atomic transaction update
    const result = await prisma.$transaction(async (tx) => {
      // 4.1 Update supplier ledgers and balances if supplier changed or baseCost changed
      if (oldSupplierId !== newSupplierId) {
        // Revert from old supplier
        if (oldSupplierId) {
          const oldSupp = await tx.supplier.findUnique({ where: { id: oldSupplierId } });
          if (oldSupp) {
            const oldEntries = await tx.supplierLedgerEntry.findMany({
              where: { supplierId: oldSupplierId, referenceId: purchase.id, type: 'PURCHASE' },
            });
            const oldCredit = oldEntries.length > 0 ? roundMoney(oldEntries.reduce((s, r) => s + r.credit - r.debit, 0)) : purchase.baseCost;
            await tx.supplier.update({
              where: { id: oldSupplierId },
              data: { currentBalance: roundMoney(oldSupp.currentBalance - oldCredit) },
            });
            await tx.supplierLedgerEntry.deleteMany({
              where: { supplierId: oldSupplierId, referenceId: purchase.id, type: 'PURCHASE' },
            });
          }
        }

        // Add to new supplier
        if (newSupplierId) {
          const newSupp = await tx.supplier.findUnique({ where: { id: newSupplierId } });
          if (newSupp) {
            const newSuppBal = roundMoney(newSupp.currentBalance + newPayableTotal);
            await tx.supplier.update({
              where: { id: newSupplierId },
              data: { currentBalance: newSuppBal },
            });
            await tx.supplierLedgerEntry.create({
              data: {
                supplierId: newSupplierId,
                date: purchaseDate,
                type: 'PURCHASE',
                referenceNumber: purchase.purchaseNumber,
                referenceId: purchase.id,
                description: `Purchase ${purchase.purchaseNumber} (${formatWeight(newTotalGrams)} @ Rs. ${purchaseRatePerKg})`,
                debit: 0,
                credit: newPayableTotal,
                runningBalance: newSuppBal,
              },
            });
          }
        }
      } else if (newSupplierId) {
        // Same supplier, update balance difference if baseCost changed
        if (baseCostDelta !== 0) {
          const supp = await tx.supplier.findUnique({ where: { id: newSupplierId } });
          if (supp) {
            const newSuppBal = roundMoney(supp.currentBalance + baseCostDelta);
            await tx.supplier.update({
              where: { id: newSupplierId },
              data: { currentBalance: newSuppBal },
            });
            await tx.supplierLedgerEntry.updateMany({
              where: { supplierId: newSupplierId, referenceId: purchase.id, type: 'PURCHASE' },
              data: {
                credit: newPayableTotal,
                runningBalance: newSuppBal,
                date: purchaseDate,
                description: `Purchase ${purchase.purchaseNumber} (${formatWeight(newTotalGrams)} @ Rs. ${purchaseRatePerKg})`,
              },
            });
          }
        }
      }

      // 4.3 Update lot & sync initial weight deduction record if applicable
      const newAvailableGrams = newUsableGrams - lot.soldGrams - lot.returnedGrams + lot.adjustedGrams;
      if (wastageExplicitlyChanged) {
        const existingDeds = lot.weightDeductions || [];
        if (existingDeds.length === 0 && newWastageGrams > 0) {
          await tx.lotWeightDeduction.create({
            data: {
              purchaseId: purchase.id,
              lotId: lot.id,
              type: 'Cardboard (Gatta)',
              grams: newWastageGrams,
              date: purchaseDate,
              description: 'Packaging / wastage weight recorded on lot',
            },
          });
        } else if (existingDeds.length === 1) {
          if (newWastageGrams === 0) {
            await tx.lotWeightDeduction.delete({ where: { id: existingDeds[0].id } });
          } else {
            await tx.lotWeightDeduction.update({
              where: { id: existingDeds[0].id },
              data: { grams: newWastageGrams },
            });
          }
        }
      }

      const updatedLot = await tx.purchaseLot.update({
        where: { id: lot.id },
        data: {
          productId,
          purchasedGrams: newTotalGrams,
          wastageGrams: newWastageGrams,
          availableGrams: newAvailableGrams,
          purchaseRatePerKg,
          landedCostPerKg: newLandedCostPerKg,
          status: newAvailableGrams === 0 ? 'DEPLETED' : 'ACTIVE',
        },
      });

      // Record auditable CostAdjustment if landed cost per KG shifted on a partially sold lot
      if (lot.soldGrams > 0 && Math.abs(newLandedCostPerKg - lot.landedCostPerKg) >= 0.01) {
        const soldPortionAmount = roundMoney((newLandedCostPerKg - lot.landedCostPerKg) * (lot.soldGrams / 1000));
        const totalDelta = roundMoney(newTotalLandedCost - purchase.totalLandedCost);
        const unsoldPortionAmount = totalDelta !== 0 ? roundMoney(totalDelta - soldPortionAmount) : roundMoney(-soldPortionAmount);
        await tx.costAdjustment.create({
          data: {
            lotId: lot.id,
            previousLandedCostPerKg: lot.landedCostPerKg,
            newLandedCostPerKg: newLandedCostPerKg,
            adjustmentAmount: totalDelta !== 0 ? totalDelta : roundMoney((newLandedCostPerKg - lot.landedCostPerKg) * (newUsableGrams / 1000)),
            soldGramsAtTime: lot.soldGrams,
            usableGramsAtTime: newUsableGrams,
            soldPortionAmount,
            unsoldPortionAmount,
            adjustmentDate: new Date(),
            reason: `Purchase / stock lot updated (weight, wastage, or rate modified)`,
          },
        });
      }

      // 4.4 Update initial movement
      await tx.inventoryMovement.updateMany({
        where: { lotId: lot.id, referenceType: 'PURCHASE' },
        data: {
          gramsChange: newUsableGrams,
          resultingAvailableGrams: newUsableGrams,
          date: purchaseDate,
        },
      });

      // 4.5 Update purchase record
      const updatedPurchase = await tx.purchase.update({
        where: { id: purchase.id },
        data: {
          supplierId: newSupplierId,
          purchaseDate,
          invoiceRefNumber:
            data.invoiceRefNumber !== undefined ? data.invoiceRefNumber : purchase.invoiceRefNumber,
          baseCost: newBaseCost,
          totalExpenses: newTotalExpenses,
          totalLandedCost: newTotalLandedCost,
          balanceAmount: newBalanceAmount,
          notes: data.notes !== undefined ? data.notes : purchase.notes,
        },
        include: {
          supplier: true,
          lots: { include: { product: true } },
          expenses: true,
        },
      });

      return { updatedPurchase, updatedLot };
    });

    await logAudit(data.userId, 'UPDATE_PURCHASE', 'Purchase', purchase.id, {
      purchaseNumber: purchase.purchaseNumber,
      oldTotalLandedCost: purchase.totalLandedCost,
      newTotalLandedCost,
      newTotalGrams,
      newWastageGrams,
    });

    return result.updatedPurchase;
  }

  static async deletePurchase(id: string, userId?: string) {
    const result = await prisma.$transaction(async (tx) => {
      const purchase = await tx.purchase.findUnique({
        where: { id },
        include: {
          supplier: true,
          lots: {include:{saleItems:true,purchaseReturns:true,movements:true,expenses:true,costAdjustments:true,adjustments:true}},
          expenses: true,
          paymentAllocations: {include:{payment:{include:{allocations:true,account:true,supplier:true}}}},
          payments: {include:{allocations:true,account:true,supplier:true}},
          purchaseReturns: true,
        },
      });
      if (!purchase) throw new AppError('Purchase record not found',404);

      for (const lot of purchase.lots) {
        if (lot.soldGrams > 0 || lot.saleItems.length > 0) throw new AppError(`This purchase cannot be deleted because ${formatWeight(lot.soldGrams)} has already been sold in ${lot.saleItems.length} sales invoice(s).`,400);
        if (lot.returnedGrams > 0 || lot.purchaseReturns.length > 0) throw new AppError(`This purchase cannot be deleted because it has ${lot.purchaseReturns.length} linked purchase return(s).`,400);
      }
      if (purchase.purchaseReturns.length > 0) throw new AppError('This purchase cannot be deleted because it has linked purchase returns.',400);
      if (purchase.lots.some(l=>l.adjustments.length>0 || l.adjustedGrams!==0) || purchase.expenses.some(e=>!e.isVoided && (e.isPaid || !e.isCapitalized))) throw new AppError('Cannot delete purchase with adjustments, paid expenses, or non-capitalized expense history',400);

      const linkedPayments = new Map<string, any>();
      for (const payment of purchase.payments) linkedPayments.set(payment.id,payment);
      for (const allocation of purchase.paymentAllocations) if (allocation.payment) linkedPayments.set(allocation.payment.id,allocation.payment);

      let linkedPaidAmount = 0;
      const paymentsToVoid: Array<{payment:any;amount:number}> = [];
      const paymentsToDetach: any[] = [];
      for (const payment of linkedPayments.values()) {
        const targetAllocations = payment.allocations.filter((allocation:any)=>allocation.purchaseId===purchase.id);
        const targetAllocatedAmount = roundMoney(targetAllocations.reduce((sum:number,allocation:any)=>sum+allocation.amount,0));
        if (payment.purchaseId===purchase.id && payment.allocations.some((allocation:any)=>allocation.purchaseId!==purchase.id)) {
          throw new AppError(`Payment ${payment.paymentNumber} links this purchase and another purchase directly. Review its allocation before deleting.`,400);
        }
        const linkedAmount = targetAllocatedAmount || (payment.purchaseId===purchase.id && payment.allocations.length===0 ? payment.amount : 0);
        if (linkedAmount<=0) continue;
        if (!['SUPPLIER_PAYMENT','PURCHASE_PAYMENT'].includes(payment.type)) throw new AppError(`Payment ${payment.paymentNumber} has an unsupported type and requires review before deleting this purchase.`,400);
        if (payment.supplierId !== (purchase.supplierId || null)) throw new AppError(`Payment ${payment.paymentNumber} supplier does not match this purchase. Review the payment before deleting.`,400);
        linkedPaidAmount=roundMoney(linkedPaidAmount+linkedAmount);
        const otherAllocations=payment.allocations.filter((allocation:any)=>allocation.purchaseId!==purchase.id);
        const fullyAllocatedHere=otherAllocations.length===0 && Math.abs(linkedAmount-payment.amount)<0.01;
        if (fullyAllocatedHere) paymentsToVoid.push({payment,amount:payment.amount});
        else paymentsToDetach.push(payment);
      }
      if (Math.abs(linkedPaidAmount-purchase.paidAmount)>=0.01) {
        throw new AppError(`Recorded paid amount (${formatPKR(purchase.paidAmount)}) does not match linked payment records (${formatPKR(linkedPaidAmount)}). Reconcile payment history before deleting this purchase.`,400);
      }

      // Confirm that linked accounting rows can be reversed before changing any records.
      const usedLegacySupplierRows = new Set<string>();
      for (const {payment,amount} of paymentsToVoid) {
        if (payment.accountId) {
          const outflows=await tx.financialTransaction.findMany({where:{accountId:payment.accountId,referenceId:payment.id,type:'OUTFLOW'}});
          const outflowAmount=roundMoney(outflows.reduce((sum:number,row:any)=>sum+row.amount,0));
          if (Math.abs(outflowAmount-amount)>=0.01) throw new AppError(`Payment ${payment.paymentNumber} account transactions do not match its amount. Review the account ledger before deleting.`,400);
        }
        if (payment.supplierId) {
          const directRows=await tx.supplierLedgerEntry.findMany({where:{supplierId:payment.supplierId,referenceId:payment.id,type:'PAYMENT'}});
          let ledgerEntry=directRows.length===1 ? directRows[0] : null;
          if (!ledgerEntry && directRows.length===0 && payment.purchaseId===purchase.id) {
            const legacyRows=await tx.supplierLedgerEntry.findMany({where:{supplierId:payment.supplierId,referenceId:purchase.id,referenceNumber:purchase.purchaseNumber,type:'PAYMENT'}});
            const matching=legacyRows.filter((row:any)=>!usedLegacySupplierRows.has(row.id) && Math.abs(roundMoney(row.debit-row.credit)-amount)<0.01 && new Date(row.date).toDateString()===new Date(payment.paymentDate).toDateString());
            if (matching.length===1) { ledgerEntry=matching[0]; usedLegacySupplierRows.add(ledgerEntry.id); }
          }
          if (!ledgerEntry || Math.abs(roundMoney(ledgerEntry.debit-ledgerEntry.credit)-amount)>=0.01) throw new AppError(`Payment ${payment.paymentNumber} supplier ledger does not match its amount. Review supplier history before deleting.`,400);
        }
      }

      let purchaseLedgerEntry:any = null;
      let purchaseLedgerAmount = 0;
      if (purchase.supplierId) {
        const purchaseRows=await tx.supplierLedgerEntry.findMany({where:{supplierId:purchase.supplierId,referenceId:purchase.id,type:'PURCHASE'}});
        purchaseLedgerAmount=roundMoney(purchaseRows.reduce((sum:number,row:any)=>sum+row.credit-row.debit,0));
        const payableTotal = roundMoney(purchase.paidAmount + purchase.balanceAmount);
        const matchesPayable = Math.abs(purchaseLedgerAmount - payableTotal) < 0.01;
        const matchesBase = Math.abs(purchaseLedgerAmount - purchase.baseCost) < 0.01;
        const matchesLanded = Math.abs(purchaseLedgerAmount - purchase.totalLandedCost) < 0.01;
        if (!matchesPayable && !matchesBase && !matchesLanded) throw new AppError('Purchase supplier ledger does not match its purchase payable. Review supplier history before deleting.',400);
        purchaseLedgerEntry=purchaseRows[0];
      }

      for (const {payment,amount} of paymentsToVoid) {
        if (payment.accountId) {
          const account=await tx.financialAccount.findUnique({where:{id:payment.accountId}});
          if (!account) throw new AppError(`Payment ${payment.paymentNumber} account was not found. Review before deleting.`,400);
          const balanceAfter=roundMoney(account.currentBalance+amount);
          await tx.financialAccount.update({where:{id:account.id},data:{currentBalance:balanceAfter}});
          await tx.financialTransaction.create({data:{accountId:account.id,type:'INFLOW',amount,balanceAfter,referenceType:'PURCHASE_DELETE_PAYMENT_REVERSAL',referenceId:payment.id,date:new Date(),description:`Reversal of ${payment.paymentNumber} while deleting ${purchase.purchaseNumber}`}});
        }
        const supplierId=payment.supplierId as string | null;
        if (supplierId) {
          const supplier=await tx.supplier.findUniqueOrThrow({where:{id:supplierId}});
          const runningBalance=roundMoney(supplier.currentBalance+amount);
          await tx.supplier.update({where:{id:supplierId},data:{currentBalance:runningBalance}});
          await tx.supplierLedgerEntry.create({data:{supplierId,date:new Date(),type:'ADJUSTMENT',referenceNumber:payment.paymentNumber,referenceId:payment.id,description:`Reversal of purchase payment while deleting ${purchase.purchaseNumber}`,debit:0,credit:amount,runningBalance}});
        }
        await tx.payment.update({where:{id:payment.id},data:{type:'VOIDED_SUPPLIER_PAYMENT',purchaseId:null,notes:`${payment.notes || ''}\n[Voided with deleted purchase ${purchase.purchaseNumber}]`}});
      }

      for (const payment of paymentsToDetach) await tx.payment.update({where:{id:payment.id},data:{purchaseId:null,notes:`${payment.notes || ''}\n[Purchase allocation detached by deletion of ${purchase.purchaseNumber}]`}});
      await tx.paymentAllocation.updateMany({where:{purchaseId:purchase.id},data:{purchaseId:null}});

      if (purchase.supplierId && purchaseLedgerEntry) {
        const supplier=await tx.supplier.findUniqueOrThrow({where:{id:purchase.supplierId}});
        const runningBalance=roundMoney(supplier.currentBalance-purchaseLedgerAmount);
        await tx.supplier.update({where:{id:supplier.id},data:{currentBalance:runningBalance}});
        await tx.supplierLedgerEntry.create({data:{supplierId:supplier.id,date:new Date(),type:'ADJUSTMENT',referenceNumber:purchase.purchaseNumber,referenceId:purchase.id,description:`Reversal of purchase ${purchase.purchaseNumber}`,debit:purchaseLedgerAmount,credit:0,runningBalance}});
      }

      for (const lot of purchase.lots) {
        await tx.inventoryMovement.deleteMany({where:{lotId:lot.id}});
        await tx.inventoryAdjustment.deleteMany({where:{lotId:lot.id}});
        await tx.costAdjustment.deleteMany({where:{lotId:lot.id}});
        await tx.lotWeightDeduction.deleteMany({where:{lotId:lot.id}});
        await tx.lotExpense.deleteMany({where:{lotId:lot.id}});
        await tx.purchaseLot.delete({where:{id:lot.id}});
      }
      await tx.lotWeightDeduction.deleteMany({where:{purchaseId:purchase.id}});
      await tx.lotExpense.deleteMany({where:{purchaseId:purchase.id}});
      await tx.purchase.delete({where:{id:purchase.id}});

      return {purchaseNumber:purchase.purchaseNumber,totalLandedCost:purchase.totalLandedCost,voidedPayments:paymentsToVoid.map(({payment,amount})=>({id:payment.id,paymentNumber:payment.paymentNumber,amount})),detachedPayments:paymentsToDetach.map(payment=>({id:payment.id,paymentNumber:payment.paymentNumber}))};
    });

    await logAudit(userId,'DELETE_PURCHASE','Purchase',id,result);
    for (const payment of result.voidedPayments) await logAudit(userId,'VOID_PAYMENT_WITH_PURCHASE_DELETION','Payment',payment.id,{purchaseNumber:result.purchaseNumber,paymentNumber:payment.paymentNumber,amount:payment.amount});
    return {success:true,message:`Purchase ${result.purchaseNumber} deleted. ${result.voidedPayments.length} purchase-only payment(s) were voided; ${result.detachedPayments.length} shared payment(s) were retained.`};
  }

  static async updateLotExpense(
    expenseId: string,
    data: {
      category?: string;
      customName?: string | null;
      amount?: number;
      date?: string | Date;
      notes?: string | null;
      userId?: string;
    }
  ) {
    const expense = await prisma.lotExpense.findUnique({
      where: { id: expenseId },
      include: {
        purchase: true,
        lot: true,
        paymentAccount: true,
      },
    });

    if (!expense) throw new AppError('Lot expense not found', 404);
    if (expense.isVoided) throw new AppError('Voided expense cannot be edited', 400);

    const oldAmount = expense.amount;
    const newAmount = data.amount !== undefined ? roundMoney(data.amount) : oldAmount;
    if (!Number.isFinite(newAmount) || newAmount <= 0) {
      throw new AppError('Expense amount must be greater than zero', 400);
    }

    const newDate = data.date ? new Date(data.date) : expense.date;
    if (Number.isNaN(newDate.getTime())) {
      throw new AppError('Invalid expense date provided', 400);
    }

    const deltaAmount = roundMoney(newAmount - oldAmount);
    const updatedCategory = data.category?.trim() || expense.category;

    const result = await prisma.$transaction(async (tx) => {
      const updatedExpense = await tx.lotExpense.update({
        where: { id: expenseId },
        data: {
          category: updatedCategory,
          customName: data.customName !== undefined ? (data.customName?.trim() || null) : expense.customName,
          amount: newAmount,
          date: newDate,
          notes: data.notes !== undefined ? (data.notes?.trim() || null) : expense.notes,
        },
      });

      if (deltaAmount !== 0 && expense.isCapitalized) {
        await this.recalculateLotFinancials(tx, expense.lotId, {
          recordCostAdjustment: true,
          expenseId: expense.id,
          adjustmentAmount: deltaAmount,
          adjustmentDate: newDate,
          reason: `Lot expense updated: ${updatedCategory} (PKR ${oldAmount} -> PKR ${newAmount})`,
        });
      }

      if (deltaAmount !== 0 && expense.isPaid && expense.paymentAccountId) {
        const account = await tx.financialAccount.findUnique({ where: { id: expense.paymentAccountId } });
        if (account) {
          const newAccBal = roundMoney(account.currentBalance - deltaAmount);
          await tx.financialAccount.update({
            where: { id: account.id },
            data: { currentBalance: newAccBal },
          });
          await tx.financialTransaction.updateMany({
            where: { referenceId: expense.id, referenceType: 'LOT_EXPENSE' },
            data: { amount: newAmount, balanceAfter: newAccBal, date: newDate },
          });
        }
      }

      return updatedExpense;
    });

    await logAudit(data.userId, 'UPDATE_LOT_EXPENSE', 'LotExpense', expense.id, {
      oldAmount,
      newAmount,
      deltaAmount,
    });

    return result;
  }

  static async deleteLotExpense(expenseId: string, userId?: string, reason?: string) {
    const expense = await prisma.lotExpense.findUnique({
      where: { id: expenseId },
      include: {
        purchase: true,
        lot: true,
        paymentAccount: true,
      },
    });

    if (!expense) throw new AppError('Lot expense not found', 404);
    if (expense.isVoided) throw new AppError('Lot expense is already voided', 400);

    const amount = expense.amount;

    await prisma.$transaction(async (tx) => {
      await tx.lotExpense.update({
        where: { id: expenseId },
        data: {
          isVoided: true,
          voidedAt: new Date(),
          voidReason: reason?.trim() || 'Voided by administrator',
        },
      });

      if (expense.isCapitalized) {
        await this.recalculateLotFinancials(tx, expense.lotId, {
          recordCostAdjustment: true,
          expenseId: expense.id,
          adjustmentAmount: -amount,
          adjustmentDate: new Date(),
          reason: `Lot expense voided: ${expense.category} (-PKR ${amount})`,
        });
      }

      if (expense.isPaid && expense.paymentAccountId) {
        const account = await tx.financialAccount.findUnique({ where: { id: expense.paymentAccountId } });
        if (account) {
          const newAccBal = roundMoney(account.currentBalance + amount);
          await tx.financialAccount.update({
            where: { id: account.id },
            data: { currentBalance: newAccBal },
          });
          await tx.financialTransaction.create({
            data: {
              accountId: account.id,
              type: 'INFLOW',
              amount,
              balanceAfter: newAccBal,
              referenceType: 'LOT_EXPENSE_REVERSAL',
              referenceId: expense.id,
              date: new Date(),
              description: `Reversal of voided lot expense: ${expense.category} for Lot ${expense.lot.lotNumber}`,
            },
          });
        }
      }
    });

    await logAudit(userId, 'VOID_LOT_EXPENSE', 'LotExpense', expense.id, {
      amount,
      category: expense.category,
      reason: reason?.trim() || 'Voided by administrator',
    });

    return { success: true, message: 'Expense voided and landed cost recalculated successfully' };
  }

  static async addWeightDeduction(data: {
    lotId: string;
    type: string;
    weightKg: number;
    weightGrams?: number;
    date?: string | Date;
    description?: string;
    clientRequestId?: string;
    userId?: string;
  }) {
    if (data.clientRequestId?.trim()) {
      const existing = await prisma.lotWeightDeduction.findFirst({
        where: { lotId: data.lotId, clientRequestId: data.clientRequestId.trim() },
        include: { lot: true, purchase: true },
      });
      if (existing) {
        return {
          deduction: existing,
          oldCostPerKg: existing.lot.landedCostPerKg,
          newCostPerKg: existing.lot.landedCostPerKg,
          newTotalLandedCost: existing.purchase.totalLandedCost,
          deduplicated: true,
        };
      }
    }

    const lot = await prisma.purchaseLot.findUnique({
      where: { id: data.lotId },
      include: { purchase: true },
    });
    if (!lot) throw new AppError('Stock lot not found', 404);

    const grams = kgAndGramsToGrams(data.weightKg, data.weightGrams || 0);
    if (grams <= 0) {
      throw new AppError('Deducted weight must be greater than zero', 400);
    }

    const dateObj = data.date ? new Date(data.date) : new Date();
    if (Number.isNaN(dateObj.getTime())) {
      throw new AppError('Invalid deduction date provided', 400);
    }

    const newWastageGrams = (lot.wastageGrams || 0) + grams;
    const newUsableGrams = lot.purchasedGrams - newWastageGrams;
    if (newUsableGrams <= 0) {
      throw new AppError(
        'Net sellable weight must remain greater than zero (total deductions cannot equal or exceed gross purchased weight)',
        400
      );
    }

    const newAvailableGrams = lot.availableGrams - grams;
    if (newAvailableGrams < 0) {
      throw new AppError(
        `Deduction (${formatWeight(grams)}) exceeds remaining available sellable stock (${formatWeight(lot.availableGrams)})`,
        400
      );
    }

    const result = await prisma.$transaction(async (tx) => {
      const deduction = await tx.lotWeightDeduction.create({
        data: {
          purchaseId: lot.purchaseId,
          lotId: lot.id,
          type: data.type.trim(),
          grams,
          date: dateObj,
          description: data.description?.trim() || undefined,
          clientRequestId: data.clientRequestId?.trim() || null,
        },
      });

      await tx.purchaseLot.update({
        where: { id: lot.id },
        data: {
          wastageGrams: newWastageGrams,
          availableGrams: newAvailableGrams,
          status: newAvailableGrams === 0 ? 'DEPLETED' : 'ACTIVE',
        },
      });

      await tx.inventoryMovement.create({
        data: {
          lotId: lot.id,
          type: 'ADJUSTMENT',
          gramsChange: -grams,
          resultingAvailableGrams: newAvailableGrams,
          referenceType: 'WEIGHT_DEDUCTION',
          referenceId: deduction.id,
          date: dateObj,
          notes: `Weight deduction (${data.type.trim()}): -${formatWeight(grams)}${data.description?.trim() ? ` — ${data.description.trim()}` : ''}`,
        },
      });

      const recalc = await this.recalculateLotFinancials(tx, lot.id, {
        recordCostAdjustment: true,
        adjustmentAmount: 0,
        adjustmentDate: dateObj,
        reason: `Weight deduction added: ${data.type.trim()} (-${formatWeight(grams)})`,
      });

      return {
        deduction,
        oldCostPerKg: recalc.oldCostPerKg,
        newCostPerKg: recalc.newCostPerKg,
        newTotalLandedCost: recalc.newTotalLandedCost,
        landedCost: recalc.landedCost,
        deduplicated: false,
      };
    });

    await logAudit(data.userId, 'ADD_WEIGHT_DEDUCTION', 'LotWeightDeduction', result.deduction.id, {
      lotNumber: lot.lotNumber,
      type: data.type.trim(),
      grams,
      oldCostPerKg: result.oldCostPerKg,
      newCostPerKg: result.newCostPerKg,
    });

    return result;
  }

  static async updateWeightDeduction(
    deductionId: string,
    data: {
      type?: string;
      weightKg?: number;
      weightGrams?: number;
      date?: string | Date;
      description?: string | null;
      userId?: string;
    }
  ) {
    const existing = await prisma.lotWeightDeduction.findUnique({
      where: { id: deductionId },
      include: { lot: true, purchase: true },
    });
    if (!existing) throw new AppError('Weight deduction record not found', 404);

    const oldGrams = existing.grams;
    const newGrams =
      data.weightKg !== undefined || data.weightGrams !== undefined
        ? kgAndGramsToGrams(
            data.weightKg !== undefined ? data.weightKg : Math.floor(oldGrams / 1000),
            data.weightGrams !== undefined ? data.weightGrams : 0
          )
        : oldGrams;

    if (newGrams <= 0) {
      throw new AppError('Deducted weight must be greater than zero', 400);
    }

    const newDate = data.date ? new Date(data.date) : existing.date;
    if (Number.isNaN(newDate.getTime())) {
      throw new AppError('Invalid deduction date provided', 400);
    }

    const deltaGrams = newGrams - oldGrams;
    const newWastageGrams = (existing.lot.wastageGrams || 0) + deltaGrams;
    const newUsableGrams = existing.lot.purchasedGrams - newWastageGrams;
    if (newUsableGrams <= 0) {
      throw new AppError(
        'Net sellable weight must remain greater than zero (total deductions cannot equal or exceed gross purchased weight)',
        400
      );
    }

    const newAvailableGrams = existing.lot.availableGrams - deltaGrams;
    if (newAvailableGrams < 0) {
      throw new AppError(
        `Updated deduction exceeds remaining available sellable stock (${formatWeight(existing.lot.availableGrams)})`,
        400
      );
    }

    const updatedType = data.type?.trim() || existing.type;

    const result = await prisma.$transaction(async (tx) => {
      const updated = await tx.lotWeightDeduction.update({
        where: { id: deductionId },
        data: {
          type: updatedType,
          grams: newGrams,
          date: newDate,
          description:
            data.description !== undefined ? (data.description?.trim() || null) : existing.description,
        },
      });

      if (deltaGrams !== 0) {
        await tx.purchaseLot.update({
          where: { id: existing.lotId },
          data: {
            wastageGrams: newWastageGrams,
            availableGrams: newAvailableGrams,
            status: newAvailableGrams === 0 ? 'DEPLETED' : 'ACTIVE',
          },
        });

        await tx.inventoryMovement.create({
          data: {
            lotId: existing.lotId,
            type: 'ADJUSTMENT',
            gramsChange: -deltaGrams,
            resultingAvailableGrams: newAvailableGrams,
            referenceType: 'WEIGHT_DEDUCTION_CORRECTION',
            referenceId: existing.id,
            date: newDate,
            notes: `Weight deduction updated (${updatedType}): ${formatWeight(oldGrams)} -> ${formatWeight(newGrams)}`,
          },
        });
      }

      const recalc = await this.recalculateLotFinancials(tx, existing.lotId, {
        recordCostAdjustment: deltaGrams !== 0,
        adjustmentAmount: 0,
        adjustmentDate: newDate,
        reason: `Weight deduction updated: ${updatedType} (${formatWeight(oldGrams)} -> ${formatWeight(newGrams)})`,
      });

      return {
        deduction: updated,
        oldCostPerKg: recalc.oldCostPerKg,
        newCostPerKg: recalc.newCostPerKg,
        newTotalLandedCost: recalc.newTotalLandedCost,
        landedCost: recalc.landedCost,
      };
    });

    await logAudit(data.userId, 'UPDATE_WEIGHT_DEDUCTION', 'LotWeightDeduction', existing.id, {
      lotNumber: existing.lot.lotNumber,
      oldGrams,
      newGrams,
      deltaGrams,
      oldCostPerKg: result.oldCostPerKg,
      newCostPerKg: result.newCostPerKg,
    });

    return result;
  }

  static async deleteWeightDeduction(deductionId: string, userId?: string) {
    const existing = await prisma.lotWeightDeduction.findUnique({
      where: { id: deductionId },
      include: { lot: true, purchase: true },
    });
    if (!existing) throw new AppError('Weight deduction record not found', 404);

    const grams = existing.grams;
    const newWastageGrams = Math.max(0, (existing.lot.wastageGrams || 0) - grams);
    const newAvailableGrams = existing.lot.availableGrams + grams;

    const result = await prisma.$transaction(async (tx) => {
      await tx.lotWeightDeduction.delete({ where: { id: deductionId } });

      await tx.purchaseLot.update({
        where: { id: existing.lotId },
        data: {
          wastageGrams: newWastageGrams,
          availableGrams: newAvailableGrams,
          status: newAvailableGrams === 0 ? 'DEPLETED' : 'ACTIVE',
        },
      });

      await tx.inventoryMovement.create({
        data: {
          lotId: existing.lotId,
          type: 'ADJUSTMENT',
          gramsChange: grams,
          resultingAvailableGrams: newAvailableGrams,
          referenceType: 'WEIGHT_DEDUCTION_REVERSAL',
          referenceId: existing.id,
          date: new Date(),
          notes: `Weight deduction deleted (${existing.type}): +${formatWeight(grams)} restored to sellable stock`,
        },
      });

      const recalc = await this.recalculateLotFinancials(tx, existing.lotId, {
        recordCostAdjustment: true,
        adjustmentAmount: 0,
        adjustmentDate: new Date(),
        reason: `Weight deduction deleted: ${existing.type} (+${formatWeight(grams)} restored)`,
      });

      return recalc;
    });

    await logAudit(userId, 'DELETE_WEIGHT_DEDUCTION', 'LotWeightDeduction', existing.id, {
      lotNumber: existing.lot.lotNumber,
      type: existing.type,
      grams,
      oldCostPerKg: result.oldCostPerKg,
      newCostPerKg: result.newCostPerKg,
    });

    return {
      success: true,
      message: 'Weight deduction deleted and net sellable weight & landed cost recalculated',
      newCostPerKg: result.newCostPerKg,
      newTotalLandedCost: result.newTotalLandedCost,
    };
  }

  /**
   * Safely converts an incorrectly recorded monetary packaging/wastage LotExpense
   * into an itemized LotWeightDeduction inside a single ACID transaction,
   * preserving audit trail via soft-void + CostAdjustment.
   */
  static async convertExpenseToWeightDeduction(
    expenseId: string,
    data: {
      type: string;
      weightKg: number;
      weightGrams?: number;
      date?: string | Date;
      description?: string;
      userId?: string;
    }
  ) {
    const expense = await prisma.lotExpense.findUnique({
      where: { id: expenseId },
      include: { purchase: true, lot: true },
    });
    if (!expense) throw new AppError('Lot expense not found', 404);
    if (expense.isVoided) throw new AppError('Voided expense cannot be converted', 400);

    const grams = kgAndGramsToGrams(data.weightKg, data.weightGrams || 0);
    if (grams <= 0) {
      throw new AppError('Deducted weight must be greater than zero', 400);
    }

    const dateObj = data.date ? new Date(data.date) : expense.date;
    if (Number.isNaN(dateObj.getTime())) {
      throw new AppError('Invalid deduction date provided', 400);
    }

    const newWastageGrams = (expense.lot.wastageGrams || 0) + grams;
    const newUsableGrams = expense.lot.purchasedGrams - newWastageGrams;
    if (newUsableGrams <= 0) {
      throw new AppError(
        'Net sellable weight must remain greater than zero (total deductions cannot equal or exceed gross purchased weight)',
        400
      );
    }

    const newAvailableGrams = expense.lot.availableGrams - grams;
    if (newAvailableGrams < 0) {
      throw new AppError(
        `Deduction (${formatWeight(grams)}) exceeds remaining available sellable stock (${formatWeight(expense.lot.availableGrams)})`,
        400
      );
    }

    const voidNote = `Converted monetary packaging expense (${expense.category}: PKR ${expense.amount}) to ${formatWeight(grams)} ${data.type.trim()} weight deduction`;

    const result = await prisma.$transaction(async (tx) => {
      await tx.lotExpense.update({
        where: { id: expenseId },
        data: {
          isVoided: true,
          voidedAt: new Date(),
          voidReason: voidNote,
        },
      });

      if (expense.isPaid && expense.paymentAccountId) {
        const account = await tx.financialAccount.findUnique({ where: { id: expense.paymentAccountId } });
        if (account) {
          const newAccBal = roundMoney(account.currentBalance + expense.amount);
          await tx.financialAccount.update({
            where: { id: account.id },
            data: { currentBalance: newAccBal },
          });
          await tx.financialTransaction.create({
            data: {
              accountId: account.id,
              type: 'INFLOW',
              amount: expense.amount,
              balanceAfter: newAccBal,
              referenceType: 'LOT_EXPENSE_CONVERSION_REVERSAL',
              referenceId: expense.id,
              date: new Date(),
              description: `Reversal of converted packaging expense for Lot ${expense.lot.lotNumber}`,
            },
          });
        }
      }

      const deduction = await tx.lotWeightDeduction.create({
        data: {
          purchaseId: expense.purchaseId,
          lotId: expense.lotId,
          type: data.type.trim(),
          grams,
          date: dateObj,
          description:
            data.description?.trim() ||
            expense.customName ||
            expense.notes ||
            `Converted from monetary expense (${expense.category})`,
        },
      });

      await tx.purchaseLot.update({
        where: { id: expense.lotId },
        data: {
          wastageGrams: newWastageGrams,
          availableGrams: newAvailableGrams,
          status: newAvailableGrams === 0 ? 'DEPLETED' : 'ACTIVE',
        },
      });

      await tx.inventoryMovement.create({
        data: {
          lotId: expense.lotId,
          type: 'ADJUSTMENT',
          gramsChange: -grams,
          resultingAvailableGrams: newAvailableGrams,
          referenceType: 'WEIGHT_DEDUCTION',
          referenceId: deduction.id,
          date: dateObj,
          notes: voidNote,
        },
      });

      const recalc = await this.recalculateLotFinancials(tx, expense.lotId, {
        recordCostAdjustment: true,
        expenseId: expense.id,
        adjustmentAmount: expense.isCapitalized ? -expense.amount : 0,
        adjustmentDate: dateObj,
        reason: voidNote,
      });

      return {
        voidedExpenseId: expense.id,
        deduction,
        oldCostPerKg: recalc.oldCostPerKg,
        newCostPerKg: recalc.newCostPerKg,
        newTotalLandedCost: recalc.newTotalLandedCost,
        landedCost: recalc.landedCost,
      };
    });

    await logAudit(data.userId, 'CONVERT_EXPENSE_TO_WEIGHT_DEDUCTION', 'LotWeightDeduction', result.deduction.id, {
      expenseId: expense.id,
      expenseAmount: expense.amount,
      grams,
      type: data.type.trim(),
      oldCostPerKg: result.oldCostPerKg,
      newCostPerKg: result.newCostPerKg,
    });

    return result;
  }
}
