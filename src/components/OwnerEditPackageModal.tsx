import React, { useEffect, useRef, useState } from 'react';
import { Loader2, Plus, Trash2, X } from 'lucide-react';
import {
  fetchSoldPackageServices,
  OwnerPackageServiceDraft,
  OwnerUpdateSoldPackageInput,
} from '../data/salonDataClient';
import {
  DEFAULT_BRANCH_ID,
  DEFAULT_BRANCH_NAME,
  formatCurrency,
  formatDateShort,
  getTodayDateInputValue,
  normalizeMobile,
  parseDateToYmd,
} from '../data/salonStore';
import { SalonBranch, SoldPackage } from '../types/salon';
import { DateInputDDMMYY } from './DateInputDDMMYY';

interface OwnerEditPackageModalProps {
  soldPackage: SoldPackage | null;
  focusServiceId?: string | null;
  branches?: SalonBranch[];
  onClose: () => void;
  onSave: (
    soldPackageId: string,
    input: OwnerUpdateSoldPackageInput
  ) => Promise<void>;
}

interface EditableServiceRow extends OwnerPackageServiceDraft {
  clientKey: string;
  priceInput: string;
  createdByName?: string;
  updatedByName?: string;
}

function formatSaveErrorMessage(err: unknown): string {
  if (!(err instanceof Error)) {
    return 'Unable to save package changes. Please retry.';
  }
  try {
    const parsed = JSON.parse(err.message) as { error?: string };
    if (parsed && typeof parsed.error === 'string' && parsed.error) {
      return `Database error: ${parsed.error}`;
    }
  } catch {
    // Plain error message
  }
  return err.message;
}

