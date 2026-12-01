import {
  KhataAccountType,
  KhataBalanceSide,
  KhataRunningStatus,
} from '../types';
import { roundMoney } from './currency';

export interface KhataLedgerRowInput {
  id: string;
  date: Date | string;
  sequenceOrder?: number | null;
  createdAt?: Date | string | null;
  debit: number;
  credit: number;
}

export interface KhataLedgerRowCalculated<T extends KhataLedgerRowInput = KhataLedgerRowInput> {
  row: T;
  runningBalance: number;
  balanceSide: KhataRunningStatus;
  absoluteBalance: number;
}

/**
 * Normal side determines how positive vs negative signed numbers map to PAYABLE/RECEIVABLE:
 * - SUPPLIER: Credit increases payable (+), Debit decreases payable (-)
 * - CUSTOMER: Debit increases receivable (+), Credit decreases receivable (-)
 * - PERSONAL / OTHER: Follows explicit openingBalanceType (PAYABLE uses Credit-normal, RECEIVABLE uses Debit-normal)
 */
export function usesCreditNormalBalance(
  accountType: KhataAccountType | string,
  openingBalanceType: KhataBalanceSide | string = 'PAYABLE'
): boolean {
  if (accountType === 'SUPPLIER') return true;
  if (accountType === 'CUSTOMER') return false;
  return openingBalanceType !== 'RECEIVABLE';
}

export function getInitialSignedBalance(
  accountType: KhataAccountType | string,
  openingBalance: number,
  openingBalanceType: KhataBalanceSide | string
): number {
  const safeAmount = roundMoney(Math.max(0, openingBalance || 0));
  if (safeAmount === 0) return 0;

  const creditNormal = usesCreditNormalBalance(accountType, openingBalanceType);
  if (creditNormal) {
    return openingBalanceType === 'RECEIVABLE' ? -safeAmount : safeAmount;
  }
  return openingBalanceType === 'PAYABLE' ? -safeAmount : safeAmount;
}

export function resolveBalanceSide(
  signedBalance: number,
  accountType: KhataAccountType | string,
  openingBalanceType: KhataBalanceSide | string = 'PAYABLE'
): KhataRunningStatus {
  const rounded = roundMoney(signedBalance);
  if (rounded === 0) return 'SETTLED';
  const creditNormal = usesCreditNormalBalance(accountType, openingBalanceType);
  if (creditNormal) {
    return rounded > 0 ? 'PAYABLE' : 'RECEIVABLE';
  }
  return rounded > 0 ? 'RECEIVABLE' : 'PAYABLE';
}

export function compareKhataRowsChronologically(
  a: KhataLedgerRowInput,
  b: KhataLedgerRowInput
): number {
  const aDate = new Date(a.date).getTime();
  const bDate = new Date(b.date).getTime();
  if (aDate !== bDate) return aDate - bDate;

  const aSeq = a.sequenceOrder ?? 0;
  const bSeq = b.sequenceOrder ?? 0;
  if (aSeq !== bSeq) return aSeq - bSeq;

  const aCreated = a.createdAt ? new Date(a.createdAt).getTime() : 0;
  const bCreated = b.createdAt ? new Date(b.createdAt).getTime() : 0;
  if (aCreated !== bCreated) return aCreated - bCreated;

  return a.id.localeCompare(b.id);
}

/**
 * Pure deterministic ledger calculation engine.
 * Preserves exact PKR amounts (never auto-zeros small balances like PKR 150).
 */
export function recalculateKhataLedger<T extends KhataLedgerRowInput>(params: {
  accountType: KhataAccountType | string;
  openingBalance: number;
  openingBalanceType: KhataBalanceSide | string;
  rows: T[];
}): {
  initialSignedBalance: number;
  initialBalanceSide: KhataRunningStatus;
  calculatedRows: Array<KhataLedgerRowCalculated<T>>;
  totalDebit: number;
  totalCredit: number;
  closingBalance: number;
  closingBalanceSide: KhataRunningStatus;
} {
  const { accountType, openingBalance, openingBalanceType, rows } = params;
  const creditNormal = usesCreditNormalBalance(accountType, openingBalanceType);
  const initialSignedBalance = getInitialSignedBalance(
    accountType,
    openingBalance,
    openingBalanceType
  );
  const initialBalanceSide = resolveBalanceSide(
    initialSignedBalance,
    accountType,
    openingBalanceType
  );

  const sorted = [...rows].sort(compareKhataRowsChronologically);
  let running = initialSignedBalance;
  let totalDebit = 0;
  let totalCredit = 0;

  const calculatedRows: Array<KhataLedgerRowCalculated<T>> = sorted.map((row) => {
    const debit = roundMoney(Math.max(0, row.debit || 0));
    const credit = roundMoney(Math.max(0, row.credit || 0));
    totalDebit = roundMoney(totalDebit + debit);
    totalCredit = roundMoney(totalCredit + credit);

    running = creditNormal
      ? roundMoney(running + credit - debit)
      : roundMoney(running + debit - credit);

    return {
      row,
      runningBalance: running,
      balanceSide: resolveBalanceSide(running, accountType, openingBalanceType),
      absoluteBalance: roundMoney(Math.abs(running)),
    };
  });

  return {
    initialSignedBalance,
    initialBalanceSide,
    calculatedRows,
    totalDebit,
    totalCredit,
    closingBalance: running,
    closingBalanceSide: resolveBalanceSide(running, accountType, openingBalanceType),
  };
}

export function formatKhataStatusLabel(
  signedBalance: number,
  side: KhataRunningStatus,
  accountType: KhataAccountType | string
): string {
  const val = roundMoney(signedBalance);
  if (val === 0 || side === 'SETTLED') return 'Settled (NIL)';
  if (accountType === 'SUPPLIER') {
    return side === 'PAYABLE' ? 'Payable' : 'Advance / Receivable';
  }
  if (accountType === 'CUSTOMER') {
    return side === 'RECEIVABLE' ? 'Receivable' : 'Advance Held / Payable';
  }
  return side === 'PAYABLE' ? 'Payable' : 'Receivable';
}
