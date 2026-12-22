import React, { useEffect, useMemo, useState } from 'react';
import { Loader2, ReceiptText, X } from 'lucide-react';
import { fetchSoldPackageServices } from '../data/salonDataClient';
import {
  formatCurrency,
  formatDateShort,
  formatPackagePayGetLabel,
  getSoldPackageServicesUsed,
  parseDateToYmd,
  resolveStaffTag,
  sumServicesTotal,
} from '../data/salonStore';
import {
  ManagerAccount,
  OwnerAccount,
  SalonBranch,
  SoldPackage,
  SoldServiceItem,
} from '../types/salon';
import { ThermalInvoiceData } from '../utils/thermalInvoicePdf';
import { SavedInvoiceModal } from './SavedInvoiceModal';

interface ServiceHistoryModalProps {
  soldPackage: SoldPackage | null;
  managers?: ManagerAccount[];
  owners?: OwnerAccount[];
  branches?: SalonBranch[];
  onClose: () => void;
}

type SelectedInvoicePreview = ThermalInvoiceData & {
  savedAt?: string;
  recordedBy?: string;
};

export const ServiceHistoryModal: React.FC<ServiceHistoryModalProps> = ({
  soldPackage,
  managers = [],
  owners = [],
  branches = [],
  onClose,
}) => {
  const [services, setServices] = useState<SoldServiceItem[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [selectedInvoice, setSelectedInvoice] =
    useState<SelectedInvoicePreview | null>(null);

  useEffect(() => {
    setSelectedInvoice(null);
    if (!soldPackage) {
      setServices([]);
      setLoadError('');
      setIsLoading(false);
      return;
    }

    let cancelled = false;
    setIsLoading(true);
    setLoadError('');

    fetchSoldPackageServices(soldPackage.id)
      .then((items) => {
        if (!cancelled) {
          setServices(items);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setLoadError(
            err instanceof Error ? err.message : 'Failed to load service history.'
          );
        }
      })
      .finally(() => {
        if (!cancelled) {
          setIsLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [soldPackage]);

  const branchDetails = useMemo(() => {
    if (!soldPackage) return undefined;
    if (soldPackage.branchId) {
      const byId = branches.find((b) => b.id === soldPackage.branchId);
      if (byId) return byId;
    }
    if (soldPackage.branchName) {
      const byName = branches.find(
        (b) => b.name.toLowerCase() === soldPackage.branchName!.toLowerCase()
      );
      if (byName) return byName;
    }
    return undefined;
  }, [branches, soldPackage]);

  const invoiceByServiceId = useMemo(() => {
    const map = new Map<string, SelectedInvoicePreview>();
    if (!soldPackage) return map;

    const packageLabel = formatPackagePayGetLabel(
      soldPackage.packageValue,
      soldPackage.serviceValue
    );
    let runningUsed = 0;

    services.forEach((srv, idx) => {
      const recordedBy = resolveStaffTag(
        srv.createdByName,
        srv.createdBy,
        managers,
        owners
      );

      if (srv.invoice) {
        map.set(srv.id, {
          ...srv.invoice,
          receiptNo: soldPackage.receiptNo || srv.invoice.receiptNo,
          branchLogoDataUrl: branchDetails?.logoDataUrl,
          recordedBy: recordedBy !== '—' ? recordedBy : undefined,
        });
        runningUsed += Number.isFinite(srv.priceInclGst) ? srv.priceInclGst : 0;
        return;
      }

      const amount = Number.isFinite(srv.priceInclGst) ? srv.priceInclGst : 0;
      const previousBalance = soldPackage.serviceValue - runningUsed;
      const nextUsed = runningUsed + amount;
      const nextBalance = soldPackage.serviceValue - nextUsed;
      runningUsed = nextUsed;

      const dateYmd =
        (srv.date ? parseDateToYmd(srv.date) : null) ||
        parseDateToYmd(soldPackage.assignedAt) ||
        new Date().toISOString().slice(0, 10);

      const isInitial =
        idx === 0 && /initial services/i.test(srv.serviceName || '');

      map.set(srv.id, {
        customerName: soldPackage.customerName,
        customerMobileNo: soldPackage.customerMobileNo,
        receiptNo: soldPackage.receiptNo,
        packageName: packageLabel,
        previousBalance,
        servicesValueUsed: nextUsed,
        balanceServicesValue: nextBalance,
        latestServiceAmount: amount,
        date: dateYmd,
        actionType: isInitial ? 'assigned' : 'updated',
        branchId: soldPackage.branchId || branchDetails?.id,
        branchName: soldPackage.branchName || branchDetails?.name,
        branchAddress: branchDetails?.address,
        branchPhone: branchDetails?.phone,
        branchGstin: branchDetails?.gstin,
        branchLogoDataUrl: branchDetails?.logoDataUrl,
        savedAt: srv.createdAt,
        recordedBy: recordedBy !== '—' ? recordedBy : undefined,
      });
    });

    return map;
  }, [services, soldPackage, managers, owners, branchDetails]);

  if (!soldPackage) return null;

  const servicesUsed =
    services.length > 0
      ? sumServicesTotal(services)
      : getSoldPackageServicesUsed(soldPackage);
  const balance = soldPackage.serviceValue - servicesUsed;
  const packageEnteredBy = resolveStaffTag(
    soldPackage.createdByName,
    soldPackage.createdBy,
    managers,
    owners
  );
  const packageEditedBy =
    soldPackage.updatedBy || soldPackage.updatedByName
      ? resolveStaffTag(soldPackage.updatedByName, soldPackage.updatedBy, managers, owners)
      : '';

  return (
    <>
      <div
        className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4"
        role="dialog"
        aria-modal="true"
        aria-labelledby="service-history-title"
      >
        <div className="w-full max-w-3xl bg-white border border-slate-200 rounded-xl shadow-xl overflow-hidden">
          <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
            <div>
              <p className="text-xs font-mono text-slate-500">
                {soldPackage.receiptNo} · {soldPackage.customerMobileNo}
              </p>
              <h2
                id="service-history-title"
                className="font-display text-lg font-semibold text-slate-900 mt-0.5"
              >
                {soldPackage.customerName} — Service History
              </h2>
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

          <div className="p-6 space-y-6 max-h-[80vh] overflow-y-auto">
            <div className="space-y-4 pb-5 border-b border-slate-200">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                <div>
                  <p className="text-xs text-slate-500">Package Name</p>
                  <p className="text-sm font-semibold text-slate-900 tabular-nums mt-1">
                    {formatPackagePayGetLabel(
                      soldPackage.packageValue,
                      soldPackage.serviceValue
                    )}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-slate-500">Assigned Date</p>
                  <p className="text-sm font-mono tabular-nums text-slate-900 mt-1">
                    {formatDateShort(soldPackage.assignedAt)}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-slate-500">Services Value Used</p>
                  <p className="text-sm font-mono font-semibold tabular-nums text-slate-900 mt-1">
                    {formatCurrency(servicesUsed)}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-slate-500">Balance Service Value</p>
                  <p
                    className={`text-sm font-mono font-semibold tabular-nums mt-1 ${
                      balance > 0
                        ? 'text-naturals-700'
                        : balance === 0
                        ? 'text-slate-600'
                        : 'text-amber-700'
                    }`}
                  >
                    {formatCurrency(balance)}
                  </p>
                  {balance <= 0 && (
                    <p className="text-[11px] font-medium text-slate-500 mt-0.5">
                      {balance < 0
                        ? `Package Closed · Extra ${formatCurrency(Math.abs(balance))}`
                        : 'Package Closed'}
                    </p>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="inline-flex items-center px-2 py-0.5 rounded bg-slate-100 border border-slate-200 font-medium text-slate-700">
                  Entered by: {packageEnteredBy}
                </span>
                {packageEditedBy && packageEditedBy !== '—' && (
                  <span className="inline-flex items-center px-2 py-0.5 rounded bg-naturals-50 border border-naturals-200 font-medium text-naturals-800">
                    Last edited by: {packageEditedBy}
                    {soldPackage.updatedAt
                      ? ` · ${formatDateShort(soldPackage.updatedAt)}`
                      : ''}
                  </span>
                )}
              </div>
            </div>

            <div>
              <h3 className="text-sm font-medium text-slate-900 mb-3">
                Recorded Service Visits ({isLoading ? '…' : services.length})
              </h3>
              {isLoading ? (
                <div className="py-10 px-4 text-center border border-slate-200 rounded-lg bg-slate-50 flex flex-col items-center gap-2">
                  <Loader2 className="w-5 h-5 text-naturals-700 animate-spin" aria-hidden="true" />
                  <p className="text-xs text-slate-500">Loading service history…</p>
                </div>
              ) : loadError ? (
                <div className="py-6 px-4 text-center border border-red-200 rounded-lg bg-red-50 text-sm text-red-700">
                  Unable to load service visits. Please try again.
                </div>
              ) : services.length === 0 ? (
                <div className="py-10 px-4 text-center border border-slate-200 rounded-lg bg-slate-50">
                  <p className="text-sm font-medium text-slate-700">
                    No services recorded yet
                  </p>
                  <p className="text-xs text-slate-500 mt-1">
                    Full balance of {formatCurrency(soldPackage.serviceValue)} is still available.
                  </p>
                </div>
              ) : (
                <div className="border border-slate-200 rounded-lg overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-xs font-medium text-slate-500">
                        <th className="py-2.5 px-4 whitespace-nowrap">Date</th>
                        <th className="py-2.5 px-4">Service Entry</th>
                        <th className="py-2.5 px-4 whitespace-nowrap">Entered / Edited By</th>
                        <th className="py-2.5 px-4 text-right whitespace-nowrap">Amount</th>
                        <th className="py-2.5 px-4 text-right whitespace-nowrap">Invoice</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 text-sm">
                      {services.map((srv) => {
                        const srvAdded = resolveStaffTag(
                          srv.createdByName,
                          srv.createdBy,
                          managers,
                          owners
                        );
                        const srvEdited =
                          srv.updatedBy || srv.updatedByName
                            ? resolveStaffTag(srv.updatedByName, srv.updatedBy, managers, owners)
                            : '';
                        const showSrvEdited =
                          Boolean(srvEdited && srvEdited !== '—') &&
                          srvEdited !== srvAdded;
                        const invoiceData = invoiceByServiceId.get(srv.id) ?? null;

                        return (
                          <tr key={srv.id}>
                            <td className="py-2.5 px-4 font-mono text-xs tabular-nums text-slate-600 whitespace-nowrap">
                              {srv.date
                                ? formatDateShort(`${srv.date}T12:00:00`)
                                : formatDateShort(soldPackage.assignedAt)}
                            </td>
                            <td className="py-2.5 px-4 text-slate-900">{srv.serviceName}</td>
                            <td className="py-2.5 px-4 whitespace-nowrap">
                              <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-slate-100 border border-slate-200 text-[11px] font-medium text-slate-700">
                                {srvAdded}
                              </span>
                              {showSrvEdited && (
                                <span className="ml-1.5 inline-flex items-center px-1.5 py-0.5 rounded bg-naturals-50 border border-naturals-200 text-[11px] font-medium text-naturals-800">
                                  Edited: {srvEdited}
                                </span>
                              )}
                            </td>
                            <td className="py-2.5 px-4 text-right font-mono tabular-nums font-medium text-slate-900 whitespace-nowrap">
                              {formatCurrency(srv.priceInclGst)}
                            </td>
                            <td className="py-2.5 px-4 text-right whitespace-nowrap">
                              {invoiceData && (
                                <button
                                  type="button"
                                  onClick={() => setSelectedInvoice(invoiceData)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-naturals-800 bg-naturals-50 hover:bg-naturals-100 border border-naturals-200 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                                >
                                  <ReceiptText className="w-3.5 h-3.5" aria-hidden="true" />
                                  Invoice
                                </button>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                    <tfoot>
                      <tr className="bg-slate-50 border-t border-slate-200 text-xs font-mono tabular-nums">
                        <td colSpan={3} className="py-2.5 px-4 font-sans font-medium text-slate-700">
                          Total Services Used
                        </td>
                        <td className="py-2.5 px-4 text-right font-semibold text-slate-900">
                          {formatCurrency(servicesUsed)}
                        </td>
                        <td />
                      </tr>
                    </tfoot>
                  </table>
                </div>
              )}
            </div>
          </div>

          <div className="flex justify-end px-6 py-4 border-t border-slate-200 bg-slate-50">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-sm font-medium text-slate-700 bg-white hover:bg-slate-100 border border-slate-300 rounded-lg transition-colors cursor-pointer"
            >
              Close
            </button>
          </div>
        </div>
      </div>

      <SavedInvoiceModal
        invoice={selectedInvoice}
        onClose={() => setSelectedInvoice(null)}
      />
    </>
  );
};
