import React, { useMemo, useState } from 'react';
import {
  ArrowUpDown,
  Download,
  History,
  Pencil,
  ReceiptText,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  fetchSoldPackagesWithServices,
  OwnerUpdateSoldPackageInput,
} from '../data/salonDataClient';
import {
  buildPackageServiceInvoicePreview,
  comparePackageInvoiceRowsNewestFirst,
  formatCurrency,
  formatDateShort,
  formatPackagePayGetLabel,
  formatTimeShort,
  getServiceEntrySortTimestampMs,
  getSoldPackageServicesUsed,
  getSoldPackageSortTimestampMs,
  getTodayDateInputValue,
  ImportedPackageInput,
  isInitialPackageService,
  PackageInvoiceRow,
  parseDateToYmd,
  resolveStaffTag,
} from '../data/salonStore';
import {
  ManagerAccount,
  OwnerAccount,
  SalonBranch,
  SoldPackage,
} from '../types/salon';
import { exportPackagesToCsv } from '../utils/packageCsv';
import { ThermalInvoiceData } from '../utils/thermalInvoicePdf';
import { CachedPackageServicesEntry } from './CustomerPerformanceView';
import { DateFilterButton } from './DateFilterButton';
import { DeletePackageConfirmModal } from './DeletePackageConfirmModal';
import { ImportPackagesModal } from './ImportPackagesModal';
import { OwnerEditPackageModal } from './OwnerEditPackageModal';
import { SavedInvoiceModal } from './SavedInvoiceModal';

interface OwnerInvoiceHistoryViewProps {
  soldPackages: SoldPackage[];
  managers: ManagerAccount[];
  owners?: OwnerAccount[];
  branches: SalonBranch[];
  canCrud?: boolean;
  branchFilter?: string;
  onBranchFilterChange?: (branchId: string) => void;
  selectedMonth?: string;
  onSelectedMonthChange?: (month: string) => void;
  selectedYear?: string;
  onSelectedYearChange?: (year: string) => void;
  selectedDate?: string;
  onSelectedDateChange?: (dateYmd: string) => void;
  mobilePeriodFilter?: 'today' | 'month';
  onMobilePeriodFilterChange?: (period: 'today' | 'month') => void;
  isMobileViewport?: boolean;
  servicesCacheRef?: React.MutableRefObject<Map<string, CachedPackageServicesEntry>>;
  servicesCacheVersion?: number;
  isHydratingServices?: boolean;
  onOpenHistory: (soldPackage: SoldPackage) => void;
  onImportPackages: (items: ImportedPackageInput[], branchId: string) => Promise<void>;
  onUpdatePackage: (
    soldPackageId: string,
    input: OwnerUpdateSoldPackageInput
  ) => Promise<void>;
  onDeletePackage: (soldPackageId: string) => Promise<void>;
}

const MONTH_OPTIONS = [
  { value: 1, label: 'January' },
  { value: 2, label: 'February' },
  { value: 3, label: 'March' },
  { value: 4, label: 'April' },
  { value: 5, label: 'May' },
  { value: 6, label: 'June' },
  { value: 7, label: 'July' },
  { value: 8, label: 'August' },
  { value: 9, label: 'September' },
  { value: 10, label: 'October' },
  { value: 11, label: 'November' },
  { value: 12, label: 'December' },
];

type DateSortOrder = 'newest' | 'oldest';
type PackageStatusFilter = 'active' | 'closed' | 'all';
type InvoiceTypeFilter = 'all' | 'new' | 'used';

