'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { X, Plus, Trash2, Table, AlertCircle } from 'lucide-react';
import { api, formatApiError } from '@/lib/api';
import {
  KHATA_TRANSACTION_TYPES,
  KHATA_TRANSACTION_TYPE_LABELS,
  KHATA_PAYMENT_METHODS,
  KHATA_PAYMENT_METHOD_LABELS,
  KhataTransactionType,
  KhataPaymentMethod,
  formatPKR,
  roundMoney,
} from '@fatani/shared';

interface BulkRow {
  key: string;
  date: string;
  type: KhataTransactionType;
  particulars: string;
  folioNumber: string;
  debit: string;
  credit: string;
  paymentMethod: KhataPaymentMethod;
}

interface KhataBulkEntryModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: (msg: string) => void;
  khata: any;
}

function makeEmptyRow(defaultDate: string, defaultType: KhataTransactionType): BulkRow {
  return {
    key: `row-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    date: defaultDate,
    type: defaultType,
    particulars: '',
    folioNumber: '',
    debit: '',
    credit: '',
    paymentMethod: 'CASH',
  };
}

export function KhataBulkEntryModal({
  isOpen,
  onClose,
  onSuccess,
  khata,
}: KhataBulkEntryModalProps) {
  const [rows, setRows] = useState<BulkRow[]>([]);
  const [batchRequestId, setBatchRequestId] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen || !khata) return;
    const today = new Date().toISOString().split('T')[0];
    const defaultType: KhataTransactionType =
      khata.accountType === 'CUSTOMER' ? 'HISTORICAL_SALE' : 'HISTORICAL_PURCHASE';
    setRows([
      makeEmptyRow(today, defaultType),
      makeEmptyRow(today, 'CASH_PAYMENT'),
      makeEmptyRow(today, 'ONLINE_PAYMENT'),
    ]);
    setBatchRequestId(
      typeof crypto !== 'undefined' && crypto.randomUUID
        ? crypto.randomUUID()
        : `bulk-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
    );
    setError(null);
  }, [isOpen, khata]);

  const totals = useMemo(() => {
    let debit = 0;
    let credit = 0;
    for (const r of rows) {
      debit = roundMoney(debit + (parseFloat(r.debit || '0') || 0));
      credit = roundMoney(credit + (parseFloat(r.credit || '0') || 0));
    }
    return { debit, credit };
  }, [rows]);

  const mutation = useMutation({
    mutationFn: (payload: any) => api.post(`/khatas/${khata.id}/transactions/bulk`, payload),
    onSuccess: (res: any) => {
      const count = res?.insertedCount ?? rows.length;
      onSuccess(`${count} historical transaction(s) recorded and running balances recalculated.`);
      onClose();
    },
    onError: (err: unknown) => {
      setError(formatApiError(err, 'Failed to save bulk transactions'));
    },
  });

  if (!isOpen || !khata) return null;

  const updateRow = (idx: number, patch: Partial<BulkRow>) => {
    setRows((prev) => prev.map((r, i) => (i === idx ? { ...r, ...patch } : r)));
  };

  const addRow = () => {
    const lastDate = rows[rows.length - 1]?.date || new Date().toISOString().split('T')[0];
    setRows((prev) => [...prev, makeEmptyRow(lastDate, 'CASH_PAYMENT')]);
  };

  const removeRow = (idx: number) => {
    if (rows.length <= 1) return;
    setRows((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (mutation.isPending) return;
    setError(null);

    const payloadRows = [];
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      const debit = parseFloat(r.debit || '0') || 0;
      const credit = parseFloat(r.credit || '0') || 0;
      if (!r.date) {
        setError(`Row #${i + 1}: Date is required.`);
        return;
      }
      if (!r.particulars.trim()) {
        setError(`Row #${i + 1}: Particulars / description is required.`);
        return;
      }
      if (debit <= 0 && credit <= 0) {
        setError(`Row #${i + 1}: Enter either a Debit or Credit amount greater than zero.`);
        return;
      }
      if (debit > 0 && credit > 0) {
        setError(`Row #${i + 1}: Enter either Debit OR Credit (not both on the same line).`);
        return;
      }
      payloadRows.push({
        date: r.date,
        type: r.type,
        particulars: r.particulars.trim(),
        folioNumber: r.folioNumber.trim() || null,
        debit,
        credit,
        paymentMethod: r.paymentMethod,
      });
    }

    mutation.mutate({
      transactions: payloadRows,
      batchRequestId,
    });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-brand-deep/70 backdrop-blur-sm overflow-y-auto">
      <div className="bg-white rounded-3xl max-w-5xl w-full p-4 sm:p-6 shadow-2xl border border-brand-muted my-auto max-h-[92vh] flex flex-col">
        <div className="flex items-center justify-between pb-3.5 border-b border-gray-100">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-brand-deep text-white flex items-center justify-center">
              <Table className="w-4 h-4" />
            </div>
            <div>
              <h3 className="font-extrabold text-base text-brand-charcoal">
                Bulk Register Entry — {khata.name}
              </h3>
              <p className="text-[11px] text-gray-500">
                Quickly digitize an entire page of handwritten khata rows (running balances auto-calculate in chronological order)
              </p>
            </div>
          </div>
          <button type="button" onClick={onClose} className="p-1.5 rounded-lg text-gray-400 hover:text-gray-600">
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 overflow-hidden flex flex-col pt-3 space-y-3 text-xs">
          {error && (
            <div className="p-3 bg-red-50 border border-red-200 text-red-700 rounded-xl font-medium flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <div className="flex-1 overflow-auto border border-brand-muted rounded-2xl">
            <table className="w-full min-w-[760px] text-xs border-collapse">
              <thead className="sticky top-0 bg-brand-deep text-white text-[10px] uppercase tracking-wider font-bold">
                <tr>
                  <th className="py-2.5 px-2 w-8 text-center">#</th>
                  <th className="py-2.5 px-2 w-32 text-left">Date *</th>
                  <th className="py-2.5 px-2 w-40 text-left">Type *</th>
                  <th className="py-2.5 px-2 text-left">Particulars *</th>
                  <th className="py-2.5 px-2 w-24 text-left">Folio #</th>
                  <th className="py-2.5 px-2 w-28 text-left">Method</th>
                  <th className="py-2.5 px-2 w-28 text-right">Debit (PKR)</th>
                  <th className="py-2.5 px-2 w-28 text-right">Credit (PKR)</th>
                  <th className="py-2.5 px-2 w-10 text-center">Del</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {rows.map((r, idx) => (
                  <tr key={r.key} className="hover:bg-brand-light/20">
                    <td className="p-1.5 text-center font-mono text-gray-400">{idx + 1}</td>
                    <td className="p-1.5">
                      <input
                        type="date"
                        required
                        value={r.date}
                        onChange={(e) => updateRow(idx, { date: e.target.value })}
                        className="w-full px-2 py-1.5 border border-gray-200 rounded-lg focus:outline-none focus:border-brand-fabric"
                      />
                    </td>
                    <td className="p-1.5">
                      <select
                        value={r.type}
                        onChange={(e) =>
                          updateRow(idx, { type: e.target.value as KhataTransactionType })
                        }
                        className="w-full px-2 py-1.5 border border-gray-200 rounded-lg bg-white font-medium focus:outline-none focus:border-brand-fabric"
                      >
                        {KHATA_TRANSACTION_TYPES.map((t) => (
                          <option key={t} value={t}>
                            {KHATA_TRANSACTION_TYPE_LABELS[t]}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="p-1.5">
                      <input
                        type="text"
                        required
                        value={r.particulars}
                        onChange={(e) => updateRow(idx, { particulars: e.target.value })}
                        placeholder="Bill / Payment note"
                        className="w-full px-2 py-1.5 border border-gray-200 rounded-lg focus:outline-none focus:border-brand-fabric"
                      />
                    </td>
                    <td className="p-1.5">
                      <input
                        type="text"
                        value={r.folioNumber}
                        onChange={(e) => updateRow(idx, { folioNumber: e.target.value })}
                        placeholder="Pg/Slip"
                        className="w-full px-2 py-1.5 border border-gray-200 rounded-lg font-mono focus:outline-none focus:border-brand-fabric"
                      />
                    </td>
                    <td className="p-1.5">
                      <select
                        value={r.paymentMethod}
                        onChange={(e) =>
                          updateRow(idx, { paymentMethod: e.target.value as KhataPaymentMethod })
                        }
                        className="w-full px-2 py-1.5 border border-gray-200 rounded-lg bg-white focus:outline-none focus:border-brand-fabric"
                      >
                        {KHATA_PAYMENT_METHODS.map((m) => (
                          <option key={m} value={m}>
                            {KHATA_PAYMENT_METHOD_LABELS[m]}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="p-1.5">
                      <input
                        type="number"
                        min="0"
                        step="any"
                        value={r.debit}
                        onChange={(e) => updateRow(idx, { debit: e.target.value, credit: '' })}
                        placeholder="0"
                        className="w-full px-2 py-1.5 border border-gray-200 rounded-lg font-mono text-right focus:outline-none focus:border-brand-fabric"
                      />
                    </td>
                    <td className="p-1.5">
                      <input
                        type="number"
                        min="0"
                        step="any"
                        value={r.credit}
                        onChange={(e) => updateRow(idx, { credit: e.target.value, debit: '' })}
                        placeholder="0"
                        className="w-full px-2 py-1.5 border border-gray-200 rounded-lg font-mono text-right focus:outline-none focus:border-brand-fabric"
                      />
                    </td>
                    <td className="p-1.5 text-center">
                      <button
                        type="button"
                        disabled={rows.length <= 1}
                        onClick={() => removeRow(idx)}
                        className="p-1.5 rounded-lg text-gray-400 hover:text-red-600 disabled:opacity-30"
                        title="Remove Row"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <button
              type="button"
              onClick={addRow}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-brand-muted bg-brand-light hover:bg-brand-muted text-brand-charcoal font-semibold"
            >
              <Plus className="w-4 h-4" />
              <span>Add Row ({rows.length})</span>
            </button>

            <div className="flex flex-wrap items-center gap-4 text-xs font-bold">
              <span className="text-emerald-700">Batch Debit: {formatPKR(totals.debit)}</span>
              <span className="text-amber-700">Batch Credit: {formatPKR(totals.credit)}</span>
            </div>

            <div className="flex items-center gap-2">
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
                {mutation.isPending ? 'Importing...' : `Save All (${rows.length} Rows)`}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
