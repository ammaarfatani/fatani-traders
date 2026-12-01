import jsPDF from 'jspdf';
import {
  formatPKR,
  formatWeightDetailed,
  roundMoney,
  KHATA_TRANSACTION_TYPE_LABELS,
  KHATA_PAYMENT_METHOD_LABELS,
  KhataTransactionType,
  KhataPaymentMethod,
  formatKhataStatusLabel,
  KhataRunningStatus,
} from '@fatani/shared';
import { FATANI_LOGO_BASE64 } from './logoBase64';

export type LedgerStatementKind = 'HISTORICAL_KHATA' | 'SUPPLIER' | 'CUSTOMER';

export interface LedgerStatementRow {
  id: string;
  date: string | Date;
  particulars: string;
  subDetails?: string;
  reference: string;
  debit: number;
  credit: number;
  runningBalance: number;
  balanceLabel: string;
}

export interface BusinessDocumentSettings {
  businessName?: string | null;
  tagline?: string | null;
  phone?: string | null;
  whatsappNumber?: string | null;
  email?: string | null;
  address?: string | null;
  ntnOrTaxNumber?: string | null;
  logoDataUrl?: string | null;
  authorizedPersonName?: string | null;
  authorizedSignatureDataUrl?: string | null;
  companyStampDataUrl?: string | null;
  documentFooterText?: string | null;
  showSignature?: boolean;
  showStamp?: boolean;
}

export interface LedgerStatementDocumentData {
  statementKind: LedgerStatementKind;
  documentTitle: string;
  statementRef: string;
  generatedAt?: Date;
  party: {
    name: string;
    accountTypeLabel: string;
    subName?: string | null;
    phone?: string | null;
    address?: string | null;
    reference?: string | null;
  };
  periodLabel: string;
  openingBalance: number;
  openingBalanceLabel: string;
  rows: LedgerStatementRow[];
  summary: {
    openingBalance: number;
    openingBalanceLabel: string;
    primaryVolumeLabel: string;
    primaryVolumeAmount: number;
    totalPayments: number;
    totalReturns: number;
    totalAdjustments: number;
    totalDebit: number;
    totalCredit: number;
    closingBalance: number;
    closingBalanceLabel: string;
    closingBalanceStatus: string;
  };
  businessSettings?: BusinessDocumentSettings | null;
  notes?: string | null;
}

