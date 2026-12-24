import React, { useMemo } from 'react';
import {
  formatCurrency,
  formatDateShort,
  getSoldPackageServicesUsed,
  getTodayDateInputValue,
  isInitialPackageService,
  parseDateToYmd,
} from '../data/salonStore';
import { RegularInvoice, SalonBranch, SoldPackage } from '../types/salon';
import { CachedPackageServicesEntry } from './CustomerPerformanceView';
import { DateFilterButton } from './DateFilterButton';

interface OwnerDashboardViewProps {
  soldPackages: SoldPackage[];
  regularInvoices?: RegularInvoice[];
  branches: SalonBranch[];
  selectedMonth?: string;
  onSelectedMonthChange?: (month: string) => void;
  selectedYear?: string;
  onSelectedYearChange?: (year: string) => void;
  selectedDate?: string;
  onSelectedDateChange?: (dateYmd: string) => void;
  onClearFilters?: () => void;
  servicesCacheRef?: React.MutableRefObject<Map<string, CachedPackageServicesEntry>>;
  servicesCacheVersion?: number;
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

interface BranchMetrics {
  id: string;
  name: string;
  code?: string;
  dailyPackageRevenue: number;
  dailyPackagesCount: number;
  dailyUsedCount: number;
  dailyRegularRevenue: number;
  dailyRegularCount: number;
  dailyTotalRevenue: number;
  monthlyPackageRevenue: number;
  monthlyPackagesCount: number;
  monthlyUsedCount: number;
  monthlyRegularRevenue: number;
  monthlyRegularCount: number;
  monthlyTotalRevenue: number;
  totalPackagesValue: number;
  pendingServicesValue: number;
  soldCount: number;
  activeCount: number;
  closedCount: number;
}

function createEmptyMetrics(id: string, name: string, code?: string): BranchMetrics {
  return {
    id,
    name,
    code,
    dailyPackageRevenue: 0,
    dailyPackagesCount: 0,
    dailyUsedCount: 0,
    dailyRegularRevenue: 0,
    dailyRegularCount: 0,
    dailyTotalRevenue: 0,
    monthlyPackageRevenue: 0,
    monthlyPackagesCount: 0,
    monthlyUsedCount: 0,
    monthlyRegularRevenue: 0,
    monthlyRegularCount: 0,
    monthlyTotalRevenue: 0,
    totalPackagesValue: 0,
    pendingServicesValue: 0,
    soldCount: 0,
    activeCount: 0,
    closedCount: 0,
  };
}

function addMetricsInto(target: BranchMetrics, source: BranchMetrics) {
  target.dailyPackageRevenue += source.dailyPackageRevenue;
  target.dailyPackagesCount += source.dailyPackagesCount;
  target.dailyUsedCount += source.dailyUsedCount;
  target.dailyRegularRevenue += source.dailyRegularRevenue;
  target.dailyRegularCount += source.dailyRegularCount;
  target.dailyTotalRevenue += source.dailyTotalRevenue;
  target.monthlyPackageRevenue += source.monthlyPackageRevenue;
  target.monthlyPackagesCount += source.monthlyPackagesCount;
  target.monthlyUsedCount += source.monthlyUsedCount;
  target.monthlyRegularRevenue += source.monthlyRegularRevenue;
  target.monthlyRegularCount += source.monthlyRegularCount;
  target.monthlyTotalRevenue += source.monthlyTotalRevenue;
  target.totalPackagesValue += source.totalPackagesValue;
  target.pendingServicesValue += source.pendingServicesValue;
  target.soldCount += source.soldCount;
  target.activeCount += source.activeCount;
  target.closedCount += source.closedCount;
}

export const OwnerDashboardView: React.FC<OwnerDashboardViewProps> = ({
  soldPackages,
  regularInvoices = [],
  branches,
  selectedMonth = 'all',
  onSelectedMonthChange,
  selectedYear = 'all',
  onSelectedYearChange,
  selectedDate = '',
  onSelectedDateChange,
  onClearFilters,
  servicesCacheRef,
  servicesCacheVersion = 0,
}) => {
  const todayYmd = getTodayDateInputValue();
  const targetDailyYmd = selectedDate || todayYmd;
  const isTargetToday = targetDailyYmd === todayYmd;
  const targetDailyLabel = formatDateShort(`${targetDailyYmd}T12:00:00`);

  const availableYears = useMemo(() => {
    const yearSet = new Set<number>();
    yearSet.add(new Date().getFullYear());
    for (const item of soldPackages) {
      const ymd = parseDateToYmd(item.assignedAt);
      if (ymd) yearSet.add(Number(ymd.slice(0, 4)));
    }
    for (const inv of regularInvoices) {
      const ymd = parseDateToYmd(inv.date || inv.createdAt);
      if (ymd) yearSet.add(Number(ymd.slice(0, 4)));
    }
    return Array.from(yearSet).sort((a, b) => b - a);
  }, [soldPackages, regularInvoices]);

  const activePeriodLabel = useMemo(() => {
    if (selectedDate) return targetDailyLabel;
    if (selectedMonth === 'all' && selectedYear === 'all') return null;
    const monthName =
      selectedMonth !== 'all'
        ? MONTH_OPTIONS.find((m) => String(m.value) === selectedMonth)?.label || ''
        : '';
    if (monthName && selectedYear !== 'all') return `${monthName} ${selectedYear}`;
    if (monthName) return monthName;
    return selectedYear;
  }, [selectedDate, targetDailyLabel, selectedMonth, selectedYear]);

  const monthColumnLabel = useMemo(() => {
    const now = new Date();
    const defaultYear = selectedDate ? Number(selectedDate.slice(0, 4)) : now.getFullYear();
    const defaultMonth = selectedDate
      ? Number(selectedDate.slice(5, 7))
      : now.getMonth() + 1;
    const defaultMonthName =
      MONTH_OPTIONS.find((m) => m.value === defaultMonth)?.label || '';
    if (selectedDate) return `${defaultMonthName} ${defaultYear}`;
    return activePeriodLabel || `${defaultMonthName} ${defaultYear}`;
  }, [selectedDate, activePeriodLabel]);

  const { combinedMetrics, branchRows } = useMemo(() => {
    void servicesCacheVersion;
    const now = new Date();
    const defaultYear = selectedDate ? Number(selectedDate.slice(0, 4)) : now.getFullYear();
    const defaultMonth = selectedDate
      ? Number(selectedDate.slice(5, 7))
      : now.getMonth() + 1;
    const isUsingDefaultCurrentMonth =
      Boolean(selectedDate) || (selectedMonth === 'all' && selectedYear === 'all');

    const matchesMonthRevenue = (ymd: string | null): boolean => {
      if (!ymd) return false;
      const itemYear = Number(ymd.slice(0, 4));
      const itemMonth = Number(ymd.slice(5, 7));
      if (isUsingDefaultCurrentMonth) {
        return itemYear === defaultYear && itemMonth === defaultMonth;
      }
      if (selectedYear !== 'all' && itemYear !== Number(selectedYear)) return false;
      if (selectedMonth !== 'all' && itemMonth !== Number(selectedMonth)) return false;
      return true;
    };

    const matchesPackagePeriod = (ymd: string | null): boolean => {
      if (selectedDate) return ymd === selectedDate;
      if (selectedMonth === 'all' && selectedYear === 'all') return true;
      if (!ymd) return false;
      const itemYear = Number(ymd.slice(0, 4));
      const itemMonth = Number(ymd.slice(5, 7));
      if (selectedYear !== 'all' && itemYear !== Number(selectedYear)) return false;
      if (selectedMonth !== 'all' && itemMonth !== Number(selectedMonth)) return false;
      return true;
    };

    const map = new Map<string, BranchMetrics>();
    const sortedBranches = [...branches].sort((a, b) => a.name.localeCompare(b.name));
    for (const b of sortedBranches) {
      map.set(b.id, createEmptyMetrics(b.id, b.name, b.code));
    }

    const ensureBucket = (branchId?: string, branchName?: string): BranchMetrics => {
      if (!branchId) {
        let unassigned = map.get('__unassigned__');
        if (!unassigned) {
          unassigned = createEmptyMetrics('__unassigned__', 'Unassigned (Legacy)');
          map.set('__unassigned__', unassigned);
        }
        return unassigned;
      }
      let existing = map.get(branchId);
      if (!existing) {
        existing = createEmptyMetrics(branchId, branchName || branchId);
        map.set(branchId, existing);
      }
      return existing;
    };

    for (const item of soldPackages) {
      const bucket = ensureBucket(item.branchId, item.branchName);
      const ymd = parseDateToYmd(item.assignedAt);
      const pkgValue = Number(item.packageValue) || 0;

      if (ymd === targetDailyYmd) {
        bucket.dailyPackageRevenue += pkgValue;
        bucket.dailyPackagesCount += 1;
        bucket.dailyTotalRevenue += pkgValue;
      }
      if (matchesMonthRevenue(ymd)) {
        bucket.monthlyPackageRevenue += pkgValue;
        bucket.monthlyPackagesCount += 1;
        bucket.monthlyTotalRevenue += pkgValue;
      }
      if (matchesPackagePeriod(ymd)) {
        bucket.totalPackagesValue += pkgValue;
        bucket.soldCount += 1;
        const used = getSoldPackageServicesUsed(item);
        const balance = item.serviceValue - used;
        bucket.pendingServicesValue += Math.max(0, balance);
        if (item.serviceValue > 0 && balance > 0) {
          bucket.activeCount += 1;
        } else {
          bucket.closedCount += 1;
        }
      }

      // Count existing package redemptions only (matches mobile footer USED count rule)
      const cached = servicesCacheRef?.current.get(item.id)?.services;
      const srvItems = item.services.length > 0 ? item.services : cached ?? [];
      if (srvItems.length > 0) {
        for (const srv of srvItems) {
          const amount = Number(srv.priceInclGst) || 0;
          if (amount <= 0) continue;
          if (isInitialPackageService(srv)) continue;
          const srvDate = parseDateToYmd(srv.date || srv.createdAt || item.assignedAt);
          if (srvDate === targetDailyYmd) {
            bucket.dailyUsedCount += 1;
          }
          if (matchesMonthRevenue(srvDate)) {
            bucket.monthlyUsedCount += 1;
          }
        }
      }
    }

    for (const inv of regularInvoices) {
      const bucket = ensureBucket(inv.branchId, inv.branchName);
      const ymd = parseDateToYmd(inv.date || inv.createdAt);
      const amt = Number.isFinite(inv.serviceValue) ? inv.serviceValue : 0;

      if (ymd === targetDailyYmd) {
        bucket.dailyRegularRevenue += amt;
        bucket.dailyRegularCount += 1;
        bucket.dailyTotalRevenue += amt;
      }
      if (matchesMonthRevenue(ymd)) {
        bucket.monthlyRegularRevenue += amt;
        bucket.monthlyRegularCount += 1;
        bucket.monthlyTotalRevenue += amt;
      }
    }

    const rows = Array.from(map.values()).sort((a, b) => {
      if (a.id === '__unassigned__') return 1;
      if (b.id === '__unassigned__') return -1;
      return a.name.localeCompare(b.name);
    });

    const combined = createEmptyMetrics('__all__', 'All Branches');
    for (const row of rows) {
      addMetricsInto(combined, row);
    }

    return { combinedMetrics: combined, branchRows: rows };
  }, [
    branches,
    soldPackages,
    regularInvoices,
    targetDailyYmd,
    selectedDate,
    selectedMonth,
    selectedYear,
    servicesCacheRef,
    servicesCacheVersion,
  ]);

  const hasActiveFilters =
    selectedDate !== '' || selectedMonth !== 'all' || selectedYear !== 'all';

  const handleReset = () => {
    if (onClearFilters) {
      onClearFilters();
      return;
    }
    onSelectedDateChange?.('');
    onSelectedMonthChange?.('all');
    onSelectedYearChange?.('all');
  };

  const dailyColumnTitle = isTargetToday
    ? `Today's Revenue (${targetDailyLabel})`
    : `Revenue (${targetDailyLabel})`;

  const renderMetricRow = (row: BranchMetrics, isSummary = false) => {
    const dailyTotalInvoices =
      row.dailyPackagesCount + row.dailyUsedCount + row.dailyRegularCount;
    const monthlyTotalInvoices =
      row.monthlyPackagesCount + row.monthlyUsedCount + row.monthlyRegularCount;

    return (
      <div
        key={row.id}
        className={`p-4 lg:p-0 lg:grid lg:grid-cols-[minmax(200px,260px)_repeat(4,minmax(0,1fr))] lg:items-stretch lg:divide-x divide-slate-200 ${
          isSummary ? 'bg-[#fff3b0]/30' : 'bg-white'
        }`}
      >
        {/* Branch Name */}
        <div className="mb-3 pb-2.5 border-b border-slate-200 lg:mb-0 lg:pb-0 lg:border-b-0 lg:px-5 lg:py-4 flex items-center justify-between lg:flex-col lg:items-start lg:justify-center gap-1 min-w-0">
          <div className="flex flex-wrap items-center gap-1.5 min-w-0">
            <span
              className={`font-display text-sm sm:text-[15px] font-semibold leading-snug break-words ${
                isSummary ? 'text-[#335c67]' : 'text-slate-900'
              }`}
            >
              {row.name}
            </span>
            {row.code && (
              <span className="px-1.5 py-0.5 rounded bg-slate-100 border border-slate-200 font-mono text-[10px] font-semibold text-slate-600 shrink-0">
                {row.code}
              </span>
            )}
          </div>
          <span className="text-[11px] text-slate-500 whitespace-nowrap tabular-nums shrink-0">
            {isSummary
              ? `${branchRows.length} ${branchRows.length === 1 ? 'branch' : 'branches'}`
              : `${row.soldCount} sold`}
          </span>
        </div>

        {/* 4 Metrics Grid (2x2 on mobile/tablet, 4 columns on desktop) */}
        <div className="grid grid-cols-2 gap-3 lg:contents">
          {/* 1. Today's / Selected Date Revenue */}
          <div className="min-w-0 lg:px-3.5 lg:py-4 flex flex-col justify-center gap-0.5">
            <span className="lg:hidden text-[10px] font-medium uppercase tracking-wide text-slate-500 leading-tight">
              {isTargetToday ? "Today's Revenue" : targetDailyLabel}
            </span>
            <div className="flex items-baseline gap-1 min-w-0 flex-wrap">
              <span className="font-display text-base sm:text-lg lg:text-xl font-semibold text-sky-700 tabular-nums tracking-tight whitespace-nowrap">
                {formatCurrency(row.dailyTotalRevenue)}
              </span>
              <span className="font-mono text-xs sm:text-sm font-semibold text-sky-700/80 tabular-nums whitespace-nowrap">
                ({dailyTotalInvoices})
              </span>
            </div>
            <span className="text-[10.5px] text-slate-500 tabular-nums leading-snug">
              Pkg({row.dailyPackagesCount}): {formatCurrency(row.dailyPackageRevenue)} ·
              Used({row.dailyUsedCount}) · Reg({row.dailyRegularCount}):{' '}
              {formatCurrency(row.dailyRegularRevenue)}
            </span>
          </div>

          {/* 2. Month Revenue */}
          <div className="min-w-0 lg:px-3.5 lg:py-4 flex flex-col justify-center gap-0.5">
            <span className="lg:hidden text-[10px] font-medium uppercase tracking-wide text-slate-500 leading-tight">
              {monthColumnLabel}
            </span>
            <div className="flex items-baseline gap-1 min-w-0 flex-wrap">
              <span className="font-display text-base sm:text-lg lg:text-xl font-semibold text-emerald-700 tabular-nums tracking-tight whitespace-nowrap">
                {formatCurrency(row.monthlyTotalRevenue)}
              </span>
              <span className="font-mono text-xs sm:text-sm font-semibold text-emerald-700/80 tabular-nums whitespace-nowrap">
                ({monthlyTotalInvoices})
              </span>
            </div>
            <span className="text-[10.5px] text-slate-500 tabular-nums leading-snug">
              Pkg({row.monthlyPackagesCount}): {formatCurrency(row.monthlyPackageRevenue)}{' '}
              · Used({row.monthlyUsedCount}) · Reg({row.monthlyRegularCount}):{' '}
              {formatCurrency(row.monthlyRegularRevenue)}
            </span>
          </div>

          {/* 3. Total Packages Value */}
          <div className="min-w-0 pt-2.5 border-t border-slate-100 lg:pt-4 lg:border-t-0 lg:px-3.5 lg:py-4 flex flex-col justify-center gap-0.5">
            <span className="lg:hidden text-[10px] font-medium uppercase tracking-wide text-slate-500 leading-tight">
              Total Package Value
            </span>
            <div className="flex items-baseline gap-1 min-w-0 flex-wrap">
              <span className="font-display text-base sm:text-lg lg:text-xl font-semibold text-slate-900 tabular-nums tracking-tight whitespace-nowrap">
                {formatCurrency(row.totalPackagesValue)}
              </span>
              <span className="font-mono text-xs sm:text-sm font-semibold text-slate-500 tabular-nums whitespace-nowrap">
                ({row.soldCount})
              </span>
            </div>
            <span className="text-[10.5px] text-slate-500 tabular-nums leading-snug">
              {row.soldCount} sold ({row.activeCount} active, {row.closedCount} closed)
            </span>
          </div>

          {/* 4. Total Pending Service Value */}
          <div className="min-w-0 pt-2.5 border-t border-slate-100 lg:pt-4 lg:border-t-0 lg:px-3.5 lg:py-4 flex flex-col justify-center gap-0.5">
            <span className="lg:hidden text-[10px] font-medium uppercase tracking-wide text-slate-500 leading-tight">
              Pending Service Value
            </span>
            <div className="flex items-baseline gap-1 min-w-0 flex-wrap">
              <span className="font-display text-base sm:text-lg lg:text-xl font-semibold text-naturals-700 tabular-nums tracking-tight whitespace-nowrap">
                {formatCurrency(row.pendingServicesValue)}
              </span>
              <span className="font-mono text-xs sm:text-sm font-semibold text-naturals-700/80 tabular-nums whitespace-nowrap">
                ({row.activeCount})
              </span>
            </div>
            <span className="text-[10.5px] text-slate-500 tabular-nums leading-snug">
              {row.activeCount} active {row.activeCount === 1 ? 'package' : 'packages'}
            </span>
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-5 min-w-0 w-full">
      {/* Top Filter Bar: Date Picker + Month & Year Selector */}
      <div className="bg-white border border-slate-200 rounded-xl px-4 py-3 flex flex-col sm:flex-row sm:flex-wrap sm:items-center justify-between gap-3">
        <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-2 sm:gap-2.5 min-w-0">
          <span className="text-xs font-semibold uppercase tracking-wider text-slate-500 sm:mr-1">
            Filter
          </span>

          <div className="grid grid-cols-2 sm:flex sm:items-center gap-2 sm:gap-2.5">
            <DateFilterButton
              value={selectedDate}
              onChange={(nextYmd) => {
                onSelectedDateChange?.(nextYmd);
                if (nextYmd) {
                  onSelectedMonthChange?.('all');
                  onSelectedYearChange?.('all');
                }
              }}
              ariaLabel="Filter dashboard totals by date"
            />

            <select
              value={selectedMonth}
              onChange={(e) => {
                onSelectedMonthChange?.(e.target.value);
                if (selectedDate) onSelectedDateChange?.('');
              }}
              aria-label="Filter dashboard totals by month"
              className="w-full sm:w-auto max-w-full min-w-0 px-3 py-2 text-base sm:text-sm text-slate-800 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-naturals-700/20 focus:border-naturals-700 cursor-pointer"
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
                onSelectedYearChange?.(e.target.value);
                if (selectedDate) onSelectedDateChange?.('');
              }}
              aria-label="Filter dashboard totals by year"
              className="col-span-2 sm:col-span-1 w-full sm:w-auto max-w-full min-w-0 px-3 py-2 text-base sm:text-sm font-mono tabular-nums text-slate-800 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-naturals-700/20 focus:border-naturals-700 cursor-pointer"
            >
              <option value="all">All Years</option>
              {availableYears.map((yr) => (
                <option key={yr} value={String(yr)}>
                  {yr}
                </option>
              ))}
            </select>
          </div>

          {hasActiveFilters && (
            <button
              type="button"
              onClick={handleReset}
              className="self-start sm:self-auto px-3 py-2 text-xs font-medium text-naturals-700 hover:text-naturals-900 hover:bg-naturals-50 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Reset
            </button>
          )}
        </div>

        <span className="text-xs text-slate-500">
          {activePeriodLabel
            ? `Package & pending totals for ${activePeriodLabel}`
            : 'Package & pending totals till date'}
        </span>
      </div>

      {/* Per-Branch Totals Table */}
      <section
        aria-label="Branch-wise totals"
        className="bg-white border border-slate-200 rounded-xl overflow-hidden"
      >
        {/* Desktop Column Headers */}
        <div className="hidden lg:grid lg:grid-cols-[minmax(200px,260px)_repeat(4,minmax(0,1fr))] lg:divide-x divide-slate-200 bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
          <div className="px-5 py-3">Branch</div>
          <div className="px-3.5 py-3">{dailyColumnTitle}</div>
          <div className="px-3.5 py-3">Month Revenue · {monthColumnLabel}</div>
          <div className="px-3.5 py-3">
            Total Package Value
            {activePeriodLabel ? (
              <span className="block font-normal text-[11px] text-slate-400">
                {activePeriodLabel}
              </span>
            ) : (
              <span className="block font-normal text-[11px] text-slate-400">
                Till date
              </span>
            )}
          </div>
          <div className="px-3.5 py-3">
            Total Pending Service Value
            {activePeriodLabel ? (
              <span className="block font-normal text-[11px] text-slate-400">
                {activePeriodLabel}
              </span>
            ) : (
              <span className="block font-normal text-[11px] text-slate-400">
                Till date
              </span>
            )}
          </div>
        </div>

        {/* Rows */}
        {branchRows.length === 0 ? (
          <div className="py-12 px-6 text-center">
            <p className="text-sm font-medium text-slate-900">No branches configured yet</p>
            <p className="text-xs text-slate-500 mt-1">
              Add salon branches in the Branches tab to view branch-wise totals.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-200">
            {branchRows.map((row) => renderMetricRow(row, false))}
            {branchRows.length > 1 && renderMetricRow(combinedMetrics, true)}
          </div>
        )}
      </section>
    </div>
  );
};