export const OwnerEditPackageModal: React.FC<OwnerEditPackageModalProps> = ({
  soldPackage,
  focusServiceId = null,
  branches = [],
  onClose,
  onSave,
}) => {
  const [receiptNo, setReceiptNo] = useState('');
  const [branchId, setBranchId] = useState(DEFAULT_BRANCH_ID);
  const [customerName, setCustomerName] = useState('');
  const [mobileNo, setMobileNo] = useState('');
  const [payInput, setPayInput] = useState('');
  const [getInput, setGetInput] = useState('');
  const [assignedDate, setAssignedDate] = useState(getTodayDateInputValue());
  const [services, setServices] = useState<EditableServiceRow[]>([]);
  const [isLoadingServices, setIsLoadingServices] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [error, setError] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const focusedRowRef = useRef<HTMLDivElement | null>(null);
  const focusedAmountInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!soldPackage) {
      setServices([]);
      setLoadError('');
      setError('');
      setIsLoadingServices(false);
      setIsSaving(false);
      return;
    }

    const defaultDate =
      parseDateToYmd(soldPackage.assignedAt) || getTodayDateInputValue();

    setReceiptNo(soldPackage.receiptNo);
    setBranchId(soldPackage.branchId || branches[0]?.id || DEFAULT_BRANCH_ID);
    setCustomerName(soldPackage.customerName);
    setMobileNo(soldPackage.customerMobileNo);
    setPayInput(String(soldPackage.packageValue));
    setGetInput(String(soldPackage.serviceValue));
    setAssignedDate(defaultDate);
    setError('');
    setLoadError('');
    setIsSaving(false);
    setIsLoadingServices(true);

    let cancelled = false;
    fetchSoldPackageServices(soldPackage.id)
      .then((items) => {
        if (cancelled) return;
        setServices(
          items.map((srv, idx) => ({
            clientKey: srv.id || `loaded_${idx}`,
            id: srv.id,
            serviceName: srv.serviceName,
            priceInclGst: srv.priceInclGst,
            priceInput: String(srv.priceInclGst),
            date: (srv.date ? parseDateToYmd(srv.date) : null) || defaultDate,
            createdByName: srv.createdByName,
            updatedByName: srv.updatedByName,
          }))
        );
      })
      .catch((err) => {
        if (cancelled) return;
        setLoadError(formatSaveErrorMessage(err));
      })
      .finally(() => {
        if (!cancelled) {
          setIsLoadingServices(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [soldPackage]);

  useEffect(() => {
    if (!soldPackage || !focusServiceId || isLoadingServices || loadError) return;
    if (!services.some((s) => s.id === focusServiceId)) return;
    const timer = window.setTimeout(() => {
      focusedRowRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      focusedAmountInputRef.current?.focus();
      focusedAmountInputRef.current?.select();
    }, 60);
    return () => window.clearTimeout(timer);
  }, [soldPackage, focusServiceId, isLoadingServices, loadError, services]);

  if (!soldPackage) return null;

  const payAmount = Number(payInput);
  const getAmount = Number(getInput);
  const servicesUsedTotal = services.reduce((sum, row) => {
    const val = Number(row.priceInput);
    return sum + (Number.isFinite(val) && val >= 0 ? val : 0);
  }, 0);
  const validGet = Number.isFinite(getAmount) && getAmount >= 0 ? getAmount : 0;
  const previewBalance = validGet - servicesUsedTotal;

  const handleAddServiceRow = () => {
    setServices((prev) => [
      ...prev,
      {
        clientKey: `new_${Date.now()}_${prev.length}`,
        serviceName: 'Service Visit',
        priceInclGst: 0,
        priceInput: '',
        date: assignedDate || getTodayDateInputValue(),
      },
    ]);
    if (error) setError('');
  };

  const handleUpdateServiceRow = (
    clientKey: string,
    patch: Partial<EditableServiceRow>
  ) => {
    setServices((prev) =>
      prev.map((row) => (row.clientKey === clientKey ? { ...row, ...patch } : row))
    );
    if (error) setError('');
  };

  const handleRemoveServiceRow = (clientKey: string) => {
    setServices((prev) => prev.filter((row) => row.clientKey !== clientKey));
    if (error) setError('');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSaving || isLoadingServices || loadError) return;

    const cleanReceipt = receiptNo.trim();
    if (!cleanReceipt) {
      setError('Enter Receipt No.');
      return;
    }

    const cleanName = customerName.trim();
    if (!cleanName) {
      setError('Enter Customer Name.');
      return;
    }

    const cleanMobile = normalizeMobile(mobileNo);
    if (cleanMobile.length !== 10) {
      setError('Enter a valid 10-digit Mobile number.');
      return;
    }

    if (!Number.isFinite(payAmount) || payAmount < 0) {
      setError('Enter a valid Package Pay amount (0 or greater).');
      return;
    }

    if (!Number.isFinite(getAmount) || getAmount <= 0) {
      setError('Enter a valid Service Get amount greater than 0.');
      return;
    }

    if (getAmount < payAmount) {
      setError('Service Value (Get) must be equal to or greater than Package Value (Pay).');
      return;
    }

    if (!assignedDate) {
      setError('Select a valid Assigned Date.');
      return;
    }

    const preparedServices: OwnerPackageServiceDraft[] = [];
    for (let i = 0; i < services.length; i += 1) {
      const row = services[i];
      const srvName = row.serviceName.trim();
      const srvPrice =
        row.priceInput.trim() === '' ? 0 : Number(row.priceInput);

      if (!srvName) {
        setError(`Enter a Service Entry description on visit #${i + 1}.`);
        return;
      }
      if (!Number.isFinite(srvPrice) || srvPrice < 0) {
        setError(`Enter a valid amount (0 or greater) on visit #${i + 1}.`);
        return;
      }

      preparedServices.push({
        id: row.id,
        serviceName: srvName,
        priceInclGst: srvPrice,
        date: row.date || assignedDate,
      });
    }

    const selectedBranch = branches.find((b) => b.id === branchId);
    const resolvedBranchId = selectedBranch?.id || branchId || DEFAULT_BRANCH_ID;
    const resolvedBranchName =
      selectedBranch?.name ||
      (soldPackage.branchId === resolvedBranchId ? soldPackage.branchName : undefined) ||
      DEFAULT_BRANCH_NAME;

    setIsSaving(true);
    setError('');
    try {
      await onSave(soldPackage.id, {
        receiptNo: cleanReceipt,
        customerName: cleanName,
        customerMobileNo: cleanMobile,
        packageValue: payAmount,
        serviceValue: getAmount,
        assignedDate,
        branchId: resolvedBranchId,
        branchName: resolvedBranchName,
        services: preparedServices,
      });
      onClose();
    } catch (err) {
      setError(formatSaveErrorMessage(err));
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="owner-edit-pkg-title"
    >
      <div className="w-full max-w-3xl bg-white border border-slate-200 rounded-xl shadow-xl overflow-hidden flex flex-col max-h-[90vh]">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 shrink-0">
          <div>
            <h2
              id="owner-edit-pkg-title"
              className="font-display text-lg font-semibold text-slate-900"
            >
              Edit Package Record
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Update customer details, package Pay/Get value, and recorded service visits.
            </p>
            {(soldPackage.createdByName || soldPackage.updatedByName) && (
              <p className="text-[11px] text-slate-500 mt-1">
                {soldPackage.createdByName && `Entered by: ${soldPackage.createdByName}`}
                {soldPackage.createdByName && soldPackage.updatedByName ? ' · ' : ''}
                {soldPackage.updatedByName &&
                  `Last edited by: ${soldPackage.updatedByName}${
                    soldPackage.updatedAt ? ` (${formatDateShort(soldPackage.updatedAt)})` : ''
                  }`}
              </p>
            )}
          </div>
          <button
            type="button"
            disabled={isSaving}
            onClick={onClose}
            aria-label="Close modal"
            className="p-2 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer disabled:opacity-50"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-col flex-1 min-h-0">
          <div className="p-6 space-y-5 overflow-y-auto flex-1">
            {error && (
              <div
                role="alert"
                className="p-3 rounded-lg bg-red-50 border border-red-200 text-sm text-red-700"
              >
                {error}
              </div>
            )}

            {branches.length > 0 && (
              <div>
                <label
                  htmlFor="edit-pkg-branch"
                  className="block text-xs font-medium text-slate-700 mb-1.5"
                >
                  Salon Branch
                </label>
                <select
                  id="edit-pkg-branch"
                  value={branchId}
                  onChange={(e) => {
                    setBranchId(e.target.value);
                    if (error) setError('');
                  }}
                  className="w-full px-3.5 py-2 text-sm text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-naturals-700/20 focus:border-naturals-700 cursor-pointer"
                >
                  {branches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label
                  htmlFor="edit-pkg-receipt"
                  className="block text-xs font-medium text-slate-700 mb-1.5"
                >
                  Receipt No
                </label>
                <input
                  id="edit-pkg-receipt"
                  type="text"
                  maxLength={40}
                  value={receiptNo}
                  onChange={(e) => {
                    setReceiptNo(e.target.value);
                    if (error) setError('');
                  }}
                  className="w-full px-3.5 py-2 text-sm font-mono text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-naturals-700/20 focus:border-naturals-700"
                />
              </div>

              <div>
                <label
                  htmlFor="edit-pkg-mobile"
                  className="block text-xs font-medium text-slate-700 mb-1.5"
                >
                  Mobile No
                </label>
                <input
                  id="edit-pkg-mobile"
                  type="tel"
                  inputMode="numeric"
                  maxLength={10}
                  value={mobileNo}
                  onChange={(e) => {
                    setMobileNo(normalizeMobile(e.target.value));
                    if (error) setError('');
                  }}
                  className="w-full px-3.5 py-2 text-sm font-mono tabular-nums text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-naturals-700/20 focus:border-naturals-700"
                />
              </div>

              <div>
                <label
                  htmlFor="edit-pkg-date"
                  className="block text-xs font-medium text-slate-700 mb-1.5"
                >
                  Assigned Date (DD-MM-YY)
                </label>
                <DateInputDDMMYY
                  id="edit-pkg-date"
                  value={assignedDate}
                  onChange={setAssignedDate}
                  ariaLabel="Assigned package date in DD-MM-YY format"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label
                  htmlFor="edit-pkg-name"
                  className="block text-xs font-medium text-slate-700 mb-1.5"
                >
                  Customer Name
                </label>
                <input
                  id="edit-pkg-name"
                  type="text"
                  maxLength={120}
                  value={customerName}
                  onChange={(e) => {
                    setCustomerName(e.target.value);
                    if (error) setError('');
                  }}
                  className="w-full px-3.5 py-2 text-sm text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-naturals-700/20 focus:border-naturals-700"
                />
              </div>

              <div>
                <label
                  htmlFor="edit-pkg-pay"
                  className="block text-xs font-medium text-slate-700 mb-1.5"
                >
                  Package Value (Pay)
                </label>
                <div className="relative">
                  <span className="absolute left-3 top-1/2 -translate-y-1/2 text-sm font-mono text-slate-500 pointer-events-none">
                    ₹
                  </span>
                  <input
                    id="edit-pkg-pay"
                    type="number"
                    min="0"
                    step="any"
                    value={payInput}
                    onChange={(e) => {
                      setPayInput(e.target.value);
                      if (error) setError('');
                    }}
                    className="w-full pl-7 pr-3 py-2 text-sm font-mono tabular-nums text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-naturals-700/20 focus:border-naturals-700"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="edit-pkg-get"
                  className="block text-xs font-medium text-slate-700 mb-1.5"
                >
                  Service Value (Get)
                </label>
                <div className="relative">
                  <span className="absolute left-3 top-1/2 -translate-y-1/2 text-sm font-mono text-slate-500 pointer-events-none">
                    ₹
                  </span>
                  <input
                    id="edit-pkg-get"
                    type="number"
                    min="1"
                    step="any"
                    value={getInput}
                    onChange={(e) => {
                      setGetInput(e.target.value);
                      if (error) setError('');
                    }}
                    className="w-full pl-7 pr-3 py-2 text-sm font-mono tabular-nums text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-naturals-700/20 focus:border-naturals-700"
                  />
                </div>
              </div>
            </div>

            {/* Live Balance Summary */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 p-4 rounded-lg bg-slate-50 border border-slate-200">
              <div>
                <p className="text-xs text-slate-500">Package Label</p>
                <p className="text-sm font-semibold text-slate-900 tabular-nums mt-0.5">
                  Pay {formatCurrency(Number.isFinite(payAmount) && payAmount >= 0 ? payAmount : 0)}{' '}
                  Get {formatCurrency(validGet)}
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Total Services Used</p>
                <p className="text-sm font-mono font-semibold tabular-nums text-slate-900 mt-0.5">
                  {formatCurrency(servicesUsedTotal)}
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Balance Service Value</p>
                <p
                  className={`text-sm font-mono font-semibold tabular-nums mt-0.5 ${
                    previewBalance > 0
                      ? 'text-naturals-700'
                      : previewBalance === 0
                      ? 'text-slate-700'
                      : 'text-amber-700'
                  }`}
                >
                  {formatCurrency(previewBalance)}
                  {previewBalance <= 0 && (
                    <span className="ml-1.5 font-sans text-xs font-normal text-slate-500">
                      (Closed)
                    </span>
                  )}
                </p>
              </div>
            </div>

            {/* Recorded Service Visits Editor */}
            <div>
              <div className="flex items-center justify-between gap-3 mb-2.5">
                <h3 className="text-sm font-medium text-slate-900">
                  Recorded Service Visits ({isLoadingServices ? '…' : services.length})
                </h3>
                <button
                  type="button"
                  disabled={isLoadingServices || Boolean(loadError)}
                  onClick={handleAddServiceRow}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-naturals-700 bg-naturals-50 hover:bg-naturals-100 border border-naturals-200 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                >
                  <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                  Add Visit
                </button>
              </div>

              {isLoadingServices ? (
                <div className="py-8 px-4 text-center border border-slate-200 rounded-lg bg-slate-50 flex flex-col items-center gap-2">
                  <Loader2 className="w-5 h-5 text-naturals-700 animate-spin" aria-hidden="true" />
                  <p className="text-xs text-slate-500">Loading recorded service visits…</p>
                </div>
              ) : loadError ? (
                <div className="p-4 border border-red-200 rounded-lg bg-red-50 text-sm text-red-700">
                  {loadError}
                </div>
              ) : services.length === 0 ? (
                <div className="py-8 px-4 text-center border border-dashed border-slate-300 rounded-lg bg-slate-50/70">
                  <p className="text-sm font-medium text-slate-700">
                    No service visits recorded
                  </p>
                  <p className="text-xs text-slate-500 mt-1">
                    Click &quot;Add Visit&quot; above if you want to log a service entry for this customer.
                  </p>
                </div>
              ) : (
                <div className="border border-slate-200 rounded-lg divide-y divide-slate-200">
                  {services.map((srv, idx) => {
                    const isFocusedRow = Boolean(focusServiceId && srv.id === focusServiceId);
                    return (
                    <div
                      key={srv.clientKey}
                      ref={isFocusedRow ? focusedRowRef : undefined}
                      className={`p-3 grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-center transition-colors ${
                        isFocusedRow
                          ? 'bg-amber-50/80 ring-1 ring-inset ring-amber-300'
                          : ''
                      }`}
                    >
                      <div className="sm:col-span-4">
                        <label
                          htmlFor={`visit-date-${srv.clientKey}`}
                          className="sr-only"
                        >
                          Visit {idx + 1} date
                        </label>
                        <DateInputDDMMYY
                          id={`visit-date-${srv.clientKey}`}
                          value={srv.date}
                          onChange={(nextYmd) =>
                            handleUpdateServiceRow(srv.clientKey, { date: nextYmd })
                          }
                          ariaLabel={`Visit ${idx + 1} date in DD-MM-YY format`}
                        />
                      </div>

                      <div className="sm:col-span-5">
                        <label
                          htmlFor={`visit-name-${srv.clientKey}`}
                          className="sr-only"
                        >
                          Visit {idx + 1} service entry
                        </label>
                        <input
                          id={`visit-name-${srv.clientKey}`}
                          type="text"
                          maxLength={200}
                          value={srv.serviceName}
                          onChange={(e) =>
                            handleUpdateServiceRow(srv.clientKey, {
                              serviceName: e.target.value,
                            })
                          }
                          placeholder="Service entry description"
                          className="w-full px-3 py-2.5 text-sm text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-naturals-700/20 focus:border-naturals-700"
                        />
                      </div>

                      <div className="sm:col-span-2">
                        <label
                          htmlFor={`visit-amount-${srv.clientKey}`}
                          className="sr-only"
                        >
                          Visit {idx + 1} amount
                        </label>
                        <div className="relative">
                          <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-xs font-mono text-slate-500 pointer-events-none">
                            ₹
                          </span>
                          <input
                            ref={isFocusedRow ? focusedAmountInputRef : undefined}
                            id={`visit-amount-${srv.clientKey}`}
                            type="number"
                            min="0"
                            step="any"
                            value={srv.priceInput}
                            onChange={(e) =>
                              handleUpdateServiceRow(srv.clientKey, {
                                priceInput: e.target.value,
                              })
                            }
                            placeholder="0"
                            className="w-full pl-6 pr-2 py-2.5 text-sm font-mono tabular-nums text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-naturals-700/20 focus:border-naturals-700"
                          />
                        </div>
                      </div>

                      <div className="sm:col-span-1 flex justify-end">
                        <button
                          type="button"
                          onClick={() => handleRemoveServiceRow(srv.clientKey)}
                          aria-label={`Remove service visit ${idx + 1}`}
                          className="p-2 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-lg transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                      {(srv.createdByName || srv.updatedByName || isFocusedRow) && (
                        <div className="sm:col-span-12 flex flex-wrap items-center gap-2 text-[11px] text-slate-500 -mt-1">
                          {isFocusedRow && (
                            <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-amber-100 border border-amber-300 text-amber-900 font-semibold">
                              Editing selected invoice
                            </span>
                          )}
                          {(srv.createdByName || srv.updatedByName) && (
                            <span>
                              {srv.createdByName && `Entered by ${srv.createdByName}`}
                              {srv.updatedByName && srv.updatedByName !== srv.createdByName
                                ? ` · Edited by ${srv.updatedByName}`
                                : ''}
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          <div className="flex items-center justify-end gap-3 px-6 py-4 border-t border-slate-200 bg-slate-50 shrink-0">
            <button
              type="button"
              disabled={isSaving}
              onClick={onClose}
              className="px-4 py-2 text-sm font-medium text-slate-700 bg-white hover:bg-slate-100 border border-slate-300 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSaving || isLoadingServices || Boolean(loadError)}
              className="px-5 py-2 text-sm font-medium text-white bg-naturals-700 hover:bg-naturals-800 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {isSaving ? 'Saving...' : 'Save Changes'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
