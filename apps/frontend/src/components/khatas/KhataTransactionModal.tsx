'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { X, Receipt, AlertCircle, Upload, Trash2 } from 'lucide-react';
import { api, formatApiError } from '@/lib/api';
import {
  KHATA_TRANSACTION_TYPES,
  KHATA_TRANSACTION_TYPE_LABELS,
  KHATA_PAYMENT_METHODS,
  KHATA_PAYMENT_METHOD_LABELS,
  KhataTransactionType,
  KhataPaymentMethod,
  kgAndGramsToGrams,
  calculateLineTotal,
  formatPKR,
  usesCreditNormalBalance,
} from '@fatani/shared';

interface KhataTransactionModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: (msg: string) => void;
  khata: any;
  transaction?: any | null;
}

const WEIGHT_SUPPORTED_TYPES = new Set<KhataTransactionType>([
  'HISTORICAL_PURCHASE',
  'HISTORICAL_SALE',
  'PURCHASE_RETURN',
  'SALES_RETURN',
]);

function suggestSideForType(
  type: KhataTransactionType,
  accountType: string,
  openingBalanceType: string
): 'DEBIT' | 'CREDIT' {
  const creditNormal = usesCreditNormalBalance(accountType, openingBalanceType);
  switch (type) {
    case 'HISTORICAL_PURCHASE':
      return 'CREDIT';
    case 'HISTORICAL_SALE':
      return 'DEBIT';
    case 'CASH_PAYMENT':
    case 'ONLINE_PAYMENT':
    case 'CHEQUE_PAYMENT':
    case 'PURCHASE_RETURN':
      return 'DEBIT';
    case 'CASH_RECEIVED':
    case 'ONLINE_RECEIPT':
    case 'CHEQUE_RECEIVED':
    case 'SALES_RETURN':
      return 'CREDIT';
    case 'DISCOUNT':
      return creditNormal ? 'DEBIT' : 'CREDIT';
    default:
      return creditNormal ? 'DEBIT' : 'CREDIT';
  }
}

