import { z } from 'zod';
import { AccountType } from '../types';

export const LoginSchema = z.object({
  email: z.string().email('Please enter a valid email address'),
  password: z.string().min(6, 'Password must be at least 6 characters long'),
});

export const ChangePasswordSchema = z.object({
  currentPassword: z.string().trim().min(1, 'Current password is required'),
  newPassword: z.string().min(6, 'New password must be at least 6 characters'),
  confirmPassword: z.string().min(6, 'Please confirm your new password'),
}).refine((data) => data.newPassword === data.confirmPassword, {
  message: 'Passwords do not match',
  path: ['confirmPassword'],
});

export const ProductCategorySchema = z.object({
  name: z.string().trim().min(1, 'Category name is required').trim(),
  description: z.string().optional(),
});

export const ProductSchema = z.object({
  name: z.string().trim().min(1, 'Product name is required').trim(),
  code: z.string().optional(),
  categoryId: z.string().trim().min(1, 'Category is required'),
  defaultUnit: z.string().default('KG'),
  description: z.string().optional(),
  isActive: z.boolean().default(true),
});

export const SupplierSchema = z.object({
  name: z.string().trim().min(1, 'Supplier name is required').trim(),
  companyName: z.string().optional(),
  phone: z.string().min(5, 'Valid phone number is required').trim(),
  alternatePhone: z.string().optional(),
  address: z.string().optional(),
  openingBalance: z.number().default(0), // Positive means we owe supplier
  notes: z.string().optional(),
  isActive: z.boolean().default(true),
});

export const CustomerSchema = z.object({
  name: z.string().trim().min(1, 'Customer name is required').trim(),
  shopName: z.string().optional(),
  phone: z.string().min(5, 'Valid phone number is required').trim(),
  alternatePhone: z.string().optional(),
  address: z.string().optional(),
  creditLimit: z.number().nonnegative().optional(),
  openingBalance: z.number().default(0), // Positive means customer owes us
  notes: z.string().optional(),
  isActive: z.boolean().default(true),
});

export const FinancialAccountSchema = z.object({
  name: z.string().trim().min(1, 'Account name is required').trim(),
  type: z.nativeEnum(AccountType),
  accountNumber: z.string().optional(),
  bankName: z.string().optional(),
  openingBalance: z.number().default(0),
  notes: z.string().optional(),
  isActive: z.boolean().default(true),
});

export const LotExpenseRowSchema = z.object({
  category: z.string().trim().min(1, 'Expense category is required'),
  customName: z.string().trim().optional(),
  amount: z.number().finite('Expense amount must be a valid number').positive('Expense amount must be greater than zero'),
  isCapitalized: z.boolean().default(true),
  isPaid: z.boolean().default(false),
  paymentAccountId: z.string().optional().nullable(),
  date: z.union([z.string().trim().min(1, 'Expense date is required'), z.date()]).refine(
    (val) => !Number.isNaN(new Date(val).getTime()),
    'Please provide a valid expense date'
  ).optional(),
  notes: z.string().trim().optional(),
});

export const PurchaseCreateSchema = z.object({
  fabricName: z.string().trim().min(1, 'Fabric name is required').trim(),
  supplierId: z.string().optional().nullable(),
  productId: z.string().optional().nullable(),
  purchaseDate: z.string().or(z.date()),
  purchaseNumber: z.string().optional(),
  invoiceRefNumber: z.string().optional(),
  // Supports decimal kg (e.g. 2.5) and optional extra grams (e.g. 200)
  weightKg: z.number().finite('Weight must be a valid number').positive('Weight in KG must be greater than 0'),
  weightGrams: z.number().int().min(0).default(0),
  wastageKg: z.number().finite('Wastage weight must be a valid number').min(0, 'Packaging/wastage weight cannot be negative').default(0),
  wastageGrams: z.number().int().min(0, 'Extra wastage grams cannot be negative').max(999, 'Extra wastage grams must be 0-999').default(0),
  purchaseRatePerKg: z.number().finite('Purchase rate must be a valid number').positive('Purchase rate per KG must be greater than 0'),
  expenses: z.array(LotExpenseRowSchema).default([]),
  supplierPaymentAmount: z.number().min(0).default(0),
  paymentAccountId: z.string().optional().nullable(),
  notes: z.string().optional(),
});

