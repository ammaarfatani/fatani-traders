'use client';

import React, { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { ReferenceRecords } from '@/components/ui/ReferenceRecords';
import { api } from '@/lib/api';
import {
  Settings,
  Building,
  FileText,
  Lock,
  ShieldCheck,
  CheckCircle,
  AlertCircle,
  Upload,
  Trash2,
  Eye,
} from 'lucide-react';
import { FATANI_LOGO_BASE64 } from '@/lib/logoBase64';
import { generateLedgerPdfBlob } from '@/lib/ledgerPdf';

export default function SettingsPage() {
  const queryClient = useQueryClient();
  const [activeTab, setActiveTab] = useState<'business' | 'template' | 'security' | 'audit'>('business');

  // Business & Document Branding Settings State
  const [businessName, setBusinessName] = useState('');
  const [tagline, setTagline] = useState('');
  const [phone, setPhone] = useState('');
  const [whatsappNumber, setWhatsappNumber] = useState('');
  const [email, setEmail] = useState('');
  const [address, setAddress] = useState('');
  const [ntn, setNtn] = useState('');
  const [logoDataUrl, setLogoDataUrl] = useState<string | null>(null);
  const [authorizedPersonName, setAuthorizedPersonName] = useState('');
  const [authorizedSignatureDataUrl, setAuthorizedSignatureDataUrl] = useState<string | null>(null);
  const [companyStampDataUrl, setCompanyStampDataUrl] = useState<string | null>(null);
  const [documentFooterText, setDocumentFooterText] = useState('');
  const [showSignature, setShowSignature] = useState(true);
  const [showStamp, setShowStamp] = useState(true);
  const [bizSuccess, setBizSuccess] = useState(false);
  const [bizError, setBizError] = useState<string | null>(null);

  // Template State
  const [footerText, setFooterText] = useState('');
  const [terms, setTerms] = useState('');
  const [showPrevBal, setShowPrevBal] = useState(true);
  const [showTotalOut, setShowTotalOut] = useState(true);
  const [tmplSuccess, setTmplSuccess] = useState(false);
  const [tmplError, setTmplError] = useState<string | null>(null);

  // Password State
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [pwdSuccess, setPwdSuccess] = useState(false);
  const [pwdError, setPwdError] = useState<string | null>(null);

  // Fetch Business Settings
  const { data: settings } = useQuery({
    queryKey: ['settings'],
    queryFn: () => api.get<any>('/settings'),
  });

  // Fetch Template
  const { data: template } = useQuery({
    queryKey: ['invoiceTemplate'],
    queryFn: () => api.get<any>('/settings/invoice-template'),
  });

  // Fetch Audit Logs
  const { data: auditData } = useQuery({
    queryKey: ['auditLogs'],
    queryFn: () => api.get<any>('/settings/audit-logs'),
  });

  React.useEffect(() => {
    if (settings) {
      setBusinessName(settings.businessName || '');
      setTagline(settings.tagline || '');
      setPhone(settings.phone || '');
      setWhatsappNumber(settings.whatsappNumber || '');
      setEmail(settings.email || '');
      setAddress(settings.address || '');
      setNtn(settings.ntnOrTaxNumber || '');
      setLogoDataUrl(settings.logoDataUrl || null);
      setAuthorizedPersonName(settings.authorizedPersonName || '');
      setAuthorizedSignatureDataUrl(settings.authorizedSignatureDataUrl || null);
      setCompanyStampDataUrl(settings.companyStampDataUrl || null);
      setDocumentFooterText(settings.documentFooterText || '');
      setShowSignature(settings.showSignature ?? true);
      setShowStamp(settings.showStamp ?? true);
    }
  }, [settings]);

  React.useEffect(() => {
    if (template) {
      setFooterText(template.footerText || '');
      setTerms(template.termsAndConditions || '');
      setShowPrevBal(template.showPreviousBalance ?? true);
      setShowTotalOut(template.showTotalOutstanding ?? true);
    }
  }, [template]);

  // Mutations
  const updateSettingsMutation = useMutation({
    mutationFn: (payload: any) => api.put('/settings', payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['settings'] });
      setBizSuccess(true);
      setBizError(null);
      setTimeout(() => setBizSuccess(false), 3000);
    },
    onError: (err: any) => setBizError(err.message || 'Failed to update settings'),
  });

  const updateTemplateMutation = useMutation({
    mutationFn: (payload: any) => api.put('/settings/invoice-template', payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['invoiceTemplate'] });
      setTmplSuccess(true);
      setTmplError(null);
      setTimeout(() => setTmplSuccess(false), 3000);
    },
    onError: (err: any) => setTmplError(err.message || 'Failed to update template'),
  });

  const changePasswordMutation = useMutation({
    mutationFn: (payload: any) => api.post('/auth/change-password', payload),
    onSuccess: () => {
      setPwdSuccess(true);
      setPwdError(null);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setTimeout(() => setPwdSuccess(false), 3000);
    },
    onError: (err: any) => setPwdError(err.message || 'Failed to change password'),
  });

  const handleImageUpload = (
    e: React.ChangeEvent<HTMLInputElement>,
    setter: (val: string | null) => void,
    label: string
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 2.5 * 1024 * 1024) {
      setBizError(`${label} image is too large (maximum 2.5 MB).`);
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setter(reader.result);
        setBizError(null);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleSaveBusiness = (e: React.FormEvent) => {
    e.preventDefault();
    updateSettingsMutation.mutate({
      businessName,
      tagline,
      phone,
      whatsappNumber: whatsappNumber || null,
      email: email.trim() || null,
      address,
      ntnOrTaxNumber: ntn || null,
      logoDataUrl: logoDataUrl || null,
      authorizedPersonName: authorizedPersonName.trim() || null,
      authorizedSignatureDataUrl: authorizedSignatureDataUrl || null,
      companyStampDataUrl: companyStampDataUrl || null,
      documentFooterText: documentFooterText.trim() || null,
      showSignature,
      showStamp,
    });
  };

  const handlePreviewSamplePdf = () => {
    const { blob } = generateLedgerPdfBlob({
      statementKind: 'SUPPLIER',
      documentTitle: 'SAMPLE STATEMENT PREVIEW',
      statementRef: 'SAMPLE-PREVIEW',
      generatedAt: new Date(),
      party: {
        name: 'Sample Textile Mill / Party',
        accountTypeLabel: 'Sample Preview Party',
        phone: '+92 300 0000000',
        address: 'Karachi Textile Market',
        reference: 'SAMPLE-01',
      },
      periodLabel: 'Preview Snapshot',
      openingBalance: 0,
      openingBalanceLabel: 'PKR 0.00 (NIL)',
      rows: [
        {
          id: '1',
          date: new Date(),
          particulars: 'Sample Fabric Purchase — Fleece 3-Thread',
          subDetails: 'Historical Purchase • Wt: 100 KG @ PKR 1,000/KG',
          reference: 'REG-01',
          debit: 0,
          credit: 100000,
          runningBalance: 100000,
          balanceLabel: '100,000.00 Payable',
        },
        {
          id: '2',
          date: new Date(),
          particulars: 'Sample Cash Payment',
          subDetails: 'Cash Payment • Cash',
          reference: 'PV-01',
          debit: 60000,
          credit: 0,
          runningBalance: 40000,
          balanceLabel: '40,000.00 Payable',
        },
      ],
      summary: {
        openingBalance: 0,
        openingBalanceLabel: 'PKR 0.00 (NIL)',
        primaryVolumeLabel: 'Total Purchases',
        primaryVolumeAmount: 100000,
        totalPayments: 60000,
        totalReturns: 0,
        totalAdjustments: 0,
        totalDebit: 60000,
        totalCredit: 100000,
        closingBalance: 40000,
        closingBalanceLabel: 'PKR 40,000.00',
        closingBalanceStatus: 'Final Payable Amount',
      },
      businessSettings: {
        businessName,
        tagline,
        phone,
        whatsappNumber,
        email,
        address,
        ntnOrTaxNumber: ntn,
        logoDataUrl,
        authorizedPersonName,
        authorizedSignatureDataUrl,
        companyStampDataUrl,
        documentFooterText,
        showSignature,
        showStamp,
      },
    });
    const url = URL.createObjectURL(blob);
    window.open(url, '_blank');
    setTimeout(() => URL.revokeObjectURL(url), 15000);
  };

  const handleSaveTemplate = (e: React.FormEvent) => {
    e.preventDefault();
    updateTemplateMutation.mutate({
      footerText,
      termsAndConditions: terms,
      showPreviousBalance: showPrevBal,
      showTotalOutstanding: showTotalOut,
    });
  };

  const handleChangePassword = (e: React.FormEvent) => {
    e.preventDefault();
    if (newPassword !== confirmPassword) {
      setPwdError('New passwords do not match');
      return;
    }
    if (newPassword.length < 6) {
      setPwdError('New password must be at least 6 characters');
      return;
    }
    changePasswordMutation.mutate({
      currentPassword,
      newPassword,
      confirmPassword,
    });
  };

  return (
    <div className="space-y-5 max-w-4xl mx-auto pb-16">
      <ReferenceRecords />
      {/* Header */}
      <div className="bg-white p-4 sm:p-5 rounded-2xl border border-brand-muted shadow-subtle flex items-center gap-3.5">
        <div className="w-11 h-11 rounded-xl bg-brand-deep text-white flex items-center justify-center">
          <Settings className="w-5 h-5" />
        </div>
        <div>
          <h1 className="text-xl font-bold text-brand-charcoal tracking-tight font-sans">System Settings</h1>
          <p className="text-xs text-gray-500">Business identity, invoice template, and security</p>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex border border-brand-muted bg-white rounded-2xl p-1.5 shadow-subtle overflow-x-auto text-xs font-bold gap-1">
        <button
          onClick={() => setActiveTab('business')}
          className={`flex-1 py-2.5 px-3 rounded-xl whitespace-nowrap transition flex items-center justify-center gap-1.5 ${
            activeTab === 'business' ? 'bg-brand-deep text-white shadow-sm' : 'text-gray-600 hover:text-brand-charcoal'
          }`}
        >
          <Building className="w-4 h-4" />
          <span>Business Info</span>
        </button>

        <button
          onClick={() => setActiveTab('template')}
          className={`flex-1 py-2.5 px-3 rounded-xl whitespace-nowrap transition flex items-center justify-center gap-1.5 ${
            activeTab === 'template' ? 'bg-brand-deep text-white shadow-sm' : 'text-gray-600 hover:text-brand-charcoal'
          }`}
        >
          <FileText className="w-4 h-4" />
          <span>Invoice Template</span>
        </button>

        <button
          onClick={() => setActiveTab('security')}
          className={`flex-1 py-2.5 px-3 rounded-xl whitespace-nowrap transition flex items-center justify-center gap-1.5 ${
            activeTab === 'security' ? 'bg-brand-deep text-white shadow-sm' : 'text-gray-600 hover:text-brand-charcoal'
          }`}
        >
          <Lock className="w-4 h-4" />
          <span>Change Password</span>
        </button>

        <button
          onClick={() => setActiveTab('audit')}
          className={`flex-1 py-2.5 px-3 rounded-xl whitespace-nowrap transition flex items-center justify-center gap-1.5 ${
            activeTab === 'audit' ? 'bg-brand-deep text-white shadow-sm' : 'text-gray-600 hover:text-brand-charcoal'
          }`}
        >
          <ShieldCheck className="w-4 h-4" />
          <span>Audit Logs</span>
        </button>
      </div>

      {/* TAB 1: BUSINESS INFO */}
      {activeTab === 'business' && (
        <form onSubmit={handleSaveBusiness} className="bg-white p-5 sm:p-6 rounded-2xl border border-brand-muted shadow-subtle space-y-5 text-xs">
          {/* Logo Showcase Banner */}
          <div className="p-4 rounded-2xl bg-brand-light border border-brand-muted flex flex-col sm:flex-row items-center justify-between gap-4">
            <div className="flex flex-col sm:flex-row items-center gap-4">
              <div className="w-20 h-20 flex items-center justify-center shrink-0 bg-white rounded-xl p-1 border border-brand-muted">
                <img
                  src={logoDataUrl || FATANI_LOGO_BASE64}
                  alt="Company Logo"
                  className="w-full h-full object-contain"
                />
              </div>
              <div className="text-center sm:text-left">
                <span className="text-[10px] font-bold uppercase tracking-wider text-brand-fabric bg-white px-2 py-0.5 rounded-full border border-brand-muted">
                  Official ERP &amp; Statement Logo
                </span>
                <h3 className="font-extrabold text-sm sm:text-base text-brand-charcoal mt-1">
                  {businessName || 'Fatani Traders'} Brand Logo
                </h3>
                <p className="text-xs text-gray-500 mt-0.5">
                  Automatically printed on Supplier, Customer, and Historical Khata PDF statements.
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <label className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white border border-brand-muted hover:bg-gray-50 cursor-pointer font-semibold text-brand-charcoal">
                <Upload className="w-3.5 h-3.5 text-brand-fabric" />
                <span>Upload Logo</span>
                <input
                  type="file"
                  accept="image/*"
                  onChange={(e) => handleImageUpload(e, setLogoDataUrl, 'Company Logo')}
                  className="hidden"
                />
              </label>
              {logoDataUrl && (
                <button
                  type="button"
                  onClick={() => setLogoDataUrl(null)}
                  className="px-3 py-2 rounded-xl border border-red-200 text-red-600 hover:bg-red-50 font-semibold"
                  title="Reset to Original Fatani Logo"
                >
                  Reset
                </button>
              )}
            </div>
          </div>

          {bizSuccess && (
            <div className="p-3 bg-emerald-50 text-emerald-800 rounded-xl border border-emerald-200 flex items-center gap-2 font-medium">
              <CheckCircle className="w-4 h-4" />
              <span>Business settings updated successfully!</span>
            </div>
          )}
          {bizError && (
            <div className="p-3 bg-red-50 text-red-700 rounded-xl border border-red-200">
              {bizError}
            </div>
          )}

          <div>
            <label className="block font-semibold text-brand-charcoal uppercase tracking-wider mb-1">Business Name *</label>
            <input
              type="text"
              required
              value={businessName}
              onChange={(e) => setBusinessName(e.target.value)}
              className="w-full p-2.5 bg-brand-light border border-brand-muted rounded-xl font-bold text-sm text-brand-charcoal focus:ring-2 focus:ring-brand-fabric outline-none"
            />
          </div>

          <div>
            <label className="block font-semibold text-brand-charcoal uppercase tracking-wider mb-1">Tagline / Sub-heading</label>
            <input
              type="text"
              value={tagline}
              onChange={(e) => setTagline(e.target.value)}
              className="w-full p-2.5 bg-brand-light border border-brand-muted rounded-xl text-brand-charcoal focus:ring-2 focus:ring-brand-fabric outline-none"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold text-brand-charcoal uppercase tracking-wider mb-1">Phone Number *</label>
              <input
                type="text"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className="w-full p-2.5 bg-brand-light border border-brand-muted rounded-xl font-medium text-brand-charcoal focus:ring-2 focus:ring-brand-fabric outline-none"
              />
            </div>

            <div>
              <label className="block font-semibold text-brand-charcoal uppercase tracking-wider mb-1">WhatsApp Number</label>
              <input
                type="text"
                value={whatsappNumber}
                onChange={(e) => setWhatsappNumber(e.target.value)}
                placeholder="+92 300 ..."
                className="w-full p-2.5 bg-brand-light border border-brand-muted rounded-xl font-medium text-brand-charcoal focus:ring-2 focus:ring-brand-fabric outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold text-brand-charcoal uppercase tracking-wider mb-1">Email Address</label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="accounts@fatanitraders.com"
                className="w-full p-2.5 bg-brand-light border border-brand-muted rounded-xl text-brand-charcoal focus:ring-2 focus:ring-brand-fabric outline-none"
              />
            </div>

            <div>
              <label className="block font-semibold text-brand-charcoal uppercase tracking-wider mb-1">NTN / Tax ID</label>
              <input
                type="text"
                value={ntn}
                onChange={(e) => setNtn(e.target.value)}
                className="w-full p-2.5 bg-brand-light border border-brand-muted rounded-xl text-brand-charcoal focus:ring-2 focus:ring-brand-fabric outline-none"
              />
            </div>
          </div>

          <div>
            <label className="block font-semibold text-brand-charcoal uppercase tracking-wider mb-1">Business Address *</label>
            <textarea
              rows={2}
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              className="w-full p-2.5 bg-brand-light border border-brand-muted rounded-xl text-brand-charcoal focus:ring-2 focus:ring-brand-fabric outline-none"
            />
          </div>

          {/* PDF Statement Branding, Signature & Stamp */}
          <div className="p-4 rounded-2xl bg-brand-light/40 border border-brand-muted space-y-4">
            <h3 className="text-xs font-bold uppercase tracking-wider text-brand-deep">
              PDF Document Branding, Signature &amp; Stamp Settings
            </h3>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block font-semibold text-brand-charcoal mb-1">Authorized Person Name</label>
                <input
                  type="text"
                  value={authorizedPersonName}
                  onChange={(e) => setAuthorizedPersonName(e.target.value)}
                  placeholder="e.g. Muhammad Hammad"
                  className="w-full p-2.5 bg-white border border-brand-muted rounded-xl text-brand-charcoal focus:ring-2 focus:ring-brand-fabric outline-none"
                />
              </div>

              <div>
                <label className="block font-semibold text-brand-charcoal mb-1">Document Footer Text</label>
                <input
                  type="text"
                  value={documentFooterText}
                  onChange={(e) => setDocumentFooterText(e.target.value)}
                  placeholder="This is a system-generated ledger statement by Fatani Traders."
                  className="w-full p-2.5 bg-white border border-brand-muted rounded-xl text-brand-charcoal focus:ring-2 focus:ring-brand-fabric outline-none"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {/* Signature Upload */}
              <div className="p-3 bg-white rounded-xl border border-brand-muted space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-brand-charcoal">Authorized Signature Image</span>
                  <label className="inline-flex items-center gap-1.5 cursor-pointer text-[11px] font-semibold">
                    <input
                      type="checkbox"
                      checked={showSignature}
                      onChange={(e) => setShowSignature(e.target.checked)}
                      className="rounded border-gray-300 text-brand-fabric"
                    />
                    <span>Show on PDF</span>
                  </label>
                </div>
                {authorizedSignatureDataUrl && (
                  <img
                    src={authorizedSignatureDataUrl}
                    alt="Authorized Signature"
                    className="h-14 object-contain border border-gray-100 rounded-lg p-1"
                  />
                )}
                <div className="flex items-center gap-2">
                  <label className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-brand-muted bg-brand-light/40 hover:bg-brand-light cursor-pointer font-semibold">
                    <Upload className="w-3.5 h-3.5" />
                    <span>{authorizedSignatureDataUrl ? 'Replace Signature' : 'Upload Signature'}</span>
                    <input
                      type="file"
                      accept="image/*"
                      onChange={(e) =>
                        handleImageUpload(e, setAuthorizedSignatureDataUrl, 'Authorized Signature')
                      }
                      className="hidden"
                    />
                  </label>
                  {authorizedSignatureDataUrl && (
                    <button
                      type="button"
                      onClick={() => setAuthorizedSignatureDataUrl(null)}
                      className="p-1.5 rounded-lg border border-red-200 text-red-600"
                      title="Remove Signature Image"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>

              {/* Stamp Upload */}
              <div className="p-3 bg-white rounded-xl border border-brand-muted space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-brand-charcoal">Company Stamp Image</span>
                  <label className="inline-flex items-center gap-1.5 cursor-pointer text-[11px] font-semibold">
                    <input
                      type="checkbox"
                      checked={showStamp}
                      onChange={(e) => setShowStamp(e.target.checked)}
                      className="rounded border-gray-300 text-brand-fabric"
                    />
                    <span>Show on PDF</span>
                  </label>
                </div>
                {companyStampDataUrl && (
                  <img
                    src={companyStampDataUrl}
                    alt="Company Stamp"
                    className="h-14 object-contain border border-gray-100 rounded-lg p-1"
                  />
                )}
                <div className="flex items-center gap-2">
                  <label className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-brand-muted bg-brand-light/40 hover:bg-brand-light cursor-pointer font-semibold">
                    <Upload className="w-3.5 h-3.5" />
                    <span>{companyStampDataUrl ? 'Replace Stamp' : 'Upload Stamp'}</span>
                    <input
                      type="file"
                      accept="image/*"
                      onChange={(e) => handleImageUpload(e, setCompanyStampDataUrl, 'Company Stamp')}
                      className="hidden"
                    />
                  </label>
                  {companyStampDataUrl && (
                    <button
                      type="button"
                      onClick={() => setCompanyStampDataUrl(null)}
                      className="p-1.5 rounded-lg border border-red-200 text-red-600"
                      title="Remove Stamp Image"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>

          <div className="pt-2 flex flex-wrap items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={handlePreviewSamplePdf}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl border border-brand-muted bg-brand-light hover:bg-brand-muted text-brand-charcoal font-bold transition"
            >
              <Eye className="w-4 h-4" />
              <span>Preview Sample PDF</span>
            </button>
            <button
              type="submit"
              disabled={updateSettingsMutation.isPending}
              className="px-6 py-2.5 rounded-xl bg-brand-deep hover:bg-brand-fabric text-white font-bold transition disabled:opacity-50 shadow-sm"
            >
              {updateSettingsMutation.isPending ? 'Saving...' : 'Save Business Settings'}
            </button>
          </div>
        </form>
      )}

      {/* TAB 2: INVOICE TEMPLATE */}
      {activeTab === 'template' && (
        <form onSubmit={handleSaveTemplate} className="bg-white p-5 sm:p-6 rounded-2xl border border-brand-muted shadow-subtle space-y-4 text-xs">
          {tmplSuccess && (
            <div className="p-3 bg-emerald-50 text-emerald-800 rounded-xl border border-emerald-200 flex items-center gap-2 font-medium">
              <CheckCircle className="w-4 h-4" />
              <span>Invoice template updated successfully!</span>
            </div>
          )}
          {tmplError && (
            <div className="p-3 bg-red-50 text-red-700 rounded-xl border border-red-200">
              {tmplError}
            </div>
          )}

          <div>
            <label className="block font-semibold text-brand-charcoal uppercase tracking-wider mb-1">Footer Message</label>
            <input
              type="text"
              value={footerText}
              onChange={(e) => setFooterText(e.target.value)}
              placeholder="e.g. Thank you for your business! No claims after fabric is cut."
              className="w-full p-2.5 bg-brand-light border border-brand-muted rounded-xl text-brand-charcoal focus:ring-2 focus:ring-brand-fabric outline-none"
            />
          </div>

          <div>
            <label className="block font-semibold text-brand-charcoal uppercase tracking-wider mb-1">Terms & Conditions</label>
            <textarea
              rows={4}
              value={terms}
              onChange={(e) => setTerms(e.target.value)}
              className="w-full p-2.5 bg-brand-light border border-brand-muted rounded-xl font-mono text-xs text-brand-charcoal focus:ring-2 focus:ring-brand-fabric outline-none"
            />
          </div>

          <div className="space-y-2 pt-2 border-t border-gray-100">
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={showPrevBal}
                onChange={(e) => setShowPrevBal(e.target.checked)}
                className="rounded border-gray-300 text-brand-fabric focus:ring-brand-fabric"
              />
              <span className="font-semibold text-brand-charcoal">Show Previous Customer Balance on Invoices</span>
            </label>

            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={showTotalOut}
                onChange={(e) => setShowTotalOut(e.target.checked)}
                className="rounded border-gray-300 text-brand-fabric focus:ring-brand-fabric"
              />
              <span className="font-semibold text-brand-charcoal">Show Total Updated Customer Outstanding</span>
            </label>
          </div>

          <div className="pt-2 flex justify-end">
            <button
              type="submit"
              disabled={updateTemplateMutation.isPending}
              className="px-6 py-2.5 rounded-xl bg-brand-deep hover:bg-brand-fabric text-white font-bold transition disabled:opacity-50 shadow-sm"
            >
              {updateTemplateMutation.isPending ? 'Saving...' : 'Save Template Settings'}
            </button>
          </div>
        </form>
      )}

      {/* TAB 3: SECURITY / CHANGE PASSWORD */}
      {activeTab === 'security' && (
        <form onSubmit={handleChangePassword} className="bg-white p-5 sm:p-6 rounded-2xl border border-brand-muted shadow-subtle space-y-4 text-xs max-w-md">
          {pwdSuccess && (
            <div className="p-3 bg-emerald-50 text-emerald-800 rounded-xl border border-emerald-200 flex items-center gap-2 font-medium">
              <CheckCircle className="w-4 h-4" />
              <span>Password changed successfully!</span>
            </div>
          )}
          {pwdError && (
            <div className="p-3 bg-red-50 text-red-700 rounded-xl border border-red-200">
              {pwdError}
            </div>
          )}

          <div>
            <label className="block font-semibold text-brand-charcoal uppercase tracking-wider mb-1">Current Password *</label>
            <input
              type="password"
              required
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              className="w-full p-2.5 bg-brand-light border border-brand-muted rounded-xl text-brand-charcoal focus:ring-2 focus:ring-brand-fabric outline-none"
            />
          </div>

          <div>
            <label className="block font-semibold text-brand-charcoal uppercase tracking-wider mb-1">New Password *</label>
            <input
              type="password"
              required
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="w-full p-2.5 bg-brand-light border border-brand-muted rounded-xl text-brand-charcoal focus:ring-2 focus:ring-brand-fabric outline-none"
            />
          </div>

          <div>
            <label className="block font-semibold text-brand-charcoal uppercase tracking-wider mb-1">Confirm New Password *</label>
            <input
              type="password"
              required
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              className="w-full p-2.5 bg-brand-light border border-brand-muted rounded-xl text-brand-charcoal focus:ring-2 focus:ring-brand-fabric outline-none"
            />
          </div>

          <div className="pt-2 flex justify-end">
            <button
              type="submit"
              disabled={changePasswordMutation.isPending}
              className="px-6 py-2.5 rounded-xl bg-brand-deep hover:bg-brand-fabric text-white font-bold transition disabled:opacity-50 shadow-sm"
            >
              {changePasswordMutation.isPending ? 'Updating...' : 'Update Password'}
            </button>
          </div>
        </form>
      )}

      {/* TAB 4: AUDIT LOGS */}
      {activeTab === 'audit' && (
        <div className="bg-white p-5 rounded-2xl border border-brand-muted shadow-subtle space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-bold text-brand-charcoal uppercase tracking-wider flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-brand-fabric" />
              <span>Security & Audit Log Trail</span>
            </h2>
            <span className="text-xs text-gray-400">{auditData?.logs?.length || 0} recent actions</span>
          </div>

          {auditData?.logs?.length === 0 ? (
            <p className="text-xs text-gray-400 py-4 text-center">No audit logs recorded yet.</p>
          ) : (
            <div className="divide-y divide-gray-100 text-xs">
              {auditData?.logs?.map((log: any) => (
                <div key={log.id} className="py-2.5 flex items-center justify-between">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-brand-charcoal">{log.action}</span>
                      <span className="text-[10px] bg-brand-light text-brand-fabric border border-brand-muted px-2 py-0.5 rounded font-mono font-semibold">
                        {log.entity}
                      </span>
                    </div>
                    <p className="text-[11px] text-gray-400 mt-0.5">
                      User: {log.user?.fullName || 'System'} • IP: {log.ipAddress || '127.0.0.1'}
                    </p>
                  </div>
                  <span className="text-[10px] text-gray-400">
                    {new Date(log.timestamp).toLocaleString()}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
