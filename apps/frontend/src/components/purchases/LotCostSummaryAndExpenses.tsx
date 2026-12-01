'use client';

import React, { useState, useMemo } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  calculateLandedCost,
  formatPKR,
  formatWeight,
} from '@fatani/shared';
import {
  Calculator,
  Plus,
  Edit,
  Trash2,
  CheckCircle2,
  Scale,
  Receipt,
  TrendingUp,
  X,
  ArrowRightLeft,
  AlertTriangle,
} from 'lucide-react';
import { api } from '@/lib/api';
import { AddLotExpenseModal } from './AddLotExpenseModal';
import { EditLotExpenseModal } from './EditLotExpenseModal';
import { LotWeightDeductionModal } from './LotWeightDeductionModal';
import { ConvertExpenseToDeductionModal } from './ConvertExpenseToDeductionModal';
import { ConfirmDeleteModal } from '@/components/ui/ConfirmDeleteModal';

const PACKAGING_EXPENSE_REGEX = /cardboard|gatta|shopper|plastic|pack|wastage|tare|cone|tube/i;

function isSuspectPackagingExpense(exp: any): boolean {
  if (!exp || exp.isVoided) return false;
  return PACKAGING_EXPENSE_REGEX.test(
    `${exp.category || ''} ${exp.customName || ''} ${exp.notes || ''}`
  );
}

interface LotCostSummaryAndExpensesProps {
  lot: any;
  purchase: any;
  showWeightAndCostCards?: boolean;
}