export const PurchaseUpdateSchema = z.object({
  fabricName: z.string().trim().min(1, 'Fabric name is required').trim().optional(),
  supplierId: z.string().optional().nullable(),
  purchaseDate: z.string().or(z.date()).optional(),
  invoiceRefNumber: z.string().optional().nullable(),
  weightKg: z.number().finite('Weight must be a valid number').positive('Weight in KG must be greater than 0').optional(),
  weightGrams: z.number().int().min(0).max(999).default(0).optional(),
  wastageKg: z.number().finite('Wastage weight must be a valid number').min(0, 'Packaging/wastage weight cannot be negative').optional(),
  wastageGrams: z.number().int().min(0, 'Extra wastage grams cannot be negative').max(999, 'Extra wastage grams must be 0-999').optional(),
  purchaseRatePerKg: z.number().finite('Purchase rate must be a valid number').positive('Purchase rate per KG must be greater than 0').optional(),
  expenses: z.array(LotExpenseRowSchema).optional(),
  immediatePayment: z.number().min(0).optional(),
  notes: z.string().optional().nullable(),
});

export const PostPurchaseExpenseSchema = z.object({
  category: z.string().trim().min(1, 'Expense category is required'),
  customName: z.string().trim().optional(),
  amount: z.number().finite('Expense amount must be a valid number').positive('Expense amount must be greater than 0'),
  isCapitalized: z.boolean().default(true),
  isPaid: z.boolean().default(false),
  paymentAccountId: z.string().optional().nullable(),
  date: z.union([z.string().trim().min(1, 'Expense date is required'), z.date()]).refine(
    (val) => !Number.isNaN(new Date(val).getTime()),
    'Please provide a valid expense date'
  ),
  notes: z.string().trim().optional(),
  clientRequestId: z.string().trim().max(120).optional(),
});

export const LotExpenseUpdateSchema = z.object({
  category: z.string().trim().min(1, 'Expense category is required').optional(),
  customName: z.string().trim().optional().nullable(),
  amount: z.number().finite('Expense amount must be a valid number').positive('Expense amount must be greater than 0').optional(),
  date: z.union([z.string().trim().min(1, 'Expense date is required'), z.date()]).refine(
    (val) => !Number.isNaN(new Date(val).getTime()),
    'Please provide a valid expense date'
  ).optional(),
  notes: z.string().trim().optional().nullable(),
});

export const WeightDeductionCreateSchema = z.object({
  type: z.string().trim().min(1, 'Deduction type is required'),
  weightKg: z.number().finite('Weight in KG must be a valid number').min(0, 'Weight in KG cannot be negative'),
  weightGrams: z.number().int('Extra grams must be a whole number').min(0, 'Extra grams cannot be negative').max(999, 'Extra grams must be 0-999').default(0),
  date: z.union([z.string().trim().min(1, 'Deduction date is required'), z.date()]).refine(
    (val) => !Number.isNaN(new Date(val).getTime()),
    'Please provide a valid deduction date'
  ),
  description: z.string().trim().optional(),
  clientRequestId: z.string().trim().max(120).optional(),
}).refine((data) => Math.round(data.weightKg * 1000) + data.weightGrams > 0, {
  message: 'Deducted weight must be greater than zero',
  path: ['weightKg'],
});

export const WeightDeductionUpdateSchema = z.object({
  type: z.string().trim().min(1, 'Deduction type is required').optional(),
  weightKg: z.number().finite('Weight in KG must be a valid number').min(0, 'Weight in KG cannot be negative').optional(),
  weightGrams: z.number().int('Extra grams must be a whole number').min(0, 'Extra grams cannot be negative').max(999, 'Extra grams must be 0-999').optional(),
  date: z.union([z.string().trim().min(1, 'Deduction date is required'), z.date()]).refine(
    (val) => !Number.isNaN(new Date(val).getTime()),
    'Please provide a valid deduction date'
  ).optional(),
  description: z.string().trim().optional().nullable(),
});

export const ConvertExpenseToDeductionSchema = z.object({
  type: z.string().trim().min(1, 'Deduction type is required'),
  weightKg: z.number().finite('Weight in KG must be a valid number').min(0, 'Weight in KG cannot be negative'),
  weightGrams: z.number().int('Extra grams must be a whole number').min(0, 'Extra grams cannot be negative').max(999, 'Extra grams must be 0-999').default(0),
  date: z.union([z.string().trim().min(1, 'Deduction date is required'), z.date()]).refine(
    (val) => !Number.isNaN(new Date(val).getTime()),
    'Please provide a valid deduction date'
  ),
  description: z.string().trim().optional(),
}).refine((data) => Math.round(data.weightKg * 1000) + data.weightGrams > 0, {
  message: 'Deducted weight must be greater than zero',
  path: ['weightKg'],
});