export const OwnerInvoiceHistoryView: React.FC<OwnerInvoiceHistoryViewProps> = ({
  soldPackages,
  managers,
  owners = [],
  branches,
  canCrud = false,
  branchFilter: controlledBranchFilter,
  onBranchFilterChange,
  selectedMonth: controlledSelectedMonth,
  onSelectedMonthChange,
  selectedYear: controlledSelectedYear,
  onSelectedYearChange,
  selectedDate: controlledSelectedDate,
  onSelectedDateChange,
  mobilePeriodFilter: controlledMobilePeriodFilter,
  onMobilePeriodFilterChange,
  isMobileViewport = false,
  servicesCacheRef,
  servicesCacheVersion = 0,
  isHydratingServices = false,
  onOpenHistory,
  onImportPackages,
  onUpdatePackage,
  onDeletePackage,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [localBranchFilter, setLocalBranchFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<PackageStatusFilter>('all');
  const [invoiceTypeFilter, setInvoiceTypeFilter] = useState<InvoiceTypeFilter>('all');
  const [localSelectedMonth, setLocalSelectedMonth] = useState<string>('all');
  const [localSelectedYear, setLocalSelectedYear] = useState<string>('all');
  const [localSelectedDate, setLocalSelectedDate] = useState<string>('');
  const [localMobilePeriodFilter, setLocalMobilePeriodFilter] = useState<'today' | 'month'>(
    'today'
  );
  const branchFilter = controlledBranchFilter ?? localBranchFilter;
  const setBranchFilter = onBranchFilterChange ?? setLocalBranchFilter;
  const selectedMonth = controlledSelectedMonth ?? localSelectedMonth;
  const setSelectedMonth = onSelectedMonthChange ?? setLocalSelectedMonth;
  const selectedYear = controlledSelectedYear ?? localSelectedYear;
  const setSelectedYear = onSelectedYearChange ?? setLocalSelectedYear;
  const selectedDate = controlledSelectedDate ?? localSelectedDate;
  const setSelectedDate = onSelectedDateChange ?? setLocalSelectedDate;
  const mobilePeriodFilter = controlledMobilePeriodFilter ?? localMobilePeriodFilter;
  const setMobilePeriodFilter =
    onMobilePeriodFilterChange ?? setLocalMobilePeriodFilter;
  const [sortOrder, setSortOrder] = useState<DateSortOrder>('newest');
  const [isImportOpen, setIsImportOpen] = useState(false);
  const [editingPackage, setEditingPackage] = useState<SoldPackage | null>(null);
  const [editingFocusServiceId, setEditingFocusServiceId] = useState<string | null>(null);
  const [deletingPackage, setDeletingPackage] = useState<SoldPackage | null>(null);
  const [mobileDetailRow, setMobileDetailRow] = useState<PackageInvoiceRow | null>(null);
  const [viewingUsedInvoice, setViewingUsedInvoice] = useState<
    (ThermalInvoiceData & { savedAt?: string; recordedBy?: string }) | null
  >(null);
  const [isExporting, setIsExporting] = useState(false);

  const hasUnassignedPackages = useMemo(
    () => soldPackages.some((item) => !item.branchId),
    [soldPackages]
  );

  const branchScopedPackages = useMemo(() => {
    if (branchFilter === 'all') return soldPackages;
    if (branchFilter === '__unassigned__') {
      return soldPackages.filter((item) => !item.branchId);
    }
    return soldPackages.filter((item) => item.branchId === branchFilter);
  }, [soldPackages, branchFilter]);

  const activeBranchLabel = useMemo(() => {
    if (branchFilter === 'all') return 'All branches';
    if (branchFilter === '__unassigned__') return 'Unassigned records';
    return branches.find((b) => b.id === branchFilter)?.name || branchFilter;
  }, [branchFilter, branches]);

  const handleExportCsv = async () => {
    if (branchScopedPackages.length === 0 || isExporting) return;
    setIsExporting(true);
    try {
      const populated = await fetchSoldPackagesWithServices(branchScopedPackages);
      const suffix =
        branchFilter === 'all'
          ? 'all_branches'
          : branchFilter === '__unassigned__'
          ? 'unassigned'
          : activeBranchLabel;
      exportPackagesToCsv(populated, suffix);
    } finally {
      setIsExporting(false);
    }
  };

  const todayYmd = getTodayDateInputValue();
  const currentMonthPrefix = todayYmd.slice(0, 7);
  const currentMonthLabel = useMemo(() => {
    const [yr, mo] = currentMonthPrefix.split('-').map(Number);
    if (!yr || !mo) return 'Current Month';
    return new Date(yr, mo - 1, 1).toLocaleDateString('en-IN', {
      month: 'long',
      year: 'numeric',
    });
  }, [currentMonthPrefix]);

  // Build unified list of ALL New Package + Used Package redemption invoice rows
  const allBranchInvoiceRows = useMemo(() => {
    void servicesCacheVersion;
    const rows: PackageInvoiceRow[] = [];

    for (const pkg of branchScopedPackages) {
      const assignedYmd = parseDateToYmd(pkg.assignedAt) || '';
      rows.push({
        rowId: `pkg:${pkg.id}`,
        kind: 'new',
        pkg,
        dateYmd: assignedYmd,
        sortTimeMs: getSoldPackageSortTimestampMs(pkg),
        timeDisplayIso: pkg.assignedAt,
        amount: Number(pkg.packageValue) || 0,
        receiptNo: pkg.receiptNo,
      });

      const cached = servicesCacheRef?.current.get(pkg.id)?.services;
      const items = pkg.services.length > 0 ? pkg.services : cached ?? [];
      if (items.length > 0) {
        for (const srv of items) {
          const amount = Number(srv.priceInclGst) || 0;
          if (amount <= 0) continue;
          if (isInitialPackageService(srv)) continue;
          const srvYmd = parseDateToYmd(srv.date || srv.createdAt || pkg.assignedAt) || '';
          rows.push({
            rowId: `srv:${pkg.id}:${srv.id}`,
            kind: 'used',
            pkg,
            service: srv,
            allServices: items,
            dateYmd: srvYmd,
            sortTimeMs: getServiceEntrySortTimestampMs(srv, srvYmd),
            timeDisplayIso: srv.createdAt || srv.invoice?.savedAt,
            amount,
            receiptNo: pkg.receiptNo,
          });
        }
      }
    }

    return rows;
  }, [branchScopedPackages, servicesCacheRef, servicesCacheVersion]);

  const mobilePeriodCounts = useMemo(() => {
    let todayCount = 0;
    let monthCount = 0;
    let todayNewValue = 0;
    let monthNewValue = 0;

    for (const row of allBranchInvoiceRows) {
      if (row.dateYmd && row.dateYmd.startsWith(currentMonthPrefix)) {
        monthCount += 1;
        if (row.kind === 'new') monthNewValue += row.amount;
        if (row.dateYmd === todayYmd) {
          todayCount += 1;
          if (row.kind === 'new') todayNewValue += row.amount;
        }
      }
    }
    return { todayCount, monthCount, todayNewValue, monthNewValue };
  }, [allBranchInvoiceRows, todayYmd, currentMonthPrefix]);

  const selectedDateLabel = useMemo(
    () => (selectedDate ? formatDateShort(`${selectedDate}T12:00:00`) : ''),
    [selectedDate]
  );

  const periodScopedRows = useMemo(() => {
    if (selectedDate) {
      return allBranchInvoiceRows.filter((row) => row.dateYmd === selectedDate);
    }
    if (isMobileViewport) {
      return allBranchInvoiceRows.filter((row) => {
        if (!row.dateYmd) return false;
        return mobilePeriodFilter === 'today'
          ? row.dateYmd === todayYmd
          : row.dateYmd.startsWith(currentMonthPrefix);
      });
    }
    if (selectedMonth === 'all' && selectedYear === 'all') {
      return allBranchInvoiceRows;
    }
    return allBranchInvoiceRows.filter((row) => {
      if (!row.dateYmd) return false;
      const itemYear = Number(row.dateYmd.slice(0, 4));
      const itemMonth = Number(row.dateYmd.slice(5, 7));

      if (selectedYear !== 'all' && itemYear !== Number(selectedYear)) {
        return false;
      }
      if (selectedMonth !== 'all' && itemMonth !== Number(selectedMonth)) {
        return false;
      }
      return true;
    });
  }, [
    allBranchInvoiceRows,
    selectedDate,
    isMobileViewport,
    mobilePeriodFilter,
    todayYmd,
    currentMonthPrefix,
    selectedMonth,
    selectedYear,
  ]);

  const periodStats = useMemo(() => {
    let activeRowsCount = 0;
    let closedRowsCount = 0;
    let newCount = 0;
    let usedCount = 0;
    let newValueTotal = 0;
    let usedValueTotal = 0;

    for (const row of periodScopedRows) {
      const used = getSoldPackageServicesUsed(row.pkg);
      const balance = row.pkg.serviceValue - used;
      if (row.pkg.serviceValue > 0 && balance > 0) {
        activeRowsCount += 1;
      } else {
        closedRowsCount += 1;
      }
      if (row.kind === 'new') {
        newCount += 1;
        newValueTotal += row.amount;
      } else {
        usedCount += 1;
        usedValueTotal += row.amount;
      }
    }

    return {
      activeRowsCount,
      closedRowsCount,
      newCount,
      usedCount,
      newValueTotal,
      usedValueTotal,
    };
  }, [periodScopedRows]);

  const effectiveStatusFilter: PackageStatusFilter = isMobileViewport
    ? 'all'
    : statusFilter;

  const statusAndTypeScopedRows = useMemo(() => {
    return periodScopedRows.filter((row) => {
      if (invoiceTypeFilter !== 'all' && row.kind !== invoiceTypeFilter) {
        return false;
      }
      if (effectiveStatusFilter === 'all') return true;
      const used = getSoldPackageServicesUsed(row.pkg);
      const isActive = row.pkg.serviceValue > 0 && row.pkg.serviceValue - used > 0;
      return effectiveStatusFilter === 'active' ? isActive : !isActive;
    });
  }, [periodScopedRows, invoiceTypeFilter, effectiveStatusFilter]);

  const availableYears = useMemo(() => {
    const yearSet = new Set<number>();
    for (const item of branchScopedPackages) {
      const ymd = parseDateToYmd(item.assignedAt);
      if (ymd) yearSet.add(Number(ymd.slice(0, 4)));
    }
    if (yearSet.size === 0) {
      yearSet.add(new Date().getFullYear());
    }
    return Array.from(yearSet).sort((a, b) => b - a);
  }, [branchScopedPackages]);

  const filteredAndSortedRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();

    const filtered = statusAndTypeScopedRows.filter((row) => {
      if (!q) return true;
      const { pkg, service } = row;
      const pkgLabel = formatPackagePayGetLabel(
        pkg.packageValue,
        pkg.serviceValue
      ).toLowerCase();
      const enteredLabel = resolveStaffTag(
        service?.createdByName || pkg.createdByName,
        service?.createdBy || pkg.createdBy,
        managers,
        owners
      ).toLowerCase();
      const editedLabel = resolveStaffTag(
        pkg.updatedByName,
        pkg.updatedBy,
        managers,
        owners
      ).toLowerCase();
      const branchLabel = (pkg.branchName || pkg.branchId || '').toLowerCase();
      const srvLabel = (service?.serviceName || '').toLowerCase();
      const kindLabel = row.kind === 'new' ? 'new package' : 'used redemption';
      return (
        pkg.customerName.toLowerCase().includes(q) ||
        pkg.customerMobileNo.includes(q) ||
        pkgLabel.includes(q) ||
        pkg.receiptNo.toLowerCase().includes(q) ||
        branchLabel.includes(q) ||
        enteredLabel.includes(q) ||
        editedLabel.includes(q) ||
        srvLabel.includes(q) ||
        kindLabel.includes(q)
      );
    });

    return [...filtered].sort((a, b) => {
      const cmp = comparePackageInvoiceRowsNewestFirst(a, b);
      const effectiveSort = isMobileViewport ? 'newest' : sortOrder;
      return effectiveSort === 'newest' ? cmp : -cmp;
    });
  }, [statusAndTypeScopedRows, searchQuery, sortOrder, isMobileViewport, managers, owners]);

  const filteredBreakdown = useMemo(() => {
    let newCount = 0;
    let newTotal = 0;
    let usedCount = 0;
    let usedTotal = 0;
    for (const row of filteredAndSortedRows) {
      if (row.kind === 'new') {
        newCount += 1;
        newTotal += row.amount;
      } else {
        usedCount += 1;
        usedTotal += row.amount;
      }
    }
    return { newCount, newTotal, usedCount, usedTotal };
  }, [filteredAndSortedRows]);

  const openUsedInvoicePreview = (row: PackageInvoiceRow) => {
    if (!row.service) return;
    const matchedBranch =
      branches.find((b) => b.id === row.pkg.branchId) ||
      (row.pkg.branchName
        ? branches.find(
            (b) => b.name.toLowerCase() === row.pkg.branchName!.toLowerCase()
          )
        : undefined);
    const staffTag = resolveStaffTag(
      row.service.createdByName || row.pkg.createdByName,
      row.service.createdBy || row.pkg.createdBy,
      managers,
      owners
    );
    setViewingUsedInvoice(
      buildPackageServiceInvoicePreview(
        row.pkg,
        row.service,
        row.allServices ?? [],
        matchedBranch,
        staffTag
      )
    );
  };

  const hasActiveFilters =
    searchQuery.trim() !== '' ||
    branchFilter !== 'all' ||
    invoiceTypeFilter !== 'all' ||
    selectedMonth !== 'all' ||
    selectedYear !== 'all' ||
    selectedDate !== '';

  const handleClearFilters = () => {
    setSearchQuery('');
    setBranchFilter('all');
    setInvoiceTypeFilter('all');
    setSelectedMonth('all');
    setSelectedYear('all');
    setSelectedDate('');
  };

  const viewTitle =
    statusFilter === 'active'
      ? 'Active Packages'
      : statusFilter === 'closed'
      ? 'Closed Packages'
      : 'All Package Invoices';

  return (
    <div className="space-y-6 min-w-0 w-full">
      {/* Search, Branch, Date, Month/Year Filters, Type, and Sort */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="relative w-full lg:flex-1 lg:max-w-sm">
          <Search
            className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search by customer, mobile, receipt, package, or manager"
            aria-label="Search customer package invoices"
            className="w-full pl-10 pr-3.5 py-2 text-base sm:text-sm text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-naturals-700/20 focus:border-naturals-700"
          />
        </div>

        <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-2 sm:gap-2.5 w-full lg:w-auto">
          <div className="grid grid-cols-2 gap-2 w-full sm:w-auto sm:flex sm:items-center sm:gap-2.5">
            {(branches.length > 0 || hasUnassignedPackages) && (
              <select
                value={branchFilter}
                onChange={(e) => setBranchFilter(e.target.value)}
                aria-label="Filter invoices by salon branch"
                className="w-full sm:w-auto max-w-full min-w-0 px-3 py-2 text-base sm:text-sm text-slate-800 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-naturals-700/20 focus:border-naturals-700 cursor-pointer"
              >
                <option value="all">All Branches</option>
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
                {hasUnassignedPackages && (
                  <option value="__unassigned__">Unassigned (Legacy)</option>
                )}
              </select>
            )}

            <DateFilterButton
              value={selectedDate}
              onChange={(nextYmd) => {
                setSelectedDate(nextYmd);
                if (nextYmd) {
                  setSelectedMonth('all');
                  setSelectedYear('all');
                }
              }}
              ariaLabel="Filter invoices by date"
            />
          </div>

          <select
            value={invoiceTypeFilter}
            onChange={(e) => setInvoiceTypeFilter(e.target.value as InvoiceTypeFilter)}
            aria-label="Filter by invoice type"
            className="w-full sm:w-auto max-w-full min-w-0 px-3 py-2 text-base sm:text-sm text-slate-800 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-naturals-700/20 focus:border-naturals-700 cursor-pointer"
          >
            <option value="all">All (New + Used)</option>
            <option value="new">New Packages ({periodStats.newCount})</option>
            <option value="used">Used Packages ({periodStats.usedCount})</option>
          </select>

          {/* Mobile Today / This Month Toggle */}
          <div
            role="group"
            aria-label="Filter package invoices list period"
            className="lg:hidden w-full sm:w-auto grid grid-cols-2 sm:inline-flex items-center p-0.5 bg-slate-200/70 border border-slate-200 rounded-lg text-xs"
          >
            {(
              [
                { id: 'today', label: `Today (${mobilePeriodCounts.todayCount})` },
                { id: 'month', label: `This Month (${mobilePeriodCounts.monthCount})` },
              ] as const
            ).map((opt) => {
              const isSelected = !selectedDate && mobilePeriodFilter === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    setSelectedDate('');
                    setMobilePeriodFilter(opt.id);
                  }}
                  aria-pressed={isSelected}
                  className={`px-2 sm:px-2.5 py-1.5 font-medium rounded-md transition-colors whitespace-nowrap text-center cursor-pointer tabular-nums ${
                    isSelected
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          <select
            value={selectedMonth}
            onChange={(e) => {
              setSelectedMonth(e.target.value);
              if (selectedDate) setSelectedDate('');
            }}
            aria-label="Filter invoices by month"
            className="hidden lg:block px-3 py-2 text-sm text-slate-800 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-naturals-700/20 focus:border-naturals-700 cursor-pointer"
          >
            <option value="all">All Months</option>
            {MONTH_OPTIONS.map((m) => (
              <option key={m.value} value={String(m.value)}>
                {m.label}
              </option>
            ))}
          </select>

          <select
            value={selectedYear}
            onChange={(e) => {
              setSelectedYear(e.target.value);
              if (selectedDate) setSelectedDate('');
            }}
            aria-label="Filter invoices by year"
            className="hidden lg:block px-3 py-2 text-sm font-mono tabular-nums text-slate-800 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-naturals-700/20 focus:border-naturals-700 cursor-pointer"
          >
            <option value="all">All Years</option>
            {availableYears.map((yr) => (
              <option key={yr} value={String(yr)}>
                {yr}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() =>
              setSortOrder((prev) => (prev === 'newest' ? 'oldest' : 'newest'))
            }
            aria-label="Toggle invoice sort order"
            className="hidden lg:inline-flex items-center gap-1.5 px-3 py-2 text-sm font-medium text-slate-700 bg-white hover:bg-slate-50 border border-slate-300 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <ArrowUpDown className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
            <span>{sortOrder === 'newest' ? 'Newest First' : 'Oldest First'}</span>
          </button>

          {hasActiveFilters && (
            <button
              type="button"
              onClick={handleClearFilters}
              className="hidden lg:inline-flex px-3 py-2 text-xs font-medium text-naturals-700 hover:text-naturals-800 hover:bg-naturals-50 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Reset
            </button>
          )}
        </div>
      </div>

      {/* Unified Packages + Used Package Invoices Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            {/* Mobile title */}
            <div className="lg:hidden">
              <h2 className="font-display text-sm font-semibold text-slate-900">
                Package Invoices ·{' '}
                {selectedDate
                  ? selectedDateLabel
                  : mobilePeriodFilter === 'today'
                  ? `Today (${formatDateShort(`${todayYmd}T12:00:00`)})`
                  : currentMonthLabel}
              </h2>
              <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                {filteredAndSortedRows.length}{' '}
                {filteredAndSortedRows.length === 1 ? 'invoice' : 'invoices'} · New(
                {filteredBreakdown.newCount}):{' '}
                {formatCurrency(filteredBreakdown.newTotal)} · Used(
                {filteredBreakdown.usedCount}):{' '}
                {formatCurrency(filteredBreakdown.usedTotal)}
                {isHydratingServices ? ' · Syncing…' : ''}
              </p>
            </div>

            {/* Desktop title + breakdown */}
            <div className="hidden lg:flex items-center gap-2 text-sm">
              <h2 className="font-display font-semibold text-slate-900">
                {viewTitle}
              </h2>
              <span className="text-slate-300" aria-hidden="true">
                ·
              </span>
              <span className="text-xs font-mono tabular-nums text-slate-500">
                {filteredAndSortedRows.length} (New: {filteredBreakdown.newCount}, Used:{' '}
                {filteredBreakdown.usedCount})
              </span>
              {isHydratingServices && (
                <span className="text-xs text-naturals-700 font-medium">
                  · Syncing used invoices…
                </span>
              )}
            </div>

            {/* Segmented Status Switcher (Desktop only; mobile shows All) */}
            <div
              role="group"
              aria-label="Filter packages by status"
              className="hidden lg:inline-flex items-center p-0.5 bg-slate-100 border border-slate-200 rounded-lg text-xs"
            >
              {(
                [
                  { id: 'all', label: `All (${periodScopedRows.length})` },
                  { id: 'active', label: `Active (${periodStats.activeRowsCount})` },
                  { id: 'closed', label: `Closed (${periodStats.closedRowsCount})` },
                ] as const
              ).map((tab) => {
                const isSelected = statusFilter === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setStatusFilter(tab.id)}
                    aria-pressed={isSelected}
                    className={`px-2.5 py-1 font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer tabular-nums ${
                      isSelected
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="hidden lg:flex flex-wrap items-center gap-2">
            {!canCrud && (
              <span className="text-[11px] font-medium text-slate-500 mr-1">
                View, Import &amp; Export
              </span>
            )}
            <button
              type="button"
              onClick={() => setIsImportOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white hover:bg-slate-50 border border-slate-300 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
              Import
            </button>
            <button
              type="button"
              onClick={handleExportCsv}
              disabled={branchScopedPackages.length === 0 || isExporting}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white hover:bg-slate-50 border border-slate-300 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
              {isExporting ? 'Exporting...' : 'Export'}
            </button>
          </div>
        </div>

        {filteredAndSortedRows.length === 0 ? (
          <div className="py-16 px-6 text-center">
            <p className="text-sm font-medium text-slate-900">
              {selectedDate
                ? `No package invoices recorded on ${selectedDateLabel}`
                : isMobileViewport
                ? mobilePeriodFilter === 'today'
                  ? 'No package invoices today yet'
                  : `No package invoices for ${currentMonthLabel} yet`
                : 'No package invoices found'}
            </p>
            <p className="text-xs text-slate-500 mt-1">
              {selectedDate
                ? 'Choose another date or clear the date filter to view more invoices.'
                : isMobileViewport
                ? mobilePeriodFilter === 'today'
                  ? 'New package assignments and used package redemptions from today will appear here.'
                  : 'New package assignments and used package redemptions from this month will appear here.'
                : 'No invoices match the selected filters or search query.'}
            </p>
            {selectedDate ? (
              <button
                type="button"
                onClick={() => setSelectedDate('')}
                className="mt-4 inline-flex items-center px-3.5 py-2 text-xs font-medium text-naturals-700 bg-white hover:bg-naturals-50 border border-naturals-200 rounded-lg transition-colors cursor-pointer"
              >
                Clear Date Filter
              </button>
            ) : (
              <>
                {isMobileViewport &&
                  mobilePeriodFilter === 'today' &&
                  mobilePeriodCounts.monthCount > 0 && (
                    <button
                      type="button"
                      onClick={() => setMobilePeriodFilter('month')}
                      className="mt-4 inline-flex items-center px-3.5 py-2 text-xs font-medium text-naturals-700 bg-white hover:bg-naturals-50 border border-naturals-200 rounded-lg transition-colors cursor-pointer"
                    >
                      View This Month ({mobilePeriodCounts.monthCount})
                    </button>
                  )}
                {!isMobileViewport && hasActiveFilters && (
                  <div className="mt-4 flex items-center justify-center gap-2">
                    <button
                      type="button"
                      onClick={handleClearFilters}
                      className="inline-flex items-center px-3.5 py-2 text-xs font-medium text-slate-700 bg-white hover:bg-slate-50 border border-slate-300 rounded-lg transition-colors cursor-pointer"
                    >
                      Clear Filters
                    </button>
                  </div>
                )}
              </>
            )}
          </div>
        ) : (
          <>
            {/* Mobile Compact Table: Customer Name (+ New/Used badge & amount) + Clickable Mobile No */}
            <div className="lg:hidden">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-xs font-medium text-slate-500">
                    <th className="py-2.5 px-4">Customer / Type</th>
                    <th className="py-2.5 px-4 text-right whitespace-nowrap">
                      Mobile No
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 text-sm">
                  {filteredAndSortedRows.map((row) => {
                    const timeText = formatTimeShort(row.timeDisplayIso);
                    return (
                      <tr key={row.rowId} className="hover:bg-slate-50/90 transition-colors">
                        <td className="py-3 px-4">
                          <span className="font-medium text-slate-900 break-words block">
                            {row.pkg.customerName}
                          </span>
                          <div className="flex flex-wrap items-center gap-1.5 mt-0.5">
                            <span
                              className={`inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold leading-none border ${
                                row.kind === 'new'
                                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                  : 'bg-amber-50 text-amber-800 border-amber-200'
                              }`}
                            >
                              {row.kind === 'new' ? 'New' : 'Used'}
                            </span>
                            <span className="font-mono text-[11px] tabular-nums text-slate-600">
                              {formatCurrency(row.amount)}
                            </span>
                            {timeText && (
                              <span className="text-[10.5px] text-slate-400 tabular-nums">
                                · {timeText}
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap align-top">
                          <button
                            type="button"
                            onClick={() => setMobileDetailRow(row)}
                            aria-label={`View details for ${row.pkg.customerName} (${row.pkg.customerMobileNo})`}
                            className="font-mono text-xs font-semibold tabular-nums text-naturals-700 underline underline-offset-2 decoration-naturals-300 hover:text-naturals-900 cursor-pointer"
                          >
                            {row.pkg.customerMobileNo}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Desktop Full Table */}
            <div className="hidden lg:block overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-xs font-medium text-slate-500">
                    <th className="py-3 px-5 whitespace-nowrap">Name</th>
                    <th className="py-3 px-5 whitespace-nowrap">Type</th>
                    <th className="py-3 px-5 whitespace-nowrap">Mobile No</th>
                    <th className="py-3 px-5 whitespace-nowrap">Package / Date</th>
                    <th className="py-3 px-5 text-right whitespace-nowrap">
                      Amount / Balance
                    </th>
                    <th className="py-3 px-5 whitespace-nowrap">Entered / Edited By</th>
                    <th className="py-3 px-5 text-right whitespace-nowrap">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 text-sm">
                  {filteredAndSortedRows.map((row) => {
                    const { pkg, service } = row;
                    const used = getSoldPackageServicesUsed(pkg);
                    const balance = pkg.serviceValue - used;
                    const isClosed = pkg.serviceValue <= 0 || balance <= 0;
                    const enteredBy = resolveStaffTag(
                      row.kind === 'used' && service?.createdByName
                        ? service.createdByName
                        : pkg.createdByName,
                      row.kind === 'used' && service?.createdBy
                        ? service.createdBy
                        : pkg.createdBy,
                      managers,
                      owners
                    );
                    const editedBy =
                      row.kind === 'new' && (pkg.updatedBy || pkg.updatedByName)
                        ? resolveStaffTag(pkg.updatedByName, pkg.updatedBy, managers, owners)
                        : '';
                    const showEditedTag =
                      Boolean(editedBy && editedBy !== '—') &&
                      (editedBy !== enteredBy || Boolean(pkg.updatedAt));
                    const timeText = formatTimeShort(row.timeDisplayIso);

                    return (
                      <tr key={row.rowId} className="hover:bg-slate-50/90 transition-colors">
                        <td className="py-3.5 px-5 whitespace-nowrap">
                          <span className="font-medium text-slate-900 block">
                            {pkg.customerName}
                          </span>
                          <span className="text-xs font-mono text-slate-500">
                            {pkg.receiptNo}
                          </span>
                          {branchFilter === 'all' &&
                            (branches.length > 0 || pkg.branchName) && (
                              <span className="block text-[11px] text-slate-500 mt-0.5">
                                {pkg.branchName || (
                                  <span className="text-amber-700">Unassigned branch</span>
                                )}
                              </span>
                            )}
                        </td>
                        <td className="py-3.5 px-5 whitespace-nowrap">
                          <span
                            className={`inline-flex items-center px-2 py-0.5 rounded text-[11px] font-semibold border ${
                              row.kind === 'new'
                                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                : 'bg-amber-50 text-amber-800 border-amber-200'
                            }`}
                          >
                            {row.kind === 'new' ? 'New Package' : 'Used'}
                          </span>
                        </td>
                        <td className="py-3.5 px-5 font-mono tabular-nums text-slate-700 whitespace-nowrap">
                          {pkg.customerMobileNo}
                        </td>
                        <td className="py-3.5 px-5 whitespace-nowrap">
                          <span className="text-slate-800 tabular-nums block">
                            {formatPackagePayGetLabel(pkg.packageValue, pkg.serviceValue)}
                          </span>
                          <span className="block text-xs font-mono tabular-nums text-slate-500 mt-0.5">
                            {row.dateYmd
                              ? formatDateShort(`${row.dateYmd}T12:00:00`)
                              : '—'}
                            {timeText ? ` · ${timeText}` : ''}
                          </span>
                          {row.kind === 'used' && service?.serviceName && (
                            <span className="block text-[11px] text-amber-800/90 mt-0.5">
                              {service.serviceName}
                            </span>
                          )}
                        </td>
                        <td className="py-3.5 px-5 text-right whitespace-nowrap">
                          {row.kind === 'used' ? (
                            <>
                              <span className="font-mono font-semibold tabular-nums text-amber-800 block">
                                {formatCurrency(row.amount)}
                              </span>
                              <span className="block text-[11px] font-mono tabular-nums text-slate-500 mt-0.5">
                                Bal: {formatCurrency(balance)}
                                {isClosed ? ' · Closed' : ''}
                              </span>
                            </>
                          ) : (
                            <>
                              <span
                                className={`font-mono font-semibold tabular-nums block ${
                                  balance > 0
                                    ? 'text-naturals-700'
                                    : balance === 0
                                    ? 'text-slate-600'
                                    : 'text-amber-700'
                                }`}
                              >
                                {formatCurrency(balance)}
                              </span>
                              <span className="block text-[11px] text-slate-500 mt-0.5 tabular-nums">
                                Pkg: {formatCurrency(row.amount)}
                                {isClosed ? ' · Closed' : ''}
                              </span>
                            </>
                          )}
                        </td>
                        <td className="py-3.5 px-5 whitespace-nowrap">
                          <div className="flex flex-col items-start gap-1">
                            <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-slate-100 border border-slate-200 text-[11px] font-medium text-slate-700">
                              Added: {enteredBy}
                            </span>
                            {showEditedTag && (
                              <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-naturals-50 border border-naturals-200 text-[11px] font-medium text-naturals-800">
                                Edited: {editedBy}
                                {pkg.updatedAt ? ` · ${formatDateShort(pkg.updatedAt)}` : ''}
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="py-3.5 px-5 text-right whitespace-nowrap">
                          <div className="inline-flex items-center justify-end gap-1.5">
                            {row.kind === 'used' && service && (
                              <button
                                type="button"
                                onClick={() => openUsedInvoicePreview(row)}
                                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-naturals-700 bg-white hover:bg-naturals-50 border border-naturals-200 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                              >
                                <ReceiptText className="w-3.5 h-3.5" aria-hidden="true" />
                                Invoice
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => onOpenHistory(pkg)}
                              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white hover:bg-slate-100 border border-slate-300 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                            >
                              <History className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
                              History
                            </button>
                            {canCrud && (
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingPackage(pkg);
                                  setEditingFocusServiceId(
                                    row.kind === 'used' && service ? service.id : null
                                  );
                                }}
                                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white hover:bg-slate-100 border border-slate-300 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                              >
                                <Pencil className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
                                Edit
                              </button>
                            )}
                            {canCrud && row.kind === 'new' && (
                              <button
                                type="button"
                                onClick={() => setDeletingPackage(pkg)}
                                aria-label={`Delete package for ${pkg.customerName}`}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-red-700 bg-white hover:bg-red-50 border border-red-200 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                                Delete
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>

      <SavedInvoiceModal
        invoice={viewingUsedInvoice}
        onClose={() => setViewingUsedInvoice(null)}
      />

      <ImportPackagesModal
        isOpen={isImportOpen}
        branches={branches}
        defaultBranchId={branchFilter}
        onClose={() => setIsImportOpen(false)}
        onConfirmImport={onImportPackages}
      />

      <OwnerEditPackageModal
        soldPackage={editingPackage}
        focusServiceId={editingFocusServiceId}
        branches={branches}
        onClose={() => {
          setEditingPackage(null);
          setEditingFocusServiceId(null);
        }}
        onSave={onUpdatePackage}
      />

      <DeletePackageConfirmModal
        soldPackage={deletingPackage}
        onClose={() => setDeletingPackage(null)}
        onConfirmDelete={onDeletePackage}
      />

      {/* Mobile Invoice Details Popup */}
      {mobileDetailRow && (() => {
        const row = mobileDetailRow;
        const { pkg, service } = row;
        const used = getSoldPackageServicesUsed(pkg);
        const balance = pkg.serviceValue - used;
        const isClosed = pkg.serviceValue <= 0 || balance <= 0;
        const timeText = formatTimeShort(row.timeDisplayIso);
        const enteredBy = resolveStaffTag(
          row.kind === 'used' && service?.createdByName
            ? service.createdByName
            : pkg.createdByName,
          row.kind === 'used' && service?.createdBy
            ? service.createdBy
            : pkg.createdBy,
          managers,
          owners
        );
        const editedBy =
          row.kind === 'new' && (pkg.updatedBy || pkg.updatedByName)
            ? resolveStaffTag(pkg.updatedByName, pkg.updatedBy, managers, owners)
            : '';
        const showEditedTag =
          Boolean(editedBy && editedBy !== '—') &&
          (editedBy !== enteredBy || Boolean(pkg.updatedAt));

        return (
          <div
            className="lg:hidden fixed inset-0 z-50 flex items-end bg-slate-950/50"
            role="dialog"
            aria-modal="true"
            aria-labelledby="owner-mobile-pkg-detail-title"
            onClick={() => setMobileDetailRow(null)}
          >
            <div
              className="w-full bg-white rounded-t-2xl shadow-2xl overflow-hidden pb-[env(safe-area-inset-bottom)]"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <h2
                      id="owner-mobile-pkg-detail-title"
                      className="font-display text-base font-semibold text-slate-900 truncate"
                    >
                      {pkg.customerName}
                    </h2>
                    <span
                      className={`inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold border shrink-0 ${
                        row.kind === 'new'
                          ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                          : 'bg-amber-50 text-amber-800 border-amber-200'
                      }`}
                    >
                      {row.kind === 'new' ? 'New' : 'Used'}
                    </span>
                  </div>
                  <p className="text-xs font-mono tabular-nums text-slate-500 mt-0.5">
                    {pkg.customerMobileNo}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setMobileDetailRow(null)}
                  aria-label="Close invoice details"
                  className="p-2 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg cursor-pointer shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="p-5 space-y-3 text-sm max-h-[75vh] overflow-y-auto">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <span className="text-[11px] font-medium text-slate-500 block">
                      Receipt No
                    </span>
                    <span className="font-mono text-xs font-medium text-slate-900">
                      {pkg.receiptNo}
                    </span>
                  </div>
                  <div>
                    <span className="text-[11px] font-medium text-slate-500 block">
                      Date &amp; Time
                    </span>
                    <span className="font-mono text-xs tabular-nums text-slate-900">
                      {row.dateYmd ? formatDateShort(`${row.dateYmd}T12:00:00`) : '—'}
                      {timeText ? ` · ${timeText}` : ''}
                    </span>
                  </div>
                  <div className="col-span-2">
                    <span className="text-[11px] font-medium text-slate-500 block">
                      Package
                    </span>
                    <span className="text-sm font-medium text-slate-900 tabular-nums">
                      {formatPackagePayGetLabel(pkg.packageValue, pkg.serviceValue)}
                    </span>
                  </div>
                  <div>
                    <span className="text-[11px] font-medium text-slate-500 block">
                      {row.kind === 'new' ? 'Package Amount' : 'Service Used'}
                    </span>
                    <span
                      className={`font-mono text-sm font-semibold tabular-nums ${
                        row.kind === 'new' ? 'text-slate-900' : 'text-amber-800'
                      }`}
                    >
                      {formatCurrency(row.amount)}
                    </span>
                  </div>
                  <div>
                    <span className="text-[11px] font-medium text-slate-500 block">
                      Balance Service Value
                    </span>
                    <span
                      className={`font-mono text-sm font-semibold tabular-nums ${
                        balance > 0
                          ? 'text-naturals-700'
                          : balance === 0
                          ? 'text-slate-600'
                          : 'text-amber-700'
                      }`}
                    >
                      {formatCurrency(balance)}
                    </span>
                  </div>
                  <div>
                    <span className="text-[11px] font-medium text-slate-500 block">
                      Status
                    </span>
                    <span
                      className={`text-xs font-semibold ${
                        isClosed ? 'text-slate-500' : 'text-emerald-700'
                      }`}
                    >
                      {isClosed ? 'Closed' : 'Active'}
                    </span>
                  </div>
                  <div>
                    <span className="text-[11px] font-medium text-slate-500 block">
                      Branch
                    </span>
                    <span className="text-xs text-slate-800">
                      {pkg.branchName || 'Unassigned'}
                    </span>
                  </div>
                  <div className="col-span-2 flex flex-wrap gap-1.5 pt-1">
                    <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-slate-100 border border-slate-200 text-[11px] font-medium text-slate-700">
                      Added: {enteredBy}
                    </span>
                    {showEditedTag && (
                      <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-naturals-50 border border-naturals-200 text-[11px] font-medium text-naturals-800">
                        Edited: {editedBy}
                        {pkg.updatedAt ? ` · ${formatDateShort(pkg.updatedAt)}` : ''}
                      </span>
                    )}
                  </div>
                </div>

                <div className="pt-3 border-t border-slate-200 flex flex-wrap gap-2">
                  {row.kind === 'used' && service && (
                    <button
                      type="button"
                      onClick={() => {
                        setMobileDetailRow(null);
                        openUsedInvoicePreview(row);
                      }}
                      className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2.5 text-xs font-medium text-naturals-700 bg-white hover:bg-naturals-50 border border-naturals-200 rounded-lg cursor-pointer"
                    >
                      <ReceiptText className="w-3.5 h-3.5" aria-hidden="true" />
                      Invoice
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setMobileDetailRow(null);
                      onOpenHistory(pkg);
                    }}
                    className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2.5 text-xs font-medium text-slate-700 bg-white hover:bg-slate-100 border border-slate-300 rounded-lg cursor-pointer"
                  >
                    <History className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
                    History
                  </button>
                  {canCrud && (
                    <button
                      type="button"
                      onClick={() => {
                        setMobileDetailRow(null);
                        setEditingPackage(pkg);
                        setEditingFocusServiceId(
                          row.kind === 'used' && service ? service.id : null
                        );
                      }}
                      className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2.5 text-xs font-medium text-slate-700 bg-white hover:bg-slate-100 border border-slate-300 rounded-lg cursor-pointer"
                    >
                      <Pencil className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
                      Edit
                    </button>
                  )}
                  {canCrud && row.kind === 'new' && (
                    <button
                      type="button"
                      onClick={() => {
                        setMobileDetailRow(null);
                        setDeletingPackage(pkg);
                      }}
                      className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2.5 text-xs font-medium text-red-700 bg-white hover:bg-red-50 border border-red-200 rounded-lg cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                      Delete
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
};
