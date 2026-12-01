'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { useQuery } from '@tanstack/react-query';
import {
  X,
  Download,
  Printer,
  Share2,
  FileText,
  Calendar,
  MessageCircle,
  CheckCircle2,
  AlertCircle,
  Loader2,
} from 'lucide-react';
import { api, formatApiError } from '@/lib/api';
import { formatPKR } from '@fatani/shared';
import { normalizeWhatsAppNumber, buildWhatsAppLink } from '@/lib/phoneUtils';
import { FATANI_LOGO_BASE64 } from '@/lib/logoBase64';
import {
  LedgerStatementKind,
  LedgerStatementDocumentData,
  generateLedgerPdfBlob,
  mapKhataToStatementData,
  mapSupplierStatementToData,
  mapCustomerStatementToData,
  BusinessDocumentSettings,
} from '@/lib/ledgerPdf';

type PeriodPreset = 'ALL' | 'CURRENT_MONTH' | 'PREVIOUS_MONTH' | 'CURRENT_YEAR' | 'CUSTOM';

interface LedgerStatementModalProps {
  isOpen: boolean;
  onClose: () => void;
  statementKind: LedgerStatementKind;
  entityId: string;
  entityName?: string;
  initialStartDate?: string;
  initialEndDate?: string;
}

function toIsoDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function getPresetDates(preset: PeriodPreset): { start: string; end: string; label: string } {
  const now = new Date();
  if (preset === 'CURRENT_MONTH') {
    const start = new Date(now.getFullYear(), now.getMonth(), 1);
    const end = new Date(now.getFullYear(), now.getMonth() + 1, 0);
    return {
      start: toIsoDate(start),
      end: toIsoDate(end),
      label: `${start.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })}`,
    };
  }
  if (preset === 'PREVIOUS_MONTH') {
    const start = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    const end = new Date(now.getFullYear(), now.getMonth(), 0);
    return {
      start: toIsoDate(start),
      end: toIsoDate(end),
      label: `${start.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })}`,
    };
  }
  if (preset === 'CURRENT_YEAR') {
    const start = new Date(now.getFullYear(), 0, 1);
    const end = new Date(now.getFullYear(), 11, 31);
    return {
      start: toIsoDate(start),
      end: toIsoDate(end),
      label: `Year ${now.getFullYear()}`,
    };
  }
  return { start: '', end: '', label: 'Complete History' };
}