export const SaleItemSchema = z.object({
  lotId: z.string().trim().min(1, 'Purchase lot is required'),
  productId: z.string().trim().min(1, 'Product is required'),
  weightKg: z.number().min(0, 'Weight must be non-negative'),
  weightGrams: z.number().int().min(0).max(999).default(0),
  totalGrams: z.number().int().positive('Total sold grams must be greater than 0'),
  sellingRatePerKg: z.number().positive('Selling rate per KG must be greater than 0'),
});

export const SaleCreateSchema = z.object({
  invoiceNumber: z.string().optional(),
  customerId: z.string().trim().min(1, 'Customer is required'),
  invoiceDate: z.string().or(z.date()),
  items: z.array(SaleItemSchema).min(1, 'At least one lot item is required'),
  discount: z.number().min(0).default(0),
  immediatePayment: z.number().min(0).default(0),
  paymentAccountId: z.string().optional().nullable(),
  notes: z.string().optional(),
});

export const SaleUpdateSchema = z.object({
  customerId: z.string().trim().min(1, 'Customer is required').optional(),
  invoiceDate: z.string().or(z.date()).optional(),
  items: z.array(SaleItemSchema).min(1, 'At least one lot item is required').optional(),
  discount: z.number().min(0).optional(),
  notes: z.string().optional().nullable(),
});

export const PaymentCreateSchema = z.object({
  type: z.enum(['CUSTOMER_PAYMENT', 'SUPPLIER_PAYMENT', 'PURCHASE_PAYMENT']).default('SUPPLIER_PAYMENT'),
  customerId: z.string().optional().nullable(),
  supplierId: z.string().optional().nullable(),
  purchaseId: z.string().optional().nullable(),
  accountId: z.string().optional().nullable(),
  amount: z.number().positive('Payment amount must be greater than 0'),
  paymentDate: z.string().or(z.date()),
  referenceNumber: z.string().optional(),
  notes: z.string().optional(),
  saleId: z.string().optional().nullable(),
});

export const PaymentUpdateSchema = z.object({
  amount: z.number().positive('Payment amount must be greater than 0').optional(),
  paymentDate: z.string().or(z.date()).optional(),
  referenceNumber: z.string().optional().nullable(),
  notes: z.string().optional().nullable(),
  accountId: z.string().optional().nullable(),
});

export const PurchasePaymentCreateSchema = z.object({
  purchaseId: z.string().trim().min(1, 'Purchase selection is required'),
  amount: z.number().positive('Payment amount must be greater than 0'),
  paymentDate: z.string().or(z.date()),
  referenceNumber: z.string().optional(),
  notes: z.string().optional(),
  accountId: z.string().optional().nullable(),
});

export const GeneralExpenseCreateSchema = z.object({
  categoryId: z.string().trim().min(1, 'Category is required'),
  title: z.string().trim().min(1, 'Expense title is required').trim(),
  amount: z.number().positive('Amount must be greater than 0'),
  date: z.string().or(z.date()),
  accountId: z.string().optional().nullable(),
  isPaid: z.boolean().default(true),
  notes: z.string().optional(),
});

export const GeneralExpenseUpdateSchema = z.object({
  categoryId: z.string().trim().min(1, 'Category is required').optional(),
  title: z.string().trim().min(1, 'Expense title is required').trim().optional(),
  amount: z.number().positive('Amount must be greater than 0').optional(),
  date: z.string().or(z.date()).optional(),
  accountId: z.string().optional().nullable(),
  isPaid: z.boolean().optional(),
  notes: z.string().optional().nullable(),
});

export const AccountTransferSchema = z.object({
  fromAccountId: z.string().trim().min(1, 'Source account is required'),
  toAccountId: z.string().trim().min(1, 'Destination account is required'),
  amount: z.number().positive('Transfer amount must be greater than 0'),
  date: z.string().or(z.date()),
  notes: z.string().optional(),
}).refine(data => data.fromAccountId !== data.toAccountId, {
  message: 'Source and destination accounts must be different',
  path: ['toAccountId'],
});

export const SalesReturnCreateSchema = z.object({
  saleId: z.string().trim().min(1, 'Original sale invoice is required'),
  customerId: z.string().trim().min(1, 'Customer is required'),
  returnDate: z.string().or(z.date()),
  items: z.array(z.object({
    saleItemId: z.string().trim().min(1, 'Sale item reference is required'),
    lotId: z.string().trim().min(1, 'Lot is required'),
    returnedGrams: z.number().int().positive('Returned grams must be greater than 0'),
    ratePerKg: z.number().positive('Rate must match sale rate'),
    isRestocked: z.boolean().default(true), // true = returned to stock, false = damaged/loss
  })).min(1, 'At least one item must be returned'),
  refundAmount: z.number().min(0).default(0), // If cash refunded immediately
  refundAccountId: z.string().optional().nullable(),
  notes: z.string().optional(),
});

