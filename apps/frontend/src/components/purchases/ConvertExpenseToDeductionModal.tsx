'use client';

import React, { useState, useEffect, useMemo } from 'react';
import { useMutation } from '@tanstack/react-query';
import { X, ArrowRightLeft, Loader2, AlertCircle, AlertTriangle } from 'lucide-react';
import {
  WEIGHT_DEDUCTION_TYPES,
  calculateLandedCost,
  formatPKR,
  formatWeight,
  kgAndGramsToGrams,
  gramsToKgAndGrams,
} from '@fatani/shared';
import { api, formatApiError } from '@/lib/api';

interface ConvertExpenseToDeductionModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: (message?: string) => void;
  expense: any;
  lot: {
    id: string;
    lotNumber: string;
    purchasedGrams: number;
    wastageGrams?: number;
    availableGrams: number;
    purchaseRatePerKg: number;
    landedCostPerKg: number;
    expenses?: Array<{
      id: string;
      amount: number;
      isCapitalized?: boolean;
      isVoided?: boolean;
    }>;
  } | null;
}

export function ConvertExpenseToDeductionModal({
  isOpen,
  onClose,
  onSuccess,
  expense,
  lot,
}: ConvertExpenseToDeductionModalProps) {
  const [type, setType] = useState<string>(WEIGHT_DEDUCTION_TYPES[0]);
  const [weightKg, setWeightKg] = useState<string>('');
  const [weightGrams, setWeightGrams] = useState<string>('0');
  const [date, setDate] = useState<string>('');
  const [description, setDescription] = useState<string>('');
  const [confirmed, setConfirmed] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen && expense && lot) {
      const rate = lot.purchaseRatePerKg || 0;
      const impliedGrams = rate > 0 ? Math.round((expense.amount / rate) * 1000) : 0;
      const split = gramsToKgAndGrams(impliedGrams);
      setWeightKg(impliedGrams > 0 ? String(split.kg) : '');
      setWeightGrams(impliedGrams > 0 ? String(split.grams) : '0');
      setType(WEIGHT_DEDUCTION_TYPES[0]);
      setDate(
        expense.date
          ? new Date(expense.date).toISOString().split('T')[0]
          : new Date().toISOString().split('T')[0]
      );
      setDescription(expense.customName || expense.notes || `Converted from ${expense.category}`);
      setConfirmed(false);
      setError(null);
    }
  }, [isOpen, expense, lot]);

  const enteredGrams = useMemo(() => {
    const kg = parseFloat(weightKg);
    const g = parseInt(weightGrams, 10);
    return kgAndGramsToGrams(Number.isFinite(kg) && kg >= 0 ? kg : 0, Number.isFinite(g) && g >= 0 ? g : 0);
  }, [weightKg, weightGrams]);

  const comparison = useMemo(() => {
    if (!lot || !expense) return null;
    const allActive = (lot.expenses || []).filter((e) => !e.isVoided);
    const before = calculateLandedCost(
      lot.purchasedGrams,
      lot.purchaseRatePerKg,
      allActive,
      lot.wastageGrams || 0
    );
    const remainingExpenses = allActive.filter((e) => e.id !== expense.id);
    const after = calculateLandedCost(
      lot.purchasedGrams,
      lot.purchaseRatePerKg,
      remainingExpenses,
      (lot.wastageGrams || 0) + enteredGrams
    );
    return {
      before,
      after,
      projectedAvailable: lot.availableGrams - enteredGrams,
    };
  }, [lot, expense, enteredGrams]);

  const convertMutation = useMutation({
    mutationFn: (payload: any) =>
      api.post(`/purchases/expenses/${expense.id}/convert-to-deduction`, payload),
    onSuccess: (res: any) => {
      onSuccess(
        `Converted incorrect monetary expense (${formatPKR(expense.amount)}) into ${formatWeight(enteredGrams)} weight deduction. Actual landed cost updated to ${formatPKR(res?.newCostPerKg ?? comparison?.after.actualCostPerKg ?? 0)} / KG.`
      );
      onClose();
    },
    onError: (err: unknown) => {
      setError(formatApiError(err, 'Failed to convert expense to weight deduction'));
    },
  });

  if (!isOpen || !expense || !lot) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (convertMutation.isPending) return;
    setError(null);

    const kg = weightKg === '' ? 0 : parseFloat(weightKg);
    const g = weightGrams === '' ? 0 : parseInt(weightGrams, 10);
    const totalGrams = kgAndGramsToGrams(Number.isFinite(kg) ? kg : 0, Number.isFinite(g) ? g : 0);

    if (totalGrams <= 0) {
      setError('Actual packaging/wastage weight must be greater than zero');
      return;
    }

    if (comparison && comparison.after.usableGrams <= 0) {
      setError('Net sellable weight must remain greater than zero');
      return;
    }

    if (comparison && comparison.projectedAvailable < 0) {
      setError(
        `Deducted weight exceeds remaining available stock (${formatWeight(lot.availableGrams)})`
      );
      return;
    }

    if (!confirmed) {
      setError('Please confirm that you want to void this monetary expense and record it as a weight deduction');
      return;
    }

    convertMutation.mutate({
      type,
      weightKg: kg,
      weightGrams: g,
      date: new Date(`${date}T12:00:00`).toISOString(),
      description: description.trim() || undefined,
    });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-start sm:items-center justify-center overflow-y-auto bg-black/60 p-4 backdrop-blur-xs animate-in fade-in duration-200">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="convert-expense-title"
        className="my-auto bg-white rounded-2xl max-w-lg w-full p-5 sm:p-6 shadow-2xl border border-brand-muted space-y-4"
      >
        <div className="flex items-center justify-between pb-3 border-b border-gray-100">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-amber-100 text-amber-800 flex items-center justify-center">
              <ArrowRightLeft className="w-4 h-4" />
            </div>
            <div>
              <h3 id="convert-expense-title" className="font-bold text-base text-brand-charcoal">
                Convert Expense to Weight Deduction
              </h3>
              <p className="text-[11px] text-gray-500">
                Fix packaging/wastage recorded as a monetary expense
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={convertMutation.isPending}
            className="p-1.5 rounded-lg text-gray-400 hover:text-gray-600 hover:bg-gray-100"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-700" />
          <div>
            <p className="font-bold">Removing double-counted packaging cost ({formatPKR(expense.amount)})</p>
            <p className="mt-0.5 text-amber-800">
              Because packaging weight is already included in the gross purchase price, converting voids this monetary expense (preserving audit history) and records the actual non-sellable weight instead.
            </p>
          </div>
        </div>

        {error && (
          <div role="alert" className="p-3 bg-red-50 border border-red-200 rounded-xl text-red-700 text-xs flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-3.5 text-xs">
          <div>
            <label className="font-semibold text-gray-700 block mb-1">Deduction Type *</label>
            <select
              value={type}
              onChange={(e) => setType(e.target.value)}
              className="w-full px-3 py-2 border border-brand-muted rounded-xl bg-white font-medium"
            >
              {WEIGHT_DEDUCTION_TYPES.map((opt) => (
                <option key={opt} value={opt}>{opt}</option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="font-bold text-brand-charcoal block mb-1">
                Actual Weight (KG) *
              </label>
              <input
                type="number"
                min="0"
                step="any"
                required
                value={weightKg}
                onChange={(e) => setWeightKg(e.target.value)}
                className="w-full px-3 py-2 border border-brand-muted rounded-xl text-sm font-bold font-mono"
              />
              <span className="text-[10px] text-gray-400">Pre-estimated from PKR {expense.amount.toLocaleString()} ÷ rate</span>
            </div>
            <div>
              <label className="font-semibold text-gray-700 block mb-1">Extra Grams (0-999)</label>
              <input
                type="number"
                min="0"
                max="999"
                value={weightGrams}
                onChange={(e) => setWeightGrams(e.target.value)}
                className="w-full px-3 py-2 border border-brand-muted rounded-xl text-sm font-bold font-mono"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="font-semibold text-gray-700 block mb-1">Date *</label>
              <input
                type="date"
                required
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="w-full px-3 py-2 border border-brand-muted rounded-xl bg-white"
              />
            </div>
            <div>
              <label className="font-semibold text-gray-700 block mb-1">Description</label>
              <input
                type="text"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="w-full px-3 py-2 border border-brand-muted rounded-xl"
              />
            </div>
          </div>

          {comparison && (
            <div className="rounded-xl bg-slate-900 text-white p-3.5 space-y-2">
              <span className="text-[10px] uppercase tracking-wider text-gray-400 font-bold block">
                Before vs. After Recalculation Preview
              </span>
              <div className="grid grid-cols-2 gap-3 text-[11px]">
                <div>
                  <span className="text-gray-400 block">Total Landed Cost</span>
                  <span className="line-through text-gray-400 mr-1.5">{formatPKR(comparison.before.totalLandedCost)}</span>
                  <span className="font-bold text-white">{formatPKR(comparison.after.totalLandedCost)}</span>
                </div>
                <div className="text-right">
                  <span className="text-gray-400 block">Actual Landed / KG</span>
                  <span className="line-through text-gray-400 mr-1.5">{formatPKR(comparison.before.actualCostPerKg)}</span>
                  <span className="font-extrabold text-brand-accent">{formatPKR(comparison.after.actualCostPerKg)}</span>
                </div>
              </div>
              <div className="pt-1.5 border-t border-white/10 flex justify-between text-[11px]">
                <span className="text-gray-300">Net Sellable Weight: {formatWeight(comparison.after.usableGrams)}</span>
                <span className={comparison.projectedAvailable < 0 ? 'text-red-400 font-bold' : 'text-emerald-300 font-bold'}>
                  Avail: {formatWeight(comparison.projectedAvailable)}
                </span>
              </div>
            </div>
          )}

          <label className="flex items-start gap-2 p-2.5 rounded-xl bg-gray-50 border border-gray-200 cursor-pointer">
            <input
              type="checkbox"
              checked={confirmed}
              onChange={(e) => setConfirmed(e.target.checked)}
              className="mt-0.5 rounded border-gray-300"
            />
            <span className="text-xs text-gray-700 font-medium">
              I confirm converting monetary expense <strong>{expense.category} ({formatPKR(expense.amount)})</strong> into a <strong>{formatWeight(enteredGrams)}</strong> weight deduction and recalculating this lot&apos;s landed cost.
            </span>
          </label>

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-gray-100">
            <button
              type="button"
              onClick={onClose}
              disabled={convertMutation.isPending}
              className="px-4 py-2 rounded-xl bg-gray-100 hover:bg-gray-200 text-gray-700 font-semibold"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={convertMutation.isPending || !confirmed}
              className="flex items-center gap-1.5 px-5 py-2 rounded-xl bg-brand-deep hover:bg-brand-fabric text-white font-bold shadow-sm transition disabled:opacity-50"
            >
              {convertMutation.isPending ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Converting...</span>
                </>
              ) : (
                <span>Confirm &amp; Convert</span>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
