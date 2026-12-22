import React, { useMemo, useState } from 'react';
import {
  ArrowUpDown,
  Download,
  History,
  Pencil,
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
  formatCurrency,
  formatDateShort,
  formatPackagePayGetLabel,
  getSoldPackageServicesUsed,
  getTodayDateInputValue,
  ImportedPackageInput,
  parseDateToYmd,
  resolveStaffTag,
} from '../data/salonStore';
import {
  ManagerAccount,
  OwnerAccount,
  RegularInvoice,
  SalonBranch,
  SoldPackage,
} from '../types/salon';
import { exportPackagesToCsv } from '../utils/packageCsv';
import { DeletePackageConfirmModal } from './DeletePackageConfirmModal';
import { ImportPackagesModal } from './ImportPackagesModal';
import { OwnerEditPackageModal } from './OwnerEditPackageModal';

interface OwnerDashboardViewProps {
  soldPackages: SoldPackage[];
  regularInvoices?: RegularInvoice[];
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
  mobilePeriodFilter?: 'today' | 'month';
  onMobilePeriodFilterChange?: (period: 'today' | 'month') => void;
  isMobileViewport?: boolean;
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

export const OwnerDashboardView: React.FC<OwnerDashboardViewProps> = ({
  soldPackages,
  regularInvoices = [],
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
  mobilePeriodFilter: controlledMobilePeriodFilter,
  onMobilePeriodFilterChange,
  isMobileViewport = false,
  onOpenHistory,
  onImportPackages,
  onUpdatePackage,
  onDeletePackage,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [localBranchFilter, setLocalBranchFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<PackageStatusFilter>('active');
  const [localSelectedMonth, setLocalSelectedMonth] = useState<string>('all');
  const [localSelectedYear, setLocalSelectedYear] = useState<string>('all');
  const [localMobilePeriodFilter, setLocalMobilePeriodFilter] = useState<'today' | 'month'>(
    'today'
  );
  const branchFilter = controlledBranchFilter ?? localBranchFilter;
  const setBranchFilter = onBranchFilterChange ?? setLocalBranchFilter;
  const selectedMonth = controlledSelectedMonth ?? localSelectedMonth;
  const setSelectedMonth = onSelectedMonthChange ?? setLocalSelectedMonth;
  const selectedYear = controlledSelectedYear ?? localSelectedYear;
  const setSelectedYear = onSelectedYearChange ?? setLocalSelectedYear;
  const mobilePeriodFilter = controlledMobilePeriodFilter ?? localMobilePeriodFilter;
  const setMobilePeriodFilter =
    onMobilePeriodFilterChange ?? setLocalMobilePeriodFilter;
  const [sortOrder, setSortOrder] = useState<DateSortOrder>('newest');
  const [isImportOpen, setIsImportOpen] = useState(false);
  const [editingPackage, setEditingPackage] = useState<SoldPackage | null>(null);
  const [deletingPackage, setDeletingPackage] = useState<SoldPackage | null>(null);
  const [mobileDetailPackage, setMobileDetailPackage] = useState<SoldPackage | null>(null);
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

  const mobileActiveCounts = useMemo(() => {
    let todayCount = 0;
    let monthCount = 0;
    let monthValueTotal = 0;
    let todayValueTotal = 0;

    for (const item of branchScopedPackages) {
      const used = getSoldPackageServicesUsed(item);
      const isActive = item.serviceValue > 0 && item.serviceValue - used > 0;
      if (!isActive) continue;
      const ymd = parseDateToYmd(item.assignedAt);
      if (ymd && ymd.startsWith(currentMonthPrefix)) {
        monthCount += 1;
        monthValueTotal += Number(item.packageValue) || 0;
        if (ymd === todayYmd) {
          todayCount += 1;
          todayValueTotal += Number(item.packageValue) || 0;
        }
      }
    }
    return { todayCount, monthCount, todayValueTotal, monthValueTotal };
  }, [branchScopedPackages, todayYmd, currentMonthPrefix]);

  const periodScopedPackages = useMemo(() => {
    if (isMobileViewport) {
      return branchScopedPackages.filter((item) => {
        const ymd = parseDateToYmd(item.assignedAt);
        if (!ymd) return false;
        return mobilePeriodFilter === 'today'
          ? ymd === todayYmd
          : ymd.startsWith(currentMonthPrefix);
      });
    }
    if (selectedMonth === 'all' && selectedYear === 'all') {
      return branchScopedPackages;
    }
    return branchScopedPackages.filter((item) => {
      const assignedDate = new Date(item.assignedAt);
      const itemYear = Number.isNaN(assignedDate.getTime())
        ? null
        : assignedDate.getFullYear();
      const itemMonth = Number.isNaN(assignedDate.getTime())
        ? null
        : assignedDate.getMonth() + 1;

      if (selectedYear !== 'all' && itemYear !== Number(selectedYear)) {
        return false;
      }
      if (selectedMonth !== 'all' && itemMonth !== Number(selectedMonth)) {
        return false;
      }
      return true;
    });
  }, [
    branchScopedPackages,
    isMobileViewport,
    mobilePeriodFilter,
    todayYmd,
    currentMonthPrefix,
    selectedMonth,
    selectedYear,
  ]);

  const activePeriodLabel = useMemo(() => {
    if (selectedMonth === 'all' && selectedYear === 'all') return null;
    const monthName =
      selectedMonth !== 'all'
        ? MONTH_OPTIONS.find((m) => String(m.value) === selectedMonth)?.label || ''
        : '';
    if (monthName && selectedYear !== 'all') return `${monthName} ${selectedYear}`;
    if (monthName) return monthName;
    return selectedYear;
  }, [selectedMonth, selectedYear]);

  const monthlyRevenueStats = useMemo(() => {
    const now = new Date();
    const defaultYear = now.getFullYear();
    const defaultMonth = now.getMonth() + 1;
    const isUsingDefaultCurrentMonth =
      selectedMonth === 'all' && selectedYear === 'all';

    const matchesRevenuePeriod = (isoOrDate: string | undefined): boolean => {
      const ymd = isoOrDate ? parseDateToYmd(isoOrDate) : null;
      if (!ymd) return false;
      const itemYear = Number(ymd.slice(0, 4));
      const itemMonth = Number(ymd.slice(5, 7));

      if (isUsingDefaultCurrentMonth) {
        return itemYear === defaultYear && itemMonth === defaultMonth;
      }
      if (selectedYear !== 'all' && itemYear !== Number(selectedYear)) {
        return false;
      }
      if (selectedMonth !== 'all' && itemMonth !== Number(selectedMonth)) {
        return false;
      }
      return true;
    };

    let packageRevenue = 0;
    let regularRevenue = 0;

    for (const item of branchScopedPackages) {
      if (matchesRevenuePeriod(item.assignedAt)) {
        packageRevenue += item.packageValue;
      }
    }

    for (const inv of regularInvoices) {
      if (branchFilter !== 'all') {
        if (branchFilter === '__unassigned__') {
          if (inv.branchId) continue;
        } else if (inv.branchId !== branchFilter) {
          continue;
        }
      }
      if (matchesRevenuePeriod(inv.date || inv.createdAt)) {
        regularRevenue += Number.isFinite(inv.serviceValue) ? inv.serviceValue : 0;
      }
    }

    const defaultMonthName =
      MONTH_OPTIONS.find((m) => m.value === defaultMonth)?.label || '';
    const periodLabel = activePeriodLabel || `${defaultMonthName} ${defaultYear}`;

    return {
      periodLabel,
      packageRevenue,
      regularRevenue,
      totalRevenue: packageRevenue + regularRevenue,
    };
  }, [
    branchScopedPackages,
    regularInvoices,
    branchFilter,
    selectedMonth,
    selectedYear,
    activePeriodLabel,
  ]);

  const dailyRevenueStats = useMemo(() => {
    const todayYmd = getTodayDateInputValue();
    let packageRevenue = 0;
    let regularRevenue = 0;

    for (const item of branchScopedPackages) {
      if (parseDateToYmd(item.assignedAt) === todayYmd) {
        packageRevenue += item.packageValue;
      }
    }

    for (const inv of regularInvoices) {
      if (branchFilter !== 'all') {
        if (branchFilter === '__unassigned__') {
          if (inv.branchId) continue;
        } else if (inv.branchId !== branchFilter) {
          continue;
        }
      }
      if (parseDateToYmd(inv.date || inv.createdAt) === todayYmd) {
        regularRevenue += Number.isFinite(inv.serviceValue) ? inv.serviceValue : 0;
      }
    }

    return {
      todayLabel: formatDateShort(`${todayYmd}T12:00:00`),
      packageRevenue,
      regularRevenue,
      totalRevenue: packageRevenue + regularRevenue,
    };
  }, [branchScopedPackages, regularInvoices, branchFilter]);

  const stats = useMemo(() => {
    let totalPackagesValue = 0;
    let pendingServicesValue = 0;
    let activePackagesCount = 0;
    let closedPackagesCount = 0;

    for (const item of periodScopedPackages) {
      totalPackagesValue += item.packageValue;
      const used = getSoldPackageServicesUsed(item);
      const balance = item.serviceValue - used;
      const remaining = Math.max(0, balance);
      pendingServicesValue += remaining;
      if (item.serviceValue > 0 && balance > 0) {
        activePackagesCount += 1;
      } else {
        closedPackagesCount += 1;
      }
    }

    return {
      totalPackagesValue,
      pendingServicesValue,
      activePackagesCount,
      closedPackagesCount,
    };
  }, [periodScopedPackages]);

  const effectiveStatusFilter: PackageStatusFilter = isMobileViewport
    ? 'active'
    : statusFilter;

  const statusScopedPackages = useMemo(() => {
    if (effectiveStatusFilter === 'all') return periodScopedPackages;
    return periodScopedPackages.filter((item) => {
      const used = getSoldPackageServicesUsed(item);
      const isActive = item.serviceValue > 0 && item.serviceValue - used > 0;
      return effectiveStatusFilter === 'active' ? isActive : !isActive;
    });
  }, [periodScopedPackages, effectiveStatusFilter]);

  const availableYears = useMemo(() => {
    const yearSet = new Set<number>();
    for (const item of branchScopedPackages) {
      const d = new Date(item.assignedAt);
      if (!Number.isNaN(d.getTime())) {
        yearSet.add(d.getFullYear());
      }
    }
    if (yearSet.size === 0) {
      yearSet.add(new Date().getFullYear());
    }
    return Array.from(yearSet).sort((a, b) => b - a);
  }, [branchScopedPackages]);

  const filteredAndSortedPackages = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();

    const filtered = statusScopedPackages.filter((item) => {
      if (!q) return true;

      const pkgLabel = formatPackagePayGetLabel(
        item.packageValue,
        item.serviceValue
      ).toLowerCase();
      const enteredLabel = resolveStaffTag(
        item.createdByName,
        item.createdBy,
        managers,
        owners
      ).toLowerCase();
      const editedLabel = resolveStaffTag(
        item.updatedByName,
        item.updatedBy,
        managers,
        owners
      ).toLowerCase();
      const branchLabel = (item.branchName || item.branchId || '').toLowerCase();
      return (
        item.customerName.toLowerCase().includes(q) ||
        item.customerMobileNo.includes(q) ||
        pkgLabel.includes(q) ||
        item.receiptNo.toLowerCase().includes(q) ||
        branchLabel.includes(q) ||
        enteredLabel.includes(q) ||
        editedLabel.includes(q)
      );
    });

    return [...filtered].sort((a, b) => {
      const timeA = new Date(a.assignedAt).getTime() || 0;
      const timeB = new Date(b.assignedAt).getTime() || 0;
      const effectiveSort = isMobileViewport ? 'newest' : sortOrder;
      return effectiveSort === 'newest' ? timeB - timeA : timeA - timeB;
    });
  }, [statusScopedPackages, searchQuery, sortOrder, isMobileViewport, managers, owners]);

  const hasActiveFilters =
    searchQuery.trim() !== '' ||
    branchFilter !== 'all' ||
    selectedMonth !== 'all' ||
    selectedYear !== 'all';

  const handleClearFilters = () => {
    setSearchQuery('');
    setBranchFilter('all');
    setSelectedMonth('all');
    setSelectedYear('all');
  };

  const viewTitle =
    statusFilter === 'active'
      ? 'Active Packages'
      : statusFilter === 'closed'
      ? 'Closed Packages'
      : 'All Packages';

  return (
    <div className="space-y-6">
      {/* Package Statistics Strip (desktop only; mobile uses pinned footer bar) */}
      <section aria-label="Package statistics" className="hidden lg:block">
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-px bg-slate-200 border border-slate-200 rounded-xl overflow-hidden">
          <div className="bg-white p-5 flex flex-col justify-between gap-2">
            <span className="text-xs font-medium text-slate-500">
              Total Packages Value · {activeBranchLabel}
              {activePeriodLabel ? ` · ${activePeriodLabel}` : ''}
            </span>
            <span className="font-display text-3xl font-semibold text-slate-900 tabular-nums tracking-tight">
              {formatCurrency(stats.totalPackagesValue)}
            </span>
            <span className="text-xs text-slate-500 tabular-nums">
              {activePeriodLabel
                ? `Total package amount received in ${activePeriodLabel}`
                : 'Total package amount received till date'}{' '}
              · {periodScopedPackages.length} sold ({stats.activePackagesCount} active, {stats.closedPackagesCount} closed)
            </span>
          </div>

          <div className="bg-white p-5 flex flex-col justify-between gap-2">
            <span className="text-xs font-medium text-slate-500">
              Pending Services Value · {activeBranchLabel}
              {activePeriodLabel ? ` · ${activePeriodLabel}` : ''}
            </span>
            <span className="font-display text-3xl font-semibold text-naturals-700 tabular-nums tracking-tight">
              {formatCurrency(stats.pendingServicesValue)}
            </span>
            <span className="text-xs text-slate-500 tabular-nums">
              {activePeriodLabel
                ? `Remaining services value for ${activePeriodLabel}`
                : 'Remaining services value till date'}{' '}
              · {stats.activePackagesCount} active {stats.activePackagesCount === 1 ? 'package' : 'packages'}
            </span>
          </div>

          <div className="bg-white p-5 flex flex-col justify-between gap-2">
            <span className="text-xs font-medium text-slate-500">
              Total Revenue · {monthlyRevenueStats.periodLabel} · {activeBranchLabel}
            </span>
            <span className="font-display text-3xl font-semibold text-emerald-700 tabular-nums tracking-tight">
              {formatCurrency(monthlyRevenueStats.totalRevenue)}
            </span>
            <span className="text-xs text-slate-500 tabular-nums">
              Packages: {formatCurrency(monthlyRevenueStats.packageRevenue)} + Regular:{' '}
              {formatCurrency(monthlyRevenueStats.regularRevenue)}
            </span>
          </div>

          <div className="bg-white p-5 flex flex-col justify-between gap-2">
            <span className="text-xs font-medium text-slate-500">
              Total Revenue · Today ({dailyRevenueStats.todayLabel}) · {activeBranchLabel}
            </span>
            <span className="font-display text-3xl font-semibold text-sky-700 tabular-nums tracking-tight">
              {formatCurrency(dailyRevenueStats.totalRevenue)}
            </span>
            <span className="text-xs text-slate-500 tabular-nums">
              Packages: {formatCurrency(dailyRevenueStats.packageRevenue)} + Regular:{' '}
              {formatCurrency(dailyRevenueStats.regularRevenue)}
            </span>
          </div>
        </div>
      </section>

      {/* Search, Month/Year Filters, and Date Sort */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-sm">
          <Search
            className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search by customer, mobile, receipt, package, or manager"
            aria-label="Search customer packages"
            className="w-full pl-10 pr-3.5 py-2 text-sm text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-naturals-700/20 focus:border-naturals-700"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {(branches.length > 0 || hasUnassignedPackages) && (
            <select
              value={branchFilter}
              onChange={(e) => setBranchFilter(e.target.value)}
              aria-label="Filter packages by salon branch"
              className="flex-1 sm:flex-none min-w-0 px-3 py-2 text-sm text-slate-800 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-naturals-700/20 focus:border-naturals-700 cursor-pointer"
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

          {/* Mobile Today / This Month Toggle */}
          <div
            role="group"
            aria-label="Filter packages list period"
            className="lg:hidden inline-flex items-center p-0.5 bg-slate-200/70 border border-slate-200 rounded-lg text-xs shrink-0"
          >
            {(
              [
                { id: 'today', label: `Today (${mobileActiveCounts.todayCount})` },
                { id: 'month', label: `This Month (${mobileActiveCounts.monthCount})` },
              ] as const
            ).map((opt) => {
              const isSelected = mobilePeriodFilter === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setMobilePeriodFilter(opt.id)}
                  aria-pressed={isSelected}
                  className={`px-2.5 py-1.5 font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer tabular-nums ${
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
            onChange={(e) => setSelectedMonth(e.target.value)}
            aria-label="Filter packages by month"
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
            onChange={(e) => setSelectedYear(e.target.value)}
            aria-label="Filter packages by year"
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
            aria-label="Toggle package sort order by month and year"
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

      {/* Packages Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            {/* Mobile title (Active Packages + Today / Month) */}
            <div className="lg:hidden">
              <h2 className="font-display text-sm font-semibold text-slate-900">
                Active Packages ·{' '}
                {mobilePeriodFilter === 'today'
                  ? `Today (${formatDateShort(`${todayYmd}T12:00:00`)})`
                  : currentMonthLabel}
              </h2>
              <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                {filteredAndSortedPackages.length}{' '}
                {filteredAndSortedPackages.length === 1 ? 'package' : 'packages'} ·{' '}
                {formatCurrency(
                  mobilePeriodFilter === 'today'
                    ? mobileActiveCounts.todayValueTotal
                    : mobileActiveCounts.monthValueTotal
                )}{' '}
                received
              </p>
            </div>

            {/* Desktop title + count */}
            <div className="hidden lg:flex items-center gap-2 text-sm">
              <h2 className="font-display font-semibold text-slate-900">
                {viewTitle}
              </h2>
              <span className="text-slate-300" aria-hidden="true">
                ·
              </span>
              <span className="text-xs font-mono tabular-nums text-slate-500">
                {filteredAndSortedPackages.length} of {statusScopedPackages.length}
              </span>
            </div>

            {/* Segmented Status Switcher (Desktop only; mobile shows Active only) */}
            <div
              role="group"
              aria-label="Filter packages by status"
              className="hidden lg:inline-flex items-center p-0.5 bg-slate-100 border border-slate-200 rounded-lg text-xs"
            >
              {(
                [
                  { id: 'active', label: `Active (${stats.activePackagesCount})` },
                  { id: 'closed', label: `Closed (${stats.closedPackagesCount})` },
                  { id: 'all', label: `All (${periodScopedPackages.length})` },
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

        {filteredAndSortedPackages.length === 0 ? (
          <div className="py-16 px-6 text-center">
            <p className="text-sm font-medium text-slate-900">
              {isMobileViewport
                ? mobilePeriodFilter === 'today'
                  ? 'No active packages assigned today yet'
                  : `No active packages for ${currentMonthLabel} yet`
                : 'No packages found'}
            </p>
            <p className="text-xs text-slate-500 mt-1">
              {isMobileViewport
                ? mobilePeriodFilter === 'today'
                  ? 'Active packages assigned today will appear here.'
                  : 'Active packages assigned in the current month will appear here.'
                : statusScopedPackages.length === 0
                ? statusFilter === 'active'
                  ? 'Packages generated by managers while assigning at the desk will appear here.'
                  : `No ${statusFilter === 'closed' ? 'closed' : 'recorded'} packages yet.`
                : 'No packages match the selected month, year, or search query.'}
            </p>
            {isMobileViewport &&
              mobilePeriodFilter === 'today' &&
              mobileActiveCounts.monthCount > 0 && (
                <button
                  type="button"
                  onClick={() => setMobilePeriodFilter('month')}
                  className="mt-4 inline-flex items-center px-3.5 py-2 text-xs font-medium text-naturals-700 bg-white hover:bg-naturals-50 border border-naturals-200 rounded-lg transition-colors cursor-pointer"
                >
                  View This Month ({mobileActiveCounts.monthCount})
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
          </div>
        ) : (
          <>
            {/* Mobile Compact Table: Customer Name + Clickable Mobile No */}
            <div className="lg:hidden">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-xs font-medium text-slate-500">
                    <th className="py-2.5 px-4">Customer Name</th>
                    <th className="py-2.5 px-4 text-right whitespace-nowrap">
                      Mobile No
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 text-sm">
                  {filteredAndSortedPackages.map((item) => (
                    <tr key={item.id} className="hover:bg-slate-50/90 transition-colors">
                      <td className="py-3 px-4 font-medium text-slate-900">
                        {item.customerName}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => setMobileDetailPackage(item)}
                          aria-label={`View details for ${item.customerName} (${item.customerMobileNo})`}
                          className="font-mono text-xs font-semibold tabular-nums text-naturals-700 underline underline-offset-2 decoration-naturals-300 hover:text-naturals-900 cursor-pointer"
                        >
                          {item.customerMobileNo}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Desktop Full Table */}
            <div className="hidden lg:block overflow-x-auto">
              <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-medium text-slate-500">
                  <th className="py-3 px-5 whitespace-nowrap">Name</th>
                  <th className="py-3 px-5 whitespace-nowrap">Mobile No</th>
                  <th className="py-3 px-5 whitespace-nowrap">Package Name</th>
                  <th className="py-3 px-5 text-right whitespace-nowrap">
                    Balance Service Value
                  </th>
                  <th className="py-3 px-5 whitespace-nowrap">Entered / Edited By</th>
                  <th className="py-3 px-5 text-right whitespace-nowrap">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-sm">
                {filteredAndSortedPackages.map((item) => {
                  const used = getSoldPackageServicesUsed(item);
                  const balance = item.serviceValue - used;
                  const isClosed = item.serviceValue <= 0 || balance <= 0;
                  const enteredBy = resolveStaffTag(
                    item.createdByName,
                    item.createdBy,
                    managers,
                    owners
                  );
                  const editedBy = item.updatedBy || item.updatedByName
                    ? resolveStaffTag(item.updatedByName, item.updatedBy, managers, owners)
                    : '';
                  const showEditedTag =
                    Boolean(editedBy && editedBy !== '—') &&
                    (editedBy !== enteredBy || Boolean(item.updatedAt));

                  return (
                    <tr key={item.id} className="hover:bg-slate-50/90 transition-colors">
                      <td className="py-3.5 px-5 whitespace-nowrap">
                        <span className="font-medium text-slate-900 block">
                          {item.customerName}
                        </span>
                        <span className="text-xs font-mono text-slate-500">
                          {item.receiptNo}
                        </span>
                        {branchFilter === 'all' && (branches.length > 0 || item.branchName) && (
                          <span className="block text-[11px] text-slate-500 mt-0.5">
                            {item.branchName || (
                              <span className="text-amber-700">Unassigned branch</span>
                            )}
                          </span>
                        )}
                      </td>
                      <td className="py-3.5 px-5 font-mono tabular-nums text-slate-700 whitespace-nowrap">
                        {item.customerMobileNo}
                      </td>
                      <td className="py-3.5 px-5 whitespace-nowrap">
                        <span className="text-slate-800 tabular-nums">
                          {formatPackagePayGetLabel(item.packageValue, item.serviceValue)}
                        </span>
                        <span className="block text-xs font-mono tabular-nums text-slate-500 mt-0.5">
                          {formatDateShort(item.assignedAt)}
                        </span>
                      </td>
                      <td className="py-3.5 px-5 text-right whitespace-nowrap">
                        <span
                          className={`font-mono font-semibold tabular-nums ${
                            balance > 0
                              ? 'text-naturals-700'
                              : balance === 0
                              ? 'text-slate-600'
                              : 'text-amber-700'
                          }`}
                        >
                          {formatCurrency(balance)}
                        </span>
                        {isClosed && (
                          <span className="block text-[11px] font-medium text-slate-500 mt-0.5">
                            Closed
                          </span>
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
                              {item.updatedAt ? ` · ${formatDateShort(item.updatedAt)}` : ''}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-3.5 px-5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => onOpenHistory(item)}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white hover:bg-slate-100 border border-slate-300 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            <History className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
                            History
                          </button>
                          {canCrud && (
                            <>
                              <button
                                type="button"
                                onClick={() => setEditingPackage(item)}
                                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white hover:bg-slate-100 border border-slate-300 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                              >
                                <Pencil className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
                                Edit
                              </button>
                              <button
                                type="button"
                                onClick={() => setDeletingPackage(item)}
                                aria-label={`Delete package for ${item.customerName}`}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-red-700 bg-white hover:bg-red-50 border border-red-200 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                                Delete
                              </button>
                            </>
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

      <ImportPackagesModal
        isOpen={isImportOpen}
        branches={branches}
        defaultBranchId={branchFilter}
        onClose={() => setIsImportOpen(false)}
        onConfirmImport={onImportPackages}
      />

      <OwnerEditPackageModal
        soldPackage={editingPackage}
        branches={branches}
        onClose={() => setEditingPackage(null)}
        onSave={onUpdatePackage}
      />

      <DeletePackageConfirmModal
        soldPackage={deletingPackage}
        onClose={() => setDeletingPackage(null)}
        onConfirmDelete={onDeletePackage}
      />

      {/* Mobile Package Details Popup */}
      {mobileDetailPackage && (() => {
        const item = mobileDetailPackage;
        const used = getSoldPackageServicesUsed(item);
        const balance = item.serviceValue - used;
        const isClosed = item.serviceValue <= 0 || balance <= 0;
        const enteredBy = resolveStaffTag(
          item.createdByName,
          item.createdBy,
          managers,
          owners
        );
        const editedBy =
          item.updatedBy || item.updatedByName
            ? resolveStaffTag(item.updatedByName, item.updatedBy, managers, owners)
            : '';
        const showEditedTag =
          Boolean(editedBy && editedBy !== '—') &&
          (editedBy !== enteredBy || Boolean(item.updatedAt));

        return (
          <div
            className="lg:hidden fixed inset-0 z-50 flex items-end bg-slate-950/50"
            role="dialog"
            aria-modal="true"
            aria-labelledby="owner-mobile-pkg-detail-title"
            onClick={() => setMobileDetailPackage(null)}
          >
            <div
              className="w-full bg-white rounded-t-2xl shadow-2xl overflow-hidden pb-[env(safe-area-inset-bottom)]"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <h2
                    id="owner-mobile-pkg-detail-title"
                    className="font-display text-base font-semibold text-slate-900 truncate"
                  >
                    {item.customerName}
                  </h2>
                  <p className="text-xs font-mono tabular-nums text-slate-500 mt-0.5">
                    {item.customerMobileNo}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setMobileDetailPackage(null)}
                  aria-label="Close package details"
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
                      {item.receiptNo}
                    </span>
                  </div>
                  <div>
                    <span className="text-[11px] font-medium text-slate-500 block">
                      Date
                    </span>
                    <span className="font-mono text-xs tabular-nums text-slate-900">
                      {formatDateShort(item.assignedAt)}
                    </span>
                  </div>
                  <div className="col-span-2">
                    <span className="text-[11px] font-medium text-slate-500 block">
                      Package
                    </span>
                    <span className="text-sm font-medium text-slate-900 tabular-nums">
                      {formatPackagePayGetLabel(item.packageValue, item.serviceValue)}
                    </span>
                  </div>
                  <div>
                    <span className="text-[11px] font-medium text-slate-500 block">
                      Used
                    </span>
                    <span className="font-mono text-sm tabular-nums text-slate-800">
                      {formatCurrency(used)}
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
                      {item.branchName || 'Unassigned'}
                    </span>
                  </div>
                  <div className="col-span-2 flex flex-wrap gap-1.5 pt-1">
                    <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-slate-100 border border-slate-200 text-[11px] font-medium text-slate-700">
                      Added: {enteredBy}
                    </span>
                    {showEditedTag && (
                      <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-naturals-50 border border-naturals-200 text-[11px] font-medium text-naturals-800">
                        Edited: {editedBy}
                        {item.updatedAt ? ` · ${formatDateShort(item.updatedAt)}` : ''}
                      </span>
                    )}
                  </div>
                </div>

                <div className="pt-3 border-t border-slate-200 flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setMobileDetailPackage(null);
                      onOpenHistory(item);
                    }}
                    className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2.5 text-xs font-medium text-slate-700 bg-white hover:bg-slate-100 border border-slate-300 rounded-lg cursor-pointer"
                  >
                    <History className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
                    History
                  </button>
                  {canCrud && (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          setMobileDetailPackage(null);
                          setEditingPackage(item);
                        }}
                        className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2.5 text-xs font-medium text-slate-700 bg-white hover:bg-slate-100 border border-slate-300 rounded-lg cursor-pointer"
                      >
                        <Pencil className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setMobileDetailPackage(null);
                          setDeletingPackage(item);
                        }}
                        className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2.5 text-xs font-medium text-red-700 bg-white hover:bg-red-50 border border-red-200 rounded-lg cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                        Delete
                      </button>
                    </>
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