export const PurchaseReturnCreateSchema = z.object({
  purchaseId: z.string().trim().min(1, 'Original purchase is required'),
  lotId: z.string().trim().min(1, 'Lot is required'),
  supplierId: z.string().trim().min(1, 'Supplier is required'),
  returnDate: z.string().or(z.date()),
  returnedGrams: z.number().int().positive('Returned grams must be greater than 0'),
  ratePerKg: z.number().positive('Rate must match purchase rate'),
  refundReceived: z.number().min(0).default(0), // If cash refund received immediately
  refundAccountId: z.string().optional().nullable(),
  notes: z.string().optional(),
});

export const StockAdjustmentSchema = z.object({
  lotId: z.string().trim().min(1, 'Lot is required'),
  gramsChange: z.number().int().refine(val => val !== 0, 'Grams change cannot be 0'), // positive = found stock, negative = damaged/lost
  reason: z.string().min(3, 'Detailed reason for adjustment is required').trim(),
  date: z.string().or(z.date()),
  notes: z.string().optional(),
});

export const InvoiceTemplateSchema = z.object({
  businessName: z.string().trim().min(1, 'Business name is required'),
  businessAddress: z.string().optional(),
  phone: z.string().optional(),
  email: z.string().optional(),
  logoUrl: z.string().optional(),
  footerText: z.string().optional(),
  termsAndConditions: z.string().optional(),
  primaryColor: z.string().default('#0f172a'),
  showPreviousBalance: z.boolean().default(true),
  showTotalOutstanding: z.boolean().default(true),
});

export const BusinessSettingsSchema = z.object({
  businessName: z.string().trim().min(1, 'Business name is required'),
  tagline: z.string().optional().nullable(),
  phone: z.string().optional().nullable(),
  whatsappNumber: z.string().optional().nullable(),
  email: z.string().trim().email('Invalid email address').optional().nullable().or(z.literal('')),
  address: z.string().optional().nullable(),
  ntnOrTaxNumber: z.string().optional().nullable(),
  logoDataUrl: z.string().max(4_500_000, 'Logo image is too large (max ~3MB)').optional().nullable(),
  authorizedPersonName: z.string().optional().nullable(),
  authorizedSignatureDataUrl: z.string().max(4_500_000, 'Signature image is too large (max ~3MB)').optional().nullable(),
  companyStampDataUrl: z.string().max(4_500_000, 'Stamp image is too large (max ~3MB)').optional().nullable(),
  documentFooterText: z.string().optional().nullable(),
  showSignature: z.boolean().optional(),
  showStamp: z.boolean().optional(),
  currencySymbol: z.string().default('PKR'),
  weightUnit: z.string().default('KG'),
});

// ================= INDEPENDENT KHATA REGISTER SCHEMAS =================

const KHATA_ACCOUNT_TYPE_ENUM = z.enum(['SUPPLIER', 'CUSTOMER', 'PERSONAL', 'OTHER']);
const KHATA_BALANCE_SIDE_ENUM = z.enum(['PAYABLE', 'RECEIVABLE']);
const KHATA_PAYMENT_METHOD_ENUM = z.enum(['CASH', 'ONLINE_TRANSFER', 'CHEQUE', 'OTHER']);
const KHATA_TX_TYPE_ENUM = z.enum([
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
]);

export const KhataAccountCreateSchema = z.object({
  name: z.string().trim().min(2, 'Account / Khata name is required'),
  accountType: KHATA_ACCOUNT_TYPE_ENUM.default('SUPPLIER'),
  partyName: z.string().trim().min(2, 'Party name is required'),
  phone: z.string().trim().optional().nullable(),
  address: z.string().trim().optional().nullable(),
  registerRef: z.string().trim().optional().nullable(),
  openingBalance: z.number().finite().min(0, 'Opening balance cannot be negative').default(0),
  openingBalanceType: KHATA_BALANCE_SIDE_ENUM.default('PAYABLE'),
  openingDate: z.union([z.string().trim().min(1, 'Opening balance date is required'), z.date()]).refine(
    (val) => !Number.isNaN(new Date(val).getTime()),
    'Please provide a valid opening date'
  ).optional(),
  linkedSupplierId: z.string().trim().optional().nullable(),
  linkedCustomerId: z.string().trim().optional().nullable(),
  notes: z.string().trim().optional().nullable(),
});

