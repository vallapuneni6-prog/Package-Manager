import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Download,
  History,
  LogOut,
  RotateCcw,
  Scissors,
  Search,
  UserPlus,
  X,
} from 'lucide-react';
import {
  formatCurrency,
  formatDateShort,
  formatPackagePayGetLabel,
  getSoldPackageServicesUsed,
  getTodayDateInputValue,
  normalizeMobile,
} from '../data/salonStore';
import { ManagerSession, SalonDatabaseState, SoldPackage } from '../types/salon';
import { downloadThermalInvoiceImage } from '../utils/thermalInvoicePdf';
import { DateInputDDMMYY } from './DateInputDDMMYY';
import { ManagerAssignModal } from './ManagerAssignModal';
import { ServiceHistoryModal } from './ServiceHistoryModal';

interface ManagerPortalProps {
  session: ManagerSession;
  db: SalonDatabaseState;
  onLogout: () => void;
  onResetDemo: () => Promise<void> | void;
  onSwitchToOwner?: () => void;
  onUpdatePackageService: (
    soldPackageId: string,
    newServicesAmount: number,
    date: string
  ) => Promise<{ previousBalance: number; nextUsed: number; nextBalance: number }>;
  onQuickAssignPackage: (payload: {
    customerMobileNo: string;
    customerName: string;
    payAmount: number;
    getAmount: number;
    servicesValue: number;
    date: string;
  }) => Promise<{ receiptNo: string; soldId: string }>;
}

interface InvoiceSnapshot {
  soldPackageId: string;
  customerName: string;
  customerMobileNo: string;
  receiptNo: string;
  packageName: string;
  previousBalance: number;
  servicesValueUsed: number;
  balanceServicesValue: number;
  latestServiceAmount: number;
  date: string;
  actionType: 'assigned' | 'updated';
}

