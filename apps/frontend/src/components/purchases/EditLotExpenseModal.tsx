'use client';

import React, { useState, useEffect, useMemo } from 'react';
import { X, Edit2, Loader2, AlertCircle } from 'lucide-react';
import {
  DEFAULT_LOT_EXPENSE_CATEGORIES,
  calculateLandedCost,
  formatPKR,
} from '@fatani/shared';
import { api, formatApiError } from '@/lib/api';

interface EditLotExpenseModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: (message?: string) => void;
  expense: any;
  lot?: {
    purchasedGrams: number;
    wastageGrams?: number;
    purchaseRatePerKg: number;
    expenses?: Array<{
      id: string;
      amount: number;
      isCapitalized?: boolean;
      isVoided?: boolean;
    }>;
  } | null;
}

export function EditLotExpenseModal({
  isOpen,
  onClose,
  onSuccess,
  expense,
  lot,
}: EditLotExpenseModalProps) {
  const [category, setCategory] = useState<string>(DEFAULT_LOT_EXPENSE_CATEGORIES[0]);
  const [customName, setCustomName] = useState('');
  const [amount, setAmount] = useState<string>('');
  const [expenseDate, setExpenseDate] = useState<string>('');
  const [notes, setNotes] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (expense) {
      setCategory(expense.category || DEFAULT_LOT_EXPENSE_CATEGORIES[0]);
      setCustomName(expense.customName || '');
      setAmount(expense.amount !== undefined && expense.amount !== null ? String(expense.amount) : '');
      setExpenseDate(
        expense.date
          ? new Date(expense.date).toISOString().split('T')[0]
          : new Date().toISOString().split('T')[0]
      );
      setNotes(expense.notes || '');
      setError(null);
    }
  }, [expense, isOpen]);

  const categoryOptions = useMemo(() => {
    const list: string[] = [...DEFAULT_LOT_EXPENSE_CATEGORIES];
    if (category && !list.includes(category)) {
      list.unshift(category);
    }
    return list;
  }, [category]);

  const numericAmount = useMemo(() => {
    const parsed = parseFloat(amount);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
  }, [amount]);

  const livePreview = useMemo(() => {
    if (!lot || !expense) return null;
    const activeOther = (lot.expenses || []).filter((e) => !e.isVoided && e.id !== expense.id);
    const updatedList =
      numericAmount > 0
        ? [...activeOther, { amount: numericAmount, isCapitalized: expense.isCapitalized !== false }]
        : activeOther;
    return calculateLandedCost(
      lot.purchasedGrams,
      lot.purchaseRatePerKg,
      updatedList,
      lot.wastageGrams || 0
    );
  }, [lot, expense, numericAmount]);

  if (!isOpen || !expense) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isLoading) return;
    setError(null);

    const parsedAmount = parseFloat(amount);
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      setError('Expense amount must be greater than zero');
      return;
    }

    if (!expenseDate || Number.isNaN(new Date(`${expenseDate}T00:00:00`).getTime())) {
      setError('Please select a valid expense date');
      return;
    }

    setIsLoading(true);
    try {
      await api.put(`/purchases/expenses/${expense.id}`, {
        category: category.trim(),
        customName: customName.trim() || null,
        amount: parsedAmount,
        date: new Date(`${expenseDate}T12:00:00`).toISOString(),
        notes: notes.trim() || null,
      });

      onSuccess('Expense updated and landed cost recalculated.');
      onClose();
    } catch (err: unknown) {
      setError(formatApiError(err, 'Failed to update landed expense'));
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-start sm:items-center justify-center overflow-y-auto p-4 bg-black/60 backdrop-blur-xs animate-in fade-in duration-200">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="edit-lot-expense-title"
        className="my-auto bg-white rounded-2xl max-w-md w-full p-5 sm:p-6 shadow-2xl border border-brand-muted space-y-4 animate-in zoom-in-95 duration-150"
      >
        <div className="flex items-center justify-between pb-3 border-b border-gray-100">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-brand-fabric/10 text-brand-fabric flex items-center justify-center">
              <Edit2 className="w-4 h-4" />
            </div>
            <div>
              <h3 id="edit-lot-expense-title" className="font-bold text-base text-brand-charcoal">
                Edit Landed Expense
              </h3>
              <p className="text-[11px] text-gray-500">
                Update expense details (recalculates landed cost)
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isLoading}
            className="p-1.5 rounded-lg text-gray-400 hover:text-gray-600 hover:bg-gray-100 transition"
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
              className="w-full px-3 py-2 border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-fabric/20 focus:border-brand-fabric font-medium bg-white"
            >
              {categoryOptions.map((cat) => (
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
              placeholder="e.g. Faisal Goods Transport"
              className="w-full px-3 py-2 border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-fabric/20 focus:border-brand-fabric font-medium"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="font-semibold text-gray-700 block mb-1">
                Amount (PKR) <span className="text-red-500">*</span>
              </label>
              <input
                type="number"
                min="0.01"
                step="any"
                required
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="Expense Amount in PKR"
                className="w-full px-3 py-2 border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-fabric/20 focus:border-brand-fabric font-mono font-bold"
              />
            </div>

            <div>
              <label className="font-semibold text-gray-700 block mb-1">
                Expense Date <span className="text-red-500">*</span>
              </label>
              <input
                type="date"
                required
                value={expenseDate}
                onChange={(e) => setExpenseDate(e.target.value)}
                className="w-full px-3 py-2 border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-fabric/20 focus:border-brand-fabric font-medium bg-white"
              />
            </div>
          </div>

          <div>
            <label className="font-semibold text-gray-700 block mb-1">Notes</label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Receipt # or details..."
              className="w-full px-3 py-2 border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-fabric/20 focus:border-brand-fabric font-medium"
            />
          </div>

          {livePreview && (
            <div className="rounded-xl bg-slate-900 text-white p-3.5 space-y-1.5">
              <span className="text-[10px] uppercase tracking-wider text-gray-400 font-bold block">
                Projected Landed Cost Preview
              </span>
              <div className="flex items-center justify-between">
                <span className="text-gray-300">Total Landed Cost:</span>
                <span className="font-bold">{formatPKR(livePreview.totalLandedCost)}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-gray-300">Actual Cost / KG:</span>
                <span className="font-extrabold text-brand-accent text-sm">
                  {formatPKR(livePreview.actualCostPerKg)} / KG
                </span>
              </div>
            </div>
          )}

          <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-gray-100">
            <button
              type="button"
              onClick={onClose}
              disabled={isLoading}
              className="px-4 py-2 rounded-xl border border-gray-200 hover:bg-gray-50 text-gray-700 font-semibold transition"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isLoading}
              className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-brand-fabric hover:bg-brand-accent text-white font-semibold shadow-sm active:scale-95 transition disabled:opacity-50"
            >
              {isLoading ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Saving...</span>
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