export const KhataAccountUpdateSchema = z.object({
  name: z.string().trim().min(2, 'Account / Khata name is required').optional(),
  accountType: KHATA_ACCOUNT_TYPE_ENUM.optional(),
  partyName: z.string().trim().min(2, 'Party name is required').optional(),
  phone: z.string().trim().optional().nullable(),
  address: z.string().trim().optional().nullable(),
  registerRef: z.string().trim().optional().nullable(),
  openingBalance: z.number().finite().min(0, 'Opening balance cannot be negative').optional(),
  openingBalanceType: KHATA_BALANCE_SIDE_ENUM.optional(),
  openingDate: z.union([z.string().trim().min(1), z.date()]).refine(
    (val) => !Number.isNaN(new Date(val).getTime()),
    'Please provide a valid opening date'
  ).optional(),
  linkedSupplierId: z.string().trim().optional().nullable(),
  linkedCustomerId: z.string().trim().optional().nullable(),
  notes: z.string().trim().optional().nullable(),
  isArchived: z.boolean().optional(),
});

const baseKhataTransactionSchema = z.object({
  date: z.union([z.string().trim().min(1, 'Transaction date is required'), z.date()]).refine(
    (val) => !Number.isNaN(new Date(val).getTime()),
    'Please provide a valid transaction date'
  ),
  type: KHATA_TX_TYPE_ENUM,
  particulars: z.string().trim().min(1, 'Particulars / description is required'),
  folioNumber: z.string().trim().max(80).optional().nullable(),
  debit: z.number().finite('Debit amount must be valid').min(0, 'Debit cannot be negative').default(0),
  credit: z.number().finite('Credit amount must be valid').min(0, 'Credit cannot be negative').default(0),
  paymentMethod: KHATA_PAYMENT_METHOD_ENUM.optional().nullable(),
  fabricName: z.string().trim().max(120).optional().nullable(),
  weightKg: z.number().finite().min(0, 'Weight in KG cannot be negative').optional().nullable(),
  weightGrams: z.number().int().min(0).max(999).optional().nullable(),
  ratePerKg: z.number().finite().min(0).optional().nullable(),
  notes: z.string().trim().optional().nullable(),
  attachmentData: z.string().max(4_500_000, 'Attachment image too large (max ~3MB)').optional().nullable(),
  attachmentName: z.string().trim().max(180).optional().nullable(),
  clientRequestId: z.string().trim().max(120).optional().nullable(),
});

export const KhataTransactionCreateSchema = baseKhataTransactionSchema
  .refine((data) => (data.debit || 0) > 0 || (data.credit || 0) > 0, {
    message: 'Either Debit or Credit amount must be greater than zero',
    path: ['debit'],
  })
  .refine((data) => !((data.debit || 0) > 0 && (data.credit || 0) > 0), {
    message: 'Enter either a Debit amount OR a Credit amount per transaction line',
    path: ['credit'],
  });

export const KhataTransactionUpdateSchema = baseKhataTransactionSchema.partial().refine(
  (data) => {
    if (data.debit !== undefined && data.credit !== undefined) {
      if ((data.debit || 0) === 0 && (data.credit || 0) === 0) return false;
      if ((data.debit || 0) > 0 && (data.credit || 0) > 0) return false;
    }
    return true;
  },
  {
    message: 'Transaction must have either a positive Debit or a positive Credit amount (not both)',
    path: ['debit'],
  }
);

export const KhataBulkTransactionsSchema = z.object({
  transactions: z
    .array(KhataTransactionCreateSchema)
    .min(1, 'At least one transaction row is required')
    .max(200, 'Maximum 200 rows per bulk batch'),
  batchRequestId: z.string().trim().max(120).optional(),
});

export const KhataTransferBalanceSchema = z.object({
  targetType: z.enum(['SUPPLIER', 'CUSTOMER']),
  targetId: z.string().trim().min(1, 'Target supplier or customer is required'),
  amount: z.number().finite().positive('Transfer amount must be greater than zero'),
  date: z.union([z.string().trim().min(1, 'Transfer date is required'), z.date()]).refine(
    (val) => !Number.isNaN(new Date(val).getTime()),
    'Please provide a valid transfer date'
  ).optional(),
  referenceNumber: z.string().trim().max(80).optional().nullable(),
  notes: z.string().trim().optional().nullable(),
  confirmTransfer: z.literal(true, {
    errorMap: () => ({ message: 'Explicit confirmation is required before transferring historical balance' }),
  }),
  clientRequestId: z.string().trim().max(120).optional(),
});