export function LedgerStatementModal({
  isOpen,
  onClose,
  statementKind,
  entityId,
  entityName,
  initialStartDate = '',
  initialEndDate = '',
}: LedgerStatementModalProps) {
  const [preset, setPreset] = useState<PeriodPreset>(
    initialStartDate || initialEndDate ? 'CUSTOM' : 'ALL'
  );
  const [startDate, setStartDate] = useState(initialStartDate);
  const [endDate, setEndDate] = useState(initialEndDate);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [shareNote, setShareNote] = useState<string | null>(null);
  const [canShareFiles, setCanShareFiles] = useState(false);
  const [isExporting, setIsExporting] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setPreset(initialStartDate || initialEndDate ? 'CUSTOM' : 'ALL');
      setStartDate(initialStartDate);
      setEndDate(initialEndDate);
      setStatusMessage(null);
      setShareNote(null);
    }
  }, [isOpen, initialStartDate, initialEndDate]);

  useEffect(() => {
    if (typeof navigator !== 'undefined' && typeof navigator.canShare === 'function') {
      try {
        const testFile = new File(['%PDF'], 'test.pdf', { type: 'application/pdf' });
        setCanShareFiles(navigator.canShare({ files: [testFile] }));
      } catch {
        setCanShareFiles(false);
      }
    }
  }, []);

  const handleSelectPreset = (next: PeriodPreset) => {
    setPreset(next);
    if (next !== 'CUSTOM') {
      const range = getPresetDates(next);
      setStartDate(range.start);
      setEndDate(range.end);
    }
  };

  const { data: settings } = useQuery<BusinessDocumentSettings>({
    queryKey: ['settings'],
    queryFn: () => api.get<BusinessDocumentSettings>('/settings'),
    enabled: isOpen,
  });

  const {
    data: rawStatement,
    isLoading,
    error,
  } = useQuery({
    queryKey: ['ledgerStatement', statementKind, entityId, startDate, endDate],
    queryFn: () => {
      const qs = new URLSearchParams();
      if (startDate) qs.set('startDate', startDate);
      if (endDate) qs.set('endDate', endDate);
      const querySuffix = qs.toString() ? `?${qs.toString()}` : '';

      if (statementKind === 'HISTORICAL_KHATA') {
        return api.get<any>(`/khatas/${entityId}${querySuffix}`);
      }
      if (statementKind === 'SUPPLIER') {
        return api.get<any>(`/suppliers/${entityId}/statement${querySuffix}`);
      }
      return api.get<any>(`/customers/${entityId}/statement${querySuffix}`);
    },
    enabled: isOpen && Boolean(entityId),
  });

  const periodLabel = useMemo(() => {
    if (preset !== 'ALL' && preset !== 'CUSTOM') {
      return getPresetDates(preset).label;
    }
    if (!startDate && !endDate) return 'Complete History';
    const s = startDate ? new Date(startDate).toLocaleDateString('en-GB') : 'Beginning';
    const e = endDate ? new Date(endDate).toLocaleDateString('en-GB') : 'Present';
    return `${s} – ${e}`;
  }, [preset, startDate, endDate]);

  const docData: LedgerStatementDocumentData | null = useMemo(() => {
    if (!rawStatement) return null;
    if (statementKind === 'HISTORICAL_KHATA') {
      return mapKhataToStatementData(rawStatement, settings, periodLabel);
    }
    if (statementKind === 'SUPPLIER') {
      return mapSupplierStatementToData(rawStatement, settings, periodLabel);
    }
    return mapCustomerStatementToData(rawStatement, settings, periodLabel);
  }, [rawStatement, statementKind, settings, periodLabel]);

  if (!isOpen) return null;

  const triggerBlobDownload = (blob: Blob, filename: string) => {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  };

  const handleDownloadPdf = () => {
    if (!docData || isExporting) return;
    setIsExporting(true);
    setShareNote(null);
    try {
      const { blob, filename, pageCount } = generateLedgerPdfBlob(docData);
      triggerBlobDownload(blob, filename);
      setStatusMessage(`Downloaded "${filename}" (${pageCount} page${pageCount > 1 ? 's' : ''}).`);
    } catch (err) {
      setShareNote(formatApiError(err, 'Failed to generate PDF statement'));
    } finally {
      setIsExporting(false);
    }
  };

  const handleNativeShare = async () => {
    if (!docData || isExporting) return;
    setIsExporting(true);
    setShareNote(null);
    try {
      const { blob, filename } = generateLedgerPdfBlob(docData);
      const pdfFile = new File([blob], filename, { type: 'application/pdf' });
      const text = `${docData.documentTitle} for ${docData.party.name} (${docData.periodLabel}) — Closing Balance: ${docData.summary.closingBalanceLabel} (${docData.summary.closingBalanceStatus}).`;

      if (navigator.canShare && navigator.canShare({ files: [pdfFile] })) {
        await navigator.share({
          files: [pdfFile],
          title: docData.documentTitle,
          text,
        });
        setStatusMessage('Shared statement PDF successfully via device share sheet.');
      } else {
        triggerBlobDownload(blob, filename);
        setShareNote(
          'Native file sharing is not supported in this browser — the PDF has been downloaded instead so you can attach it manually.'
        );
      }
    } catch (err: any) {
      if (err?.name !== 'AbortError') {
        const { blob, filename } = generateLedgerPdfBlob(docData);
        triggerBlobDownload(blob, filename);
        setShareNote('Could not open native share sheet; downloaded PDF as fallback.');
      }
    } finally {
      setIsExporting(false);
    }
  };

  const handleWhatsAppShare = () => {
    if (!docData) return;
    const { blob, filename } = generateLedgerPdfBlob(docData);
    triggerBlobDownload(blob, filename);

    const companyName = docData.businessSettings?.businessName || 'Fatani Traders';
    const message =
      `*${companyName.toUpperCase()} — ${docData.documentTitle}*\n` +
      `Party: ${docData.party.name}\n` +
      `Period: ${docData.periodLabel}\n` +
      `Opening Balance: ${docData.summary.openingBalanceLabel}\n` +
      `Total Debit: ${formatPKR(docData.summary.totalDebit)}\n` +
      `Total Credit: ${formatPKR(docData.summary.totalCredit)}\n` +
      `*Closing Balance: ${docData.summary.closingBalanceLabel}* (${docData.summary.closingBalanceStatus})\n\n` +
      `PDF saved as "${filename}". Please attach the downloaded PDF in WhatsApp.`;

    const phoneRes = normalizeWhatsAppNumber(docData.party.phone || undefined);
    const url = buildWhatsAppLink(phoneRes.normalized, message);
    window.open(url, '_blank');
    setShareNote(
      `PDF downloaded (${filename}) and WhatsApp opened with summary text. Browser security requires manually attaching the downloaded PDF in WhatsApp.`
    );
  };

  const handlePrint = () => {
    if (typeof document === 'undefined') return;
    document.body.classList.add('printing-ledger-statement');
    const cleanup = () => {
      document.body.classList.remove('printing-ledger-statement');
      window.removeEventListener('afterprint', cleanup);
    };
    window.addEventListener('afterprint', cleanup);
    window.print();
    setTimeout(cleanup, 3000);
  };

  const biz = docData?.businessSettings || settings || {};
  const companyName = biz.businessName || 'Fatani Traders';
  const showSig = biz.showSignature ?? true;
  const showStamp = biz.showStamp ?? true;

  if (typeof document === 'undefined') return null;

  return createPortal(
    <div
      id="ledger-statement-modal-portal"
      className="fixed inset-0 z-50 flex items-center justify-center bg-brand-deep/75 backdrop-blur-sm p-2 sm:p-4 overflow-y-auto print:bg-white print:p-0 print:static print:block"
    >
      <div className="bg-white w-full max-w-5xl rounded-3xl shadow-2xl border border-brand-muted overflow-hidden my-auto max-h-[95vh] flex flex-col print:max-h-none print:shadow-none print:border-0 print:rounded-none">
        {/* Top Modal Controls (hidden on print) */}
        <div className="no-print px-4 sm:px-6 py-4 border-b border-gray-100 bg-brand-light/50 flex flex-col gap-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-brand-deep text-white flex items-center justify-center shrink-0">
                <FileText className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <h2 className="text-sm sm:text-base font-extrabold text-brand-charcoal truncate">
                  Statement Preview — {entityName || docData?.party.name || 'Account'}
                </h2>
                <p className="text-[11px] text-gray-500">
                  A4 Portrait Accounting Statement • Auto-paginated PDF &amp; Print
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-xl text-gray-400 hover:text-gray-700 hover:bg-white"
              aria-label="Close statement preview"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Date Range Filter Bar */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  ['ALL', 'Complete History'],
                  ['CURRENT_MONTH', 'Current Month'],
                  ['PREVIOUS_MONTH', 'Previous Month'],
                  ['CURRENT_YEAR', 'Current Year'],
                  ['CUSTOM', 'Custom Range'],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => handleSelectPreset(key)}
                  className={`px-2.5 py-1.5 rounded-lg font-semibold transition border ${
                    preset === key
                      ? 'bg-brand-deep text-white border-brand-deep'
                      : 'bg-white text-gray-600 border-brand-muted hover:bg-brand-light'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {preset === 'CUSTOM' && (
              <div className="flex flex-wrap items-center gap-2">
                <div className="flex items-center gap-1">
                  <Calendar className="w-3.5 h-3.5 text-gray-400" />
                  <input
                    type="date"
                    value={startDate}
                    onChange={(e) => setStartDate(e.target.value)}
                    className="px-2 py-1 rounded-lg border border-brand-muted bg-white text-xs font-medium"
                  />
                </div>
                <span className="text-gray-400">to</span>
                <input
                  type="date"
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                  className="px-2 py-1 rounded-lg border border-brand-muted bg-white text-xs font-medium"
                />
              </div>
            )}
          </div>

          {/* Action Buttons */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={!docData || isExporting}
                onClick={handleDownloadPdf}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-brand-deep hover:bg-brand-fabric text-white text-xs font-bold shadow-sm active:scale-95 transition disabled:opacity-50"
              >
                {isExporting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
                <span>Download PDF</span>
              </button>

              <button
                type="button"
                disabled={!docData}
                onClick={handlePrint}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white hover:bg-brand-light text-brand-charcoal border border-brand-muted text-xs font-semibold transition disabled:opacity-50"
              >
                <Printer className="w-4 h-4" />
                <span>Print Statement</span>
              </button>

              {canShareFiles && (
                <button
                  type="button"
                  disabled={!docData || isExporting}
                  onClick={handleNativeShare}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold transition disabled:opacity-50"
                >
                  <Share2 className="w-4 h-4" />
                  <span>Share PDF</span>
                </button>
              )}

              <button
                type="button"
                disabled={!docData || isExporting}
                onClick={handleWhatsAppShare}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold transition disabled:opacity-50"
              >
                <MessageCircle className="w-4 h-4" />
                <span>WhatsApp + PDF</span>
              </button>
            </div>

            {docData && (
              <span className="text-[11px] font-semibold text-gray-500">
                {docData.rows.length} entr{docData.rows.length === 1 ? 'y' : 'ies'} in period
              </span>
            )}
          </div>

          {statusMessage && (
            <div className="flex items-center gap-2 p-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs font-semibold">
              <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
              <span>{statusMessage}</span>
            </div>
          )}
          {shareNote && (
            <div className="flex items-center gap-2 p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs font-medium">
              <AlertCircle className="w-4 h-4 text-amber-700 shrink-0" />
              <span>{shareNote}</span>
            </div>
          )}
        </div>

        {/* Scrollable A4 Statement Preview Sheet */}
        <div className="flex-1 overflow-y-auto p-3 sm:p-6 bg-gray-100 print:bg-white print:p-0 print:overflow-visible">
          {isLoading ? (
            <div className="py-20 flex flex-col items-center gap-3">
              <Loader2 className="w-7 h-7 animate-spin text-brand-fabric" />
              <p className="text-xs font-semibold text-gray-500 uppercase tracking-wider">
                Loading Statement Records...
              </p>
            </div>
          ) : error || !docData ? (
            <div className="p-6 bg-red-50 border border-red-200 rounded-2xl text-red-700 text-sm">
              {formatApiError(error, 'Failed to load statement data')}
            </div>
          ) : (
            <div className="bg-white mx-auto max-w-[210mm] p-5 sm:p-8 rounded-2xl shadow-md border border-gray-200 print:shadow-none print:border-0 print:rounded-none print:p-2 space-y-5 text-brand-charcoal">
              {/* Top Accent */}
              <div className="h-1.5 bg-brand-deep rounded-full print:bg-black" />

              {/* Header */}
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 border-b border-gray-200 pb-4">
                <div className="flex items-start gap-3.5">
                  <img
                    src={biz.logoDataUrl || FATANI_LOGO_BASE64}
                    alt={companyName}
                    className="w-16 h-16 object-contain shrink-0 rounded-lg"
                  />
                  <div>
                    <h1 className="text-lg sm:text-xl font-black uppercase tracking-wide text-brand-deep">
                      {companyName}
                    </h1>
                    {biz.tagline && (
                      <p className="text-xs font-semibold text-brand-fabric">{biz.tagline}</p>
                    )}
                    {biz.address && (
                      <p className="text-[11px] text-gray-600 mt-0.5">{biz.address}</p>
                    )}
                    <p className="text-[11px] text-gray-600">
                      {[
                        biz.phone ? `Tel: ${biz.phone}` : null,
                        biz.whatsappNumber ? `WA: ${biz.whatsappNumber}` : null,
                        biz.email ? `Email: ${biz.email}` : null,
                      ]
                        .filter(Boolean)
                        .join(' | ')}
                    </p>
                  </div>
                </div>

                <div className="sm:text-right shrink-0">
                  <div className="inline-block px-3 py-1.5 rounded-lg bg-brand-deep text-white text-[11px] font-bold tracking-wider">
                    {docData.documentTitle}
                  </div>
                  <p className="text-xs font-semibold text-gray-700 mt-2">
                    Ref: <span className="font-mono">{docData.statementRef}</span>
                  </p>
                  <p className="text-[11px] text-gray-500">
                    Generated: {(docData.generatedAt || new Date()).toLocaleDateString('en-GB')}
                  </p>
                </div>
              </div>

              {/* Party Info Grid */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 bg-brand-light/40 border border-brand-muted rounded-xl p-4 text-xs">
                <div className="space-y-1">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-brand-deep">
                    Account / Party Details
                  </p>
                  <p className="font-extrabold text-sm text-brand-charcoal">{docData.party.name}</p>
                  {docData.party.subName && (
                    <p className="text-gray-600 font-medium">{docData.party.subName}</p>
                  )}
                  <p className="text-gray-600">Type: {docData.party.accountTypeLabel}</p>
                  {docData.party.phone && <p className="text-gray-600">Phone: {docData.party.phone}</p>}
                  {docData.party.address && <p className="text-gray-600">Address: {docData.party.address}</p>}
                </div>

                <div className="space-y-1 sm:text-right">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-brand-deep">
                    Statement Scope
                  </p>
                  <p className="text-gray-700">
                    Reference: <strong className="font-mono">{docData.party.reference || '-'}</strong>
                  </p>
                  <p className="text-gray-700">
                    Period: <strong>{docData.periodLabel}</strong>
                  </p>
                  <p className="text-gray-700">
                    Opening Balance: <strong>{docData.openingBalanceLabel}</strong>
                  </p>
                </div>
              </div>

              {/* Ledger Table */}
              <div className="overflow-x-auto border border-gray-200 rounded-xl">
                <table className="w-full text-xs border-collapse">
                  <thead>
                    <tr className="bg-brand-deep text-white text-[10px] uppercase tracking-wider font-bold">
                      <th className="py-2.5 px-3 text-left">Date</th>
                      <th className="py-2.5 px-3 text-left">Particulars</th>
                      <th className="py-2.5 px-3 text-left">Reference</th>
                      <th className="py-2.5 px-3 text-right">Debit (PKR)</th>
                      <th className="py-2.5 px-3 text-right">Credit (PKR)</th>
                      <th className="py-2.5 px-3 text-right">Balance (PKR)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-200">
                    <tr className="bg-emerald-50/50 font-semibold text-brand-deep">
                      <td className="py-2 px-3">-</td>
                      <td className="py-2 px-3">Opening / Brought Forward Balance</td>
                      <td className="py-2 px-3 font-mono">B/F</td>
                      <td className="py-2 px-3 text-right">-</td>
                      <td className="py-2 px-3 text-right">-</td>
                      <td className="py-2 px-3 text-right font-mono">{docData.openingBalanceLabel}</td>
                    </tr>

                    {docData.rows.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="py-8 text-center text-gray-400 italic">
                          No transactions recorded during this period.
                        </td>
                      </tr>
                    ) : (
                      docData.rows.map((row, idx) => (
                        <tr key={row.id} className={idx % 2 === 1 ? 'bg-gray-50/70' : 'bg-white'}>
                          <td className="py-2 px-3 whitespace-nowrap text-gray-600 align-top">
                            {new Date(row.date).toLocaleDateString('en-GB', {
                              day: '2-digit',
                              month: 'short',
                              year: 'numeric',
                            })}
                          </td>
                          <td className="py-2 px-3 align-top">
                            <p className="font-semibold text-brand-charcoal">{row.particulars}</p>
                            {row.subDetails && (
                              <p className="text-[10px] text-gray-500 mt-0.5">{row.subDetails}</p>
                            )}
                          </td>
                          <td className="py-2 px-3 font-mono text-gray-600 align-top">{row.reference}</td>
                          <td className="py-2 px-3 text-right font-mono align-top">
                            {row.debit > 0
                              ? row.debit.toLocaleString('en-PK', { minimumFractionDigits: 2 })
                              : '-'}
                          </td>
                          <td className="py-2 px-3 text-right font-mono align-top">
                            {row.credit > 0
                              ? row.credit.toLocaleString('en-PK', { minimumFractionDigits: 2 })
                              : '-'}
                          </td>
                          <td className="py-2 px-3 text-right font-bold font-mono text-brand-deep align-top whitespace-nowrap">
                            {row.balanceLabel}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>

              {/* Financial Summary */}
              <div className="border border-brand-deep/30 bg-brand-light/40 rounded-xl p-4">
                <p className="text-[10px] font-bold uppercase tracking-wider text-brand-deep mb-2.5">
                  Financial Summary
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs items-center">
                  <div className="space-y-1">
                    <p>Opening Balance: <strong>{docData.summary.openingBalanceLabel}</strong></p>
                    <p>{docData.summary.primaryVolumeLabel}: <strong>{formatPKR(docData.summary.primaryVolumeAmount)}</strong></p>
                    <p>Total Payments: <strong>{formatPKR(docData.summary.totalPayments)}</strong></p>
                  </div>
                  <div className="space-y-1">
                    <p>Total Returns: <strong>{formatPKR(docData.summary.totalReturns)}</strong></p>
                    <p>Total Adjustments: <strong>{formatPKR(docData.summary.totalAdjustments)}</strong></p>
                    <p>Total Debit / Credit: <strong>{formatPKR(docData.summary.totalDebit)}</strong> / <strong>{formatPKR(docData.summary.totalCredit)}</strong></p>
                  </div>
                  <div className="p-3 rounded-xl bg-brand-deep text-white">
                    <p className="text-[10px] uppercase tracking-wider text-brand-light/80 font-bold">
                      {docData.summary.closingBalanceStatus}
                    </p>
                    <p className="text-lg font-black font-mono mt-0.5">
                      {docData.summary.closingBalanceLabel}
                    </p>
                  </div>
                </div>
              </div>

              {/* Signature & Stamp Footer Area */}
              {(showSig || showStamp) && (
                <div className="grid grid-cols-3 gap-4 pt-6 border-t border-gray-200 items-end text-xs">
                  <div>
                    {showSig && (
                      <>
                        {biz.authorizedSignatureDataUrl && (
                          <img
                            src={biz.authorizedSignatureDataUrl}
                            alt="Authorized Signature"
                            className="h-12 object-contain mb-1"
                          />
                        )}
                        <div className="border-t border-gray-400 pt-1">
                          <p className="font-bold text-brand-charcoal">
                            {biz.authorizedPersonName || 'Authorized Signature'}
                          </p>
                          {biz.authorizedPersonName && (
                            <p className="text-[10px] text-gray-500">Authorized Signatory</p>
                          )}
                        </div>
                      </>
                    )}
                  </div>

                  <div className="flex flex-col items-center">
                    {showStamp && (
                      <>
                        {biz.companyStampDataUrl ? (
                          <img
                            src={biz.companyStampDataUrl}
                            alt="Company Stamp"
                            className="h-14 object-contain mb-1"
                          />
                        ) : (
                          <div className="w-24 h-14 border border-dashed border-gray-300 rounded-lg mb-1" />
                        )}
                        <p className="text-[10px] font-bold text-gray-500 uppercase">Company Stamp</p>
                      </>
                    )}
                  </div>

                  <div className="text-right">
                    <div className="border-t border-gray-400 pt-1">
                      <p className="font-bold text-brand-charcoal">Party / Receiver Signature</p>
                    </div>
                  </div>
                </div>
              )}

              {/* Bottom Note */}
              <div className="border-t border-gray-200 pt-2.5 flex flex-col sm:flex-row justify-between gap-1 text-[10px] text-gray-500">
                <span>
                  {biz.documentFooterText ||
                    `This is a system-generated ledger statement by ${companyName}.`}
                </span>
                <span>{companyName} • Preview</span>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}
