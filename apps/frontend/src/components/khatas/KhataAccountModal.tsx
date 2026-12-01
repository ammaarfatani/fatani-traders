'use client';

import React, { useEffect, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { X, BookOpen, AlertCircle, Link2 } from 'lucide-react';
import { api, formatApiError } from '@/lib/api';
import { KHATA_ACCOUNT_TYPES, KhataAccountType, KhataBalanceSide } from '@fatani/shared';

interface KhataAccountModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: (msg: string, created?: any) => void;
  khata?: any | null;
}

export function KhataAccountModal({
  isOpen,
  onClose,
  onSuccess,
  khata,
}: KhataAccountModalProps) {
  const isEditing = Boolean(khata);

  const [name, setName] = useState('');
  const [accountType, setAccountType] = useState<KhataAccountType>('SUPPLIER');
  const [partyName, setPartyName] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [registerRef, setRegisterRef] = useState('');
  const [openingBalance, setOpeningBalance] = useState<string>('0');
  const [openingBalanceType, setOpeningBalanceType] = useState<KhataBalanceSide>('PAYABLE');
  const [openingDate, setOpeningDate] = useState(new Date().toISOString().split('T')[0]);
  const [linkedSupplierId, setLinkedSupplierId] = useState('');
  const [linkedCustomerId, setLinkedCustomerId] = useState('');
  const [notes, setNotes] = useState('');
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

  useEffect(() => {
    if (!isOpen) return;
    if (khata) {
      setName(khata.name || '');
      setAccountType((khata.accountType as KhataAccountType) || 'SUPPLIER');
      setPartyName(khata.partyName || '');
      setPhone(khata.phone || '');
      setAddress(khata.address || '');
      setRegisterRef(khata.registerRef || '');
      setOpeningBalance(String(khata.openingBalance ?? 0));
      setOpeningBalanceType((khata.openingBalanceType as KhataBalanceSide) || 'PAYABLE');
      setOpeningDate(
        khata.openingDate
          ? new Date(khata.openingDate).toISOString().split('T')[0]
          : new Date().toISOString().split('T')[0]
      );
      setLinkedSupplierId(khata.linkedSupplierId || '');
      setLinkedCustomerId(khata.linkedCustomerId || '');
      setNotes(khata.notes || '');
    } else {
      setName('');
      setAccountType('SUPPLIER');
      setPartyName('');
      setPhone('');
      setAddress('');
      setRegisterRef('');
      setOpeningBalance('0');
      setOpeningBalanceType('PAYABLE');
      setOpeningDate(new Date().toISOString().split('T')[0]);
      setLinkedSupplierId('');
      setLinkedCustomerId('');
      setNotes('');
    }
    setError(null);
  }, [isOpen, khata]);

  const handleAccountTypeChange = (next: KhataAccountType) => {
    setAccountType(next);
    if (!isEditing) {
      if (next === 'SUPPLIER') setOpeningBalanceType('PAYABLE');
      else if (next === 'CUSTOMER') setOpeningBalanceType('RECEIVABLE');
    }
  };

  const mutation = useMutation({
    mutationFn: (payload: any) =>
      isEditing ? api.put(`/khatas/${khata.id}`, payload) : api.post('/khatas', payload),
    onSuccess: (res: any) => {
      onSuccess(
        isEditing
          ? `Khata "${name}" updated and balances synced.`
          : `Independent Khata "${name}" created.`,
        res
      );
      onClose();
    },
    onError: (err: unknown) => {
      setError(formatApiError(err, 'Failed to save khata account'));
    },
  });

  if (!isOpen) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (mutation.isPending) return;
    setError(null);

    if (name.trim().length < 2) {
      setError('Account / Khata name must be at least 2 characters.');
      return;
    }
    if (partyName.trim().length < 2) {
      setError('Party name must be at least 2 characters.');
      return;
    }

    const parsedOpening = parseFloat(openingBalance || '0');
    if (Number.isNaN(parsedOpening) || parsedOpening < 0) {
      setError('Opening balance must be 0 or positive.');
      return;
    }

    mutation.mutate({
      name: name.trim(),
      accountType,
      partyName: partyName.trim(),
      phone: phone.trim() || null,
      address: address.trim() || null,
      registerRef: registerRef.trim() || null,
      openingBalance: parsedOpening,
      openingBalanceType,
      openingDate,
      linkedSupplierId: linkedSupplierId || null,
      linkedCustomerId: linkedCustomerId || null,
      notes: notes.trim() || null,
    });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-brand-deep/70 backdrop-blur-sm overflow-y-auto">
      <div className="bg-white rounded-3xl max-w-xl w-full p-5 sm:p-6 shadow-2xl border border-brand-muted my-auto">
        <div className="flex items-center justify-between pb-3.5 border-b border-gray-100">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-brand-deep text-white flex items-center justify-center">
              <BookOpen className="w-4 h-4" />
            </div>
            <div>
              <h3 className="font-extrabold text-base text-brand-charcoal">
                {isEditing ? 'Edit Khata Account' : 'Create Independent Khata'}
              </h3>
              <p className="text-[11px] text-gray-500">
                Historical ledger — isolated from live stock and ERP balances
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-gray-400 hover:text-gray-600"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 pt-4 text-xs">
          {error && (
            <div className="p-3 bg-red-50 border border-red-200 text-red-700 rounded-xl font-medium flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="font-semibold text-gray-700 block mb-1">Account / Khata Name *</label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Old Register 2025 - Mill Khata"
                className="w-full px-3 py-2 border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-fabric/20 focus:border-brand-fabric font-semibold"
              />
            </div>

            <div>
              <label className="font-semibold text-gray-700 block mb-1">Account Type *</label>
              <select
                value={accountType}
                onChange={(e) => handleAccountTypeChange(e.target.value as KhataAccountType)}
                className="w-full px-3 py-2 border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-fabric/20 focus:border-brand-fabric bg-white font-semibold"
              >
                {KHATA_ACCOUNT_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {t === 'SUPPLIER'
                      ? 'Supplier (Credit increases Payable)'
                      : t === 'CUSTOMER'
                      ? 'Customer (Debit increases Receivable)'
                      : t === 'PERSONAL'
                      ? 'Personal Account'
                      : 'Other Account'}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="font-semibold text-gray-700 block mb-1">Party / Holder Name *</label>
              <input
                type="text"
                required
                value={partyName}
                onChange={(e) => setPartyName(e.target.value)}
                placeholder="Person or business name in register"
                className="w-full px-3 py-2 border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-fabric/20 focus:border-brand-fabric"
              />
            </div>

            <div>
              <label className="font-semibold text-gray-700 block mb-1">Register Reference / Page #</label>
              <input
                type="text"
                value={registerRef}
                onChange={(e) => setRegisterRef(e.target.value)}
                placeholder="e.g. Reg-2025 / Page 42"
                className="w-full px-3 py-2 border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-fabric/20 focus:border-brand-fabric font-mono"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="font-semibold text-gray-700 block mb-1">Phone Number</label>
              <input
                type="text"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="03xx-xxxxxxx"
                className="w-full px-3 py-2 border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-fabric/20 focus:border-brand-fabric"
              />
            </div>

            <div>
              <label className="font-semibold text-gray-700 block mb-1">Address</label>
              <input
                type="text"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                placeholder="Market / Shop address"
                className="w-full px-3 py-2 border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-fabric/20 focus:border-brand-fabric"
              />
            </div>
          </div>

          {/* Opening Balance Section */}
          <div className="p-3.5 rounded-2xl bg-brand-light/40 border border-brand-muted space-y-3">
            <p className="text-[11px] font-bold uppercase tracking-wider text-brand-deep">
              Brought-Forward Opening Balance
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <div>
                <label className="font-semibold text-gray-700 block mb-1">Amount (PKR)</label>
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={openingBalance}
                  onChange={(e) => setOpeningBalance(e.target.value)}
                  className="w-full px-3 py-2 border border-gray-200 bg-white rounded-xl font-mono font-bold focus:outline-none focus:border-brand-fabric"
                />
              </div>

              <div>
                <label className="font-semibold text-gray-700 block mb-1">Balance Side</label>
                <select
                  value={openingBalanceType}
                  onChange={(e) => setOpeningBalanceType(e.target.value as KhataBalanceSide)}
                  className="w-full px-3 py-2 border border-gray-200 bg-white rounded-xl font-semibold focus:outline-none focus:border-brand-fabric"
                >
                  <option value="PAYABLE">Payable (You Owe)</option>
                  <option value="RECEIVABLE">Receivable (Owed to You)</option>
                </select>
              </div>

              <div>
                <label className="font-semibold text-gray-700 block mb-1">Opening Date</label>
                <input
                  type="date"
                  required
                  value={openingDate}
                  onChange={(e) => setOpeningDate(e.target.value)}
                  className="w-full px-3 py-2 border border-gray-200 bg-white rounded-xl focus:outline-none focus:border-brand-fabric"
                />
              </div>
            </div>
          </div>

          {/* Optional Party Link */}
          <div className="p-3.5 rounded-2xl bg-gray-50 border border-gray-200 space-y-2.5">
            <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-gray-600">
              <Link2 className="w-3.5 h-3.5 text-brand-fabric" />
              <span>Optional Link to ERP Supplier / Customer (Identification Only)</span>
            </div>
            <p className="text-[11px] text-gray-500">
              Linking never merges balances or modifies live ERP accounts. You can separately confirm a balance transfer later if needed.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="font-semibold text-gray-600 block mb-1">Linked ERP Supplier</label>
                <select
                  value={linkedSupplierId}
                  onChange={(e) => {
                    setLinkedSupplierId(e.target.value);
                    if (e.target.value) setLinkedCustomerId('');
                  }}
                  className="w-full px-3 py-2 border border-gray-200 bg-white rounded-xl focus:outline-none focus:border-brand-fabric"
                >
                  <option value="">None (Standalone Khata)</option>
                  {suppliers.map((s: any) => (
                    <option key={s.id} value={s.id}>
                      {s.name} {s.companyName ? `(${s.companyName})` : ''}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="font-semibold text-gray-600 block mb-1">Linked ERP Customer</label>
                <select
                  value={linkedCustomerId}
                  onChange={(e) => {
                    setLinkedCustomerId(e.target.value);
                    if (e.target.value) setLinkedSupplierId('');
                  }}
                  className="w-full px-3 py-2 border border-gray-200 bg-white rounded-xl focus:outline-none focus:border-brand-fabric"
                >
                  <option value="">None (Standalone Khata)</option>
                  {customers.map((c: any) => (
                    <option key={c.id} value={c.id}>
                      {c.name} {c.shopName ? `(${c.shopName})` : ''}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          <div>
            <label className="font-semibold text-gray-700 block mb-1">Notes</label>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Register cover notes, year span, or remarks..."
              className="w-full px-3 py-2 border border-gray-200 rounded-xl focus:outline-none focus:border-brand-fabric"
            />
          </div>

          <div className="pt-2 flex items-center justify-end gap-2">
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
              {mutation.isPending
                ? 'Saving...'
                : isEditing
                ? 'Save Khata Changes'
                : 'Create Khata Account'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
