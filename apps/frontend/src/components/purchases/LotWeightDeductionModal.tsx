'use client';

import React, { useState, useEffect, useMemo } from 'react';
import { useMutation } from '@tanstack/react-query';
import { X, Scale, Loader2, AlertCircle } from 'lucide-react';
import {
  WEIGHT_DEDUCTION_TYPES,
  calculateLandedCost,
  formatPKR,
  formatWeight,
  kgAndGramsToGrams,
  gramsToKgAndGrams,
} from '@fatani/shared';
import { api, formatApiError } from '@/lib/api';

interface LotWeightDeductionModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: (message?: string) => void;
  lot: {
    id: string;
    lotNumber: string;
    purchasedGrams: number;
    wastageGrams?: number;
    availableGrams: number;
    purchaseRatePerKg: number;
    landedCostPerKg: number;
    expenses?: Array<{
      amount: number;
      isCapitalized?: boolean;
      isVoided?: boolean;
    }>;
  } | null;
  deduction?: {
    id: string;
    type: string;
    grams: number;
    date: string | Date;
    description?: string | null;
  } | null;
}

function createClientRequestId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `ded-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function LotWeightDeductionModal({
  isOpen,
  onClose,
  onSuccess,
  lot,
  deduction,
}: LotWeightDeductionModalProps) {
  const isEditing = Boolean(deduction);
  const [type, setType] = useState<string>(WEIGHT_DEDUCTION_TYPES[0]);
  const [weightKg, setWeightKg] = useState<string>('');
  const [weightGrams, setWeightGrams] = useState<string>('0');
  const [date, setDate] = useState<string>(new Date().toISOString().split('T')[0]);
  const [description, setDescription] = useState<string>('');
  const [error, setError] = useState<string | null>(null);
  const [clientRequestId, setClientRequestId] = useState<string>(() => createClientRequestId());

  useEffect(() => {
    if (isOpen) {
      if (deduction) {
        setType(deduction.type || WEIGHT_DEDUCTION_TYPES[0]);
        const split = gramsToKgAndGrams(deduction.grams || 0);
        setWeightKg(String(split.kg));
        setWeightGrams(String(split.grams));
        setDate(
          deduction.date
            ? new Date(deduction.date).toISOString().split('T')[0]
            : new Date().toISOString().split('T')[0]
        );
        setDescription(deduction.description || '');
      } else {
        setType(WEIGHT_DEDUCTION_TYPES[0]);
        setWeightKg('');
        setWeightGrams('0');
        setDate(new Date().toISOString().split('T')[0]);
        setDescription('');
        setClientRequestId(createClientRequestId());
      }
      setError(null);
    }
  }, [isOpen, deduction, lot?.id]);

  const enteredGrams = useMemo(() => {
    const kg = parseFloat(weightKg);
    const g = parseInt(weightGrams, 10);
    return kgAndGramsToGrams(Number.isFinite(kg) && kg >= 0 ? kg : 0, Number.isFinite(g) && g >= 0 ? g : 0);
  }, [weightKg, weightGrams]);

  const preview = useMemo(() => {
    if (!lot) return null;
    const oldDedGrams = deduction?.grams || 0;
    const currentWastage = lot.wastageGrams || 0;
    const projectedWastage = Math.max(0, currentWastage - oldDedGrams + enteredGrams);
    const deltaGrams = enteredGrams - oldDedGrams;
    const projectedAvailable = lot.availableGrams - deltaGrams;
    const activeExpenses = (lot.expenses || []).filter((e) => !e.isVoided);
    const landed = calculateLandedCost(
      lot.purchasedGrams,
      lot.purchaseRatePerKg,
      activeExpenses,
      projectedWastage
    );
    return {
      projectedWastage,
      projectedAvailable,
      landed,
    };
  }, [lot, deduction, enteredGrams]);

  const saveMutation = useMutation({
    mutationFn: (payload: any) =>
      isEditing && deduction
        ? api.put(`/purchases/deductions/${deduction.id}`, payload)
        : api.post(`/purchases/lots/${lot!.id}/deduction`, payload),
    onSuccess: (res: any) => {
      const msg = res?.deduplicated
        ? 'Weight deduction was already saved for this submission.'
        : isEditing
        ? `Weight deduction updated. Actual landed cost is now ${formatPKR(res?.newCostPerKg ?? preview?.landed.actualCostPerKg ?? 0)} / KG.`
        : `Weight deduction recorded. Net sellable weight and landed cost updated (${formatPKR(res?.newCostPerKg ?? preview?.landed.actualCostPerKg ?? 0)} / KG).`;
      onSuccess(msg);
      onClose();
    },
    onError: (err: unknown) => {
      setError(formatApiError(err, 'Failed to save weight deduction'));
    },
  });

  if (!isOpen || !lot) return null;

  const typeOptions: string[] = [...WEIGHT_DEDUCTION_TYPES];
  if (type && !typeOptions.includes(type)) {
    typeOptions.unshift(type);
  }

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (saveMutation.isPending) return;
    setError(null);

    const kg = weightKg === '' ? 0 : parseFloat(weightKg);
    const g = weightGrams === '' ? 0 : parseInt(weightGrams, 10);

    if (!Number.isFinite(kg) || kg < 0 || !Number.isFinite(g) || g < 0 || g > 999) {
      setError('Enter valid KG and grams (0-999 g)');
      return;
    }

    const totalGrams = kgAndGramsToGrams(kg, g);
    if (totalGrams <= 0) {
      setError('Deducted weight must be greater than zero');
      return;
    }

    if (preview && preview.landed.usableGrams <= 0) {
      setError('Net sellable weight must remain greater than zero');
      return;
    }

    if (preview && preview.projectedAvailable < 0) {
      setError(
        `Deduction exceeds remaining available sellable stock (${formatWeight(lot.availableGrams)})`
      );
      return;
    }

    if (!date || Number.isNaN(new Date(`${date}T00:00:00`).getTime())) {
      setError('Please select a valid date');
      return;
    }

    saveMutation.mutate({
      type: type.trim(),
      weightKg: kg,
      weightGrams: g,
      date: new Date(`${date}T12:00:00`).toISOString(),
      description: description.trim() || undefined,
      ...(isEditing ? {} : { clientRequestId }),
    });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-start sm:items-center justify-center overflow-y-auto bg-black/50 p-4 backdrop-blur-xs animate-in fade-in duration-200">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="weight-deduction-title"
        className="my-auto bg-white rounded-2xl max-w-md w-full p-5 sm:p-6 shadow-2xl border border-brand-muted space-y-4"
      >
        <div className="flex items-center justify-between pb-3 border-b border-gray-100">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-amber-100 text-amber-800 flex items-center justify-center">
              <Scale className="w-4 h-4" />
            </div>
            <div>
              <h3 id="weight-deduction-title" className="font-bold text-base text-brand-charcoal">
                {isEditing ? 'Edit Weight Deduction' : 'Add Weight Deduction'}
              </h3>
              <p className="text-[11px] text-gray-500 font-mono">
                Lot #{lot.lotNumber} • Avail: {formatWeight(lot.availableGrams)}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={saveMutation.isPending}
            className="p-1.5 rounded-lg text-gray-400 hover:text-gray-600 hover:bg-gray-100"
            aria-label="Close modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <p className="text-[11px] text-amber-900 bg-amber-50 border border-amber-200 rounded-xl p-2.5">
          Non-sellable packaging &amp; wastage weight reduces sellable stock without adding any duplicate monetary expense or supplier balance.
        </p>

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
              Deduction Type <span className="text-red-500">*</span>
            </label>
            <select
              value={type}
              onChange={(e) => setType(e.target.value)}
              className="w-full px-3 py-2 border border-brand-muted rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-fabric bg-white font-medium"
            >
              {typeOptions.map((opt) => (
                <option key={opt} value={opt}>
                  {opt}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="font-bold text-brand-charcoal block mb-1">
                Weight (KG) <span className="text-red-500">*</span>
              </label>
              <input
                type="number"
                min="0"
                step="any"
                value={weightKg}
                onChange={(e) => setWeightKg(e.target.value)}
                placeholder="e.g. 282"
                className="w-full px-3 py-2 border border-brand-muted rounded-xl text-sm font-bold font-mono text-brand-charcoal focus:outline-none focus:ring-2 focus:ring-brand-fabric"
              />
            </div>

            <div>
              <label className="font-semibold text-gray-700 block mb-1">
                Extra Grams (0-999)
              </label>
              <input
                type="number"
                min="0"
                max="999"
                step="1"
                value={weightGrams}
                onChange={(e) => setWeightGrams(e.target.value)}
                placeholder="0"
                className="w-full px-3 py-2 border border-brand-muted rounded-xl text-sm font-bold font-mono text-brand-charcoal focus:outline-none focus:ring-2 focus:ring-brand-fabric"
              />
            </div>
          </div>

          <div>
            <label className="font-semibold text-gray-700 block mb-1">
              Date <span className="text-red-500">*</span>
            </label>
            <input
              type="date"
              required
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="w-full px-3 py-2 border border-brand-muted rounded-xl font-medium focus:outline-none focus:ring-2 focus:ring-brand-fabric bg-white"
            />
          </div>

          <div>
            <label className="font-semibold text-gray-700 block mb-1">
              Description <span className="text-gray-400 font-normal">(Optional)</span>
            </label>
            <input
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="e.g. Empty cardboard cones & plastic shoppers"
              className="w-full px-3 py-2 border border-brand-muted rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-fabric"
            />
          </div>

          {preview && (
            <div className="rounded-xl bg-slate-900 text-white p-3.5 space-y-2">
              <div className="flex items-center justify-between text-[10px] uppercase tracking-wider text-gray-400 font-bold">
                <span>Live Impact Preview</span>
                <span>Server verifies on save</span>
              </div>
              <div className="grid grid-cols-2 gap-2 text-xs">
                <div>
                  <span className="text-gray-400 block text-[10px]">Net Sellable Weight</span>
                  <span className="font-bold font-mono text-white">
                    {formatWeight(preview.landed.usableGrams)}
                  </span>
                </div>
                <div className="text-right">
                  <span className="text-gray-400 block text-[10px]">Actual Cost / KG</span>
                  <span className="font-extrabold text-brand-accent text-sm font-mono">
                    {formatPKR(preview.landed.actualCostPerKg)} / KG
                  </span>
                </div>
              </div>
              <div className="pt-1.5 border-t border-white/10 flex justify-between text-[11px] text-gray-300">
                <span>Remaining Available:</span>
                <span className={`font-bold font-mono ${preview.projectedAvailable < 0 ? 'text-red-400' : 'text-emerald-300'}`}>
                  {formatWeight(preview.projectedAvailable)}
                </span>
              </div>
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-gray-100">
            <button
              type="button"
              onClick={onClose}
              disabled={saveMutation.isPending}
              className="px-4 py-2 rounded-xl bg-gray-100 hover:bg-gray-200 text-gray-700 font-semibold transition"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saveMutation.isPending}
              className="flex items-center gap-1.5 px-5 py-2 rounded-xl bg-amber-700 hover:bg-amber-800 text-white font-bold shadow-sm transition disabled:opacity-50"
            >
              {saveMutation.isPending ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Saving...</span>
                </>
              ) : (
                <span>{isEditing ? 'Update Deduction' : 'Save Deduction'}</span>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
