'use client';

import React, { useState, useEffect, useMemo } from 'react';
import { useMutation } from '@tanstack/react-query';
import { X, Calculator, Loader2, AlertCircle, Calendar } from 'lucide-react';
import {
  DEFAULT_LOT_EXPENSE_CATEGORIES,
  calculateLandedCost,
  formatPKR,
  formatWeight,
} from '@fatani/shared';
import { api, formatApiError } from '@/lib/api';

interface AddLotExpenseModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: (message?: string) => void;
  lot: {
    id: string;
    lotNumber: string;
    purchasedGrams: number;
    wastageGrams?: number;
    purchaseRatePerKg: number;
    landedCostPerKg: number;
    expenses?: Array<{
      amount: number;
      isCapitalized?: boolean;
      isVoided?: boolean;
    }>;
  } | null;
  purchase?: {
    totalExpenses?: number;
    totalLandedCost?: number;
  } | null;
}

function createClientRequestId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `exp-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function AddLotExpenseModal({
  isOpen,
  onClose,
  onSuccess,
  lot,
}: AddLotExpenseModalProps) {
  const todayStr = new Date().toISOString().split('T')[0];

  const [category, setCategory] = useState<string>(DEFAULT_LOT_EXPENSE_CATEGORIES[0]);
  const [customName, setCustomName] = useState('');
  const [amount, setAmount] = useState<string>('');
  const [expenseDate, setExpenseDate] = useState<string>(todayStr);
  const [notes, setNotes] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [clientRequestId, setClientRequestId] = useState<string>(() => createClientRequestId());

  useEffect(() => {
    if (isOpen) {
      setCategory(DEFAULT_LOT_EXPENSE_CATEGORIES[0]);
      setCustomName('');
      setAmount('');
      setExpenseDate(new Date().toISOString().split('T')[0]);
      setNotes('');
      setError(null);
      setClientRequestId(createClientRequestId());
    }
  }, [isOpen, lot?.id]);

  const numericAmount = useMemo(() => {
    const parsed = parseFloat(amount);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
  }, [amount]);

  const livePreview = useMemo(() => {
    if (!lot) return null;
    const activeExisting = (lot.expenses || []).filter((e) => !e.isVoided);
    const current = calculateLandedCost(
      lot.purchasedGrams,
      lot.purchaseRatePerKg,
      activeExisting,
      lot.wastageGrams || 0
    );
    const projected = calculateLandedCost(
      lot.purchasedGrams,
      lot.purchaseRatePerKg,
      [...activeExisting, ...(numericAmount > 0 ? [{ amount: numericAmount, isCapitalized: true }] : [])],
      lot.wastageGrams || 0
    );
    return { current, projected };
  }, [lot, numericAmount]);

  const addMutation = useMutation({
    mutationFn: (payload: any) => api.post(`/purchases/lots/${lot!.id}/expense`, payload),
    onSuccess: (res: any) => {
      const msg = res?.deduplicated
        ? 'Expense was already saved for this submission.'
        : `Expense added to Lot #${lot?.lotNumber}. Landed cost updated to ${formatPKR(res?.newCostPerKg ?? livePreview?.projected.actualCostPerKg ?? 0)} / KG.`;
      onSuccess(msg);
      onClose();
    },
    onError: (err: unknown) => {
      setError(formatApiError(err, 'Failed to add stock expense'));
    },
  });

  if (!isOpen || !lot) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (addMutation.isPending) return;
    setError(null);

    if (!category.trim()) {
      setError('Expense category is required');
      return;
    }

    const parsedAmount = parseFloat(amount);
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      setError('Expense amount must be a valid number greater than zero');
      return;
    }

    if (!expenseDate || Number.isNaN(new Date(`${expenseDate}T00:00:00`).getTime())) {
      setError('Please select a valid expense date');
      return;
    }

    addMutation.mutate({
      category: category.trim(),
      customName: customName.trim() || undefined,
      amount: parsedAmount,
      isCapitalized: true,
      isPaid: false,
      date: new Date(`${expenseDate}T12:00:00`).toISOString(),
      notes: notes.trim() || undefined,
      clientRequestId,
    });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-start sm:items-center justify-center overflow-y-auto bg-black/50 p-4 backdrop-blur-xs animate-in fade-in duration-200">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="add-lot-expense-title"
        className="my-auto bg-white rounded-2xl max-w-md w-full p-5 sm:p-6 shadow-2xl border border-brand-muted space-y-4"
      >
        <div className="flex items-center justify-between pb-3 border-b border-gray-100">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-brand-fabric/10 text-brand-fabric flex items-center justify-center">
              <Calculator className="w-4 h-4" />
            </div>
            <div>
              <h3 id="add-lot-expense-title" className="font-bold text-base text-brand-charcoal">
                Add New Stock Expense
              </h3>
              <p className="text-[11px] text-gray-500 font-mono">
                Lot #{lot.lotNumber} • Net Usable: {formatWeight(Math.max(0, lot.purchasedGrams - (lot.wastageGrams || 0)))}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={addMutation.isPending}
            className="p-1.5 rounded-lg text-gray-400 hover:text-gray-600 hover:bg-gray-100"
            aria-label="Close modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {error && (
          <div
            role="alert"
            className="p-3 bg-red-50 border border-red-200 rounded-xl text-red-700 text-xs flex items-start gap-2"
          >
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-3.5 text-xs">
          <div>
            <label className="font-semibold text-gray-700 block mb-1">
              Expense Category <span className="text-red-500">*</span>
            </label>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="w-full px-3 py-2 border border-brand-muted rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-fabric bg-white font-medium"
            >
              {DEFAULT_LOT_EXPENSE_CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="font-semibold text-gray-700 block mb-1">
              Description / Payee <span className="text-gray-400 font-normal">(Optional)</span>
            </label>
            <input
              type="text"
              value={customName}
              onChange={(e) => setCustomName(e.target.value)}
              placeholder="e.g. Suzuki transport from mill, Mazdoor loading"
              className="w-full px-3 py-2 border border-brand-muted rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-fabric"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="font-bold text-brand-charcoal block mb-1">
                Amount (PKR) <span className="text-red-500">*</span>
              </label>
              <input
                type="number"
                required
                min="0.01"
                step="any"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="e.g. 7000"
                className="w-full px-3 py-2 border border-brand-muted rounded-xl text-sm font-bold font-mono text-brand-charcoal focus:outline-none focus:ring-2 focus:ring-brand-fabric"
              />
            </div>

            <div>
              <label className="font-semibold text-gray-700 block mb-1">
                Expense Date <span className="text-red-500">*</span>
              </label>
              <div className="relative">
                <input
                  type="date"
                  required
                  value={expenseDate}
                  onChange={(e) => setExpenseDate(e.target.value)}
                  className="w-full px-3 py-2 border border-brand-muted rounded-xl font-medium focus:outline-none focus:ring-2 focus:ring-brand-fabric bg-white"
                />
              </div>
            </div>
          </div>

          <div>
            <label className="font-semibold text-gray-700 block mb-1">
              Notes <span className="text-gray-400 font-normal">(Optional)</span>
            </label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Bilty #, receipt #, or remarks"
              className="w-full px-3 py-2 border border-brand-muted rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-fabric"
            />
          </div>

          {/* Live Landed Cost Preview */}
          {livePreview && (
            <div className="rounded-xl bg-slate-900 text-white p-3.5 space-y-2">
              <div className="flex items-center justify-between text-[10px] uppercase tracking-wider text-gray-400 font-bold">
                <span>Live Cost Preview</span>
                <span>Server verifies on save</span>
              </div>
              <div className="grid grid-cols-2 gap-2 text-xs">
                <div>
                  <span className="text-gray-400 block text-[10px]">Total Landed Cost</span>
                  <span className="font-bold text-white">
                    {formatPKR(livePreview.projected.totalLandedCost)}
                  </span>
                </div>
                <div className="text-right">
                  <span className="text-gray-400 block text-[10px]">Actual Cost / KG</span>
                  <span className="font-extrabold text-brand-accent text-sm">
                    {formatPKR(livePreview.projected.actualCostPerKg)} / KG
                  </span>
                </div>
              </div>
              {numericAmount > 0 && (
                <div className="pt-1.5 border-t border-white/10 flex justify-between text-[11px] text-emerald-300">
                  <span>Expenses: {formatPKR(livePreview.current.totalAdditionalExpenses)} → {formatPKR(livePreview.projected.totalAdditionalExpenses)}</span>
                  <span>+{formatPKR(livePreview.projected.actualCostPerKg - livePreview.current.actualCostPerKg)}/KG</span>
                </div>
              )}
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-gray-100">
            <button
              type="button"
              onClick={onClose}
              disabled={addMutation.isPending}
              className="px-4 py-2 rounded-xl bg-gray-100 hover:bg-gray-200 text-gray-700 font-semibold transition"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={addMutation.isPending}
              className="flex items-center gap-1.5 px-5 py-2 rounded-xl bg-brand-deep hover:bg-brand-fabric text-white font-bold shadow-sm transition disabled:opacity-50"
            >
              {addMutation.isPending ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Saving Expense...</span>
                </>
              ) : (
                <span>Save Expense</span>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
