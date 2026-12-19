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

interface ManagerAssignModalProps {
  isOpen: boolean;
  initialMobileNo: string;
  customers: Customer[];
  branches?: SalonBranch[];
  defaultBranchId?: string;
  onClose: () => void;
  onAssignPackage: (payload: {
    customerMobileNo: string;
    customerName: string;
    payAmount: number;
    getAmount: number;
    servicesValue: number;
    date: string;
    branchId?: string;
  }) => Promise<void> | void;
}

export const ManagerAssignModal: React.FC<ManagerAssignModalProps> = ({
  isOpen,
  initialMobileNo,
  customers,
  branches,
  defaultBranchId,
  onClose,
  onAssignPackage,
}) => {
  const [mobileNo, setMobileNo] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [payInput, setPayInput] = useState('');
  const [getInput, setGetInput] = useState('');
  const [servicesValueInput, setServicesValueInput] = useState('0');
  const [date, setDate] = useState(getTodayDateInputValue());
  const [selectedBranchId, setSelectedBranchId] = useState(
    defaultBranchId || branches?.[0]?.id || DEFAULT_BRANCH_ID
  );
  const [error, setError] = useState('');
  const [isAssigning, setIsAssigning] = useState(false);

  useEffect(() => {
    if (isOpen) {
      const normalized = normalizeMobile(initialMobileNo);
      const nextBranchId =
        defaultBranchId && defaultBranchId !== 'all' && defaultBranchId !== '__unassigned__'
          ? defaultBranchId
          : branches?.[0]?.id || DEFAULT_BRANCH_ID;
      const existingCustomer = customers.find(
        (c) =>
          c.mobileNo === normalized &&
          (!branches || (c.branchId || DEFAULT_BRANCH_ID) === nextBranchId)
      );
      setMobileNo(normalized);
      setCustomerName(existingCustomer ? existingCustomer.name : '');
      setPayInput('');
      setGetInput('');
      setServicesValueInput('0');
      setDate(getTodayDateInputValue());
      setSelectedBranchId(nextBranchId);
      setError('');
      setIsAssigning(false);
    }
  }, [isOpen, initialMobileNo, customers, branches, defaultBranchId]);

  if (!isOpen) return null;

  const payAmount = Number(payInput);
  const getAmount = Number(getInput);
  const numericServicesValue =
    servicesValueInput.trim() === '' ? 0 : Number(servicesValueInput);

  const hasValidPackage =
    Number.isFinite(payAmount) &&
    payAmount > 0 &&
    Number.isFinite(getAmount) &&
    getAmount > 0;

  const previewBalance = hasValidPackage
    ? getAmount -
      (Number.isFinite(numericServicesValue) && numericServicesValue >= 0
        ? numericServicesValue
        : 0)
    : 0;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isAssigning) return;
    const cleanMobile = normalizeMobile(mobileNo);
    if (cleanMobile.length < 10) {
      setError('Enter a valid 10-digit Mobile number.');
      return;
    }
    if (!customerName.trim()) {
      setError('Enter Customer Name.');
      return;
    }
    if (!Number.isFinite(payAmount) || payAmount <= 0) {
      setError('Enter a valid Pay amount greater than 0.');
      return;
    }
    if (!Number.isFinite(getAmount) || getAmount <= 0) {
      setError('Enter a valid Get amount greater than 0.');
      return;
    }
    if (getAmount < payAmount) {
      setError('Get amount must be equal to or greater than Pay amount.');
      return;
    }
    if (!Number.isFinite(numericServicesValue) || numericServicesValue < 0) {
      setError('Services Value must be 0 or greater.');
      return;
    }
    if (!date) {
      setError('Select a valid Date.');
      return;
    }

    setIsAssigning(true);
    setError('');
    try {
      await onAssignPackage({
        customerMobileNo: cleanMobile,
        customerName: customerName.trim(),
        payAmount,
        getAmount,
        servicesValue: numericServicesValue,
        date,
        branchId: branches && branches.length > 0 ? selectedBranchId : undefined,
      });
      onClose();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to assign package. Please retry.'
      );
    } finally {
      setIsAssigning(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="manager-assign-title"
    >
      <div className="w-full max-w-lg bg-white border border-slate-200 rounded-xl shadow-xl overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
          <div>
            <h2 id="manager-assign-title" className="font-display text-lg font-semibold text-slate-900">
              Assign new package
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Create a custom Pay & Get package and link it to this customer mobile number.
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
                htmlFor="mgr-assign-branch"
                className="block text-sm font-medium text-slate-800 mb-1.5"
              >
                Salon Branch
              </label>
              <select
                id="mgr-assign-branch"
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
              <label htmlFor="mgr-assign-mobile" className="block text-sm font-medium text-slate-800 mb-1.5">
                Mobile
              </label>
              <input
                id="mgr-assign-mobile"
                type="tel"
                inputMode="numeric"
                maxLength={10}
                value={mobileNo}
                onChange={(e) => {
                  setMobileNo(normalizeMobile(e.target.value));
                  if (error) setError('');
                }}
                className="w-full px-3.5 py-2.5 text-sm font-mono tabular-nums text-slate-900 bg-slate-50 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-naturals-700/20 focus:border-naturals-700"
              />
            </div>

            <div>
              <label htmlFor="mgr-assign-name" className="block text-sm font-medium text-slate-800 mb-1.5">
                Customer Name
              </label>
              <input
                id="mgr-assign-name"
                type="text"
                value={customerName}
                onChange={(e) => {
                  setCustomerName(e.target.value);
                  if (error) setError('');
                }}
                placeholder="Enter customer full name"
                autoFocus
                className="w-full px-3.5 py-2.5 text-sm text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-naturals-700/20 focus:border-naturals-700"
              />
            </div>
          </div>

          {/* Custom Package Name: Pay [text] Get [text] */}
          <div>
            <span className="block text-sm font-medium text-slate-800 mb-1.5">
              Package Name
            </span>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="flex items-center gap-2">
                <label
                  htmlFor="mgr-assign-pay"
                  className="text-sm font-medium text-slate-700 shrink-0"
                >
                  Pay
                </label>
                <div className="relative flex-1">
                  <span className="absolute left-3 top-1/2 -translate-y-1/2 text-sm font-mono text-slate-500 pointer-events-none">
                    ₹
                  </span>
                  <input
                    id="mgr-assign-pay"
                    type="number"
                    min="1"
                    step="any"
                    value={payInput}
                    onChange={(e) => {
                      setPayInput(e.target.value);
                      if (error) setError('');
                    }}
                    placeholder="5000"
                    className="w-full pl-7 pr-3 py-2.5 text-sm font-mono tabular-nums text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-naturals-700/20 focus:border-naturals-700"
                  />
                </div>
              </div>

              <div className="flex items-center gap-2">
                <label
                  htmlFor="mgr-assign-get"
                  className="text-sm font-medium text-slate-700 shrink-0"
                >
                  Get
                </label>
                <div className="relative flex-1">
                  <span className="absolute left-3 top-1/2 -translate-y-1/2 text-sm font-mono text-slate-500 pointer-events-none">
                    ₹
                  </span>
                  <input
                    id="mgr-assign-get"
                    type="number"
                    min="1"
                    step="any"
                    value={getInput}
                    onChange={(e) => {
                      setGetInput(e.target.value);
                      if (error) setError('');
                    }}
                    placeholder="6500"
                    className="w-full pl-7 pr-3 py-2.5 text-sm font-mono tabular-nums text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-naturals-700/20 focus:border-naturals-700"
                  />
                </div>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="mgr-assign-services" className="block text-sm font-medium text-slate-800 mb-1.5">
                Services Value
              </label>
              <div className="relative">
                <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-sm font-mono text-slate-500 pointer-events-none">
                  ₹
                </span>
                <input
                  id="mgr-assign-services"
                  type="number"
                  min="0"
                  step="any"
                  value={servicesValueInput}
                  onChange={(e) => {
                    setServicesValueInput(e.target.value);
                    if (error) setError('');
                  }}
                  placeholder="0"
                  className="w-full pl-8 pr-4 py-2.5 text-sm font-mono tabular-nums text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-naturals-700/20 focus:border-naturals-700"
                />
              </div>
            </div>

            <div>
              <label htmlFor="mgr-assign-date" className="block text-sm font-medium text-slate-800 mb-1.5">
                Date (DD-MM-YY)
              </label>
              <DateInputDDMMYY
                id="mgr-assign-date"
                value={date}
                onChange={setDate}
                ariaLabel="Package assignment date in DD-MM-YY format"
              />
            </div>
          </div>

          {hasValidPackage && (
            <div className="p-4 rounded-lg bg-slate-50 border border-slate-200 flex items-center justify-between gap-4">
              <div>
                <p className="text-xs text-slate-500">Saved Package Name</p>
                <p className="text-sm font-medium text-slate-900 mt-0.5 tabular-nums">
                  Pay {Math.round(payAmount)} Get {Math.round(getAmount)}
                </p>
              </div>
              <div className="text-right">
                <p className="text-xs text-slate-500">Starting Balance</p>
                <p
                  className={`text-sm font-mono font-semibold tabular-nums mt-0.5 ${
                    previewBalance >= 0 ? 'text-naturals-700' : 'text-amber-700'
                  }`}
                >
                  {formatCurrency(previewBalance)}
                </p>
              </div>
            </div>
          )}

          <div className="flex items-center justify-end gap-3 pt-2 border-t border-slate-200">
            <button
              type="button"
              disabled={isAssigning}
              onClick={onClose}
              className="px-4 py-2 text-sm font-medium text-slate-700 bg-white hover:bg-slate-50 border border-slate-300 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isAssigning}
              className="px-5 py-2 text-sm font-medium text-white bg-naturals-700 hover:bg-naturals-800 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {isAssigning ? 'Assigning...' : 'Assign Package'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
