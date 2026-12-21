import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import {
  DEFAULT_BRANCH_ID,
  formatCurrency,
  getTodayDateInputValue,
  normalizeMobile,
} from '../data/salonStore';
import { Customer, SalonBranch } from '../types/salon';
import { DateInputDDMMYY } from './DateInputDDMMYY';

interface ManagerRegularBillModalProps {
  isOpen: boolean;
  initialMobileNo: string;
  customers: Customer[];
  branches?: SalonBranch[];
  defaultBranchId?: string;
  onClose: () => void;
  onCreateRegularBill: (payload: {
    customerMobileNo: string;
    customerName: string;
    serviceValue: number;
    date: string;
    branchId?: string;
  }) => Promise<void> | void;
}

export const ManagerRegularBillModal: React.FC<ManagerRegularBillModalProps> = ({
  isOpen,
  initialMobileNo,
  customers,
  branches,
  defaultBranchId,
  onClose,
  onCreateRegularBill,
}) => {
  const [mobileNo, setMobileNo] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [serviceValueInput, setServiceValueInput] = useState('');
  const [date, setDate] = useState(getTodayDateInputValue());
  const [selectedBranchId, setSelectedBranchId] = useState(
    defaultBranchId || branches?.[0]?.id || DEFAULT_BRANCH_ID
  );
  const [error, setError] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    if (isOpen) {
      const normalized = normalizeMobile(initialMobileNo);
      const nextBranchId =
        defaultBranchId &&
        defaultBranchId !== 'all' &&
        defaultBranchId !== '__unassigned__'
          ? defaultBranchId
          : branches?.[0]?.id || DEFAULT_BRANCH_ID;
      const existingCustomer = customers.find(
        (c) =>
          c.mobileNo === normalized &&
          (!branches || (c.branchId || DEFAULT_BRANCH_ID) === nextBranchId)
      );
      setMobileNo(normalized);
      setCustomerName(existingCustomer ? existingCustomer.name : '');
      setServiceValueInput('');
      setDate(getTodayDateInputValue());
      setSelectedBranchId(nextBranchId);
      setError('');
      setIsSaving(false);
    }
  }, [isOpen, initialMobileNo, customers, branches, defaultBranchId]);

  if (!isOpen) return null;

  const numericValue = Number(serviceValueInput);
  const hasValidValue = Number.isFinite(numericValue) && numericValue > 0;

  const handleMobileChange = (raw: string) => {
    const cleaned = normalizeMobile(raw);
    setMobileNo(cleaned);
    if (error) setError('');
    if (cleaned.length === 10) {
      const match = customers.find(
        (c) =>
          c.mobileNo === cleaned &&
          (!branches || (c.branchId || DEFAULT_BRANCH_ID) === selectedBranchId)
      );
      if (match && !customerName.trim()) {
        setCustomerName(match.name);
      }
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSaving) return;
    const cleanMobile = normalizeMobile(mobileNo);
    if (cleanMobile.length < 10) {
      setError('Enter a valid 10-digit Mobile number.');
      return;
    }
    if (!customerName.trim()) {
      setError('Enter Customer Name.');
      return;
    }
    if (!hasValidValue) {
      setError('Enter a valid Service Value greater than 0.');
      return;
    }
    if (!date) {
      setError('Select a valid Date.');
      return;
    }

    setIsSaving(true);
    setError('');
    try {
      await onCreateRegularBill({
        customerMobileNo: cleanMobile,
        customerName: customerName.trim(),
        serviceValue: numericValue,
        date,
        branchId: branches && branches.length > 0 ? selectedBranchId : undefined,
      });
      onClose();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to save regular bill. Please retry.'
      );
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="manager-regular-bill-title"
    >
      <div className="w-full max-w-md bg-white border border-slate-200 rounded-xl shadow-xl overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
          <div>
            <h2
              id="manager-regular-bill-title"
              className="font-display text-lg font-semibold text-slate-900"
            >
              Regular Service Bill
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Recorded separately from customer packages.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="p-2 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          {error && (
            <div
              role="alert"
              className="p-3 rounded-lg bg-red-50 border border-red-200 text-sm text-red-700"
            >
              {error}
            </div>
          )}

          {branches && branches.length > 0 && (
            <div>
              <label
                htmlFor="mgr-reg-branch"
                className="block text-sm font-medium text-slate-800 mb-1.5"
              >
                Salon Branch
              </label>
              <select
                id="mgr-reg-branch"
                value={selectedBranchId}
                onChange={(e) => setSelectedBranchId(e.target.value)}
                className="w-full px-3.5 py-2.5 text-sm text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-naturals-700/20 focus:border-naturals-700 cursor-pointer"
              >
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="mgr-reg-mobile"
                className="block text-sm font-medium text-slate-800 mb-1.5"
              >
                Mobile
              </label>
              <input
                id="mgr-reg-mobile"
                type="tel"
                inputMode="numeric"
                maxLength={10}
                value={mobileNo}
                onChange={(e) => handleMobileChange(e.target.value)}
                placeholder="10-digit mobile"
                className="w-full px-3.5 py-2.5 text-sm font-mono tabular-nums text-slate-900 bg-slate-50 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-naturals-700/20 focus:border-naturals-700"
              />
            </div>

            <div>
              <label
                htmlFor="mgr-reg-name"
                className="block text-sm font-medium text-slate-800 mb-1.5"
              >
                Customer Name
              </label>
              <input
                id="mgr-reg-name"
                type="text"
                value={customerName}
                onChange={(e) => {
                  setCustomerName(e.target.value);
                  if (error) setError('');
                }}
                placeholder="Enter full name"
                className="w-full px-3.5 py-2.5 text-sm text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-naturals-700/20 focus:border-naturals-700"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="mgr-reg-value"
                className="block text-sm font-medium text-slate-800 mb-1.5"
              >
                Service Value (incl. GST)
              </label>
              <div className="relative">
                <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-sm font-mono text-slate-500 pointer-events-none">
                  ₹
                </span>
                <input
                  id="mgr-reg-value"
                  type="number"
                  min="1"
                  step="any"
                  value={serviceValueInput}
                  onChange={(e) => {
                    setServiceValueInput(e.target.value);
                    if (error) setError('');
                  }}
                  placeholder="0"
                  autoFocus
                  className="w-full pl-8 pr-4 py-2.5 text-sm font-mono tabular-nums text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-naturals-700/20 focus:border-naturals-700"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="mgr-reg-date"
                className="block text-sm font-medium text-slate-800 mb-1.5"
              >
                Date (DD-MM-YY)
              </label>
              <DateInputDDMMYY
                id="mgr-reg-date"
                value={date}
                onChange={setDate}
                ariaLabel="Regular bill date in DD-MM-YY format"
              />
            </div>
          </div>

          {hasValidValue && (
            <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 flex items-center justify-between gap-4">
              <span className="text-xs font-medium text-slate-600">
                Total Service Value (incl. GST)
              </span>
              <span className="text-base font-mono font-semibold tabular-nums text-slate-900">
                {formatCurrency(numericValue)}
              </span>
            </div>
          )}

          <div className="flex items-center justify-end gap-3 pt-2 border-t border-slate-200">
            <button
              type="button"
              disabled={isSaving}
              onClick={onClose}
              className="px-4 py-2 text-sm font-medium text-slate-700 bg-white hover:bg-slate-50 border border-slate-300 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSaving}
              className="px-5 py-2 text-sm font-medium text-white bg-naturals-700 hover:bg-naturals-800 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {isSaving ? 'Saving...' : 'Generate Bill'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
