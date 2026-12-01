'use client';

import React, { useEffect, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { X, ArrowRightLeft, AlertTriangle, CheckCircle2 } from 'lucide-react';
import { api, formatApiError } from '@/lib/api';
import { formatPKR, roundMoney } from '@fatani/shared';

interface KhataBalanceTransferModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: (msg: string) => void;
  khata: any;
}

export function KhataBalanceTransferModal({
  isOpen,
  onClose,
  onSuccess,
  khata,
}: KhataBalanceTransferModalProps) {
  const [targetType, setTargetType] = useState<'SUPPLIER' | 'CUSTOMER'>('SUPPLIER');
  const [targetId, setTargetId] = useState('');
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(new Date().toISOString().split('T')[0]);
  const [referenceNumber, setReferenceNumber] = useState('');
  const [notes, setNotes] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [clientRequestId, setClientRequestId] = useState('');
  const [error, setError] = useState<string | null>(null);

  const { data: suppliers = [] } = useQuery<any[]>({
    queryKey: ['suppliers'],
    queryFn: () => api.get<any[]>('/suppliers'),
    enabled: isOpen,
  });

  const { data: customers = [] } = useQuery<any[]>({
    queryKey: ['customers'],
    queryFn: () => api.get<any[]>('/customers'),
    enabled: isOpen,
  });

  const remainingTransferable = khata
    ? roundMoney(Math.max(0, Math.abs(khata.currentBalance || 0) - (khata.transferredAmount || 0)))
    : 0;

  useEffect(() => {
    if (!isOpen || !khata) return;
    if (khata.linkedCustomerId) {
      setTargetType('CUSTOMER');
      setTargetId(khata.linkedCustomerId);
    } else if (khata.linkedSupplierId) {
      setTargetType('SUPPLIER');
      setTargetId(khata.linkedSupplierId);
    } else {
      setTargetType(khata.accountType === 'CUSTOMER' ? 'CUSTOMER' : 'SUPPLIER');
      setTargetId('');
    }
    setAmount(remainingTransferable > 0 ? String(remainingTransferable) : '');
    setDate(new Date().toISOString().split('T')[0]);
    setReferenceNumber(khata.registerRef || '');
    setNotes('');
    setConfirmed(false);
    setClientRequestId(
      typeof crypto !== 'undefined' && crypto.randomUUID
        ? crypto.randomUUID()
        : `ktrf-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
    );
    setError(null);
  }, [isOpen, khata, remainingTransferable]);

  const mutation = useMutation({
    mutationFn: (payload: any) => api.post(`/khatas/${khata.id}/transfer-balance`, payload),
    onSuccess: (res: any) => {
      onSuccess(
        `Transferred ${formatPKR(parseFloat(amount))} (${res?.transfer?.transferNumber || 'Posted'}) cleanly into live ${targetType.toLowerCase()} ledger without creating stock or duplicate invoices.`
      );
      onClose();
    },
    onError: (err: unknown) => {
      setError(formatApiError(err, 'Failed to transfer balance'));
    },
  });

  if (!isOpen || !khata) return null;

  const list = targetType === 'SUPPLIER' ? suppliers : customers;
  const parsedAmount = parseFloat(amount || '0') || 0;
  const remainingAfterTransfer = roundMoney(Math.max(0, remainingTransferable - parsedAmount));

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (mutation.isPending) return;
    setError(null);

    if (!targetId) {
      setError(`Please select a target ${targetType.toLowerCase()} ledger.`);
      return;
    }
    if (parsedAmount <= 0 || parsedAmount > remainingTransferable) {
      setError(
        `Transfer amount must be between PKR 0.01 and ${formatPKR(remainingTransferable)}.`
      );
      return;
    }
    if (!confirmed) {
      setError('Please tick the confirmation checkbox to proceed.');
      return;
    }

    mutation.mutate({
      targetType,
      targetId,
      amount: parsedAmount,
      date,
      referenceNumber: referenceNumber.trim() || null,
      notes: notes.trim() || null,
      confirmTransfer: true,
      clientRequestId,
    });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-brand-deep/75 backdrop-blur-sm overflow-y-auto">
      <div className="bg-white rounded-3xl max-w-lg w-full p-5 sm:p-6 shadow-2xl border border-brand-muted my-auto">
        <div className="flex items-center justify-between pb-3.5 border-b border-gray-100">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-amber-600 text-white flex items-center justify-center">
              <ArrowRightLeft className="w-4 h-4" />
            </div>
            <div>
              <h3 className="font-extrabold text-base text-brand-charcoal">
                Transfer Outstanding Balance to Live ERP
              </h3>
              <p className="text-[11px] text-gray-500">
                Audited balance transfer — never creates fake purchases or stock
              </p>
            </div>
          </div>
          <button type="button" onClick={onClose} className="p-1.5 rounded-lg text-gray-400 hover:text-gray-600">
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 pt-4 text-xs">
          {error && (
            <div className="p-3 bg-red-50 border border-red-200 text-red-700 rounded-xl font-medium">
              {error}
            </div>
          )}

          {/* Source & Remaining Breakdown */}
          <div className="grid grid-cols-3 gap-2 p-3 rounded-2xl bg-brand-light/40 border border-brand-muted text-center">
            <div>
              <span className="text-[10px] uppercase font-bold text-gray-500 block">Historical Balance</span>
              <span className="font-extrabold text-brand-charcoal font-mono">
                {formatPKR(Math.abs(khata.currentBalance || 0))}
              </span>
              <span className="block text-[10px] text-brand-fabric font-semibold">
                {khata.currentBalanceSide}
              </span>
            </div>
            <div>
              <span className="text-[10px] uppercase font-bold text-gray-500 block">Already Transferred</span>
              <span className="font-extrabold text-gray-700 font-mono">
                {formatPKR(khata.transferredAmount || 0)}
              </span>
            </div>
            <div>
              <span className="text-[10px] uppercase font-bold text-amber-700 block">Remaining Available</span>
              <span className="font-extrabold text-amber-800 font-mono">
                {formatPKR(remainingTransferable)}
              </span>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="font-semibold text-gray-700 block mb-1">Target Ledger Type *</label>
              <select
                value={targetType}
                onChange={(e) => {
                  setTargetType(e.target.value as 'SUPPLIER' | 'CUSTOMER');
                  setTargetId('');
                }}
                className="w-full px-3 py-2 border border-gray-200 rounded-xl bg-white font-semibold focus:outline-none focus:border-brand-fabric"
              >
                <option value="SUPPLIER">Live Supplier Khata</option>
                <option value="CUSTOMER">Live Customer Khata</option>
              </select>
            </div>

            <div>
              <label className="font-semibold text-gray-700 block mb-1">
                Select {targetType === 'SUPPLIER' ? 'Supplier' : 'Customer'} *
              </label>
              <select
                required
                value={targetId}
                onChange={(e) => setTargetId(e.target.value)}
                className="w-full px-3 py-2 border border-gray-200 rounded-xl bg-white focus:outline-none focus:border-brand-fabric"
              >
                <option value="">Select target party...</option>
                {list.map((item: any) => (
                  <option key={item.id} value={item.id}>
                    {item.name} ({formatPKR(item.currentBalance)})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="font-semibold text-gray-700 block mb-1">Transfer Amount (PKR) *</label>
              <input
                type="number"
                required
                min="0.01"
                max={remainingTransferable}
                step="any"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                className="w-full px-3 py-2 border border-gray-200 rounded-xl font-mono font-bold text-sm focus:outline-none focus:border-brand-fabric"
              />
              <span className="text-[10px] text-gray-500 mt-0.5 block">
                Remaining untransferred after transfer: <strong>{formatPKR(remainingAfterTransfer)}</strong>
              </span>
            </div>

            <div>
              <label className="font-semibold text-gray-700 block mb-1">Transfer Date *</label>
              <input
                type="date"
                required
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="w-full px-3 py-2 border border-gray-200 rounded-xl focus:outline-none focus:border-brand-fabric"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="font-semibold text-gray-700 block mb-1">Register Ref #</label>
              <input
                type="text"
                value={referenceNumber}
                onChange={(e) => setReferenceNumber(e.target.value)}
                className="w-full px-3 py-2 border border-gray-200 rounded-xl font-mono focus:outline-none focus:border-brand-fabric"
              />
            </div>

            <div>
              <label className="font-semibold text-gray-700 block mb-1">Notes</label>
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Reason / approval note"
                className="w-full px-3 py-2 border border-gray-200 rounded-xl focus:outline-none focus:border-brand-fabric"
              />
            </div>
          </div>

          <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 space-y-2">
            <div className="flex items-start gap-2 text-amber-900">
              <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
              <p className="text-[11px]">
                This posts a single auditable <strong>HISTORICAL_TRANSFER</strong> ledger entry on the selected live {targetType.toLowerCase()} account for <strong>{formatPKR(parsedAmount)}</strong> ({khata.currentBalanceSide}). No stock lots, purchases, sales, or COGS are created.
              </p>
            </div>

            <label className="flex items-start gap-2 cursor-pointer pt-1">
              <input
                type="checkbox"
                checked={confirmed}
                onChange={(e) => setConfirmed(e.target.checked)}
                className="mt-0.5 rounded border-amber-400 text-amber-700 focus:ring-amber-500"
              />
              <span className="font-bold text-amber-950">
                I confirm transferring {formatPKR(parsedAmount)} to the selected operational ledger.
              </span>
            </label>
          </div>

          <div className="pt-1 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl border border-gray-200 text-gray-600 font-semibold hover:bg-gray-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={!confirmed || remainingTransferable <= 0 || mutation.isPending}
              className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-bold shadow-sm disabled:opacity-50"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>{mutation.isPending ? 'Transferring...' : 'Confirm Transfer'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
