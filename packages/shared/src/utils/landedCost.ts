import { roundMoney } from './currency';
import { gramsToKg } from './weight';

export interface LotExpenseInput {
  amount: number;
  isCapitalized?: boolean; // default true for lot expenses
  isVoided?: boolean; // voided expenses are excluded from active landed cost
  category?: string;
  customName?: string;
}

export interface LandedCostResult {
  purchasedGrams: number;
  purchasedKg: number;
  wastageGrams: number;
  wastageKg: number;
  usableGrams: number;
  usableKg: number;
  purchaseRatePerKg: number;
  basePurchaseCost: number;
  totalAdditionalExpenses: number;
  totalLandedCost: number;
  actualCostPerKg: number;
  additionalCostPerKg: number;
}

/**
 * Calculates landed cost for a fabric purchase lot using integer-gram weights
 * and integer-paisa expense summation to prevent floating-point drift.
 *
 * Total Purchase Cost = Original Purchased Weight (KG) * Original Purchase Rate per KG
 * Actual Usable Weight = Original Purchased Weight - Non-Sellable Packaging/Wastage Weight
 * Total Stock Expenses = Sum of All Active Capitalizable Expenses Associated With the Lot
 * Total Landed Cost = Total Purchase Cost + Total Stock Expenses
 * Actual Landed Cost per KG = Total Landed Cost / Actual Usable Weight (KG)
 * Additional Cost per KG = Actual Landed Cost per KG - Original Purchase Rate per KG
 *
 * Expense payment status (paid or unpaid) does NOT affect inventory landed cost.
 */
export function calculateLandedCost(
  purchasedGrams: number,
  purchaseRatePerKg: number,
  expenses: LotExpenseInput[] = [],
  wastageGrams: number = 0
): LandedCostResult {
  const safePurchasedGrams = Math.max(0, Math.round(Number.isFinite(purchasedGrams) ? purchasedGrams : 0));
  const safeWastageGrams = Math.max(0, Math.round(Number.isFinite(wastageGrams) ? wastageGrams : 0));
  const usableGrams = Math.max(0, safePurchasedGrams - safeWastageGrams);

  const purchasedKg = gramsToKg(safePurchasedGrams);
  const wastageKg = gramsToKg(safeWastageGrams);
  const usableKg = gramsToKg(usableGrams);
  const safeRate = Math.max(0, Number.isFinite(purchaseRatePerKg) ? purchaseRatePerKg : 0);

  const basePurchaseCost = roundMoney((safePurchasedGrams * safeRate) / 1000);

  const totalExpensePaisa = expenses.reduce((sumPaisa, exp) => {
    const isCap = exp.isCapitalized !== false;
    const isActive = exp.isVoided !== true;
    const amt = Number(exp.amount);
    if (isCap && isActive && Number.isFinite(amt) && amt > 0) {
      return sumPaisa + Math.round(amt * 100);
    }
    return sumPaisa;
  }, 0);

  const totalAdditionalExpenses = roundMoney(totalExpensePaisa / 100);
  const totalLandedCost = roundMoney(basePurchaseCost + totalAdditionalExpenses);

  const actualCostPerKg =
    usableGrams > 0 ? roundMoney((totalLandedCost * 1000) / usableGrams) : 0;

  const additionalCostPerKg =
    usableGrams > 0 ? roundMoney(actualCostPerKg - safeRate) : 0;

  return {
    purchasedGrams: safePurchasedGrams,
    purchasedKg,
    wastageGrams: safeWastageGrams,
    wastageKg,
    usableGrams,
    usableKg,
    purchaseRatePerKg: safeRate,
    basePurchaseCost,
    totalAdditionalExpenses,
    totalLandedCost,
    actualCostPerKg,
    additionalCostPerKg,
  };
}

/**
 * Recalculates lot landed cost when a post-purchase expense is recorded or modified.
 * Always divides by total usable lot weight (purchasedGrams - wastageGrams), never remaining stock.
 */
export function recalculateLotCostWithAdjustment(
  purchasedGrams: number,
  currentTotalLandedCost: number,
  additionalAdjustmentAmount: number,
  wastageGrams: number = 0
): { newTotalLandedCost: number; newCostPerKg: number; usableGrams: number } {
  const safePurchasedGrams = Math.max(0, Math.round(Number.isFinite(purchasedGrams) ? purchasedGrams : 0));
  const safeWastageGrams = Math.max(0, Math.round(Number.isFinite(wastageGrams) ? wastageGrams : 0));
  const usableGrams = Math.max(0, safePurchasedGrams - safeWastageGrams);
  const newTotalLandedCost = roundMoney(currentTotalLandedCost + additionalAdjustmentAmount);
  const newCostPerKg = usableGrams > 0 ? roundMoney((newTotalLandedCost * 1000) / usableGrams) : 0;
  return { newTotalLandedCost, newCostPerKg, usableGrams };
}
