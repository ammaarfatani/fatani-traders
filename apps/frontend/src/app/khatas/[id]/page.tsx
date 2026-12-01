'use client';

import React, { useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  Plus,
  Table,
  FileText,
  Printer,
  Share2,
  Edit,
  Trash2,
  Search,
  ArrowRightLeft,
  CheckCircle2,
  Phone,
  MapPin,
  Paperclip,
  X,
  BookOpen,
} from 'lucide-react';
import { api } from '@/lib/api';
import {
  formatPKR,
  formatWeightDetailed,
  formatKhataStatusLabel,
  KHATA_TRANSACTION_TYPES,
  KHATA_TRANSACTION_TYPE_LABELS,
  KHATA_PAYMENT_METHOD_LABELS,
  KhataTransactionType,
  KhataPaymentMethod,
  KhataRunningStatus,
} from '@fatani/shared';
import { KhataAccountModal } from '@/components/khatas/KhataAccountModal';
import { KhataTransactionModal } from '@/components/khatas/KhataTransactionModal';
import { KhataBulkEntryModal } from '@/components/khatas/KhataBulkEntryModal';
import { KhataBalanceTransferModal } from '@/components/khatas/KhataBalanceTransferModal';
import { LedgerStatementModal } from '@/components/pdf/LedgerStatementModal';
import { ConfirmDeleteModal } from '@/components/ui/ConfirmDeleteModal';