export const ManagerPortal: React.FC<ManagerPortalProps> = ({
  session,
  db,
  onLogout,
  onResetDemo,
  onSwitchToOwner,
  onUpdatePackageService,
  onQuickAssignPackage,
}) => {
  const [searchInput, setSearchInput] = useState('');
  const [searchedMobile, setSearchedMobile] = useState<string | null>(null);
  const [searchError, setSearchError] = useState('');

  const [selectedSoldId, setSelectedSoldId] = useState<string>('');
  const [newServicesAmount, setNewServicesAmount] = useState('');
  const [serviceDate, setServiceDate] = useState(getTodayDateInputValue());
  const [updateError, setUpdateError] = useState('');
  const [isUpdating, setIsUpdating] = useState(false);
  const [statusBanner, setStatusBanner] = useState<string | null>(null);

  const [invoiceSnapshot, setInvoiceSnapshot] = useState<InvoiceSnapshot | null>(null);
  const [logoFailed, setLogoFailed] = useState(false);
  const [isDownloadingPdf, setIsDownloadingPdf] = useState(false);

  const [isAssignModalOpen, setIsAssignModalOpen] = useState(false);
  const [historyPackage, setHistoryPackage] = useState<SoldPackage | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!statusBanner) return;
    const timer = window.setTimeout(() => setStatusBanner(null), 4500);
    return () => window.clearTimeout(timer);
  }, [statusBanner]);

  const matchingPackages = useMemo(() => {
    if (!searchedMobile) return [];
    const matches = db.soldPackages.filter(
      (sp) => sp.customerMobileNo === searchedMobile
    );
    return [...matches].sort((a, b) => {
      const aActive =
        a.serviceValue > 0 && a.serviceValue - getSoldPackageServicesUsed(a) > 0;
      const bActive =
        b.serviceValue > 0 && b.serviceValue - getSoldPackageServicesUsed(b) > 0;
      if (aActive !== bActive) {
        return aActive ? -1 : 1;
      }
      const timeA = new Date(a.assignedAt).getTime() || 0;
      const timeB = new Date(b.assignedAt).getTime() || 0;
      return timeB - timeA;
    });
  }, [db.soldPackages, searchedMobile]);

  useEffect(() => {
    if (matchingPackages.length > 0) {
      const stillExists = matchingPackages.some((p) => p.id === selectedSoldId);
      if (!stillExists) {
        const preferred =
          matchingPackages.find(
            (p) => p.serviceValue - getSoldPackageServicesUsed(p) > 0
          ) ?? matchingPackages[0];
        setSelectedSoldId(preferred.id);
      }
    } else {
      setSelectedSoldId('');
    }
  }, [matchingPackages, selectedSoldId]);

  const activePackage: SoldPackage | null = useMemo(
    () => matchingPackages.find((p) => p.id === selectedSoldId) ?? matchingPackages[0] ?? null,
    [matchingPackages, selectedSoldId]
  );

  const executeLookup = (rawMobile: string) => {
    const clean = normalizeMobile(rawMobile);
    setSearchInput(clean);
    if (clean.length < 10) {
      setSearchError('Enter a 10-digit customer mobile number to search.');
      setSearchedMobile(null);
      setInvoiceSnapshot(null);
      return;
    }
    setSearchError('');
    setSearchedMobile(clean);
    setNewServicesAmount('');
    setServiceDate(getTodayDateInputValue());
    setUpdateError('');
    setInvoiceSnapshot(null);
  };

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    executeLookup(searchInput);
  };

  const handleSearchInputChange = (val: string) => {
    const clean = normalizeMobile(val);
    setSearchInput(clean);
    if (searchError) setSearchError('');
    if (clean.length === 10) {
      setSearchedMobile(clean);
      setNewServicesAmount('');
      setServiceDate(getTodayDateInputValue());
      setUpdateError('');
      setInvoiceSnapshot(null);
    } else if (searchedMobile && clean !== searchedMobile) {
      setSearchedMobile(null);
      setInvoiceSnapshot(null);
    }
  };

  const handleUpdateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activePackage || isUpdating) return;

    const amount = Number(newServicesAmount);
    if (!Number.isFinite(amount) || amount <= 0) {
      setUpdateError('Enter a valid New Services Amount greater than 0.');
      return;
    }
    if (!serviceDate) {
      setUpdateError('Select a valid Date.');
      return;
    }

    setIsUpdating(true);
    setUpdateError('');
    try {
      const { previousBalance, nextUsed, nextBalance } = await onUpdatePackageService(
        activePackage.id,
        amount,
        serviceDate
      );

      setNewServicesAmount('');
      setInvoiceSnapshot({
        soldPackageId: activePackage.id,
        customerName: activePackage.customerName,
        customerMobileNo: activePackage.customerMobileNo,
        receiptNo: activePackage.receiptNo,
        packageName: formatPackagePayGetLabel(
          activePackage.packageValue,
          activePackage.serviceValue
        ),
        previousBalance,
        servicesValueUsed: nextUsed,
        balanceServicesValue: nextBalance,
        latestServiceAmount: amount,
        date: serviceDate,
        actionType: 'updated',
      });
      setStatusBanner(
        `Package updated for ${activePackage.customerName}. Balance Services Value: ${formatCurrency(nextBalance)}.`
      );
    } catch (err) {
      setUpdateError(
        err instanceof Error ? err.message : 'Unable to update package. Please retry.'
      );
    } finally {
      setIsUpdating(false);
    }
  };

  const handleQuickAssignSubmit = async (payload: {
    customerMobileNo: string;
    customerName: string;
    payAmount: number;
    getAmount: number;
    servicesValue: number;
    date: string;
  }) => {
    const { receiptNo, soldId } = await onQuickAssignPackage(payload);
    setSearchInput(payload.customerMobileNo);
    setSearchedMobile(payload.customerMobileNo);
    setSelectedSoldId(soldId);

    const balance = payload.getAmount - payload.servicesValue;
    setInvoiceSnapshot({
      soldPackageId: soldId,
      customerName: payload.customerName,
      customerMobileNo: payload.customerMobileNo,
      receiptNo,
      packageName: formatPackagePayGetLabel(payload.payAmount, payload.getAmount),
      previousBalance: payload.getAmount,
      servicesValueUsed: payload.servicesValue,
      balanceServicesValue: balance,
      latestServiceAmount: payload.servicesValue,
      date: payload.date,
      actionType: 'assigned',
    });

    setStatusBanner(
      `Assigned new package to ${payload.customerName} (${payload.customerMobileNo}).`
    );
  };

  const handleDownloadInvoice = async () => {
    if (!invoiceSnapshot || isDownloadingPdf) return;
    setIsDownloadingPdf(true);
    try {
      await downloadThermalInvoiceImage(invoiceSnapshot);
    } finally {
      setIsDownloadingPdf(false);
    }
  };

  const handleReturnToSearchHome = () => {
    setInvoiceSnapshot(null);
    setSearchedMobile(null);
    setSearchInput('');
    setSelectedSoldId('');
    setNewServicesAmount('');
    setUpdateError('');
    setSearchError('');
    window.requestAnimationFrame(() => {
      searchInputRef.current?.focus();
    });
  };

  const servicesUsed = activePackage ? getSoldPackageServicesUsed(activePackage) : 0;
  const balanceServices = activePackage ? activePackage.serviceValue - servicesUsed : 0;
  const activeMatchesCount = useMemo(
    () =>
      matchingPackages.filter(
        (p) => p.serviceValue > 0 && p.serviceValue - getSoldPackageServicesUsed(p) > 0
      ).length,
    [matchingPackages]
  );
  const closedMatchesCount = matchingPackages.length - activeMatchesCount;

  return (
    <div className="min-h-screen bg-[#faf8fc] flex flex-col print:bg-white">
      {/* Clean 3-Zone Top Header */}
      <header className="h-16 bg-white border-b border-slate-200 px-4 sm:px-6 lg:px-10 flex items-center justify-between gap-8 print:hidden">
        <div className="flex items-center gap-2.5 shrink-0">
          <span className="inline-flex items-center justify-center w-8 h-8 rounded-lg bg-naturals-700 text-white">
            <Scissors className="w-4 h-4" aria-hidden="true" />
          </span>
          <span className="font-display text-base font-semibold text-slate-900 whitespace-nowrap">
            Naturals Package Manager
          </span>
        </div>

        <div className="hidden md:flex items-center gap-2 text-xs text-slate-500">
          <span className="font-medium text-slate-700">{session.name}</span>
          <span aria-hidden="true">·</span>
          <span>{session.branch}</span>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          {session.isOwnerAccount && onSwitchToOwner && (
            <button
              type="button"
              onClick={onSwitchToOwner}
              className="px-3 py-1.5 text-xs font-medium text-naturals-700 bg-naturals-50 hover:bg-naturals-100 border border-naturals-200 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Owner View
            </button>
          )}
          {session.isOwnerAccount && (
            <button
              type="button"
              onClick={() => {
                void onResetDemo();
                handleReturnToSearchHome();
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
              Reset Data
            </button>
          )}
          <button
            type="button"
            onClick={onLogout}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white hover:bg-slate-50 border border-slate-300 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
            Sign Out
          </button>
        </div>
      </header>

      {/* Main Focused Desk Workspace */}
      <main className="flex-1 w-full max-w-3xl mx-auto px-4 sm:px-6 py-10 print:py-0 print:px-0">
        {statusBanner && (
          <div
            role="status"
            className="mb-6 px-4 py-3 bg-naturals-50 border border-naturals-200 rounded-lg flex items-center justify-between gap-3 text-sm text-naturals-900 print:hidden"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <CheckCircle2 className="w-4 h-4 text-naturals-700 shrink-0" aria-hidden="true" />
              <span>{statusBanner}</span>
            </div>
            <button
              type="button"
              onClick={() => setStatusBanner(null)}
              aria-label="Dismiss notification"
              className="p-1 text-naturals-700 hover:text-naturals-900 cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Mobile Number Search Section */}
        <section className="bg-white border border-slate-200 rounded-xl p-6 sm:p-8 print:hidden">
          <h1 className="font-display text-xl sm:text-2xl font-semibold text-slate-900 tracking-tight">
            Customer Package Lookup
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Enter a customer&apos;s 10-digit mobile number to view and update their package balance or assign a new package.
          </p>

          <form onSubmit={handleSearchSubmit} className="mt-5 flex flex-col sm:flex-row gap-3">
            <div className="relative flex-1">
              <Search
                className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                ref={searchInputRef}
                type="tel"
                inputMode="numeric"
                maxLength={10}
                value={searchInput}
                onChange={(e) => handleSearchInputChange(e.target.value)}
                placeholder="Enter 10-digit customer mobile number"
                aria-label="Customer mobile number"
                autoFocus
                className="w-full pl-10 pr-4 py-3 text-base font-mono tabular-nums text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-naturals-700/20 focus:border-naturals-700"
              />
            </div>
            <button
              type="submit"
              className="px-6 py-3 text-sm font-medium text-white bg-naturals-700 hover:bg-naturals-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Search
            </button>
          </form>

          {searchError && (
            <p role="alert" className="mt-2.5 text-sm text-red-600">
              {searchError}
            </p>
          )}

          <p className="mt-3 text-xs text-slate-500">
            Enter a 10-digit customer mobile number to look up an existing package or assign a new one.
          </p>
        </section>

        {/* Thermal Print Balance Service Invoice (shown immediately after Assign or Update) */}
        {invoiceSnapshot && (
          <section
            aria-label="Thermal balance service invoice"
            className="mt-6 flex flex-col items-center print:mt-0"
          >
            {/* 80mm Thermal Receipt Sheet matching original Naturals POS receipt */}
            <div className="thermal-receipt-sheet font-thermal w-full max-w-[340px] bg-white border border-slate-300 shadow-sm px-4 py-4 text-black text-[12px] leading-snug">
              {/* Attached Salon Logo & Address Header */}
              <div className="pb-2.5 border-b border-slate-900 text-center">
                {!logoFailed ? (
                  <div className="thermal-logo-wrap">
                    <img
                      src="/assets/aistudio/WhatsApp_Image_2026-12-16_at_5.25.25_PM_2d80160d.jpeg"
                      alt="Naturals Madinaguda salon logo, address, GSTIN and phone"
                      referrerPolicy="no-referrer"
                      onError={() => setLogoFailed(true)}
                      className="thermal-logo-img"
                    />
                  </div>
                ) : (
                  <div className="space-y-0.5 text-center font-semibold">
                    <p className="text-lg font-bold tracking-tight lowercase">naturals</p>
                    <p className="text-[11px] font-medium">
                      India&apos;s No.1 hair and beauty salon
                    </p>
                    <p className="text-sm font-bold pt-1 tracking-wide">MADINAGUDA</p>
                    <p className="text-[10.5px] leading-tight">
                      PLOT NO.92, 3RD FLOOR, SPRING CHAMBERS, MADINAGUDA, HYDERABAD, 500049
                    </p>
                    <p className="text-[10.5px]">GSTIN: 36ACBFA9565H1Z6</p>
                    <p className="text-[10.5px]">PHONE: 8885879444</p>
                  </div>
                )}
              </div>

              {/* Customer Name & Phone (Uppercase POS style) */}
              <div className="py-2.5 border-b border-slate-900 space-y-1 font-bold text-[12px]">
                <p>NAME: {invoiceSnapshot.customerName.toUpperCase()}</p>
                <p className="tabular-nums">PHONE: {invoiceSnapshot.customerMobileNo}</p>
              </div>

              {/* Package & Bill/Date Row */}
              <div className="py-2.5 border-b border-dashed border-slate-600 space-y-1.5 font-semibold text-[11.5px]">
                <p className="tabular-nums">
                  PACKAGE: {invoiceSnapshot.packageName.toUpperCase()}
                </p>
                <div className="flex items-center justify-between gap-2 tabular-nums">
                  <span>BILL NO: {invoiceSnapshot.receiptNo}</span>
                  <span>
                    DATE: {formatDateShort(`${invoiceSnapshot.date}T12:00:00`).toUpperCase()}
                  </span>
                </div>
              </div>

              {/* Invoice Title */}
              <div className="py-2 border-b border-dashed border-slate-600 text-center">
                <p className="text-[12px] font-bold tracking-wide">
                  BALANCE SERVICE INVOICE
                </p>
              </div>

              {/* Balance Breakdown */}
              {invoiceSnapshot.actionType === 'updated' ? (
                <>
                  <div className="py-2.5 border-b border-slate-900 space-y-1.5 font-semibold text-[12px]">
                    <div className="flex items-center justify-between gap-2">
                      <span>PREVIOUS BALANCE:</span>
                      <span className="tabular-nums">
                        {formatCurrency(invoiceSnapshot.previousBalance)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span>TODAY SERVICES VALUE:</span>
                      <span className="tabular-nums">
                        {formatCurrency(invoiceSnapshot.latestServiceAmount)}
                      </span>
                    </div>
                  </div>
                  <div className="py-2.5 border-b border-slate-900 flex items-center justify-between gap-2 text-[14px] font-bold">
                    <span>BALANCE SERVICES VALUE:</span>
                    <span className="tabular-nums">
                      {formatCurrency(invoiceSnapshot.balanceServicesValue)}
                    </span>
                  </div>
                </>
              ) : (
                <>
                  <div className="py-2.5 border-b border-slate-900 font-semibold text-[11.5px]">
                    <div className="flex items-center justify-between gap-2">
                      <span>INITIAL SERVICES VALUE USED:</span>
                      <span className="tabular-nums">
                        {formatCurrency(invoiceSnapshot.servicesValueUsed)}
                      </span>
                    </div>
                  </div>
                  <div className="py-2.5 border-b border-slate-900 flex items-center justify-between gap-2 text-[14px] font-bold">
                    <span>BALANCE SERVICES VALUE:</span>
                    <span className="tabular-nums">
                      {formatCurrency(invoiceSnapshot.balanceServicesValue)}
                    </span>
                  </div>
                </>
              )}

              {invoiceSnapshot.balanceServicesValue < 0 && (
                <div className="py-2 border-b border-slate-900 flex items-center justify-between gap-2 text-[12px] font-bold">
                  <span>EXTRA AMOUNT TO COLLECT:</span>
                  <span className="tabular-nums">
                    {formatCurrency(Math.abs(invoiceSnapshot.balanceServicesValue))}
                  </span>
                </div>
              )}

              {invoiceSnapshot.balanceServicesValue <= 0 && (
                <div className="py-2 border-b border-slate-900 text-center text-[12px] font-bold tracking-wide">
                  *** PACKAGE CLOSED ***
                </div>
              )}

              {/* Original Thermal Receipt Footer */}
              <div className="pt-3 text-center space-y-1">
                <p className="text-[12px] font-bold">THANK YOU VISIT AGAIN!</p>
                <p className="text-[11px] font-semibold tracking-wider">
                  --------*--------*--------
                </p>
              </div>
            </div>

            {/* Download Invoice & Return Actions */}
            <div className="mt-4 w-full max-w-[340px] flex items-center justify-between gap-3 print:hidden">
              <button
                type="button"
                onClick={handleDownloadInvoice}
                disabled={isDownloadingPdf}
                className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-naturals-700 hover:bg-naturals-800 disabled:opacity-70 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:cursor-wait"
              >
                <Download className="w-4 h-4" aria-hidden="true" />
                {isDownloadingPdf ? 'Preparing Image...' : 'Download Invoice'}
              </button>

              <button
                type="button"
                onClick={handleReturnToSearchHome}
                className="px-4 py-2.5 text-sm font-medium text-slate-700 bg-white hover:bg-slate-100 border border-slate-300 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Done
              </button>
            </div>
          </section>
        )}

        {/* CASE 1: Mobile number is linked to one or more packages (shown when not viewing post-update invoice) */}
        {!invoiceSnapshot && searchedMobile && matchingPackages.length > 0 && activePackage && (
          <div className="mt-6 space-y-6 print:hidden">
            {/* All Packages Overview (Active + Closed) */}
            <section
              aria-label="All customer packages"
              className="bg-white border border-slate-200 rounded-xl overflow-hidden"
            >
              <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 bg-slate-50">
                <div>
                  <p className="text-xs font-mono text-slate-500">
                    Mobile {searchedMobile} · {matchingPackages[0].customerName}
                  </p>
                  <h2 className="font-display text-base font-semibold text-slate-900 mt-0.5 tabular-nums">
                    All Packages ({matchingPackages.length}) — {activeMatchesCount} Active, {closedMatchesCount} Closed
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => setIsAssignModalOpen(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-naturals-700 hover:bg-naturals-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <UserPlus className="w-3.5 h-3.5" aria-hidden="true" />
                  Assign new package
                </button>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-white border-b border-slate-200 text-xs font-medium text-slate-500">
                      <th className="py-2.5 px-4 whitespace-nowrap">Receipt & Date</th>
                      <th className="py-2.5 px-4 whitespace-nowrap">Package</th>
                      <th className="py-2.5 px-4 text-right whitespace-nowrap">Used</th>
                      <th className="py-2.5 px-4 text-right whitespace-nowrap">Balance</th>
                      <th className="py-2.5 px-4 whitespace-nowrap">Status</th>
                      <th className="py-2.5 px-4 text-right whitespace-nowrap">Details</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 text-sm">
                    {matchingPackages.map((mp) => {
                      const mpUsed = getSoldPackageServicesUsed(mp);
                      const mpBalance = mp.serviceValue - mpUsed;
                      const isMpActive = mp.serviceValue > 0 && mpBalance > 0;
                      const isSelected = mp.id === activePackage.id;

                      return (
                        <tr
                          key={mp.id}
                          onClick={() => {
                            setSelectedSoldId(mp.id);
                            setUpdateError('');
                          }}
                          className={`cursor-pointer transition-colors ${
                            isSelected
                              ? 'bg-naturals-50/70'
                              : 'hover:bg-slate-50'
                          }`}
                        >
                          <td className="py-3 px-4 whitespace-nowrap">
                            <span className="font-mono text-xs font-medium text-slate-900 block">
                              {mp.receiptNo}
                            </span>
                            <span className="font-mono text-xs tabular-nums text-slate-500">
                              {formatDateShort(mp.assignedAt)}
                            </span>
                          </td>
                          <td className="py-3 px-4 text-slate-900 tabular-nums whitespace-nowrap">
                            {formatPackagePayGetLabel(mp.packageValue, mp.serviceValue)}
                          </td>
                          <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                            {formatCurrency(mpUsed)}
                          </td>
                          <td
                            className={`py-3 px-4 text-right font-mono font-semibold tabular-nums whitespace-nowrap ${
                              isMpActive
                                ? 'text-naturals-700'
                                : mpBalance === 0
                                ? 'text-slate-600'
                                : 'text-amber-700'
                            }`}
                          >
                            {formatCurrency(mpBalance)}
                          </td>
                          <td className="py-3 px-4 whitespace-nowrap">
                            <span
                              className={`text-xs font-medium ${
                                isMpActive ? 'text-emerald-700' : 'text-slate-500'
                              }`}
                            >
                              {isMpActive ? 'Active' : 'Closed'}
                            </span>
                          </td>
                          <td className="py-3 px-4 text-right whitespace-nowrap">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setHistoryPackage(mp);
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-700 bg-white hover:bg-slate-100 border border-slate-300 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                            >
                              <History className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
                              History
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>

            <section
              aria-label="Selected package details"
              className="bg-white border border-slate-200 rounded-xl overflow-hidden"
            >
              <div className="px-6 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-slate-50">
                <div>
                  <p className="text-xs font-mono text-slate-500">
                    Selected · {activePackage.receiptNo} ({formatDateShort(activePackage.assignedAt)})
                  </p>
                  <h2 className="font-display text-lg font-semibold text-slate-900 mt-0.5">
                    {balanceServices > 0 ? 'Active Package' : 'Package Closed'}
                  </h2>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setHistoryPackage(activePackage)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white hover:bg-slate-100 border border-slate-300 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <History className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
                    Service History
                  </button>
                </div>
              </div>

            {/* 2x2 Package Summary matching attachment */}
            <div className="p-6 grid grid-cols-1 sm:grid-cols-2 gap-5 border-b border-slate-200">
              <div>
                <p className="text-xs font-medium text-slate-500">Customer Name</p>
                <p className="text-base font-semibold text-slate-900 mt-1">
                  {activePackage.customerName}
                </p>
              </div>

              <div>
                <p className="text-xs font-medium text-slate-500">Package Name</p>
                <p className="text-base font-semibold text-slate-900 mt-1 tabular-nums">
                  {formatPackagePayGetLabel(
                    activePackage.packageValue,
                    activePackage.serviceValue
                  )}
                </p>
              </div>

              <div>
                <p className="text-xs font-medium text-slate-500">Services Value Used</p>
                <p className="text-xl font-mono font-semibold text-slate-900 tabular-nums mt-1">
                  {formatCurrency(servicesUsed)}
                </p>
              </div>

              <div>
                <p className="text-xs font-medium text-slate-500">Balance Services Value</p>
                <p
                  className={`text-xl font-mono font-semibold tabular-nums mt-1 ${
                    balanceServices > 0
                      ? 'text-naturals-700'
                      : balanceServices === 0
                      ? 'text-slate-600'
                      : 'text-amber-700'
                  }`}
                >
                  {formatCurrency(balanceServices)}
                </p>
                {balanceServices < 0 ? (
                  <p className="text-xs font-medium text-amber-700 mt-0.5">
                    Package Closed · Collect {formatCurrency(Math.abs(balanceServices))} extra
                  </p>
                ) : balanceServices === 0 ? (
                  <p className="text-xs font-medium text-slate-600 mt-0.5">Package Closed</p>
                ) : null}
              </div>
            </div>

            {/* Update Package Form */}
            <form onSubmit={handleUpdateSubmit} className="p-6 space-y-5">
              {updateError && (
                <div
                  role="alert"
                  className="p-3 rounded-lg bg-red-50 border border-red-200 text-sm text-red-700"
                >
                  {updateError}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label
                    htmlFor="new-services-amount"
                    className="block text-sm font-medium text-slate-800 mb-1.5"
                  >
                    New Services Amount
                  </label>
                  <div className="relative">
                    <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-sm font-mono text-slate-500 pointer-events-none">
                      ₹
                    </span>
                    <input
                      id="new-services-amount"
                      type="number"
                      min="1"
                      step="any"
                      value={newServicesAmount}
                      onChange={(e) => {
                        setNewServicesAmount(e.target.value);
                        if (updateError) setUpdateError('');
                      }}
                      placeholder="Enter service amount"
                      className="w-full pl-8 pr-4 py-2.5 text-sm font-mono tabular-nums text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-naturals-700/20 focus:border-naturals-700"
                    />
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="service-update-date"
                    className="block text-sm font-medium text-slate-800 mb-1.5"
                  >
                    Date (DD-MM-YY)
                  </label>
                  <DateInputDDMMYY
                    id="service-update-date"
                    value={serviceDate}
                    onChange={setServiceDate}
                    ariaLabel="Service update date in DD-MM-YY format"
                  />
                </div>
              </div>

              {Number(newServicesAmount) > balanceServices && (
                <p className="text-xs text-amber-700">
                  Entered amount exceeds current balance. Balance will be{' '}
                  <span className="font-mono font-semibold tabular-nums">
                    {formatCurrency(balanceServices - Number(newServicesAmount))}
                  </span>{' '}
                  (Package Closed · Collect{' '}
                  <span className="font-mono font-semibold tabular-nums">
                    {formatCurrency(Math.abs(balanceServices - Number(newServicesAmount)))}
                  </span>{' '}
                  extra).
                </p>
              )}

              <div className="flex items-center justify-end pt-1">
                <button
                  type="submit"
                  disabled={isUpdating}
                  className="px-6 py-2.5 text-sm font-medium text-white bg-naturals-700 hover:bg-naturals-800 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {isUpdating ? 'Updating...' : 'Update Package'}
                </button>
              </div>
            </form>
            </section>
          </div>
        )}

        {/* CASE 2: Mobile number is NOT linked to any package */}
        {!invoiceSnapshot && searchedMobile && !activePackage && (
          <section
            aria-label="No package linked"
            className="mt-6 bg-white border border-slate-200 rounded-xl p-8 text-center print:hidden"
          >
            <p className="text-xs font-mono text-slate-500">Mobile {searchedMobile}</p>
            <h2 className="font-display text-lg font-semibold text-slate-900 mt-1">
              No package linked to this mobile number
            </h2>
            <p className="text-sm text-slate-600 mt-1.5 max-w-md mx-auto">
              This customer does not have any package in the database. Assign a new package to get started.
            </p>
            <div className="mt-6">
              <button
                type="button"
                onClick={() => setIsAssignModalOpen(true)}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium text-white bg-naturals-700 hover:bg-naturals-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <UserPlus className="w-4 h-4" aria-hidden="true" />
                Assign new package
              </button>
            </div>
          </section>
        )}
      </main>

      <ManagerAssignModal
        isOpen={isAssignModalOpen}
        initialMobileNo={searchedMobile ?? searchInput}
        customers={db.customers}
        onClose={() => setIsAssignModalOpen(false)}
        onAssignPackage={handleQuickAssignSubmit}
      />

      <ServiceHistoryModal
        soldPackage={historyPackage}
        onClose={() => setHistoryPackage(null)}
      />
    </div>
  );
};