function sanitizeFilenamePart(value: string): string {
  const cleaned = (value || 'Party')
    .trim()
    .replace(/[^a-zA-Z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return cleaned || 'Account';
}

export function buildLedgerPdfFilename(
  kind: LedgerStatementKind,
  partyName: string,
  date: Date = new Date()
): string {
  const dateStr = date.toISOString().split('T')[0];
  const safeParty = sanitizeFilenamePart(partyName);
  const base =
    kind === 'HISTORICAL_KHATA'
      ? 'Fatani-Traders-Historical-Khata-Statement'
      : kind === 'SUPPLIER'
      ? 'Fatani-Traders-Supplier-Statement'
      : 'Fatani-Traders-Customer-Statement';
  return `${base}-${safeParty}-${dateStr}.pdf`;
}

function formatShortDate(raw: string | Date): string {
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return '-';
  return d.toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

function fmtMoneyCell(value: number): string {
  return roundMoney(value).toLocaleString('en-PK', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function inferImageFormat(dataUrl: string): 'PNG' | 'JPEG' {
  if (/^data:image\/jpe?g/i.test(dataUrl)) return 'JPEG';
  return 'PNG';
}

function safeAddImage(
  doc: jsPDF,
  dataUrl: string | null | undefined,
  x: number,
  y: number,
  w: number,
  h: number
) {
  if (!dataUrl || !dataUrl.startsWith('data:image/')) return;
  try {
    doc.addImage(dataUrl, inferImageFormat(dataUrl), x, y, w, h, undefined, 'FAST');
  } catch {
    // Skip corrupt custom images gracefully without failing PDF export
  }
}

function shortSideTag(side: KhataRunningStatus | string): string {
  if (side === 'SETTLED') return 'NIL';
  return side === 'PAYABLE' ? 'Payable' : 'Receivable';
}

export function mapKhataToStatementData(
  khata: any,
  settings?: BusinessDocumentSettings | null,
  periodLabel: string = 'Complete History'
): LedgerStatementDocumentData {
  const summary = khata.statementSummary || {};
  const openBal = summary.openingBalance ?? 0;
  const openSide = (summary.openingBalanceSide || 'SETTLED') as KhataRunningStatus;
  const closeBal = summary.closingBalance ?? khata.currentBalance ?? 0;
  const closeSide = (summary.closingBalanceSide || khata.currentBalanceSide || 'SETTLED') as KhataRunningStatus;

  const rows: LedgerStatementRow[] = (khata.transactions || []).map((t: any) => {
    const typeLabel =
      KHATA_TRANSACTION_TYPE_LABELS[t.type as KhataTransactionType] || t.type;
    const subParts: string[] = [typeLabel];
    if (t.fabricName) subParts.push(`Fabric: ${t.fabricName}`);
    if (t.weightGrams) subParts.push(`Wt: ${formatWeightDetailed(t.weightGrams)}`);
    if (t.ratePerKg) subParts.push(`@ ${formatPKR(t.ratePerKg)}/KG`);
    if (t.paymentMethod) {
      subParts.push(
        KHATA_PAYMENT_METHOD_LABELS[t.paymentMethod as KhataPaymentMethod] || t.paymentMethod
      );
    }

    return {
      id: t.id,
      date: t.date,
      particulars: t.particulars || typeLabel,
      subDetails: subParts.join(' • '),
      reference: t.folioNumber || '-',
      debit: roundMoney(t.debit || 0),
      credit: roundMoney(t.credit || 0),
      runningBalance: roundMoney(t.runningBalance || 0),
      balanceLabel: `${fmtMoneyCell(Math.abs(t.runningBalance || 0))} ${shortSideTag(t.balanceSide)}`,
    };
  });

  const isSupplier = khata.accountType === 'SUPPLIER';
  const isCustomer = khata.accountType === 'CUSTOMER';
  const primaryVol = isSupplier
    ? summary.totalPurchases || 0
    : isCustomer
    ? summary.totalSales || 0
    : roundMoney((summary.totalPurchases || 0) + (summary.totalSales || 0));

  const primaryLabel = isSupplier
    ? 'Total Historical Purchases'
    : isCustomer
    ? 'Total Historical Sales'
    : 'Total Purchases / Sales';

  const statusText = formatKhataStatusLabel(closeBal, closeSide, khata.accountType);

  return {
    statementKind: 'HISTORICAL_KHATA',
    documentTitle: 'HISTORICAL KHATA ACCOUNT STATEMENT',
    statementRef: `KHATA-${khata.registerRef || String(khata.id).slice(-6).toUpperCase()}`,
    generatedAt: new Date(),
    party: {
      name: khata.name,
      accountTypeLabel: `Historical ${khata.accountType} Register`,
      subName: khata.partyName && khata.partyName !== khata.name ? `Party: ${khata.partyName}` : null,
      phone: khata.phone,
      address: khata.address,
      reference: khata.registerRef || `ID-${String(khata.id).slice(-6).toUpperCase()}`,
    },
    periodLabel,
    openingBalance: openBal,
    openingBalanceLabel: `${formatPKR(Math.abs(openBal))} (${shortSideTag(openSide)})`,
    rows,
    summary: {
      openingBalance: openBal,
      openingBalanceLabel: `${formatPKR(Math.abs(openBal))} (${shortSideTag(openSide)})`,
      primaryVolumeLabel: primaryLabel,
      primaryVolumeAmount: primaryVol,
      totalPayments: summary.totalPayments || 0,
      totalReturns: summary.totalReturns || 0,
      totalAdjustments: summary.totalAdjustments || 0,
      totalDebit: summary.totalDebit || 0,
      totalCredit: summary.totalCredit || 0,
      closingBalance: closeBal,
      closingBalanceLabel: formatPKR(Math.abs(closeBal)),
      closingBalanceStatus: statusText,
    },
    businessSettings: settings,
    notes: khata.notes,
  };
}

export function mapSupplierStatementToData(
  statement: any,
  settings?: BusinessDocumentSettings | null,
  periodLabel: string = 'Complete History'
): LedgerStatementDocumentData {
  const sup = statement.supplier;
  const totals = statement.totals || {};
  const openBal = totals.openingBalance || 0;
  const closeBal = totals.closingBalance ?? sup.currentBalance ?? 0;

  const openTag = openBal === 0 ? 'NIL' : openBal > 0 ? 'Payable' : 'Advance';
  const closeStatus =
    closeBal === 0
      ? 'Settled (NIL)'
      : closeBal > 0
      ? 'Final Payable Amount (You Owe Supplier)'
      : 'Advance Paid to Supplier';

  const rows: LedgerStatementRow[] = (statement.entries || []).map((e: any) => {
    const rb = roundMoney(e.runningBalance || 0);
    const rbTag = rb === 0 ? 'NIL' : rb > 0 ? 'Pay' : 'Adv';
    return {
      id: e.id,
      date: e.date,
      particulars: e.description || e.type,
      subDetails: `Entry Type: ${e.type}`,
      reference: e.referenceNumber || e.referenceId || '-',
      debit: roundMoney(e.debit || 0),
      credit: roundMoney(e.credit || 0),
      runningBalance: rb,
      balanceLabel: `${fmtMoneyCell(Math.abs(rb))} ${rbTag}`,
    };
  });

  return {
    statementKind: 'SUPPLIER',
    documentTitle: 'SUPPLIER LEDGER STATEMENT (KHATA)',
    statementRef: `SUP-${String(sup.id).slice(-6).toUpperCase()}`,
    generatedAt: new Date(),
    party: {
      name: sup.name,
      accountTypeLabel: 'Operational Fabric Supplier',
      subName: sup.companyName || null,
      phone: sup.phone,
      address: sup.address,
      reference: `SUP-${String(sup.id).slice(-6).toUpperCase()}`,
    },
    periodLabel,
    openingBalance: openBal,
    openingBalanceLabel: `${formatPKR(Math.abs(openBal))} (${openTag})`,
    rows,
    summary: {
      openingBalance: openBal,
      openingBalanceLabel: `${formatPKR(Math.abs(openBal))} (${openTag})`,
      primaryVolumeLabel: 'Total Purchases',
      primaryVolumeAmount: totals.totalPurchases || 0,
      totalPayments: totals.totalPayments || 0,
      totalReturns: totals.totalReturns || 0,
      totalAdjustments: totals.totalAdjustments || 0,
      totalDebit: totals.totalDebit || 0,
      totalCredit: totals.totalCredit || 0,
      closingBalance: closeBal,
      closingBalanceLabel: formatPKR(Math.abs(closeBal)),
      closingBalanceStatus: closeStatus,
    },
    businessSettings: settings,
  };
}

export function mapCustomerStatementToData(
  statement: any,
  settings?: BusinessDocumentSettings | null,
  periodLabel: string = 'Complete History'
): LedgerStatementDocumentData {
  const cust = statement.customer;
  const totals = statement.totals || {};
  const openBal = totals.openingBalance || 0;
  const closeBal = totals.closingBalance ?? cust.currentBalance ?? 0;

  const openTag = openBal === 0 ? 'NIL' : openBal > 0 ? 'Receivable' : 'Advance';
  const closeStatus =
    closeBal === 0
      ? 'Settled (NIL)'
      : closeBal > 0
      ? 'Final Receivable Amount (Customer Owes)'
      : 'Advance Credit Held (Amanat)';

  const rows: LedgerStatementRow[] = (statement.entries || []).map((e: any) => {
    const rb = roundMoney(e.runningBalance || 0);
    const rbTag = rb === 0 ? 'NIL' : rb > 0 ? 'Rec' : 'Adv';
    return {
      id: e.id,
      date: e.date,
      particulars: e.description || e.type,
      subDetails: `Entry Type: ${e.type}`,
      reference: e.referenceNumber || e.referenceId || '-',
      debit: roundMoney(e.debit || 0),
      credit: roundMoney(e.credit || 0),
      runningBalance: rb,
      balanceLabel: `${fmtMoneyCell(Math.abs(rb))} ${rbTag}`,
    };
  });

  return {
    statementKind: 'CUSTOMER',
    documentTitle: 'CUSTOMER LEDGER STATEMENT (KHATA)',
    statementRef: `CUS-${String(cust.id).slice(-6).toUpperCase()}`,
    generatedAt: new Date(),
    party: {
      name: cust.name,
      accountTypeLabel: 'Customer Trade Account',
      subName: cust.shopName || null,
      phone: cust.phone,
      address: cust.address,
      reference: `CUS-${String(cust.id).slice(-6).toUpperCase()}`,
    },
    periodLabel,
    openingBalance: openBal,
    openingBalanceLabel: `${formatPKR(Math.abs(openBal))} (${openTag})`,
    rows,
    summary: {
      openingBalance: openBal,
      openingBalanceLabel: `${formatPKR(Math.abs(openBal))} (${openTag})`,
      primaryVolumeLabel: 'Total Sales Billed',
      primaryVolumeAmount: totals.totalSales || 0,
      totalPayments: totals.totalPayments || 0,
      totalReturns: totals.totalReturns || 0,
      totalAdjustments: totals.totalAdjustments || 0,
      totalDebit: totals.totalDebit || 0,
      totalCredit: totals.totalCredit || 0,
      closingBalance: closeBal,
      closingBalanceLabel: formatPKR(Math.abs(closeBal)),
      closingBalanceStatus: closeStatus,
    },
    businessSettings: settings,
  };
}

/**
 * Generates an official A4 Portrait PDF statement using crisp vector tables,
 * repeated column headers across pages, auto text wrapping, and accurate page numbering.
 */
export function generateLedgerPdfBlob(data: LedgerStatementDocumentData): {
  blob: Blob;
  filename: string;
  pageCount: number;
} {
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  const pageWidth = 210;
  const pageHeight = 297;
  const margin = 12;
  const contentWidth = pageWidth - margin * 2; // 186mm
  const footerReserved = 18;
  const maxY = pageHeight - footerReserved;

  const biz = data.businessSettings || {};
  const companyName = (biz.businessName || 'Fatani Traders').trim();
  const tagline = (biz.tagline || 'Wholesale Fabric & Textile Trading').trim();
  const address = (biz.address || '').trim();
  const phoneLineParts: string[] = [];
  if (biz.phone) phoneLineParts.push(`Tel: ${biz.phone}`);
  if (biz.whatsappNumber) phoneLineParts.push(`WhatsApp: ${biz.whatsappNumber}`);
  if (biz.email) phoneLineParts.push(`Email: ${biz.email}`);
  const contactLine = phoneLineParts.join('  |  ');
  const logoSrc = biz.logoDataUrl || FATANI_LOGO_BASE64;
  const genDate = data.generatedAt || new Date();

  const DEEP_GREEN: [number, number, number] = [23, 47, 53]; // #172F35
  const FABRIC_GREEN: [number, number, number] = [40, 97, 108]; // #28616C
  const LIGHT_TINT: [number, number, number] = [244, 247, 246];
  const DARK_TEXT: [number, number, number] = [20, 24, 31];
  const MUTED_TEXT: [number, number, number] = [90, 101, 115];
  const BORDER_GRAY: [number, number, number] = [203, 213, 225];

  // Column x-offsets and widths (sum = 186mm)
  const colDate = { x: margin, w: 22 };
  const colPart = { x: margin + 22, w: 68 };
  const colRef = { x: margin + 90, w: 24 };
  const colDebit = { x: margin + 114, w: 23 };
  const colCredit = { x: margin + 137, w: 23 };
  const colBal = { x: margin + 160, w: 26 };

  let y = margin;

  // 1. HEADER SECTION
  doc.setFillColor(...DEEP_GREEN);
  doc.rect(margin, y, contentWidth, 1.5, 'F');
  y += 4;

  safeAddImage(doc, logoSrc, margin, y, 18, 18);

  const infoX = margin + 21;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.setTextColor(...DEEP_GREEN);
  doc.text(companyName.toUpperCase(), infoX, y + 5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(...FABRIC_GREEN);
  doc.text(tagline, infoX, y + 9.5);

  doc.setTextColor(...MUTED_TEXT);
  doc.setFontSize(8);
  let headerLeftY = y + 13.5;
  if (address) {
    const addrLines = doc.splitTextToSize(address, 95);
    doc.text(addrLines, infoX, headerLeftY);
    headerLeftY += addrLines.length * 3.4;
  }
  if (contactLine) {
    const contactLines = doc.splitTextToSize(contactLine, 95);
    doc.text(contactLines, infoX, headerLeftY);
    headerLeftY += contactLines.length * 3.4;
  }
  if (biz.ntnOrTaxNumber) {
    doc.text(`NTN / Tax ID: ${biz.ntnOrTaxNumber}`, infoX, headerLeftY);
    headerLeftY += 3.4;
  }

  // Top-right Title Box
  doc.setFillColor(...DEEP_GREEN);
  doc.roundedRect(margin + 118, y, 68, 8, 1.5, 1.5, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.2);
  doc.setTextColor(255, 255, 255);
  doc.text(data.documentTitle, margin + 152, y + 5.2, { align: 'center', maxWidth: 64 });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(...DARK_TEXT);
  doc.text(`Ref #: ${data.statementRef}`, margin + contentWidth, y + 12.5, { align: 'right' });
  doc.text(
    `Generated: ${formatShortDate(genDate)}`,
    margin + contentWidth,
    y + 16.5,
    { align: 'right' }
  );

  y = Math.max(y + 20, headerLeftY + 2);
  doc.setDrawColor(...BORDER_GRAY);
  doc.setLineWidth(0.35);
  doc.line(margin, y, margin + contentWidth, y);
  y += 4;

  // 2. PARTY INFORMATION BOX
  doc.setFillColor(...LIGHT_TINT);
  doc.setDrawColor(...BORDER_GRAY);
  const leftPartyLines: string[] = [
    data.party.name,
    ...(data.party.subName ? [data.party.subName] : []),
    `Type: ${data.party.accountTypeLabel}`,
    ...(data.party.phone ? [`Phone: ${data.party.phone}`] : []),
    ...(data.party.address ? [`Address: ${data.party.address}`] : []),
  ];
  const rightPartyLines: string[] = [
    `Reference: ${data.party.reference || '-'}`,
    `Statement Period: ${data.periodLabel}`,
    `Opening Balance: ${data.openingBalanceLabel}`,
    `Total Entries: ${data.rows.length}`,
  ];
  const wrappedLeft = doc.splitTextToSize(leftPartyLines.join('\n'), 98);
  const wrappedRight = doc.splitTextToSize(rightPartyLines.join('\n'), 76);
  const boxHeight = Math.max(20, Math.max(wrappedLeft.length, wrappedRight.length) * 3.9 + 6);

  doc.roundedRect(margin, y, contentWidth, boxHeight, 1.5, 1.5, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(...DEEP_GREEN);
  doc.text('ACCOUNT / PARTY DETAILS', margin + 3.5, y + 4.8);
  doc.text('STATEMENT SCOPE', margin + 106, y + 4.8);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(...DARK_TEXT);
  doc.text(wrappedLeft, margin + 3.5, y + 9.2);
  doc.text(wrappedRight, margin + 106, y + 9.2);

  y += boxHeight + 5;

  // Helper: Draw Table Header (Repeated across pages)
  const drawTableHeader = () => {
    doc.setFillColor(...DEEP_GREEN);
    doc.rect(margin, y, contentWidth, 7.5, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.8);
    doc.setTextColor(255, 255, 255);
    const ty = y + 5;
    doc.text('Date', colDate.x + 2, ty);
    doc.text('Particulars / Description', colPart.x + 2, ty);
    doc.text('Reference', colRef.x + 2, ty);
    doc.text('Debit (PKR)', colDebit.x + colDebit.w - 2, ty, { align: 'right' });
    doc.text('Credit (PKR)', colCredit.x + colCredit.w - 2, ty, { align: 'right' });
    doc.text('Balance (PKR)', colBal.x + colBal.w - 1.5, ty, { align: 'right' });
    y += 7.5;
  };

  const drawContinuationHeader = () => {
    y = margin;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.setTextColor(...DEEP_GREEN);
    doc.text(`${companyName} — ${data.party.name}`, margin, y + 4);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(...MUTED_TEXT);
    doc.text(`Ref: ${data.statementRef}  |  ${data.periodLabel}`, margin + contentWidth, y + 4, {
      align: 'right',
    });
    y += 7;
    drawTableHeader();
  };

  drawTableHeader();

  // Opening balance bring-forward row
  doc.setFillColor(238, 244, 243);
  doc.rect(margin, y, contentWidth, 6.8, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.6);
  doc.setTextColor(...DEEP_GREEN);
  doc.text('-', colDate.x + 2, y + 4.5);
  doc.text('Opening / Brought Forward Balance', colPart.x + 2, y + 4.5);
  doc.text('B/F', colRef.x + 2, y + 4.5);
  doc.text(data.openingBalanceLabel, colBal.x + colBal.w - 1.5, y + 4.5, { align: 'right' });
  y += 6.8;

  // 3. TRANSACTION ROWS (Auto wrapping + Auto Pagination + Repeated Header)
  if (data.rows.length === 0) {
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(8.5);
    doc.setTextColor(...MUTED_TEXT);
    doc.text('No transactions recorded for this statement period.', margin + contentWidth / 2, y + 8, {
      align: 'center',
    });
    y += 14;
  } else {
    data.rows.forEach((row, index) => {
      const mainLines = doc.splitTextToSize(row.particulars || '-', colPart.w - 4);
      const subLines = row.subDetails
        ? doc.splitTextToSize(row.subDetails, colPart.w - 4)
        : [];
      const refLines = doc.splitTextToSize(row.reference || '-', colRef.w - 3);
      const textHeight = mainLines.length * 3.6 + subLines.length * 3.1;
      const refHeight = refLines.length * 3.6;
      const rowHeight = Math.max(7.2, Math.max(textHeight, refHeight) + 3);

      if (y + rowHeight > maxY) {
        doc.addPage();
        drawContinuationHeader();
      }

      if (index % 2 === 1) {
        doc.setFillColor(249, 250, 251);
        doc.rect(margin, y, contentWidth, rowHeight, 'F');
      }

      doc.setDrawColor(226, 232, 240);
      doc.setLineWidth(0.2);
      doc.line(margin, y + rowHeight, margin + contentWidth, y + rowHeight);

      const baseY = y + 4.3;
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.6);
      doc.setTextColor(...DARK_TEXT);
      doc.text(formatShortDate(row.date), colDate.x + 2, baseY);

      doc.setFont('helvetica', 'bold');
      doc.text(mainLines, colPart.x + 2, baseY);

      if (subLines.length > 0) {
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(6.8);
        doc.setTextColor(...MUTED_TEXT);
        doc.text(subLines, colPart.x + 2, baseY + mainLines.length * 3.6);
      }

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.3);
      doc.setTextColor(...MUTED_TEXT);
      doc.text(refLines, colRef.x + 2, baseY);

      doc.setFontSize(7.6);
      doc.setTextColor(...DARK_TEXT);
      doc.text(row.debit > 0 ? fmtMoneyCell(row.debit) : '-', colDebit.x + colDebit.w - 2, baseY, {
        align: 'right',
      });
      doc.text(row.credit > 0 ? fmtMoneyCell(row.credit) : '-', colCredit.x + colCredit.w - 2, baseY, {
        align: 'right',
      });

      doc.setFont('helvetica', 'bold');
      doc.setTextColor(...DEEP_GREEN);
      doc.text(row.balanceLabel, colBal.x + colBal.w - 1.5, baseY, { align: 'right' });

      y += rowHeight;
    });
  }

  // 4. FINANCIAL SUMMARY + SIGNATURES SECTION
  const needSignatureBlock = Boolean(biz.showSignature ?? true) || Boolean(biz.showStamp ?? true);
  const blockHeightNeeded = needSignatureBlock ? 80 : 54;
  if (y + blockHeightNeeded > maxY) {
    doc.addPage();
    y = margin;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.setTextColor(...DEEP_GREEN);
    doc.text(`${companyName} — ${data.party.name} (Summary)`, margin, y + 4);
    y += 8;
  } else {
    y += 5;
  }

  // Financial Summary Card
  doc.setFillColor(...LIGHT_TINT);
  doc.setDrawColor(...DEEP_GREEN);
  doc.setLineWidth(0.35);
  doc.roundedRect(margin, y, contentWidth, 34, 1.5, 1.5, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(...DEEP_GREEN);
  doc.text('FINANCIAL STATEMENT SUMMARY', margin + 4, y + 5.2);

  const sCol1 = margin + 4;
  const sCol2 = margin + 66;
  const sCol3 = margin + 126;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.8);
  doc.setTextColor(...DARK_TEXT);
  doc.text(`Opening Balance: ${data.summary.openingBalanceLabel}`, sCol1, y + 11.5);
  doc.text(`${data.summary.primaryVolumeLabel}: ${formatPKR(data.summary.primaryVolumeAmount)}`, sCol1, y + 16.5);
  doc.text(`Total Payments: ${formatPKR(data.summary.totalPayments)}`, sCol1, y + 21.5);

  doc.text(`Total Returns: ${formatPKR(data.summary.totalReturns)}`, sCol2, y + 11.5);
  doc.text(`Total Adjustments: ${formatPKR(data.summary.totalAdjustments)}`, sCol2, y + 16.5);
  doc.text(`Total Debit: ${formatPKR(data.summary.totalDebit)}`, sCol2, y + 21.5);

  doc.text(`Total Credit: ${formatPKR(data.summary.totalCredit)}`, sCol3, y + 11.5);

  // Highlight Final Balance box inside summary
  doc.setFillColor(...DEEP_GREEN);
  doc.roundedRect(sCol3, y + 14.5, 56, 15.5, 1.2, 1.2, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.2);
  doc.setTextColor(220, 238, 238);
  doc.text(data.summary.closingBalanceStatus.toUpperCase(), sCol3 + 3, y + 19.5, { maxWidth: 50 });
  doc.setFontSize(10.5);
  doc.setTextColor(255, 255, 255);
  doc.text(data.summary.closingBalanceLabel, sCol3 + 3, y + 26.8);

  y += 41;

  // Signatures & Stamp Block
  const showSig = biz.showSignature ?? true;
  const showStamp = biz.showStamp ?? true;
  if (showSig || showStamp) {
    const sigBoxY = y;
    const colW = contentWidth / 3;

    // Authorized Signature (Left)
    if (showSig) {
      if (biz.authorizedSignatureDataUrl) {
        safeAddImage(doc, biz.authorizedSignatureDataUrl, margin + 8, sigBoxY, 34, 14);
      }
      doc.setDrawColor(...BORDER_GRAY);
      doc.setLineWidth(0.35);
      doc.line(margin + 2, sigBoxY + 17, margin + colW - 8, sigBoxY + 17);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.8);
      doc.setTextColor(...DARK_TEXT);
      doc.text(
        biz.authorizedPersonName?.trim() || 'Authorized Signature',
        margin + 2,
        sigBoxY + 21
      );
      if (biz.authorizedPersonName?.trim()) {
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(7);
        doc.setTextColor(...MUTED_TEXT);
        doc.text('Authorized Signatory', margin + 2, sigBoxY + 24.5);
      }
    }

    // Company Stamp Area (Center)
    if (showStamp) {
      const centerX = margin + colW + (colW - 26) / 2;
      if (biz.companyStampDataUrl) {
        safeAddImage(doc, biz.companyStampDataUrl, centerX, sigBoxY - 1, 26, 20);
      } else {
        doc.setDrawColor(...BORDER_GRAY);
        doc.setLineWidth(0.25);
        doc.roundedRect(centerX, sigBoxY, 26, 17, 2, 2, 'S');
      }
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.5);
      doc.setTextColor(...MUTED_TEXT);
      doc.text('Company Stamp', margin + colW + colW / 2, sigBoxY + 21, { align: 'center' });
    }

    // Party Signature (Right)
    const rightX = margin + colW * 2;
    doc.setDrawColor(...BORDER_GRAY);
    doc.setLineWidth(0.35);
    doc.line(rightX + 8, sigBoxY + 17, margin + contentWidth - 2, sigBoxY + 17);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.8);
    doc.setTextColor(...DARK_TEXT);
    doc.text('Party / Receiver Signature', margin + contentWidth - 2, sigBoxY + 21, {
      align: 'right',
    });
  }

  // 5. PAGE NUMBERS & FOOTER ON ALL PAGES
  const pageCount = doc.getNumberOfPages();
  const footerText = (
    biz.documentFooterText ||
    `This is a system-generated ledger statement issued by ${companyName}.`
  ).trim();
  const footerContact = [companyName, biz.phone, biz.whatsappNumber ? `WA: ${biz.whatsappNumber}` : null]
    .filter(Boolean)
    .join(' • ');

  for (let i = 1; i <= pageCount; i++) {
    doc.setPage(i);
    const fy = pageHeight - 13;
    doc.setDrawColor(...BORDER_GRAY);
    doc.setLineWidth(0.25);
    doc.line(margin, fy, margin + contentWidth, fy);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.2);
    doc.setTextColor(...MUTED_TEXT);
    doc.text(footerText, margin, fy + 4, { maxWidth: 145 });
    doc.text(footerContact, margin, fy + 7.8, { maxWidth: 145 });

    doc.setFont('helvetica', 'bold');
    doc.setTextColor(...DEEP_GREEN);
    doc.text(`Page ${i} of ${pageCount}`, margin + contentWidth, fy + 5.5, {
      align: 'right',
    });
  }

  const blob = doc.output('blob');
  const filename = buildLedgerPdfFilename(data.statementKind, data.party.name, genDate);

  return { blob, filename, pageCount };
}