export default function KhataDetailPage() {
  const params = useParams();
  const router = useRouter();
  const queryClient = useQueryClient();
  const id = Array.isArray(params.id) ? params.id[0] : (params.id as string);

  // Filters
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState('ALL');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');

  // Modals
  const [isEditAccountOpen, setIsEditAccountOpen] = useState(false);
  const [isAddTxOpen, setIsAddTxOpen] = useState(false);
  const [editingTx, setEditingTx] = useState<any | null>(null);
  const [deletingTx, setDeletingTx] = useState<any | null>(null);
  const [isBulkOpen, setIsBulkOpen] = useState(false);
  const [isTransferOpen, setIsTransferOpen] = useState(false);
  const [isStatementOpen, setIsStatementOpen] = useState(false);
  const [viewingAttachment, setViewingAttachment] = useState<any | null>(null);
  const [flashMessage, setFlashMessage] = useState<string | null>(null);

  const { data: khata, isLoading, error } = useQuery({
    queryKey: ['khata', id, search, typeFilter, startDate, endDate],
    queryFn: () => {
      const qs = new URLSearchParams();
      if (search.trim()) qs.set('search', search.trim());
      if (typeFilter !== 'ALL') qs.set('type', typeFilter);
      if (startDate) qs.set('startDate', startDate);
      if (endDate) qs.set('endDate', endDate);
      const suffix = qs.toString() ? `?${qs.toString()}` : '';
      return api.get<any>(`/khatas/${id}${suffix}`);
    },
  });

  const refreshAll = (msg?: string) => {
    queryClient.invalidateQueries({ queryKey: ['khata', id] });
    queryClient.invalidateQueries({ queryKey: ['khatas'] });
    queryClient.invalidateQueries({ queryKey: ['suppliers'] });
    queryClient.invalidateQueries({ queryKey: ['customers'] });
    if (msg) {
      setFlashMessage(msg);
      setTimeout(() => setFlashMessage((curr) => (curr === msg ? null : curr)), 6000);
    }
  };

  const handleConfirmDeleteTx = async () => {
    if (!deletingTx) return;
    await api.delete(`/khatas/transactions/${deletingTx.id}`);
    setDeletingTx(null);
    refreshAll('Historical transaction deleted and running balances recalculated.');
  };

  if (isLoading) {
    return (
      <div className="flex flex-col items-center justify-center py-20 gap-3">
        <div className="w-8 h-8 border-4 border-brand-fabric border-t-transparent rounded-full animate-spin" />
        <p className="text-xs text-gray-500 font-semibold uppercase tracking-wider">
          Loading Khata Register...
        </p>
      </div>
    );
  }

  if (error || !khata) {
    return (
      <div className="max-w-3xl mx-auto p-6 bg-red-50 border border-red-200 rounded-2xl text-red-700 text-sm space-y-3">
        <p className="font-bold">Could not load this historical khata account.</p>
        <button
          type="button"
          onClick={() => router.push('/khatas')}
          className="px-4 py-2 rounded-xl bg-white border border-red-200 text-xs font-semibold text-red-700"
        >
          Back to Khata Register
        </button>
      </div>
    );
  }

  const summary = khata.statementSummary || {};
  const closingBalance = summary.closingBalance ?? khata.currentBalance ?? 0;
  const closingSide = (summary.closingBalanceSide || khata.currentBalanceSide || 'SETTLED') as KhataRunningStatus;
  const statusLabel = formatKhataStatusLabel(closingBalance, closingSide, khata.accountType);

  return (
    <div className="space-y-5 max-w-6xl mx-auto pb-16">
      {/* Header Bar */}
      <div className="bg-white p-4 sm:p-5 rounded-2xl border border-brand-muted shadow-subtle flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <Link
            href="/khatas"
            className="p-2.5 rounded-xl bg-brand-light border border-brand-muted text-brand-charcoal hover:bg-brand-muted transition-colors shrink-0"
          >
            <ArrowLeft className="w-5 h-5" />
          </Link>
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl font-bold text-brand-charcoal tracking-tight">{khata.name}</h1>
              <span className="text-[10px] px-2 py-0.5 rounded-full bg-brand-deep text-white font-bold uppercase">
                {khata.accountType}
              </span>
              {khata.registerRef && (
                <span className="text-[11px] font-mono px-2 py-0.5 rounded-md bg-brand-light border border-brand-muted text-brand-fabric font-semibold">
                  Ref: {khata.registerRef}
                </span>
              )}
              {khata.isArchived && (
                <span className="text-[10px] px-2 py-0.5 rounded-full bg-gray-200 text-gray-700 font-bold uppercase">
                  Archived
                </span>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-3 text-xs text-gray-500">
              <span className="font-semibold text-gray-700">Party: {khata.partyName}</span>
              {khata.phone && (
                <span className="inline-flex items-center gap-1">
                  <Phone className="w-3.5 h-3.5 text-gray-400" />
                  {khata.phone}
                </span>
              )}
              {khata.address && (
                <span className="inline-flex items-center gap-1">
                  <MapPin className="w-3.5 h-3.5 text-gray-400" />
                  {khata.address}
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Action Toolbar */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setIsAddTxOpen(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-brand-deep hover:bg-brand-fabric text-white text-xs font-bold shadow-sm active:scale-95 transition"
          >
            <Plus className="w-4 h-4" />
            <span>Add Transaction</span>
          </button>

          <button
            type="button"
            onClick={() => setIsBulkOpen(true)}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-brand-light hover:bg-brand-muted text-brand-charcoal border border-brand-muted text-xs font-semibold transition"
          >
            <Table className="w-4 h-4 text-brand-fabric" />
            <span>Bulk Add</span>
          </button>

          <button
            type="button"
            onClick={() => setIsStatementOpen(true)}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold shadow-sm transition"
          >
            <FileText className="w-4 h-4" />
            <span>PDF / Print / Share</span>
          </button>

          {(khata.remainingTransferableBalance || 0) > 0 && (
            <button
              type="button"
              onClick={() => setIsTransferOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold transition"
            >
              <ArrowRightLeft className="w-4 h-4" />
              <span>Transfer Balance</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setIsEditAccountOpen(true)}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-gray-200 bg-white hover:bg-gray-50 text-gray-700 text-xs font-semibold transition"
          >
            <Edit className="w-3.5 h-3.5" />
            <span>Edit Khata</span>
          </button>
        </div>
      </div>

      {flashMessage && (
        <div className="flex items-center justify-between gap-3 p-3.5 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs font-semibold">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
            <span>{flashMessage}</span>
          </div>
          <button type="button" onClick={() => setFlashMessage(null)} className="p-1 text-emerald-700">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Compact Digital Accounting Summary Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 text-xs">
        <div className="bg-white p-4 rounded-2xl border border-brand-muted shadow-subtle">
          <span className="text-[10px] font-bold uppercase tracking-wider text-gray-400 block">
            Opening Balance
          </span>
          <p className="text-base sm:text-lg font-extrabold font-mono text-brand-charcoal mt-1">
            {formatPKR(Math.abs(summary.openingBalance || 0))}
          </p>
          <span className="text-[10px] text-gray-500 font-semibold">
            {summary.openingBalanceSide || 'SETTLED'}
          </span>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-emerald-200 shadow-subtle">
          <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-700 block">
            Total Debit
          </span>
          <p className="text-base sm:text-lg font-extrabold font-mono text-emerald-700 mt-1">
            {formatPKR(summary.totalDebit || 0)}
          </p>
          <span className="text-[10px] text-gray-400">Filtered period</span>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-amber-200 shadow-subtle">
          <span className="text-[10px] font-bold uppercase tracking-wider text-amber-700 block">
            Total Credit
          </span>
          <p className="text-base sm:text-lg font-extrabold font-mono text-amber-700 mt-1">
            {formatPKR(summary.totalCredit || 0)}
          </p>
          <span className="text-[10px] text-gray-400">Filtered period</span>
        </div>

        <div className="col-span-2 lg:col-span-2 bg-brand-deep text-white p-4 rounded-2xl shadow-subtle flex items-center justify-between gap-3">
          <div>
            <span className="text-[10px] font-bold uppercase tracking-wider text-brand-light/80 block">
              Closing Balance ({statusLabel})
            </span>
            <p className="text-xl sm:text-2xl font-black font-mono text-brand-accent mt-0.5">
              {formatPKR(Math.abs(closingBalance))}
            </p>
            {(khata.transferredAmount || 0) > 0 && (
              <p className="text-[10px] text-brand-light/80 mt-0.5">
                Transferred: {formatPKR(khata.transferredAmount)} • Remaining: {formatPKR(khata.remainingTransferableBalance)}
              </p>
            )}
          </div>
          <div className="hidden sm:flex flex-col items-end gap-1">
            <button
              type="button"
              onClick={() => setIsStatementOpen(true)}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-[11px] font-semibold"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Print</span>
            </button>
            <button
              type="button"
              onClick={() => setIsStatementOpen(true)}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-[11px] font-semibold"
            >
              <Share2 className="w-3.5 h-3.5" />
              <span>Share</span>
            </button>
          </div>
        </div>
      </div>

      {/* Filters */}
      <div className="bg-white p-4 rounded-2xl border border-brand-muted shadow-subtle grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5 text-xs">
        <div className="relative lg:col-span-2">
          <Search className="w-4 h-4 text-gray-400 absolute left-3 top-2.5" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search particulars, folio, or fabric..."
            className="w-full pl-9 pr-3 py-2 border border-gray-200 rounded-xl focus:outline-none focus:border-brand-fabric"
          />
        </div>

        <select
          value={typeFilter}
          onChange={(e) => setTypeFilter(e.target.value)}
          className="px-3 py-2 border border-gray-200 rounded-xl bg-white font-semibold focus:outline-none focus:border-brand-fabric"
        >
          <option value="ALL">All Transaction Types</option>
          {KHATA_TRANSACTION_TYPES.map((t) => (
            <option key={t} value={t}>
              {KHATA_TRANSACTION_TYPE_LABELS[t]}
            </option>
          ))}
        </select>

        <input
          type="date"
          value={startDate}
          onChange={(e) => setStartDate(e.target.value)}
          className="px-3 py-2 border border-gray-200 rounded-xl focus:outline-none focus:border-brand-fabric"
          title="Start Date"
        />

        <div className="flex items-center gap-1.5">
          <input
            type="date"
            value={endDate}
            onChange={(e) => setEndDate(e.target.value)}
            className="flex-1 px-3 py-2 border border-gray-200 rounded-xl focus:outline-none focus:border-brand-fabric"
            title="End Date"
          />
          {(search || typeFilter !== 'ALL' || startDate || endDate) && (
            <button
              type="button"
              onClick={() => {
                setSearch('');
                setTypeFilter('ALL');
                setStartDate('');
                setEndDate('');
              }}
              className="px-2.5 py-2 rounded-xl border border-gray-200 text-gray-500 hover:text-gray-800 font-semibold"
            >
              Reset
            </button>
          )}
        </div>
      </div>

      {/* Main Digital Accounting Register Table */}
      <div className="bg-white rounded-2xl border border-brand-muted shadow-subtle overflow-hidden">
        <div className="px-4 sm:px-5 py-3.5 border-b border-gray-100 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <BookOpen className="w-4 h-4 text-brand-fabric" />
            <h2 className="font-bold text-sm text-brand-charcoal">Register Transactions</h2>
          </div>
          <span className="text-xs text-gray-400">
            Showing {khata.transactions?.length || 0} of {khata.allTransactionCount || 0} entries
          </span>
        </div>

        {/* Desktop Table */}
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead>
              <tr className="border-b border-brand-muted bg-brand-light/40 text-gray-500 uppercase text-[10px] tracking-wider font-bold">
                <th className="py-3 px-4">Date</th>
                <th className="py-3 px-3">Particulars</th>
                <th className="py-3 px-3">Folio / Ref</th>
                <th className="py-3 px-3 text-right text-emerald-700">Debit</th>
                <th className="py-3 px-3 text-right text-amber-700">Credit</th>
                <th className="py-3 px-3 text-right">Balance</th>
                <th className="py-3 px-4 text-right w-28">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {khata.transactions?.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-gray-400">
                    No transactions match this filter. Click &quot;Add Transaction&quot; or &quot;Bulk Add&quot; to begin.
                  </td>
                </tr>
              ) : (
                khata.transactions.map((t: any) => {
                  const typeLabel =
                    KHATA_TRANSACTION_TYPE_LABELS[t.type as KhataTransactionType] || t.type;
                  return (
                    <tr key={t.id} className="hover:bg-brand-light/25">
                      <td className="py-3 px-4 whitespace-nowrap text-gray-600 align-top">
                        {new Date(t.date).toLocaleDateString('en-GB', {
                          day: '2-digit',
                          month: 'short',
                          year: 'numeric',
                        })}
                      </td>
                      <td className="py-3 px-3 align-top">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-brand-light text-brand-fabric border border-brand-muted">
                            {typeLabel}
                          </span>
                          <span className="font-bold text-brand-charcoal">{t.particulars}</span>
                        </div>
                        {(t.fabricName || t.weightGrams || t.ratePerKg || t.paymentMethod || t.notes) && (
                          <p className="text-[11px] text-gray-500 mt-1">
                            {[
                              t.fabricName ? `Fabric: ${t.fabricName}` : null,
                              t.weightGrams ? `Wt: ${formatWeightDetailed(t.weightGrams)}` : null,
                              t.ratePerKg ? `@ ${formatPKR(t.ratePerKg)}/KG` : null,
                              t.paymentMethod
                                ? KHATA_PAYMENT_METHOD_LABELS[t.paymentMethod as KhataPaymentMethod] ||
                                  t.paymentMethod
                                : null,
                              t.notes || null,
                            ]
                              .filter(Boolean)
                              .join(' • ')}
                          </p>
                        )}
                      </td>
                      <td className="py-3 px-3 font-mono text-gray-600 align-top">
                        {t.folioNumber || '-'}
                      </td>
                      <td className="py-3 px-3 text-right font-mono font-bold text-emerald-700 align-top">
                        {t.debit > 0 ? formatPKR(t.debit) : '-'}
                      </td>
                      <td className="py-3 px-3 text-right font-mono font-bold text-amber-700 align-top">
                        {t.credit > 0 ? formatPKR(t.credit) : '-'}
                      </td>
                      <td className="py-3 px-3 text-right align-top whitespace-nowrap">
                        <span className="font-extrabold font-mono text-brand-deep block">
                          {formatPKR(Math.abs(t.runningBalance))}
                        </span>
                        <span className="text-[10px] font-semibold text-gray-400">
                          {t.balanceSide}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right align-top">
                        <div className="flex items-center justify-end gap-1">
                          {t.attachmentData && (
                            <button
                              type="button"
                              onClick={() => setViewingAttachment(t)}
                              className="p-1.5 rounded-lg text-blue-600 hover:bg-blue-50"
                              title="View Register Attachment"
                            >
                              <Paperclip className="w-3.5 h-3.5" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => setEditingTx(t)}
                            className="p-1.5 rounded-lg text-gray-400 hover:text-brand-fabric hover:bg-brand-light"
                            title="Edit Transaction"
                          >
                            <Edit className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeletingTx(t)}
                            className="p-1.5 rounded-lg text-gray-400 hover:text-red-600 hover:bg-red-50"
                            title="Delete Transaction"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Mobile Cards */}
        <div className="md:hidden divide-y divide-gray-100">
          {khata.transactions?.map((t: any) => (
            <div key={t.id} className="p-4 space-y-2 text-xs">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-brand-light text-brand-fabric">
                    {KHATA_TRANSACTION_TYPE_LABELS[t.type as KhataTransactionType] || t.type}
                  </span>
                  <p className="font-bold text-brand-charcoal mt-1">{t.particulars}</p>
                  <p className="text-[11px] text-gray-500">
                    {new Date(t.date).toLocaleDateString('en-GB')}
                    {t.folioNumber ? ` • Ref: ${t.folioNumber}` : ''}
                  </p>
                </div>
                <div className="text-right shrink-0">
                  {t.debit > 0 && (
                    <p className="font-bold font-mono text-emerald-700">Dr {formatPKR(t.debit)}</p>
                  )}
                  {t.credit > 0 && (
                    <p className="font-bold font-mono text-amber-700">Cr {formatPKR(t.credit)}</p>
                  )}
                  <p className="text-[11px] font-extrabold font-mono text-brand-deep mt-0.5">
                    Bal: {formatPKR(Math.abs(t.runningBalance))} ({t.balanceSide})
                  </p>
                </div>
              </div>
              <div className="flex items-center justify-end gap-2 pt-1.5 border-t border-gray-100">
                {t.attachmentData && (
                  <button
                    type="button"
                    onClick={() => setViewingAttachment(t)}
                    className="px-2.5 py-1 rounded-lg border border-blue-200 text-blue-700 font-semibold"
                  >
                    Photo
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setEditingTx(t)}
                  className="px-2.5 py-1 rounded-lg border border-brand-muted bg-white font-semibold"
                >
                  Edit
                </button>
                <button
                  type="button"
                  onClick={() => setDeletingTx(t)}
                  className="px-2.5 py-1 rounded-lg border border-red-200 text-red-600 font-semibold"
                >
                  Delete
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Balance Transfers History (if any) */}
      {khata.transfers?.length > 0 && (
        <div className="bg-white p-4 sm:p-5 rounded-2xl border border-amber-200 shadow-subtle space-y-2 text-xs">
          <h3 className="font-bold uppercase tracking-wider text-amber-900 flex items-center gap-1.5">
            <ArrowRightLeft className="w-4 h-4" />
            <span>Audited Balance Transfers to Live ERP Ledgers</span>
          </h3>
          <div className="divide-y divide-amber-100">
            {khata.transfers.map((tr: any) => (
              <div key={tr.id} className="py-2 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="font-mono font-bold text-brand-charcoal">{tr.transferNumber}</span>
                  <span className="text-gray-500 ml-2">
                    {new Date(tr.date).toLocaleDateString('en-GB')} →{' '}
                    {tr.supplier?.name || tr.customer?.name} ({tr.targetType})
                  </span>
                </div>
                <span className="font-extrabold font-mono text-amber-800">
                  {formatPKR(tr.amount)} ({tr.directionSide})
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Modals */}
      <KhataAccountModal
        isOpen={isEditAccountOpen}
        onClose={() => setIsEditAccountOpen(false)}
        onSuccess={(msg) => refreshAll(msg)}
        khata={khata}
      />

      <KhataTransactionModal
        isOpen={isAddTxOpen || Boolean(editingTx)}
        onClose={() => {
          setIsAddTxOpen(false);
          setEditingTx(null);
        }}
        onSuccess={(msg) => refreshAll(msg)}
        khata={khata}
        transaction={editingTx}
      />

      <KhataBulkEntryModal
        isOpen={isBulkOpen}
        onClose={() => setIsBulkOpen(false)}
        onSuccess={(msg) => refreshAll(msg)}
        khata={khata}
      />

      <KhataBalanceTransferModal
        isOpen={isTransferOpen}
        onClose={() => setIsTransferOpen(false)}
        onSuccess={(msg) => refreshAll(msg)}
        khata={khata}
      />

      <LedgerStatementModal
        isOpen={isStatementOpen}
        onClose={() => setIsStatementOpen(false)}
        statementKind="HISTORICAL_KHATA"
        entityId={khata.id}
        entityName={khata.name}
        initialStartDate={startDate}
        initialEndDate={endDate}
      />

      <ConfirmDeleteModal
        isOpen={Boolean(deletingTx)}
        onClose={() => setDeletingTx(null)}
        onConfirm={handleConfirmDeleteTx}
        title="Delete Historical Transaction"
        description="Are you sure you want to delete this ledger line? All subsequent running balances in this Khata will be recalculated automatically."
        itemIdentifier={deletingTx ? `${deletingTx.particulars} (${formatPKR(deletingTx.debit || deletingTx.credit)})` : ''}
        consequences={[
          'Removes this historical line from the Khata Register.',
          'Recalculates running balances for all later entries automatically.',
          'Maintains an audit log entry.',
        ]}
        confirmButtonText="Delete Entry"
      />

      {/* Attachment Lightbox */}
      {viewingAttachment && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm">
          <div className="bg-white rounded-2xl max-w-2xl w-full p-4 space-y-3">
            <div className="flex items-center justify-between border-b border-gray-100 pb-2">
              <span className="font-bold text-sm text-brand-charcoal">
                {viewingAttachment.attachmentName || viewingAttachment.particulars}
              </span>
              <button
                type="button"
                onClick={() => setViewingAttachment(null)}
                className="p-1 rounded-lg text-gray-500 hover:bg-gray-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <img
              src={viewingAttachment.attachmentData}
              alt={viewingAttachment.particulars}
              className="w-full max-h-[75vh] object-contain rounded-xl"
            />
          </div>
        </div>
      )}
    </div>
  );
}
