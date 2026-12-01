export enum UserRole {
  ADMIN = 'ADMIN',
}

export enum AccountType {
  CASH = 'CASH',
  BANK = 'BANK',
  WALLET = 'WALLET',
}

export enum LotStatus {
  ACTIVE = 'ACTIVE',
  DEPLETED = 'DEPLETED',
  CLOSED = 'CLOSED',
}

export enum InventoryMovementType {
  PURCHASE = 'PURCHASE',
  SALE = 'SALE',
  SALES_RETURN = 'SALES_RETURN',
  PURCHASE_RETURN = 'PURCHASE_RETURN',
  ADJUSTMENT = 'ADJUSTMENT',
}

export enum PaymentType {
  CUSTOMER_PAYMENT = 'CUSTOMER_PAYMENT',
  SUPPLIER_PAYMENT = 'SUPPLIER_PAYMENT',
}

export enum FinancialTransactionType {
  INFLOW = 'INFLOW',
  OUTFLOW = 'OUTFLOW',
  TRANSFER = 'TRANSFER',
}

export enum SaleStatus {
  COMPLETED = 'COMPLETED',
  PARTIAL = 'PARTIAL',
  UNPAID = 'UNPAID',
  CANCELLED = 'CANCELLED',
}

export enum ExpenseType {
  CAPITALIZED = 'CAPITALIZED',
  OPERATING = 'OPERATING',
}

export const DEFAULT_LOT_EXPENSE_CATEGORIES = [
  'Transportation',
  'Loading charges',
  'Unloading charges',
  'Labour charges',
  'Folding charges',
  'Packing charges',
  'Handling charges',
  'Other stock-related expense',
] as const;

export const WEIGHT_DEDUCTION_TYPES = [
  'Cardboard (Gatta)',
  'Plastic Shopper',
  'Damaged Fabric',
  'Other',
] as const;

export const DEFAULT_OPERATING_EXPENSE_CATEGORIES = [
  'Rent',
  'Electricity / Utilities',
  'Staff Salaries & Wages',
  'Chai & Office Hospitality',
  'Packaging Materials',
  'Vehicle Fuel & Maintenance',
  'Repair & Maintenance',
  'General Miscellaneous',
] as const;

export const KHATA_ACCOUNT_TYPES = [
  'SUPPLIER',
  'CUSTOMER',
  'PERSONAL',
  'OTHER',
] as const;

export type KhataAccountType = (typeof KHATA_ACCOUNT_TYPES)[number];

export const KHATA_BALANCE_SIDES = ['PAYABLE', 'RECEIVABLE'] as const;
export type KhataBalanceSide = (typeof KHATA_BALANCE_SIDES)[number];
export type KhataRunningStatus = 'PAYABLE' | 'RECEIVABLE' | 'SETTLED';

export const KHATA_PAYMENT_METHODS = [
  'CASH',
  'ONLINE_TRANSFER',
  'CHEQUE',
  'OTHER',
] as const;
export type KhataPaymentMethod = (typeof KHATA_PAYMENT_METHODS)[number];

export const KHATA_TRANSACTION_TYPES = [
  'HISTORICAL_PURCHASE',
  'HISTORICAL_SALE',
  'CASH_PAYMENT',
  'CASH_RECEIVED',
  'ONLINE_PAYMENT',
  'ONLINE_RECEIPT',
  'CHEQUE_PAYMENT',
  'CHEQUE_RECEIVED',
  'PURCHASE_RETURN',
  'SALES_RETURN',
  'DISCOUNT',
  'BALANCE_ADJUSTMENT',
  'OTHER',
] as const;
export type KhataTransactionType = (typeof KHATA_TRANSACTION_TYPES)[number];

export const KHATA_TRANSACTION_TYPE_LABELS: Record<KhataTransactionType, string> = {
  HISTORICAL_PURCHASE: 'Historical Purchase',
  HISTORICAL_SALE: 'Historical Sale',
  CASH_PAYMENT: 'Cash Payment',
  CASH_RECEIVED: 'Cash Received',
  ONLINE_PAYMENT: 'Online Payment',
  ONLINE_RECEIPT: 'Online Receipt',
  CHEQUE_PAYMENT: 'Cheque Payment',
  CHEQUE_RECEIVED: 'Cheque Received',
  PURCHASE_RETURN: 'Purchase Return',
  SALES_RETURN: 'Sales Return',
  DISCOUNT: 'Discount',
  BALANCE_ADJUSTMENT: 'Balance Adjustment',
  OTHER: 'Other',
};

export const KHATA_PAYMENT_METHOD_LABELS: Record<KhataPaymentMethod, string> = {
  CASH: 'Cash',
  ONLINE_TRANSFER: 'Online Transfer',
  CHEQUE: 'Cheque',
  OTHER: 'Other',
};

export interface DashboardSummary {
  todaySales: number;
  todaySalesKg: number;
  todayPaymentsReceived: number;
  totalReceivables: number;
  totalSupplierPayables: number;
  totalAvailableStockGrams: number;
  totalAvailableStockKg: number;
  totalInventoryValuation: number;
  monthGrossProfit: number;
  monthNetProfit: number;
  monthOperatingExpenses: number;
  totalCashAndBankBalance: number;
  recentSales: any[];
  recentPurchases: any[];
  overdueCustomers: any[];
  lowStockLots: any[];
}
