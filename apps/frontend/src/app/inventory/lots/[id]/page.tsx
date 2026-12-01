'use client';

import React, { useState } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { RecordActions } from '@/components/ui/RecordActions';
import { LotCostSummaryAndExpenses } from '@/components/purchases/LotCostSummaryAndExpenses';
import { EditPurchaseModal } from '@/components/purchases/EditPurchaseModal';
import { api } from '@/lib/api';
import { formatPKR, formatWeight } from '@fatani/shared';
import {
  ArrowLeft,
  Clock,
  Building2,
  Edit,
  History,
  ExternalLink,
} from 'lucide-react';

export default function LotDetailPage() {
  const params = useParams();
  const queryClient = useQueryClient();
  const id = Array.isArray(params.id) ? params.id[0] : (params.id as string);

  const [isEditLotOpen, setIsEditLotOpen] = useState(false);

  const { data: lot, isLoading, error } = useQuery({
    queryKey: ['lotDetail', id],
    queryFn: () => api.get<any>(`/inventory/lots/${id}`),
  });

  const { data: purchaseForEdit } = useQuery({
    queryKey: ['purchase', lot?.purchaseId],
    queryFn: () => api.get<any>(`/purchases/${lot.purchaseId}`),
    enabled: Boolean(lot?.purchaseId && isEditLotOpen),
  });

  const { data: suppliers = [] } = useQuery({
    queryKey: ['suppliers'],
    queryFn: () => api.get<any[]>('/suppliers'),
    enabled: isEditLotOpen,
  });

  if (isLoading) {
    return (
      <div className="flex flex-col items-center justify-center py-20 gap-3">
        <div className="w-8 h-8 border-4 border-brand-fabric border-t-transparent rounded-full animate-spin" />
        <p className="text-xs text-gray-500 font-semibold uppercase tracking-wider">Loading Lot Details...</p>
      </div>
    );
  }

  if (error || !lot) {
    return (
      <div className="p-6 bg-red-50 border border-red-200 rounded-2xl text-red-700 text-sm">
        Lot not found or failed to load.
      </div>
    );
  }

  return (
    <div className="space-y-5 max-w-5xl mx-auto pb-16">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white p-4 sm:p-5 rounded-2xl border border-brand-muted shadow-subtle">
        <div className="flex items-center gap-3">
          <Link
            href="/inventory"
            className="p-2.5 rounded-xl bg-brand-light border border-brand-muted text-brand-charcoal hover:bg-brand-muted transition-colors"
          >
            <ArrowLeft className="w-5 h-5" />
          </Link>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="text-xl font-bold text-brand-charcoal tracking-tight font-mono">{lot.lotNumber}</h1>
              <span
                className={`text-[10px] px-2.5 py-0.5 rounded-full font-bold ${
                  lot.status === 'ACTIVE'
                    ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                    : 'bg-gray-100 text-gray-600'
                }`}
              >
                {lot.status}
              </span>
            </div>
            <p className="text-xs text-gray-600 font-medium mt-0.5">{lot.product?.name}</p>
          </div>
        </div>

        <div className="flex items-center justify-between sm:justify-end gap-3 flex-wrap">
          <div className="text-left sm:text-right">
            <span className="text-[10px] text-gray-400 uppercase font-semibold block">Unsold Stock Valuation</span>
            <p className="text-lg sm:text-xl font-extrabold text-emerald-700">
              {formatPKR(lot.inventoryValue)}
            </p>
          </div>

          <button
            type="button"
            onClick={() => setIsEditLotOpen(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-brand-muted hover:bg-brand-light text-brand-charcoal font-semibold text-xs transition"
          >
            <Edit className="w-3.5 h-3.5 text-brand-fabric" />
            <span>Edit Lot / Wastage</span>
          </button>
        </div>
      </div>

      {/* Unified Purchase Info, Weight Info, Landed Cost Summary & Expense Management */}
      <LotCostSummaryAndExpenses lot={lot} purchase={lot.purchase} showWeightAndCostCards={true} />

      {/* Source Purchase Information */}
      <div className="bg-white p-5 rounded-2xl border border-brand-muted shadow-subtle space-y-3">
        <div className="flex items-center justify-between pb-2 border-b border-gray-100">
          <h2 className="text-xs font-bold text-brand-charcoal uppercase tracking-wider flex items-center gap-2">
            <Building2 className="w-4 h-4 text-brand-fabric" />
            <span>Source Purchase Information</span>
          </h2>
          <Link
            href={`/purchases/${lot.purchaseId}`}
            className="inline-flex items-center gap-1 text-xs font-semibold text-brand-fabric hover:underline"
          >
            <span>Open Purchase Record</span>
            <ExternalLink className="w-3.5 h-3.5" />
          </Link>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 text-xs">
          <div>
            <span className="text-gray-400 uppercase text-[10px] font-semibold">Supplier</span>
            <p className="text-sm font-bold text-brand-charcoal mt-0.5">{lot.purchase?.supplier?.name || 'Unknown Supplier'}</p>
          </div>

          <div>
            <span className="text-gray-400 uppercase text-[10px] font-semibold">Purchase Reference #</span>
            <p className="text-sm font-semibold font-mono text-brand-charcoal mt-0.5">{lot.purchase?.purchaseNumber}</p>
          </div>

          <div>
            <span className="text-gray-400 uppercase text-[10px] font-semibold">Purchase Date</span>
            <p className="text-sm font-semibold text-brand-charcoal mt-0.5">
              {lot.purchase?.purchaseDate ? new Date(lot.purchase.purchaseDate).toLocaleDateString() : '-'}
            </p>
          </div>

          <div>
            <span className="text-gray-400 uppercase text-[10px] font-semibold">Purchase Payable Balance</span>
            <p className="text-sm font-bold text-amber-700 mt-0.5">
              {formatPKR(lot.purchase?.balanceAmount || 0)}
            </p>
          </div>
        </div>
      </div>

      {/* Auditable Cost Adjustment History */}
      {lot.costAdjustments && lot.costAdjustments.length > 0 && (
        <div className="bg-white p-5 rounded-2xl border border-brand-muted shadow-subtle space-y-3">
          <h2 className="text-xs font-bold text-brand-charcoal uppercase tracking-wider flex items-center gap-2">
            <History className="w-4 h-4 text-brand-fabric" />
            <span>Cost Adjustment Audit History</span>
          </h2>
          <div className="divide-y divide-gray-100">
            {lot.costAdjustments.map((adj: any) => (
              <div key={adj.id} className="py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                <div>
                  <p className="font-semibold text-brand-charcoal">{adj.reason}</p>
                  <p className="text-[11px] text-gray-500 mt-0.5">
                    {new Date(adj.adjustmentDate || adj.createdAt).toLocaleDateString()} • Rate/KG: {formatPKR(adj.previousLandedCostPerKg)} → {formatPKR(adj.newLandedCostPerKg)}
                  </p>
                  {adj.soldGramsAtTime > 0 && (
                    <p className="text-[11px] text-amber-800 font-medium mt-0.5">
                      Allocated across {formatWeight(adj.usableGramsAtTime)}: Sold COGS Adj {formatPKR(adj.soldPortionAmount)} • Unsold Inventory {formatPKR(adj.unsoldPortionAmount)}
                    </p>
                  )}
                </div>
                <div className="sm:text-right font-mono font-bold text-brand-charcoal">
                  {adj.adjustmentAmount >= 0 ? '+' : ''}{formatPKR(adj.adjustmentAmount)}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Stock Adjustments */}
      <section className="bg-white p-5 rounded-2xl border border-brand-muted shadow-subtle space-y-3">
        <h2 className="text-xs font-bold text-brand-charcoal uppercase tracking-wider">Stock Adjustments</h2>
        {lot.adjustments?.length === 0 && <p className="text-xs text-gray-400">No stock adjustments.</p>}
        {lot.adjustments?.map((a: any) => (
          <div key={a.id} className="border-b border-gray-100 pb-3 flex items-center justify-between gap-3 text-xs">
            <div>
              <p className="font-semibold text-brand-charcoal">{a.reason} — {a.gramsChange} g</p>
              <p className="text-[11px] text-gray-400">{new Date(a.date).toLocaleDateString()}</p>
            </div>
            <RecordActions
              record={a}
              endpoint={`/inventory/adjustments/${a.id}`}
              label={a.reason}
              fields={[
                { key: 'gramsChange', label: 'Change in grams', type: 'number', step: '1', required: true },
                { key: 'reason', label: 'Reason', required: true },
                { key: 'date', label: 'Date', type: 'date', required: true },
                { key: 'notes', label: 'Notes' },
              ]}
            />
          </div>
        ))}
      </section>

      {/* Stock Movement Audit Log */}
      <div className="bg-white p-5 rounded-2xl border border-brand-muted shadow-subtle space-y-3">
        <h2 className="text-xs font-bold text-brand-charcoal uppercase tracking-wider flex items-center gap-2">
          <Clock className="w-4 h-4 text-brand-fabric" />
          <span>Lot Stock Movements History</span>
        </h2>

        {lot.movements?.length === 0 ? (
          <p className="text-xs text-gray-400 py-4 text-center">No movements recorded.</p>
        ) : (
          <div className="divide-y divide-gray-100">
            {lot.movements?.map((m: any) => (
              <div key={m.id} className="py-2.5 flex items-center justify-between text-xs">
                <div>
                  <div className="flex items-center gap-2">
                    <span
                      className={`font-bold px-2 py-0.5 rounded text-[10px] ${
                        m.type === 'PURCHASE' || m.type === 'SALES_RETURN'
                          ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                          : 'bg-red-50 text-red-800 border border-red-200'
                      }`}
                    >
                      {m.type}
                    </span>
                    <span className="text-gray-500">{new Date(m.date).toLocaleDateString()}</span>
                  </div>
                  <p className="text-gray-600 mt-1">{m.notes}</p>
                </div>

                <div className="text-right">
                  <p className={`font-bold ${m.gramsChange > 0 ? 'text-emerald-700' : 'text-red-600'}`}>
                    {m.gramsChange > 0 ? '+' : ''}{formatWeight(m.gramsChange)}
                  </p>
                  <p className="text-[10px] text-gray-400">
                    Avail: {formatWeight(m.resultingAvailableGrams)}
                  </p>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Edit Stock Lot Modal */}
      {isEditLotOpen && (purchaseForEdit || lot.purchase) && (
        <EditPurchaseModal
          isOpen={isEditLotOpen}
          onClose={() => setIsEditLotOpen(false)}
          title={`Edit Stock Lot #${lot.lotNumber}`}
          purchase={purchaseForEdit || { ...lot.purchase, lots: [lot], expenses: lot.expenses }}
          suppliers={suppliers}
          onSuccess={() => {
            queryClient.invalidateQueries({ queryKey: ['lotDetail', id] });
            queryClient.invalidateQueries({ queryKey: ['purchase', lot.purchaseId] });
            queryClient.invalidateQueries({ queryKey: ['purchases'] });
            queryClient.invalidateQueries({ queryKey: ['inventoryLots'] });
            queryClient.invalidateQueries({ queryKey: ['availableLots'] });
            queryClient.invalidateQueries({ queryKey: ['inventoryReportSummary'] });
            queryClient.invalidateQueries({ queryKey: ['dashboard'] });
            queryClient.invalidateQueries({ queryKey: ['profit-loss'] });
          }}
        />
      )}
    </div>
  );
}
