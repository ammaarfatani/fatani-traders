'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  BookOpen,
  Plus,
  Search,
  Eye,
  Edit,
  Archive,
  ArchiveRestore,
  Trash2,
  FileText,
  CheckCircle2,
  ShieldAlert,
  X,
} from 'lucide-react';
import { api, formatApiError } from '@/lib/api';
import {
  formatPKR,
  formatKhataStatusLabel,
  KHATA_ACCOUNT_TYPES,
  KhataRunningStatus,
} from '@fatani/shared';
import { KhataAccountModal } from '@/components/khatas/KhataAccountModal';
import { LedgerStatementModal } from '@/components/pdf/LedgerStatementModal';
import { ConfirmDeleteModal } from '@/components/ui/ConfirmDeleteModal';

export default function KhataRegisterPage() {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState('');
  const [accountTypeFilter, setAccountTypeFilter] = useState('ALL');
  const [showArchived, setShowArchived] = useState(false);

  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [editingKhata, setEditingKhata] = useState<any | null>(null);
  const [deletingKhata, setDeletingKhata] = useState<any | null>(null);
  const [statementKhata, setStatementKhata] = useState<any | null>(null);
  const [flashMessage, setFlashMessage] = useState<string | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  const { data, isLoading } = useQuery({
    queryKey: ['khatas', search, accountTypeFilter, showArchived],
    queryFn: () => {
      const qs = new URLSearchParams();
      if (search.trim()) qs.set('search', search.trim());
      if (accountTypeFilter !== 'ALL') qs.set('accountType', accountTypeFilter);
      if (showArchived) qs.set('includeArchived', 'true');
      return api.get<any>(`/khatas?${qs.toString()}`);
    },
  });

  const archiveMutation = useMutation({
    mutationFn: ({ id, isArchived }: { id: string; isArchived: boolean }) =>
      api.patch(`/khatas/${id}/archive`, { isArchived }),
    onSuccess: (_res, vars) => {
      queryClient.invalidateQueries({ queryKey: ['khatas'] });
      showFlash(vars.isArchived ? 'Khata account archived.' : 'Khata account restored to active list.');
    },
    onError: (err: unknown) => setErrorBanner(formatApiError(err, 'Failed to update archive state')),
  });

  const showFlash = (msg: string) => {
    setFlashMessage(msg);
    setErrorBanner(null);
    setTimeout(() => setFlashMessage((curr) => (curr === msg ? null : curr)), 5000);
  };

  const handleConfirmDelete = async () => {
    if (!deletingKhata) return;
    await api.delete(`/khatas/${deletingKhata.id}`);
    const deletedName = deletingKhata.name;
    setDeletingKhata(null);
    queryClient.invalidateQueries({ queryKey: ['khatas'] });
    showFlash(`Historical Khata "${deletedName}" deleted.`);
  };

  const items: any[] = data?.items || [];
  const summary = data?.summary || {
    activeCount: 0,
    archivedCount: 0,
    totalPayable: 0,
    totalReceivable: 0,
  };

  return (
    <div className="space-y-5 max-w-6xl mx-auto pb-16">
      {/* Header */}
      <div className="bg-white p-4 sm:p-5 rounded-2xl border border-brand-muted shadow-subtle flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3.5">
          <div className="w-11 h-11 rounded-xl bg-brand-deep text-white flex items-center justify-center shrink-0">
            <BookOpen className="w-5 h-5" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl font-bold text-brand-charcoal tracking-tight font-sans">
                Khata Register
              </h1>
              <span className="text-[10px] px-2 py-0.5 rounded-full bg-brand-light text-brand-fabric border border-brand-muted font-bold uppercase tracking-wider">
                Independent Historical Ledger
              </span>
            </div>
            <p className="text-xs text-gray-500 mt-0.5">
              Digitize handwritten old registers without affecting live stock, purchases, sales, or ERP balances
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setIsCreateOpen(true)}
          className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-brand-deep hover:bg-brand-fabric text-white text-xs font-bold shadow-sm active:scale-95 transition"
        >
          <Plus className="w-4 h-4" />
          <span>Create New Khata</span>
        </button>
      </div>

      {/* Isolation Notice + Compact KPI Summary */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
        <div className="bg-white p-4 rounded-2xl border border-brand-muted shadow-subtle">
          <span className="text-[11px] font-bold uppercase tracking-wider text-gray-400 block">
            Active Historical Khatas
          </span>
          <p className="text-2xl font-black text-brand-charcoal mt-1 font-mono">
            {summary.activeCount}
          </p>
          <span className="text-[11px] text-gray-500">
            {summary.archivedCount} archived
          </span>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-amber-200 shadow-subtle">
          <span className="text-[11px] font-bold uppercase tracking-wider text-amber-700 block">
            Historical Payables (Isolated)
          </span>
          <p className="text-2xl font-black text-amber-700 mt-1 font-mono">
            {formatPKR(summary.totalPayable)}
          </p>
          <span className="text-[11px] text-gray-500">Separate from live Supplier payables</span>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-emerald-200 shadow-subtle">
          <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-700 block">
            Historical Receivables (Isolated)
          </span>
          <p className="text-2xl font-black text-emerald-700 mt-1 font-mono">
            {formatPKR(summary.totalReceivable)}
          </p>
          <span className="text-[11px] text-gray-500">Separate from live Customer receivables</span>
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

      {errorBanner && (
        <div className="flex items-center justify-between gap-3 p-3.5 rounded-2xl bg-red-50 border border-red-200 text-red-700 text-xs font-semibold">
          <div className="flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 shrink-0" />
            <span>{errorBanner}</span>
          </div>
          <button type="button" onClick={() => setErrorBanner(null)} className="p-1">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Search & Filters */}
      <div className="bg-white p-4 rounded-2xl border border-brand-muted shadow-subtle flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-gray-400 absolute left-3 top-2.5" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search khata name, party, phone, or register reference..."
            className="w-full pl-9 pr-3 py-2 border border-gray-200 rounded-xl focus:outline-none focus:border-brand-fabric"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={accountTypeFilter}
            onChange={(e) => setAccountTypeFilter(e.target.value)}
            className="px-3 py-2 border border-gray-200 rounded-xl bg-white font-semibold focus:outline-none focus:border-brand-fabric"
          >
            <option value="ALL">All Types</option>
            {KHATA_ACCOUNT_TYPES.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>

          <label className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-gray-200 cursor-pointer font-semibold text-gray-600">
            <input
              type="checkbox"
              checked={showArchived}
              onChange={(e) => setShowArchived(e.target.checked)}
              className="rounded border-gray-300 text-brand-fabric"
            />
            <span>Show Archived</span>
          </label>
        </div>
      </div>

      {/* Khatas List */}
      <div className="bg-white rounded-2xl border border-brand-muted shadow-subtle overflow-hidden">
        {isLoading ? (
          <div className="py-16 text-center text-xs text-gray-400">Loading Khata Register...</div>
        ) : items.length === 0 ? (
          <div className="py-16 text-center space-y-2 px-4">
            <BookOpen className="w-8 h-8 text-gray-300 mx-auto" />
            <p className="text-sm font-semibold text-gray-600">No historical khatas found</p>
            <p className="text-xs text-gray-400">
              Click &quot;Create New Khata&quot; to digitize an old handwritten supplier, customer, or personal ledger.
            </p>
          </div>
        ) : (
          <>
            {/* Desktop Table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead>
                  <tr className="border-b border-gray-100 bg-brand-light/40 text-gray-500 uppercase text-[10px] tracking-wider font-bold">
                    <th className="py-3 px-4">Khata Name / Party</th>
                    <th className="py-3 px-3">Type</th>
                    <th className="py-3 px-3">Reg Ref</th>
                    <th className="py-3 px-3">Entries</th>
                    <th className="py-3 px-3 text-right">Current Balance</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {items.map((k) => {
                    const statusLabel = formatKhataStatusLabel(
                      k.currentBalance,
                      (k.currentBalanceSide || 'SETTLED') as KhataRunningStatus,
                      k.accountType
                    );
                    const isPay = k.currentBalanceSide === 'PAYABLE';
                    const isRec = k.currentBalanceSide === 'RECEIVABLE';

                    return (
                      <tr key={k.id} className={`hover:bg-brand-light/25 ${k.isArchived ? 'opacity-65 bg-gray-50' : ''}`}>
                        <td className="py-3 px-4">
                          <Link
                            href={`/khatas/${k.id}`}
                            className="font-bold text-sm text-brand-deep hover:underline block"
                          >
                            {k.name}
                          </Link>
                          <span className="text-[11px] text-gray-500">
                            {k.partyName}
                            {k.phone ? ` • ${k.phone}` : ''}
                            {k.isArchived && (
                              <span className="ml-2 text-[10px] px-1.5 py-0.5 rounded bg-gray-200 text-gray-700 font-bold uppercase">
                                Archived
                              </span>
                            )}
                          </span>
                        </td>
                        <td className="py-3 px-3">
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-brand-light text-brand-fabric border border-brand-muted">
                            {k.accountType}
                          </span>
                        </td>
                        <td className="py-3 px-3 font-mono text-gray-600">{k.registerRef || '-'}</td>
                        <td className="py-3 px-3 font-mono font-semibold text-gray-700">
                          {k.transactionCount || 0}
                        </td>
                        <td className="py-3 px-3 text-right">
                          <p
                            className={`font-extrabold font-mono text-sm ${
                              isPay ? 'text-amber-700' : isRec ? 'text-emerald-700' : 'text-gray-500'
                            }`}
                          >
                            {formatPKR(Math.abs(k.currentBalance || 0))}
                          </p>
                          <span className="text-[10px] font-semibold text-gray-500">
                            {statusLabel}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-right">
                          <div className="flex items-center justify-end gap-1">
                            <Link
                              href={`/khatas/${k.id}`}
                              className="p-1.5 rounded-lg text-gray-500 hover:text-brand-deep hover:bg-brand-light transition"
                              title="View Khata Register"
                            >
                              <Eye className="w-4 h-4" />
                            </Link>
                            <button
                              type="button"
                              onClick={() => setStatementKhata(k)}
                              className="p-1.5 rounded-lg text-gray-500 hover:text-emerald-700 hover:bg-emerald-50 transition"
                              title="Download / Print / Share Statement PDF"
                            >
                              <FileText className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingKhata(k)}
                              className="p-1.5 rounded-lg text-gray-500 hover:text-brand-fabric hover:bg-brand-light transition"
                              title="Edit Khata"
                            >
                              <Edit className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                archiveMutation.mutate({ id: k.id, isArchived: !k.isArchived })
                              }
                              className="p-1.5 rounded-lg text-gray-500 hover:text-amber-700 hover:bg-amber-50 transition"
                              title={k.isArchived ? 'Restore Khata' : 'Archive Khata'}
                            >
                              {k.isArchived ? (
                                <ArchiveRestore className="w-4 h-4" />
                              ) : (
                                <Archive className="w-4 h-4" />
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeletingKhata(k)}
                              className="p-1.5 rounded-lg text-gray-400 hover:text-red-600 hover:bg-red-50 transition"
                              title="Delete Khata"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile Cards */}
            <div className="md:hidden divide-y divide-gray-100">
              {items.map((k) => {
                const statusLabel = formatKhataStatusLabel(
                  k.currentBalance,
                  (k.currentBalanceSide || 'SETTLED') as KhataRunningStatus,
                  k.accountType
                );
                return (
                  <div key={k.id} className="p-4 space-y-2.5 text-xs">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <Link href={`/khatas/${k.id}`} className="font-bold text-sm text-brand-deep hover:underline">
                          {k.name}
                        </Link>
                        <p className="text-[11px] text-gray-500">
                          {k.partyName} • {k.accountType} {k.registerRef ? `• Ref: ${k.registerRef}` : ''}
                        </p>
                      </div>
                      <div className="text-right">
                        <p className="font-extrabold font-mono text-sm text-brand-charcoal">
                          {formatPKR(Math.abs(k.currentBalance || 0))}
                        </p>
                        <span className="text-[10px] text-gray-500">{statusLabel}</span>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-end gap-1.5 pt-2 border-t border-gray-100">
                      <Link
                        href={`/khatas/${k.id}`}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-brand-deep text-white font-semibold"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        <span>Open</span>
                      </Link>
                      <button
                        type="button"
                        onClick={() => setStatementKhata(k)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-brand-muted bg-white font-semibold"
                      >
                        <FileText className="w-3.5 h-3.5" />
                        <span>PDF</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingKhata(k)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-brand-muted bg-white font-semibold"
                      >
                        <Edit className="w-3.5 h-3.5" />
                        <span>Edit</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        )}
      </div>

      {/* Create / Edit Modal */}
      <KhataAccountModal
        isOpen={isCreateOpen || Boolean(editingKhata)}
        onClose={() => {
          setIsCreateOpen(false);
          setEditingKhata(null);
        }}
        onSuccess={(msg) => {
          queryClient.invalidateQueries({ queryKey: ['khatas'] });
          showFlash(msg);
        }}
        khata={editingKhata}
      />

      {/* Statement PDF Preview / Print / Share Modal */}
      {statementKhata && (
        <LedgerStatementModal
          isOpen={Boolean(statementKhata)}
          onClose={() => setStatementKhata(null)}
          statementKind="HISTORICAL_KHATA"
          entityId={statementKhata.id}
          entityName={statementKhata.name}
        />
      )}

      {/* Delete Khata Confirmation */}
      <ConfirmDeleteModal
        isOpen={Boolean(deletingKhata)}
        onClose={() => setDeletingKhata(null)}
        onConfirm={handleConfirmDelete}
        title="Delete Historical Khata"
        description="Are you sure you want to permanently delete this historical khata and its transaction entries? Note: If you want to keep records read-only, use Archive instead."
        itemIdentifier={deletingKhata?.name || ''}
        consequences={[
          'Removes this independent khata account and all its historical transactions.',
          'Blocked automatically if any balance transfer has already been posted to operational ledgers.',
          'Live inventory, purchases, sales, and other customer/supplier accounts remain untouched.',
        ]}
        confirmButtonText="Delete Khata"
      />
    </div>
  );
}