export function LotCostSummaryAndExpenses({
  lot,
  purchase,
  showWeightAndCostCards = true,
}: LotCostSummaryAndExpensesProps) {
  const queryClient = useQueryClient();
  const [isAddOpen, setIsAddOpen] = useState(false);
  const [editingExpense, setEditingExpense] = useState<any | null>(null);
  const [voidingExpense, setVoidingExpense] = useState<any | null>(null);
  const [showVoided, setShowVoided] = useState(false);
  const [isAddDeductionOpen, setIsAddDeductionOpen] = useState(false);
  const [editingDeduction, setEditingDeduction] = useState<any | null>(null);
  const [deletingDeduction, setDeletingDeduction] = useState<any | null>(null);
  const [convertingExpense, setConvertingExpense] = useState<any | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const expensesList: any[] = useMemo(() => {
    const raw = lot?.expenses || purchase?.expenses || [];
    return [...raw].sort(
      (a, b) => new Date(b.date || b.createdAt).getTime() - new Date(a.date || a.createdAt).getTime()
    );
  }, [lot?.expenses, purchase?.expenses]);

  const deductionsList: any[] = useMemo(() => {
    const raw = lot?.weightDeductions || purchase?.weightDeductions || [];
    return [...raw].sort(
      (a, b) => new Date(b.date || b.createdAt).getTime() - new Date(a.date || a.createdAt).getTime()
    );
  }, [lot?.weightDeductions, purchase?.weightDeductions]);

  const activeExpenses = useMemo(
    () => expensesList.filter((e) => !e.isVoided),
    [expensesList]
  );
  const voidedCount = expensesList.length - activeExpenses.length;

  const visibleExpenses = showVoided ? expensesList : activeExpenses;

  const costSummary = useMemo(() => {
    if (!lot) return null;
    return calculateLandedCost(
      lot.purchasedGrams || 0,
      lot.purchaseRatePerKg || 0,
      activeExpenses,
      lot.wastageGrams || 0
    );
  }, [lot, activeExpenses]);

  const invalidateAllStockQueries = () => {
    queryClient.invalidateQueries({ queryKey: ['purchase', purchase?.id] });
    queryClient.invalidateQueries({ queryKey: ['purchases'] });
    queryClient.invalidateQueries({ queryKey: ['lotDetail', lot?.id] });
    queryClient.invalidateQueries({ queryKey: ['inventoryLots'] });
    queryClient.invalidateQueries({ queryKey: ['availableLots'] });
    queryClient.invalidateQueries({ queryKey: ['availableLotsForAdjustment'] });
    queryClient.invalidateQueries({ queryKey: ['inventoryReportSummary'] });
    queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    queryClient.invalidateQueries({ queryKey: ['profit-loss'] });
    queryClient.invalidateQueries({ queryKey: ['cash-flow'] });
  };

  const handleSuccess = (msg?: string) => {
    invalidateAllStockQueries();
    if (msg) {
      setSuccessMessage(msg);
      setTimeout(() => {
        setSuccessMessage((curr) => (curr === msg ? null : curr));
      }, 6000);
    }
  };

  const handleConfirmVoidExpense = async () => {
    if (!voidingExpense) return;
    await api.delete(`/purchases/expenses/${voidingExpense.id}`);
    const voidedLabel = `${voidingExpense.category} (${formatPKR(voidingExpense.amount)})`;
    setVoidingExpense(null);
    handleSuccess(`Expense "${voidedLabel}" voided and landed cost recalculated.`);
  };

  const handleConfirmDeleteDeduction = async () => {
    if (!deletingDeduction) return;
    await api.delete(`/purchases/deductions/${deletingDeduction.id}`);
    const label = `${deletingDeduction.type} (${formatWeight(deletingDeduction.grams)})`;
    setDeletingDeduction(null);
    handleSuccess(`Weight deduction "${label}" deleted and net sellable weight recalculated.`);
  };

  if (!lot || !costSummary) return null;

  const suspectPackagingExpensesCount = activeExpenses.filter(isSuspectPackagingExpense).length;

  return (
    <div className="space-y-5">
      {successMessage && (
        <div
          role="status"
          className="flex items-center justify-between gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs sm:text-sm font-semibold text-emerald-900 shadow-subtle"
        >
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
            <span>{successMessage}</span>
          </div>
          <button
            type="button"
            onClick={() => setSuccessMessage(null)}
            className="p-1 rounded-lg text-emerald-700 hover:bg-emerald-100"
            aria-label="Dismiss notification"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {showWeightAndCostCards && (
        <div className="space-y-4">
          {/* Quick Actions Bar: Keep Expenses & Weight Deductions side-by-side */}
          <div className="flex flex-wrap items-center justify-between gap-3 bg-white px-4 py-3 rounded-2xl border border-brand-muted shadow-subtle">
            <div className="text-xs text-gray-600">
              <span className="font-bold text-brand-charcoal">Lot Adjustments:</span>{' '}
              Add monetary expenses or record non-sellable packaging/wastage weight deductions separately.
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setIsAddDeductionOpen(true)}
                className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-900 font-semibold text-xs shadow-sm active:scale-95 transition"
              >
                <Scale className="w-4 h-4 text-amber-700" />
                <span>Add Weight Deduction</span>
              </button>
              <button
                type="button"
                onClick={() => setIsAddOpen(true)}
                className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-brand-deep hover:bg-brand-fabric text-white font-semibold text-xs shadow-sm active:scale-95 transition"
              >
                <Plus className="w-4 h-4" />
                <span>Add Expense</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          {/* Purchase Information */}
          <div className="bg-white p-5 rounded-2xl border border-brand-muted shadow-subtle space-y-3">
            <div className="flex items-center gap-2 pb-2.5 border-b border-gray-100">
              <Receipt className="w-4 h-4 text-brand-fabric" />
              <h3 className="text-xs font-bold uppercase tracking-wider text-brand-charcoal">
                Purchase Information
              </h3>
            </div>
            <div className="space-y-2.5 text-xs">
              <div className="flex justify-between items-center">
                <span className="text-gray-500">Original Purchased Weight</span>
                <span className="font-bold font-mono text-brand-charcoal">
                  {formatWeight(costSummary.purchasedGrams)}
                </span>
              </div>
              <div className="flex justify-between items-center">
                <span className="text-gray-500">Original Purchase Rate / KG</span>
                <span className="font-bold font-mono text-brand-charcoal">
                  {formatPKR(costSummary.purchaseRatePerKg)}
                </span>
              </div>
              <div className="flex justify-between items-center pt-2 border-t border-gray-100">
                <span className="font-semibold text-gray-700">Total Purchase Cost</span>
                <span className="font-extrabold text-sm text-brand-charcoal">
                  {formatPKR(costSummary.basePurchaseCost)}
                </span>
              </div>
            </div>
          </div>

          {/* Weight Breakdown */}
          <div className="bg-white p-5 rounded-2xl border border-brand-muted shadow-subtle space-y-3">
            <div className="flex items-center gap-2 pb-2.5 border-b border-gray-100">
              <Scale className="w-4 h-4 text-brand-fabric" />
              <h3 className="text-xs font-bold uppercase tracking-wider text-brand-charcoal">
                Weight &amp; Stock Breakdown
              </h3>
            </div>
            <div className="space-y-2 text-xs">
              <div className="flex justify-between items-center">
                <span className="text-gray-500">Original Gross Weight</span>
                <span className="font-semibold font-mono text-brand-charcoal">
                  {formatWeight(costSummary.purchasedGrams)}
                </span>
              </div>
              <div className="flex justify-between items-center">
                <span className="text-gray-500">Packaging / Wastage Weight</span>
                <span className={`font-semibold font-mono ${costSummary.wastageGrams > 0 ? 'text-amber-700' : 'text-gray-400'}`}>
                  {costSummary.wastageGrams > 0 ? `-${formatWeight(costSummary.wastageGrams)}` : '0.000 KG'}
                </span>
              </div>
              <div className="flex justify-between items-center pt-1.5 border-t border-gray-100">
                <span className="font-semibold text-gray-700">Net Sellable Fabric Weight</span>
                <span className="font-extrabold font-mono text-brand-fabric">
                  {formatWeight(costSummary.usableGrams)}
                </span>
              </div>
              <div className="flex justify-between items-center">
                <span className="text-gray-500">Sold Weight</span>
                <span className="font-semibold font-mono text-gray-700">
                  {formatWeight(lot.soldGrams || 0)}
                </span>
              </div>
              <div className="flex justify-between items-center">
                <span className="text-gray-500">Remaining Available</span>
                <span className="font-extrabold font-mono text-emerald-700">
                  {formatWeight(lot.availableGrams || 0)}
                </span>
              </div>
            </div>
          </div>

          {/* Highlighted Actual Landed Cost Card */}
          <div className="bg-brand-deep text-white p-5 rounded-2xl shadow-subtle flex flex-col justify-between space-y-3">
            <div>
              <div className="flex items-center justify-between pb-2.5 border-b border-white/10">
                <div className="flex items-center gap-2">
                  <TrendingUp className="w-4 h-4 text-brand-accent" />
                  <h3 className="text-xs font-bold uppercase tracking-wider text-brand-light">
                    Actual Landed Cost Summary
                  </h3>
                </div>
              </div>

              <div className="mt-3 p-3.5 rounded-xl bg-white/10 border border-white/15">
                <span className="text-[10px] uppercase tracking-wider font-bold text-brand-light/80 block">
                  Actual Landed Cost / KG
                </span>
                <p className="text-2xl font-black text-brand-accent mt-0.5 font-mono">
                  {formatPKR(lot.landedCostPerKg ?? costSummary.actualCostPerKg)} / KG
                </p>
                <p className="text-[11px] text-brand-light/80 mt-1">
                  +{formatPKR(costSummary.additionalCostPerKg)} / KG above purchase rate (wastage + expenses)
                </p>
              </div>
            </div>

            <div className="space-y-1.5 text-xs pt-1">
              <div className="flex justify-between text-brand-light/80">
                <span>Purchase Cost:</span>
                <span className="font-semibold text-white">{formatPKR(costSummary.basePurchaseCost)}</span>
              </div>
              <div className="flex justify-between text-brand-light/80">
                <span>Additional Stock Expenses:</span>
                <span className="font-semibold text-emerald-300">+{formatPKR(costSummary.totalAdditionalExpenses)}</span>
              </div>
              <div className="flex justify-between pt-1.5 border-t border-white/10 text-sm font-extrabold">
                <span>Total Landed Cost:</span>
                <span>{formatPKR(costSummary.totalLandedCost)}</span>
              </div>
            </div>
          </div>
        </div>
        </div>
      )}

      {/* Weight Deductions (Non-Sellable Packaging & Wastage) Section */}
      <div className="bg-white p-5 sm:p-6 rounded-2xl border border-brand-muted shadow-subtle space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-gray-100">
          <div className="flex items-center gap-2.5">
            <Scale className="w-5 h-5 text-amber-700" />
            <div>
              <h2 className="font-bold text-base text-brand-charcoal">
                Stock Weight Deductions
              </h2>
              <p className="text-[11px] text-gray-500">
                Total Deducted (Non-Sellable):{' '}
                <strong className="text-amber-800">{formatWeight(costSummary.wastageGrams)}</strong>
                <span className="ml-2 text-gray-400">
                  (Reduces net sellable KG without double-counting cost)
                </span>
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setIsAddDeductionOpen(true)}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-900 font-semibold text-xs shadow-sm active:scale-95 transition"
            >
              <Plus className="w-4 h-4" />
              <span>Add Weight Deduction</span>
            </button>
            {!showWeightAndCostCards && (
              <button
                type="button"
                onClick={() => setIsAddOpen(true)}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-brand-deep hover:bg-brand-fabric text-white font-semibold text-xs shadow-sm active:scale-95 transition"
              >
                <Plus className="w-4 h-4" />
                <span>Add Expense</span>
              </button>
            )}
          </div>
        </div>

        {deductionsList.length === 0 ? (
          <div className="py-5 text-center space-y-1.5">
            {costSummary.wastageGrams > 0 ? (
              <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2 inline-block">
                Legacy lump-sum wastage of <strong>{formatWeight(costSummary.wastageGrams)}</strong> is recorded on this lot. Adding itemized weight deductions here will replace or break down that amount cleanly.
              </p>
            ) : (
              <>
                <p className="text-xs text-gray-400">
                  No non-sellable weight deductions (Cardboard/Gatta, Plastic Shopper, Damaged Fabric) recorded for this lot yet.
                </p>
                <p className="text-[11px] text-gray-400">
                  Record packaging tare weights here so net sellable fabric KG and Actual Landed Cost / KG stay accurate.
                </p>
              </>
            )}
          </div>
        ) : (
          <>
            {/* Desktop Table */}
            <div className="hidden sm:block overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-gray-100 text-gray-400 text-left font-bold uppercase tracking-wider text-[10px]">
                    <th className="py-2.5">Deduction Type</th>
                    <th className="py-2.5">Description</th>
                    <th className="py-2.5">Date</th>
                    <th className="py-2.5 text-right">Weight (KG / g)</th>
                    <th className="py-2.5 text-right w-24">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {deductionsList.map((ded: any) => (
                    <tr key={ded.id} className="hover:bg-amber-50/40">
                      <td className="py-3 font-semibold text-brand-charcoal">{ded.type}</td>
                      <td className="py-3 text-gray-600">{ded.description || '-'}</td>
                      <td className="py-3 text-gray-500">
                        {ded.date ? new Date(ded.date).toLocaleDateString() : '-'}
                      </td>
                      <td className="py-3 text-right font-bold font-mono text-amber-800">
                        -{formatWeight(ded.grams)}
                        <span className="block text-[10px] font-normal text-gray-400">
                          {Math.floor((ded.grams || 0) / 1000)} KG {(ded.grams || 0) % 1000} g
                        </span>
                      </td>
                      <td className="py-3 text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => setEditingDeduction(ded)}
                            className="p-1.5 rounded-lg text-gray-400 hover:text-brand-fabric hover:bg-brand-light transition"
                            title="Edit Weight Deduction"
                          >
                            <Edit className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeletingDeduction(ded)}
                            className="p-1.5 rounded-lg text-gray-400 hover:text-red-600 hover:bg-red-50 transition"
                            title="Delete Weight Deduction"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Mobile Cards */}
            <div className="sm:hidden space-y-2.5">
              {deductionsList.map((ded: any) => (
                <div
                  key={ded.id}
                  className="p-3.5 rounded-xl border border-amber-200 bg-amber-50/40 space-y-2"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <span className="font-bold text-xs text-brand-charcoal">{ded.type}</span>
                      <p className="text-[11px] text-gray-500 mt-0.5">
                        {ded.date ? new Date(ded.date).toLocaleDateString() : '-'}
                        {ded.description && ` • ${ded.description}`}
                      </p>
                    </div>
                    <p className="text-sm font-extrabold font-mono text-amber-800">
                      -{formatWeight(ded.grams)}
                    </p>
                  </div>
                  <div className="flex items-center justify-end gap-2 pt-2 border-t border-amber-100">
                    <button
                      type="button"
                      onClick={() => setEditingDeduction(ded)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-brand-muted bg-white text-xs font-semibold text-brand-charcoal"
                    >
                      <Edit className="w-3 h-3" />
                      <span>Edit</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeletingDeduction(ded)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-red-200 bg-white text-xs font-semibold text-red-600"
                    >
                      <Trash2 className="w-3 h-3" />
                      <span>Delete</span>
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
      </div>

      {/* Stock-Specific Expenses Management Section */}
      <div className="bg-white p-5 sm:p-6 rounded-2xl border border-brand-muted shadow-subtle space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-gray-100">
          <div className="flex items-center gap-2.5">
            <Calculator className="w-5 h-5 text-brand-fabric" />
            <div>
              <h2 className="font-bold text-base text-brand-charcoal">
                Stock-Specific Expenses
              </h2>
              <p className="text-[11px] text-gray-500">
                Total Active Expenses: <strong className="text-brand-charcoal">{formatPKR(costSummary.totalAdditionalExpenses)}</strong>
                {voidedCount > 0 && (
                  <button
                    type="button"
                    onClick={() => setShowVoided((prev) => !prev)}
                    className="ml-2 underline text-gray-500 hover:text-brand-fabric"
                  >
                    {showVoided ? 'Hide' : 'Show'} {voidedCount} voided
                  </button>
                )}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setIsAddOpen(true)}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-brand-deep hover:bg-brand-fabric text-white font-semibold text-xs shadow-sm active:scale-95 transition"
          >
            <Plus className="w-4 h-4" />
            <span>Add New Expense</span>
          </button>
        </div>

        {suspectPackagingExpensesCount > 0 && (
          <div className="flex items-start gap-2.5 p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900">
            <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold">
                {suspectPackagingExpensesCount} monetary expense{suspectPackagingExpensesCount > 1 ? 's look' : ' looks'} like packaging/tare weight (Cardboard / Gatta / Plastic Shopper).
              </p>
              <p className="text-[11px] text-amber-800 mt-0.5">
                Packaging weight is already part of Gross Purchase Weight. Click <strong>Convert to Weight</strong> on the row if you want to void the monetary double-count and record it as a KG/gram weight deduction instead.
              </p>
            </div>
          </div>
        )}

        {visibleExpenses.length === 0 ? (
          <div className="py-6 text-center space-y-2">
            <p className="text-xs text-gray-400">
              No active stock-specific expenses recorded for this lot yet.
            </p>
            <p className="text-[11px] text-gray-400">
              Add transportation, loading, unloading, labour, folding, or packing charges to compute actual landed cost.
            </p>
          </div>
        ) : (
          <>
            {/* Desktop Table */}
            <div className="hidden sm:block overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-gray-100 text-gray-400 text-left font-bold uppercase tracking-wider text-[10px]">
                    <th className="py-2.5">Category</th>
                    <th className="py-2.5">Description</th>
                    <th className="py-2.5">Date</th>
                    <th className="py-2.5 text-right">Amount (PKR)</th>
                    <th className="py-2.5 text-right w-24">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {visibleExpenses.map((exp: any) => (
                    <tr
                      key={exp.id}
                      className={`hover:bg-brand-light/30 ${exp.isVoided ? 'opacity-55 bg-gray-50' : ''}`}
                    >
                      <td className="py-3 font-semibold text-brand-charcoal">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span>{exp.category}</span>
                          {exp.isVoided && (
                            <span className="text-[10px] px-1.5 py-0.5 rounded bg-red-100 text-red-700 font-bold uppercase">
                              Voided
                            </span>
                          )}
                          {isSuspectPackagingExpense(exp) && (
                            <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 font-semibold">
                              Packaging cost? Convert to weight
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-3 text-gray-600">
                        {exp.customName || exp.notes || '-'}
                        {exp.customName && exp.notes && (
                          <span className="block text-[11px] text-gray-400">{exp.notes}</span>
                        )}
                      </td>
                      <td className="py-3 text-gray-500">
                        {exp.date ? new Date(exp.date).toLocaleDateString() : '-'}
                      </td>
                      <td className={`py-3 text-right font-bold font-mono ${exp.isVoided ? 'line-through text-gray-400' : 'text-brand-charcoal'}`}>
                        {formatPKR(exp.amount)}
                      </td>
                      <td className="py-3 text-right">
                        {!exp.isVoided ? (
                          <div className="flex items-center justify-end gap-1">
                            <button
                              type="button"
                              onClick={() => setConvertingExpense(exp)}
                              className={`p-1.5 rounded-lg transition ${
                                isSuspectPackagingExpense(exp)
                                  ? 'text-amber-700 bg-amber-50 hover:bg-amber-100'
                                  : 'text-gray-400 hover:text-amber-700 hover:bg-amber-50'
                              }`}
                              title="Convert to Weight Deduction"
                            >
                              <ArrowRightLeft className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingExpense(exp)}
                              className="p-1.5 rounded-lg text-gray-400 hover:text-brand-fabric hover:bg-brand-light transition"
                              title="Edit Expense"
                            >
                              <Edit className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setVoidingExpense(exp)}
                              className="p-1.5 rounded-lg text-gray-400 hover:text-red-600 hover:bg-red-50 transition"
                              title="Void / Remove Expense"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ) : (
                          <span className="text-[10px] text-gray-400">Audit kept</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Mobile Cards */}
            <div className="sm:hidden space-y-2.5">
              {visibleExpenses.map((exp: any) => (
                <div
                  key={exp.id}
                  className={`p-3.5 rounded-xl border border-brand-muted space-y-2 ${
                    exp.isVoided ? 'opacity-60 bg-gray-50' : 'bg-brand-light/20'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-bold text-xs text-brand-charcoal">{exp.category}</span>
                        {exp.isVoided && (
                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-red-100 text-red-700 font-bold uppercase">
                            Voided
                          </span>
                        )}
                        {isSuspectPackagingExpense(exp) && (
                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 font-semibold">
                            Packaging? Convert to weight
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-gray-500 mt-0.5">
                        {exp.date ? new Date(exp.date).toLocaleDateString() : '-'}
                        {(exp.customName || exp.notes) && ` • ${exp.customName || exp.notes}`}
                      </p>
                    </div>
                    <p className={`text-sm font-extrabold font-mono ${exp.isVoided ? 'line-through text-gray-400' : 'text-brand-charcoal'}`}>
                      {formatPKR(exp.amount)}
                    </p>
                  </div>

                  {!exp.isVoided && (
                    <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-gray-100">
                      <button
                        type="button"
                        onClick={() => setConvertingExpense(exp)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-amber-300 bg-amber-50 text-xs font-semibold text-amber-900"
                      >
                        <ArrowRightLeft className="w-3 h-3" />
                        <span>Convert to Weight</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingExpense(exp)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-brand-muted bg-white text-xs font-semibold text-brand-charcoal"
                      >
                        <Edit className="w-3 h-3" />
                        <span>Edit</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setVoidingExpense(exp)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-red-200 bg-white text-xs font-semibold text-red-600"
                      >
                        <Trash2 className="w-3 h-3" />
                        <span>Void</span>
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </>
        )}
      </div>

      {/* Add Stock Expense Modal */}
      <AddLotExpenseModal
        isOpen={isAddOpen}
        onClose={() => setIsAddOpen(false)}
        onSuccess={handleSuccess}
        lot={{ ...lot, expenses: expensesList }}
        purchase={purchase}
      />

      {/* Edit Stock Expense Modal */}
      <EditLotExpenseModal
        isOpen={!!editingExpense}
        onClose={() => setEditingExpense(null)}
        onSuccess={handleSuccess}
        expense={editingExpense}
        lot={{ ...lot, expenses: expensesList }}
      />

      {/* Void / Remove Stock Expense Confirmation Modal */}
      <ConfirmDeleteModal
        isOpen={!!voidingExpense}
        onClose={() => setVoidingExpense(null)}
        onConfirm={handleConfirmVoidExpense}
        title="Void Stock Expense"
        description="Are you sure you want to void this stock-specific expense? The audit record will be preserved and the lot's landed cost will be recalculated automatically."
        itemIdentifier={voidingExpense ? `${voidingExpense.category} - ${formatPKR(voidingExpense.amount)}` : ''}
        consequences={[
          'Excludes this expense from active stock lot landed expenses.',
          'Recalculates Total Landed Cost and Actual Landed Cost / KG.',
          'Records an auditable Cost Adjustment entry (historical sales invoices remain preserved).',
          'Does not modify supplier payable balances.',
        ]}
        confirmButtonText="Void Expense"
      />

      {/* Add / Edit Weight Deduction Modal */}
      <LotWeightDeductionModal
        isOpen={isAddDeductionOpen || !!editingDeduction}
        onClose={() => {
          setIsAddDeductionOpen(false);
          setEditingDeduction(null);
        }}
        onSuccess={handleSuccess}
        lot={lot}
        deduction={editingDeduction}
      />

      {/* Convert Packaging Expense to Weight Deduction Modal */}
      <ConvertExpenseToDeductionModal
        isOpen={!!convertingExpense}
        onClose={() => setConvertingExpense(null)}
        onSuccess={handleSuccess}
        expense={convertingExpense}
        lot={{ ...lot, expenses: expensesList }}
      />

      {/* Delete Weight Deduction Confirmation Modal */}
      <ConfirmDeleteModal
        isOpen={!!deletingDeduction}
        onClose={() => setDeletingDeduction(null)}
        onConfirm={handleConfirmDeleteDeduction}
        title="Delete Weight Deduction"
        description="Are you sure you want to delete this weight deduction record? Net sellable fabric weight and Actual Landed Cost / KG will be recalculated."
        itemIdentifier={
          deletingDeduction
            ? `${deletingDeduction.type} (-${formatWeight(deletingDeduction.grams)})`
            : ''
        }
        consequences={[
          'Increases Net Sellable Fabric Weight and Remaining Available Weight by the removed amount.',
          'Recalculates Actual Landed Cost / KG automatically.',
          'Records an auditable Cost Adjustment if fabric from this lot was already sold.',
          'Does not change supplier payables or monetary expenses.',
        ]}
        confirmButtonText="Delete Weight Deduction"
      />
    </div>
  );
}