export function KhataTransactionModal({
  isOpen,
  onClose,
  onSuccess,
  khata,
  transaction,
}: KhataTransactionModalProps) {
  const isEditing = Boolean(transaction);

  const [date, setDate] = useState(new Date().toISOString().split('T')[0]);
  const [type, setType] = useState<KhataTransactionType>('HISTORICAL_PURCHASE');
  const [particulars, setParticulars] = useState('');
  const [folioNumber, setFolioNumber] = useState('');
  const [entrySide, setEntrySide] = useState<'DEBIT' | 'CREDIT'>('CREDIT');
  const [amount, setAmount] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<KhataPaymentMethod>('CASH');
  const [fabricName, setFabricName] = useState('');
  const [weightKg, setWeightKg] = useState('');
  const [weightGrams, setWeightGrams] = useState('0');
  const [ratePerKg, setRatePerKg] = useState('');
  const [manualAmountOverride, setManualAmountOverride] = useState(false);
  const [notes, setNotes] = useState('');
  const [attachmentData, setAttachmentData] = useState<string | null>(null);
  const [attachmentName, setAttachmentName] = useState<string | null>(null);
  const [clientRequestId, setClientRequestId] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen || !khata) return;
    if (transaction) {
      setDate(
        transaction.date
          ? new Date(transaction.date).toISOString().split('T')[0]
          : new Date().toISOString().split('T')[0]
      );
      setType((transaction.type as KhataTransactionType) || 'OTHER');
      setParticulars(transaction.particulars || '');
      setFolioNumber(transaction.folioNumber || '');
      if ((transaction.debit || 0) > 0) {
        setEntrySide('DEBIT');
        setAmount(String(transaction.debit));
      } else {
        setEntrySide('CREDIT');
        setAmount(String(transaction.credit || ''));
      }
      setPaymentMethod((transaction.paymentMethod as KhataPaymentMethod) || 'CASH');
      setFabricName(transaction.fabricName || '');
      if (transaction.weightGrams) {
        setWeightKg(String(Math.floor(transaction.weightGrams / 1000)));
        setWeightGrams(String(transaction.weightGrams % 1000));
      } else {
        setWeightKg('');
        setWeightGrams('0');
      }
      setRatePerKg(transaction.ratePerKg ? String(transaction.ratePerKg) : '');
      setManualAmountOverride(true);
      setNotes(transaction.notes || '');
      setAttachmentData(transaction.attachmentData || null);
      setAttachmentName(transaction.attachmentName || null);
      setClientRequestId('');
    } else {
      const defaultType: KhataTransactionType =
        khata.accountType === 'CUSTOMER' ? 'HISTORICAL_SALE' : 'HISTORICAL_PURCHASE';
      setDate(new Date().toISOString().split('T')[0]);
      setType(defaultType);
      setParticulars('');
      setFolioNumber('');
      setEntrySide(
        suggestSideForType(defaultType, khata.accountType, khata.openingBalanceType)
      );
      setAmount('');
      setPaymentMethod('CASH');
      setFabricName('');
      setWeightKg('');
      setWeightGrams('0');
      setRatePerKg('');
      setManualAmountOverride(false);
      setNotes('');
      setAttachmentData(null);
      setAttachmentName(null);
      setClientRequestId(
        typeof crypto !== 'undefined' && crypto.randomUUID
          ? crypto.randomUUID()
          : `ktx-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
      );
    }
    setError(null);
  }, [isOpen, khata, transaction]);

  const supportsProductInfo = WEIGHT_SUPPORTED_TYPES.has(type);

  const calculatedAmount = useMemo(() => {
    const kg = parseFloat(weightKg || '0');
    const g = parseInt(weightGrams || '0', 10);
    const r = parseFloat(ratePerKg || '0');
    if (!Number.isFinite(kg) || !Number.isFinite(r) || r <= 0) return 0;
    const totalG = kgAndGramsToGrams(kg, Number.isFinite(g) ? g : 0);
    if (totalG <= 0) return 0;
    return calculateLineTotal(totalG, r);
  }, [weightKg, weightGrams, ratePerKg]);

  useEffect(() => {
    if (!manualAmountOverride && supportsProductInfo && calculatedAmount > 0) {
      setAmount(String(calculatedAmount));
    }
  }, [calculatedAmount, manualAmountOverride, supportsProductInfo]);

  const handleTypeChange = (next: KhataTransactionType) => {
    setType(next);
    if (!isEditing && khata) {
      setEntrySide(suggestSideForType(next, khata.accountType, khata.openingBalanceType));
    }
    if (next === 'CASH_PAYMENT' || next === 'CASH_RECEIVED') setPaymentMethod('CASH');
    else if (next === 'ONLINE_PAYMENT' || next === 'ONLINE_RECEIPT') setPaymentMethod('ONLINE_TRANSFER');
    else if (next === 'CHEQUE_PAYMENT' || next === 'CHEQUE_RECEIVED') setPaymentMethod('CHEQUE');
  };

  const handleAttachmentChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 2.5 * 1024 * 1024) {
      setError('Attachment image is too large (please keep under 2.5 MB).');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setAttachmentData(reader.result);
        setAttachmentName(file.name);
        setError(null);
      }
    };
    reader.readAsDataURL(file);
  };

  const mutation = useMutation({
    mutationFn: (payload: any) =>
      isEditing
        ? api.put(`/khatas/transactions/${transaction.id}`, payload)
        : api.post(`/khatas/${khata.id}/transactions`, payload),
    onSuccess: () => {
      onSuccess(
        isEditing
          ? 'Historical transaction updated and running balances recalculated.'
          : 'Historical transaction recorded cleanly (no live inventory or operational khata changed).'
      );
      onClose();
    },
    onError: (err: unknown) => {
      setError(formatApiError(err, 'Failed to save transaction'));
    },
  });

  if (!isOpen || !khata) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (mutation.isPending) return;
    setError(null);

    const parsedAmount = parseFloat(amount);
    if (Number.isNaN(parsedAmount) || parsedAmount <= 0) {
      setError('Please enter an amount greater than zero.');
      return;
    }

    if (!particulars.trim()) {
      setError('Particulars / description is required.');
      return;
    }

    const kgVal = weightKg ? parseFloat(weightKg) : undefined;
    const gVal = weightGrams ? parseInt(weightGrams, 10) : 0;
    const rateVal = ratePerKg ? parseFloat(ratePerKg) : undefined;

    mutation.mutate({
      date,
      type,
      particulars: particulars.trim(),
      folioNumber: folioNumber.trim() || null,
      debit: entrySide === 'DEBIT' ? parsedAmount : 0,
      credit: entrySide === 'CREDIT' ? parsedAmount : 0,
      paymentMethod,
      fabricName: supportsProductInfo ? fabricName.trim() || null : null,
      weightKg: supportsProductInfo && kgVal !== undefined ? kgVal : null,
      weightGrams: supportsProductInfo && (kgVal || gVal) ? gVal : null,
      ratePerKg: supportsProductInfo && rateVal !== undefined ? rateVal : null,
      notes: notes.trim() || null,
      attachmentData: attachmentData || null,
      attachmentName: attachmentName || null,
      clientRequestId: isEditing ? undefined : clientRequestId,
    });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-brand-deep/70 backdrop-blur-sm overflow-y-auto">
      <div className="bg-white rounded-3xl max-w-xl w-full p-5 sm:p-6 shadow-2xl border border-brand-muted my-auto">
        <div className="flex items-center justify-between pb-3.5 border-b border-gray-100">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-brand-deep text-white flex items-center justify-center">
              <Receipt className="w-4 h-4" />
            </div>
            <div>
              <h3 className="font-extrabold text-base text-brand-charcoal">
                {isEditing ? 'Edit Historical Transaction' : 'Add Historical Transaction'}
              </h3>
              <p className="text-[11px] text-gray-500">
                {khata.name} • Informational only — does not affect stock or COGS
              </p>
            </div>
          </div>
          <button type="button" onClick={onClose} className="p-1.5 rounded-lg text-gray-400 hover:text-gray-600">
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3.5 pt-4 text-xs">
          {error && (
            <div className="p-3 bg-red-50 border border-red-200 text-red-700 rounded-xl font-medium flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="font-semibold text-gray-700 block mb-1">Transaction Date *</label>
              <input
                type="date"
                required
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="w-full px-3 py-2 border border-gray-200 rounded-xl focus:outline-none focus:border-brand-fabric"
              />
            </div>

            <div>
              <label className="font-semibold text-gray-700 block mb-1">Transaction Type *</label>
              <select
                value={type}
                onChange={(e) => handleTypeChange(e.target.value as KhataTransactionType)}
                className="w-full px-3 py-2 border border-gray-200 rounded-xl bg-white font-semibold focus:outline-none focus:border-brand-fabric"
              >
                {KHATA_TRANSACTION_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {KHATA_TRANSACTION_TYPE_LABELS[t]}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2">
              <label className="font-semibold text-gray-700 block mb-1">Particulars / Description *</label>
              <input
                type="text"
                required
                value={particulars}
                onChange={(e) => setParticulars(e.target.value)}
                placeholder="e.g. Old fabric khata bill / Cash paid by hand"
                className="w-full px-3 py-2 border border-gray-200 rounded-xl focus:outline-none focus:border-brand-fabric"
              />
            </div>

            <div>
              <label className="font-semibold text-gray-700 block mb-1">Folio / Ref #</label>
              <input
                type="text"
                value={folioNumber}
                onChange={(e) => setFolioNumber(e.target.value)}
                placeholder="Page / Slip #"
                className="w-full px-3 py-2 border border-gray-200 rounded-xl font-mono focus:outline-none focus:border-brand-fabric"
              />
            </div>
          </div>

          {/* Optional Informational Fabric / Weight / Rate Block */}
          {supportsProductInfo && (
            <div className="p-3 rounded-2xl bg-brand-light/40 border border-brand-muted space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase tracking-wider text-brand-deep">
                  Optional Fabric &amp; Weight Details (Informational Only — No Stock Impact)
                </span>
                {calculatedAmount > 0 && (
                  <span className="text-[11px] font-bold text-brand-fabric">
                    Calc: {formatPKR(calculatedAmount)}
                  </span>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                <div className="sm:col-span-2">
                  <label className="text-[11px] font-semibold text-gray-600 block mb-1">Fabric Name</label>
                  <input
                    type="text"
                    value={fabricName}
                    onChange={(e) => setFabricName(e.target.value)}
                    placeholder="e.g. Fleece 3-Thread"
                    className="w-full px-2.5 py-1.5 border border-gray-200 bg-white rounded-lg"
                  />
                </div>
                <div>
                  <label className="text-[11px] font-semibold text-gray-600 block mb-1">Weight KG</label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={weightKg}
                    onChange={(e) => {
                      setWeightKg(e.target.value);
                      setManualAmountOverride(false);
                    }}
                    placeholder="0"
                    className="w-full px-2.5 py-1.5 border border-gray-200 bg-white rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="text-[11px] font-semibold text-gray-600 block mb-1">Grams (0-999)</label>
                  <input
                    type="number"
                    min="0"
                    max="999"
                    value={weightGrams}
                    onChange={(e) => {
                      setWeightGrams(e.target.value);
                      setManualAmountOverride(false);
                    }}
                    className="w-full px-2.5 py-1.5 border border-gray-200 bg-white rounded-lg font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-[11px] font-semibold text-gray-600 block mb-1">Rate / KG (PKR)</label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={ratePerKg}
                    onChange={(e) => {
                      setRatePerKg(e.target.value);
                      setManualAmountOverride(false);
                    }}
                    placeholder="0"
                    className="w-full px-2.5 py-1.5 border border-gray-200 bg-white rounded-lg font-mono"
                  />
                </div>
                <div className="flex items-end pb-1">
                  <label className="flex items-center gap-1.5 cursor-pointer text-[11px] text-gray-600">
                    <input
                      type="checkbox"
                      checked={manualAmountOverride}
                      onChange={(e) => setManualAmountOverride(e.target.checked)}
                      className="rounded border-gray-300 text-brand-fabric"
                    />
                    <span>Enter amount manually</span>
                  </label>
                </div>
              </div>
            </div>
          )}

          {/* Debit vs Credit + Amount + Payment Method */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="font-semibold text-gray-700 block mb-1">Entry Column *</label>
              <div className="grid grid-cols-2 gap-1.5 p-1 bg-gray-100 rounded-xl">
                <button
                  type="button"
                  onClick={() => setEntrySide('DEBIT')}
                  className={`py-1.5 rounded-lg font-bold transition ${
                    entrySide === 'DEBIT'
                      ? 'bg-emerald-700 text-white shadow-sm'
                      : 'text-gray-600 hover:text-gray-900'
                  }`}
                >
                  Debit
                </button>
                <button
                  type="button"
                  onClick={() => setEntrySide('CREDIT')}
                  className={`py-1.5 rounded-lg font-bold transition ${
                    entrySide === 'CREDIT'
                      ? 'bg-amber-600 text-white shadow-sm'
                      : 'text-gray-600 hover:text-gray-900'
                  }`}
                >
                  Credit
                </button>
              </div>
            </div>

            <div>
              <label className="font-semibold text-gray-700 block mb-1">Amount (PKR) *</label>
              <input
                type="number"
                required
                min="0.01"
                step="any"
                value={amount}
                onChange={(e) => {
                  setManualAmountOverride(true);
                  setAmount(e.target.value);
                }}
                placeholder="0.00"
                className="w-full px-3 py-2 border border-gray-200 rounded-xl font-mono font-bold text-sm focus:outline-none focus:border-brand-fabric"
              />
            </div>

            <div>
              <label className="font-semibold text-gray-700 block mb-1">Payment Method</label>
              <select
                value={paymentMethod}
                onChange={(e) => setPaymentMethod(e.target.value as KhataPaymentMethod)}
                className="w-full px-3 py-2 border border-gray-200 rounded-xl bg-white focus:outline-none focus:border-brand-fabric"
              >
                {KHATA_PAYMENT_METHODS.map((m) => (
                  <option key={m} value={m}>
                    {KHATA_PAYMENT_METHOD_LABELS[m]}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Attachment Upload */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="font-semibold text-gray-700 block mb-1">Optional Notes</label>
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Additional register memo..."
                className="w-full px-3 py-2 border border-gray-200 rounded-xl focus:outline-none focus:border-brand-fabric"
              />
            </div>

            <div>
              <label className="font-semibold text-gray-700 block mb-1">Register Photo / Slip</label>
              <div className="flex items-center gap-2">
                <label className="flex-1 flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border border-dashed border-brand-muted bg-brand-light/40 hover:bg-brand-light cursor-pointer text-brand-charcoal font-semibold truncate">
                  <Upload className="w-3.5 h-3.5 text-brand-fabric shrink-0" />
                  <span className="truncate">{attachmentName || 'Attach Image (Optional)'}</span>
                  <input
                    type="file"
                    accept="image/*"
                    onChange={handleAttachmentChange}
                    className="hidden"
                  />
                </label>
                {attachmentData && (
                  <button
                    type="button"
                    onClick={() => {
                      setAttachmentData(null);
                      setAttachmentName(null);
                    }}
                    className="p-2 rounded-xl border border-red-200 text-red-600 hover:bg-red-50"
                    title="Remove Attachment"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>
          </div>

          <div className="pt-2 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl border border-gray-200 text-gray-600 font-semibold hover:bg-gray-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={mutation.isPending}
              className="px-5 py-2 rounded-xl bg-brand-deep hover:bg-brand-fabric text-white font-bold shadow-sm disabled:opacity-50"
            >
              {mutation.isPending
                ? 'Saving...'
                : isEditing
                ? 'Save Changes'
                : 'Add Transaction'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
