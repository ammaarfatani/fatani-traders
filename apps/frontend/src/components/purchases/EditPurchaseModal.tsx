'use client';

import React, { useState, useEffect, useMemo } from 'react';
import { X, Edit2, Loader2, AlertCircle } from 'lucide-react';
import {
  formatWeight,
  formatPKR,
  kgAndGramsToGrams,
  calculateLandedCost,
} from '@fatani/shared';
import { api, formatApiError } from '@/lib/api';

interface EditPurchaseModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: (message?: string) => void;
  purchase: any;
  suppliers: any[];
  title?: string;
}

export function EditPurchaseModal({
  isOpen,
  onClose,
  onSuccess,
  purchase,
  suppliers,
  title,
}: EditPurchaseModalProps) {
  const lot = purchase?.lots?.[0];

  const [fabricName, setFabricName] = useState('');
  const [supplierId, setSupplierId] = useState<string>('');
  const [weightKg, setWeightKg] = useState<number | ''>('');
  const [weightGrams, setWeightGrams] = useState<number | ''>(0);
  const [wastageKg, setWastageKg] = useState<number | ''>(0);
  const [wastageGrams, setWastageGrams] = useState<number | ''>(0);
  const [purchaseRatePerKg, setPurchaseRatePerKg] = useState<number | ''>('');
  const [purchaseDate, setPurchaseDate] = useState('');
  const [invoiceRefNumber, setInvoiceRefNumber] = useState('');
  const [notes, setNotes] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (purchase && lot) {
      setFabricName(lot.product?.name || '');
      setSupplierId(purchase.supplierId || '');
      setWeightKg(Math.floor((lot.purchasedGrams || 0) / 1000));
      setWeightGrams((lot.purchasedGrams || 0) % 1000);
      setWastageKg(Math.floor((lot.wastageGrams || 0) / 1000));
      setWastageGrams((lot.wastageGrams || 0) % 1000);
      setPurchaseRatePerKg(lot.purchaseRatePerKg || '');
      setPurchaseDate(
        purchase.purchaseDate ? new Date(purchase.purchaseDate).toISOString().split('T')[0] : ''
      );
      setInvoiceRefNumber(purchase.invoiceRefNumber || '');
      setNotes(purchase.notes || '');
      setError(null);
    }
  }, [purchase, lot, isOpen]);

  const previewCost = useMemo(() => {
    if (!lot) return null;
    const totalG = kgAndGramsToGrams(Number(weightKg) || 0, Number(weightGrams) || 0);
    const wasteG = kgAndGramsToGrams(Number(wastageKg) || 0, Number(wastageGrams) || 0);
    const rate = Number(purchaseRatePerKg) || 0;
    const activeExpenses = (lot.expenses || purchase?.expenses || []).filter((e: any) => !e.isVoided);
    return calculateLandedCost(totalG, rate, activeExpenses, wasteG);
  }, [lot, purchase, weightKg, weightGrams, wastageKg, wastageGrams, purchaseRatePerKg]);

  if (!isOpen || !purchase) return null;

  const hasMultipleDeductions = (lot?.weightDeductions?.length || 0) > 1;
  const minUsableGrams = (lot?.soldGrams || 0) + (lot?.returnedGrams || 0) - (lot?.adjustedGrams || 0);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isLoading) return;
    setError(null);

    const kg = typeof weightKg === 'number' ? weightKg : 0;
    const g = typeof weightGrams === 'number' ? weightGrams : 0;
    const totalG = kgAndGramsToGrams(kg, g);

    const wKg = typeof wastageKg === 'number' ? wastageKg : 0;
    const wG = typeof wastageGrams === 'number' ? wastageGrams : 0;
    const totalWasteG = kgAndGramsToGrams(wKg, wG);

    if (totalG <= 0) {
      setError('Purchased gross weight must be greater than zero');
      return;
    }

    if (totalWasteG < 0) {
      setError('Packaging and wastage weight cannot be negative');
      return;
    }

    if (totalWasteG >= totalG) {
      setError('Actual usable fabric weight must be greater than zero (wastage cannot equal or exceed gross weight)');
      return;
    }

    const usableG = totalG - totalWasteG;
    if (usableG < minUsableGrams) {
      setError(
        `Cannot reduce usable weight below ${formatWeight(minUsableGrams)} because ${formatWeight(
          lot?.soldGrams || 0
        )} has already been sold in sales invoices.`
      );
      return;
    }

    if (typeof purchaseRatePerKg !== 'number' || purchaseRatePerKg <= 0) {
      setError('Rate per KG must be greater than zero');
      return;
    }

    setIsLoading(true);
    try {
      const payload: Record<string, any> = {
        fabricName: fabricName.trim(),
        supplierId: supplierId || null,
        weightKg: kg,
        weightGrams: g,
        purchaseRatePerKg,
        purchaseDate,
        invoiceRefNumber: invoiceRefNumber.trim() || undefined,
        notes: notes.trim() || undefined,
      };
      if (!hasMultipleDeductions) {
        payload.wastageKg = wKg;
        payload.wastageGrams = wG;
      }

      await api.put(`/purchases/${purchase.id}`, payload);

      onSuccess('Stock lot & landed cost updated successfully.');
      onClose();
    } catch (err: unknown) {
      setError(formatApiError(err, 'Failed to update purchase record'));
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-start sm:items-center justify-center overflow-y-auto p-4 bg-black/60 backdrop-blur-xs animate-in fade-in duration-200">
      <div className="my-auto bg-white rounded-2xl max-w-lg w-full p-5 sm:p-6 shadow-2xl border border-brand-muted space-y-4 animate-in zoom-in-95 duration-150">
        <div className="flex items-center justify-between pb-3 border-b border-gray-100">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-brand-fabric/10 text-brand-fabric flex items-center justify-center">
              <Edit2 className="w-4 h-4" />
            </div>
            <div>
              <h3 className="font-bold text-base text-brand-charcoal">
                {title || `Edit Purchase ${purchase.purchaseNumber}`}
              </h3>
              <p className="text-[11px] text-gray-500">
                Update fabric details, gross/wastage weights, rate, or supplier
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
          <div className="p-3 bg-red-50 border border-red-200 rounded-xl text-red-700 text-xs flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4 text-xs">
          {/* Fabric Name */}
          <div>
            <label className="font-semibold text-gray-700 block mb-1">
              Fabric Name / Description <span className="text-red-500">*</span>
            </label>
            <input
              type="text"
              required
              value={fabricName}
              onChange={(e) => setFabricName(e.target.value)}
              placeholder="e.g. Lawn 68x68 Printed"
              className="w-full px-3 py-2 border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-fabric/20 focus:border-brand-fabric font-medium"
            />
          </div>

          {/* Supplier (Optional) */}
          <div>
            <label className="font-semibold text-gray-700 block mb-1">
              Supplier <span className="text-gray-400 font-normal">(Optional)</span>
            </label>
            <select
              value={supplierId}
              onChange={(e) => setSupplierId(e.target.value)}
              className="w-full px-3 py-2 border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-fabric/20 focus:border-brand-fabric font-medium bg-white"
            >
              <option value="">Unknown Supplier (Cash / Unlinked)</option>
              {suppliers.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} {s.companyName ? `(${s.companyName})` : ''}
                </option>
              ))}
            </select>
          </div>

          {/* Gross Weight Inputs */}
          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="font-semibold text-gray-700">
                Original Purchased Weight (Gross) <span className="text-red-500">*</span>
              </label>
              {minUsableGrams > 0 && (
                <span className="text-[10px] text-amber-700 font-medium">
                  Min usable: {formatWeight(minUsableGrams)}
                </span>
              )}
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="relative">
                <input
                  type="number"
                  min="0"
                  step="any"
                  required
                  value={weightKg}
                  onChange={(e) =>
                    setWeightKg(e.target.value === '' ? '' : parseFloat(e.target.value))
                  }
                  placeholder="KG"
                  className="w-full px-3 py-2 pr-9 border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-fabric/20 focus:border-brand-fabric font-mono font-bold"
                />
                <span className="absolute right-3 top-2.5 text-gray-400 font-semibold text-[10px]">
                  KG
                </span>
              </div>
              <div className="relative">
                <input
                  type="number"
                  min="0"
                  max="999"
                  value={weightGrams}
                  onChange={(e) =>
                    setWeightGrams(e.target.value === '' ? '' : parseInt(e.target.value, 10))
                  }
                  placeholder="Grams"
                  className="w-full px-3 py-2 pr-9 border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-fabric/20 focus:border-brand-fabric font-mono font-bold"
                />
                <span className="absolute right-3 top-2.5 text-gray-400 font-semibold text-[10px]">
                  g
                </span>
              </div>
            </div>
          </div>

          {/* Packaging & Wastage Weight Inputs */}
          <div>
            <label className="font-semibold text-gray-700 block mb-1">
              Packaging & Wastage Weight <span className="text-gray-400 font-normal">(Non-sellable, Optional)</span>
            </label>
            {hasMultipleDeductions ? (
              <div className="p-3 rounded-xl border border-amber-200 bg-amber-50 text-xs text-amber-900">
                <p className="font-semibold">
                  Multiple itemized weight deductions recorded ({lot?.weightDeductions?.length}).
                </p>
                <p className="text-[11px] text-amber-800 mt-0.5">
                  Total deducted weight ({((lot?.wastageGrams || 0) / 1000).toFixed(3)} KG) is managed individually in the Weight Deductions section on the purchase/lot page.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-3">
                <div className="relative">
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={wastageKg}
                    onChange={(e) =>
                      setWastageKg(e.target.value === '' ? '' : parseFloat(e.target.value))
                    }
                    placeholder="0"
                    className="w-full px-3 py-2 pr-9 border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-fabric/20 focus:border-brand-fabric font-mono font-bold"
                  />
                  <span className="absolute right-3 top-2.5 text-gray-400 font-semibold text-[10px]">
                    KG
                  </span>
                </div>
                <div className="relative">
                  <input
                    type="number"
                    min="0"
                    max="999"
                    value={wastageGrams}
                    onChange={(e) =>
                      setWastageGrams(e.target.value === '' ? '' : parseInt(e.target.value, 10))
                    }
                    placeholder="0"
                    className="w-full px-3 py-2 pr-9 border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-fabric/20 focus:border-brand-fabric font-mono font-bold"
                  />
                  <span className="absolute right-3 top-2.5 text-gray-400 font-semibold text-[10px]">
                    g
                  </span>
                </div>
              </div>
            )}
          </div>

          {/* Purchase Rate per KG & Date */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="font-semibold text-gray-700 block mb-1">
                Original Purchase Rate / KG (PKR) <span className="text-red-500">*</span>
              </label>
              <input
                type="number"
                min="0.01"
                step="any"
                required
                value={purchaseRatePerKg}
                onChange={(e) =>
                  setPurchaseRatePerKg(e.target.value === '' ? '' : parseFloat(e.target.value))
                }
                placeholder="Rate per KG"
                className="w-full px-3 py-2 border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-fabric/20 focus:border-brand-fabric font-mono font-bold"
              />
            </div>

            <div>
              <label className="font-semibold text-gray-700 block mb-1">
                Purchase Date <span className="text-red-500">*</span>
              </label>
              <input
                type="date"
                required
                value={purchaseDate}
                onChange={(e) => setPurchaseDate(e.target.value)}
                className="w-full px-3 py-2 border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-fabric/20 focus:border-brand-fabric font-medium"
              />
            </div>
          </div>

          {/* Live Net Weight & Cost Preview */}
          {previewCost && (
            <div className="rounded-xl bg-slate-900 text-white p-3.5 grid grid-cols-3 gap-2 text-[11px]">
              <div>
                <span className="text-gray-400 block text-[10px]">Net Usable Weight</span>
                <span className="font-bold font-mono">{formatWeight(previewCost.usableGrams)}</span>
              </div>
              <div>
                <span className="text-gray-400 block text-[10px]">Total Landed Cost</span>
                <span className="font-bold">{formatPKR(previewCost.totalLandedCost)}</span>
              </div>
              <div className="text-right">
                <span className="text-gray-400 block text-[10px]">Actual Cost / KG</span>
                <span className="font-extrabold text-brand-accent">{formatPKR(previewCost.actualCostPerKg)}</span>
              </div>
            </div>
          )}

          {/* Invoice Ref # */}
          <div>
            <label className="font-semibold text-gray-700 block mb-1">
              Supplier Invoice / Bilty Ref # <span className="text-gray-400 font-normal">(Optional)</span>
            </label>
            <input
              type="text"
              value={invoiceRefNumber}
              onChange={(e) => setInvoiceRefNumber(e.target.value)}
              placeholder="e.g. BL-9088"
              className="w-full px-3 py-2 border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-fabric/20 focus:border-brand-fabric font-medium"
            />
          </div>

          {/* Notes */}
          <div>
            <label className="font-semibold text-gray-700 block mb-1">Notes</label>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Additional details..."
              className="w-full px-3 py-2 border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-fabric/20 focus:border-brand-fabric font-medium"
            />
          </div>

          {/* Action Buttons */}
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
                  <span>Saving Changes...</span>
                </>
              ) : (
                <span>Save Changes</span>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
