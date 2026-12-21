import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Download, Loader2, Search, X } from 'lucide-react';
import { fetchSoldPackageServices } from '../data/salonDataClient';
import {
  formatCurrency,
  formatDateShort,
  formatPackagePayGetLabel,
  getSoldPackageServicesUsed,
  parseDateToYmd,
  resolveStaffTag,
} from '../data/salonStore';
import {
  ManagerAccount,
  OwnerAccount,
  SalonBranch,
  SoldPackage,
  SoldServiceItem,
} from '../types/salon';

export interface CachedPackageServicesEntry {
  sig: string;
  services: SoldServiceItem[];
}

interface CustomerPerformanceViewProps {
  soldPackages: SoldPackage[];
  branches: SalonBranch[];
  managers: ManagerAccount[];
  owners?: OwnerAccount[];
  servicesCacheRef?: React.MutableRefObject<Map<string, CachedPackageServicesEntry>>;
}

interface MonthBucket {
  key: string; // YYYY-MM
  shortLabel: string; // Aug
  fullLabel: string; // August 2026
  year: number;
  monthIndex: number; // 0-based
}

interface CellDayEvent {
  id: string;
  dateYmd: string;
  type: 'assigned' | 'service';
  title: string;
  receiptNo: string;
  packageLabel: string;
  amount: number;
  initialServiceAmount?: number;
  branchName?: string;
  staffTag: string;
}

interface MonthCellSummary {
  monthKey: string;
  assignedDates: string[];
  serviceDates: string[];
  events: CellDayEvent[];
}

interface CustomerPerfRow {
  customerKey: string;
  customerName: string;
  customerMobileNo: string;
  branchNames: string[];
  activePackageCount: number;
  totalPendingBalance: number;
  latestAssignedAt: string;
  months: Record<string, MonthCellSummary>;
  totalAssignedDays6M: number;
  totalServiceVisitDays6M: number;
  currentMonthActivityCount: number;
}

type ActivityFilter = 'all' | 'has-visits' | 'no-visits' | 'no-visit-this-month';
type SortOption = 'most-visits' | 'least-visits' | 'name-asc' | 'newest-package';

function buildLastSixMonths(): MonthBucket[] {
  const now = new Date();
  const list: MonthBucket[] = [];
  for (let offset = 5; offset >= 0; offset -= 1) {
    const d = new Date(now.getFullYear(), now.getMonth() - offset, 1);
    const year = d.getFullYear();
    const monthIndex = d.getMonth();
    const key = `${year}-${String(monthIndex + 1).padStart(2, '0')}`;
    const shortLabel = d.toLocaleDateString('en-IN', { month: 'short' });
    const fullLabel = d.toLocaleDateString('en-IN', {
      month: 'long',
      year: 'numeric',
    });
    list.push({ key, shortLabel, fullLabel, year, monthIndex });
  }
  return list;
}

function getPackageServiceSignature(pkg: SoldPackage): string {
  return `${pkg.servicesCount}|${pkg.servicesUsedTotal}|${pkg.updatedAt || ''}|${pkg.services.length}`;
}

function escapeCsvCell(value: string | number): string {
  const str = String(value);
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export const CustomerPerformanceView: React.FC<CustomerPerformanceViewProps> = ({
  soldPackages,
  branches,
  managers,
  owners = [],
  servicesCacheRef,
}) => {
  const fallbackCacheRef = useRef<Map<string, CachedPackageServicesEntry>>(new Map());
  const cacheMapRef = servicesCacheRef ?? fallbackCacheRef;

  const [searchQuery, setSearchQuery] = useState('');
  const [branchFilter, setBranchFilter] = useState<string>('all');
  const [activityFilter, setActivityFilter] = useState<ActivityFilter>('all');
  const [sortOption, setSortOption] = useState<SortOption>('most-visits');
  const [servicesByPkgId, setServicesByPkgId] = useState<Record<string, SoldServiceItem[]>>({});
  const [isLoadingServices, setIsLoadingServices] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [selectedCell, setSelectedCell] = useState<{
    row: CustomerPerfRow;
    month: MonthBucket;
    summary: MonthCellSummary;
  } | null>(null);

  const months = useMemo(() => buildLastSixMonths(), []);
  const monthKeySet = useMemo(() => new Set(months.map((m) => m.key)), [months]);
  const currentMonthKey = months[months.length - 1]?.key || '';
  const hasMultipleYears = useMemo(
    () => new Set(months.map((m) => m.year)).size > 1,
    [months]
  );

  const hasUnassignedPackages = useMemo(
    () => soldPackages.some((item) => !item.branchId),
    [soldPackages]
  );

  // Only customers with active packages (remaining balance > 0)
  const activePackages = useMemo(() => {
    return soldPackages.filter((pkg) => {
      const used = getSoldPackageServicesUsed(pkg);
      const isActive = pkg.serviceValue > 0 && pkg.serviceValue - used > 0;
      if (!isActive) return false;
      if (branchFilter === 'all') return true;
      if (branchFilter === '__unassigned__') return !pkg.branchId;
      return pkg.branchId === branchFilter;
    });
  }, [soldPackages, branchFilter]);

  const activeBranchLabel = useMemo(() => {
    if (branchFilter === 'all') return 'All branches';
    if (branchFilter === '__unassigned__') return 'Unassigned records';
    return branches.find((b) => b.id === branchFilter)?.name || branchFilter;
  }, [branchFilter, branches]);

  // Fetch service subcollections for active packages with cache + bounded concurrency
  useEffect(() => {
    let cancelled = false;

    const hydrated: Record<string, SoldServiceItem[]> = {};
    const toFetch: { pkg: SoldPackage; sig: string }[] = [];

    for (const pkg of activePackages) {
      const sig = getPackageServiceSignature(pkg);
      const cached = cacheMapRef.current.get(pkg.id);
      if (cached && cached.sig === sig) {
        hydrated[pkg.id] = cached.services;
      } else if (pkg.services.length > 0 && pkg.services.length >= pkg.servicesCount) {
        cacheMapRef.current.set(pkg.id, { sig, services: pkg.services });
        hydrated[pkg.id] = pkg.services;
      } else {
        toFetch.push({ pkg, sig });
      }
    }

    setServicesByPkgId(hydrated);
    setLoadError('');

    if (toFetch.length === 0) {
      setIsLoadingServices(false);
      return () => {
        cancelled = true;
      };
    }

    setIsLoadingServices(true);

    const runFetch = async () => {
      const fetchedEntries: Record<string, SoldServiceItem[]> = {};
      const chunkSize = 8;
      let hadError = false;

      for (let i = 0; i < toFetch.length; i += chunkSize) {
        if (cancelled) return;
        const batch = toFetch.slice(i, i + chunkSize);
        await Promise.all(
          batch.map(async ({ pkg, sig }) => {
            try {
              const items = await fetchSoldPackageServices(pkg.id);
              cacheMapRef.current.set(pkg.id, { sig, services: items });
              fetchedEntries[pkg.id] = items;
            } catch {
              hadError = true;
              fetchedEntries[pkg.id] = pkg.services;
            }
          })
        );
      }

      if (cancelled) return;
      setServicesByPkgId((prev) => ({ ...prev, ...fetchedEntries }));
      if (hadError) {
        setLoadError('Some service visit details could not be loaded. Refresh to retry.');
      }
      setIsLoadingServices(false);
    };

    void runFetch();

    return () => {
      cancelled = true;
    };
  }, [activePackages, cacheMapRef]);

  // Build customer-level 6-month performance rows
  const allRows = useMemo<CustomerPerfRow[]>(() => {
    interface InternalBucket {
      customerKey: string;
      customerName: string;
      customerMobileNo: string;
      branchSet: Set<string>;
      activePackageCount: number;
      totalPendingBalance: number;
      latestAssignedAt: string;
      monthAssignedDates: Map<string, Set<string>>;
      monthServiceDates: Map<string, Set<string>>;
      monthEvents: Map<string, CellDayEvent[]>;
      allAssignedDates: Set<string>;
      allServiceDates: Set<string>;
    }

    const customerMap = new Map<string, InternalBucket>();

    const ensureBucket = (pkg: SoldPackage): InternalBucket => {
      const key = (pkg.customerMobileNo || pkg.customerId || pkg.id).trim();
      let bucket = customerMap.get(key);
      if (!bucket) {
        bucket = {
          customerKey: key,
          customerName: pkg.customerName,
          customerMobileNo: pkg.customerMobileNo,
          branchSet: new Set<string>(),
          activePackageCount: 0,
          totalPendingBalance: 0,
          latestAssignedAt: pkg.assignedAt,
          monthAssignedDates: new Map(),
          monthServiceDates: new Map(),
          monthEvents: new Map(),
          allAssignedDates: new Set(),
          allServiceDates: new Set(),
        };
        customerMap.set(key, bucket);
      }
      return bucket;
    };

    const pushDate = (
      map: Map<string, Set<string>>,
      monthKey: string,
      dateYmd: string
    ) => {
      let set = map.get(monthKey);
      if (!set) {
        set = new Set<string>();
        map.set(monthKey, set);
      }
      set.add(dateYmd);
    };

    const pushEvent = (
      map: Map<string, CellDayEvent[]>,
      monthKey: string,
      evt: CellDayEvent
    ) => {
      let list = map.get(monthKey);
      if (!list) {
        list = [];
        map.set(monthKey, list);
      }
      list.push(evt);
    };

    for (const pkg of activePackages) {
      const bucket = ensureBucket(pkg);
      const used = getSoldPackageServicesUsed(pkg);
      const balance = Math.max(0, pkg.serviceValue - used);

      bucket.activePackageCount += 1;
      bucket.totalPendingBalance += balance;
      if (pkg.branchName) {
        bucket.branchSet.add(pkg.branchName);
      } else if (pkg.branchId) {
        const matchedBranch = branches.find((b) => b.id === pkg.branchId);
        if (matchedBranch) bucket.branchSet.add(matchedBranch.name);
      }
      if (
        (new Date(pkg.assignedAt).getTime() || 0) >=
        (new Date(bucket.latestAssignedAt).getTime() || 0)
      ) {
        bucket.latestAssignedAt = pkg.assignedAt;
        bucket.customerName = pkg.customerName;
      }

      const pkgLabel = formatPackagePayGetLabel(pkg.packageValue, pkg.serviceValue);
      const assignedYmd = parseDateToYmd(pkg.assignedAt);
      const services = servicesByPkgId[pkg.id] ?? pkg.services ?? [];

      // Find any initial-service deduction on the same date as package assignment
      let initialSameDayAmount = 0;
      const followUpServices: { srv: SoldServiceItem; dateYmd: string; idx: number }[] = [];

      services.forEach((srv, idx) => {
        const srvYmd = (srv.date ? parseDateToYmd(srv.date) : null) || assignedYmd;
        if (!srvYmd) return;
        const isInitialOnAssignedDay = Boolean(
          assignedYmd &&
            srvYmd === assignedYmd &&
            /initial services/i.test(srv.serviceName || '')
        );
        if (isInitialOnAssignedDay) {
          initialSameDayAmount += Number.isFinite(srv.priceInclGst) ? srv.priceInclGst : 0;
        } else {
          followUpServices.push({ srv, dateYmd: srvYmd, idx });
        }
      });

      if (assignedYmd) {
        const monthKey = assignedYmd.slice(0, 7);
        if (monthKeySet.has(monthKey)) {
          pushDate(bucket.monthAssignedDates, monthKey, assignedYmd);
          bucket.allAssignedDates.add(assignedYmd);
          pushEvent(bucket.monthEvents, monthKey, {
            id: `assign_${pkg.id}`,
            dateYmd: assignedYmd,
            type: 'assigned',
            title: 'Package Assigned',
            receiptNo: pkg.receiptNo,
            packageLabel: pkgLabel,
            amount: pkg.packageValue,
            initialServiceAmount:
              initialSameDayAmount > 0 ? initialSameDayAmount : undefined,
            branchName: pkg.branchName,
            staffTag: resolveStaffTag(pkg.createdByName, pkg.createdBy, managers, owners),
          });
        }
      }

      for (const { srv, dateYmd, idx } of followUpServices) {
        const monthKey = dateYmd.slice(0, 7);
        if (!monthKeySet.has(monthKey)) continue;
        pushDate(bucket.monthServiceDates, monthKey, dateYmd);
        bucket.allServiceDates.add(dateYmd);
        pushEvent(bucket.monthEvents, monthKey, {
          id: srv.id || `srv_${pkg.id}_${idx}`,
          dateYmd,
          type: 'service',
          title: srv.serviceName || 'Service Visit',
          receiptNo: pkg.receiptNo,
          packageLabel: pkgLabel,
          amount: Number.isFinite(srv.priceInclGst) ? srv.priceInclGst : 0,
          branchName: pkg.branchName,
          staffTag: resolveStaffTag(srv.createdByName, srv.createdBy, managers, owners),
        });
      }
    }

    const rows: CustomerPerfRow[] = [];
    for (const bucket of customerMap.values()) {
      const monthSummaries: Record<string, MonthCellSummary> = {};
      for (const m of months) {
        const assignedDates = Array.from(
          bucket.monthAssignedDates.get(m.key) ?? []
        ).sort();
        const serviceDates = Array.from(
          bucket.monthServiceDates.get(m.key) ?? []
        ).sort();
        const events = [...(bucket.monthEvents.get(m.key) ?? [])].sort((a, b) => {
          const cmp = a.dateYmd.localeCompare(b.dateYmd);
          if (cmp !== 0) return cmp;
          return a.type === 'assigned' ? -1 : 1;
        });
        monthSummaries[m.key] = {
          monthKey: m.key,
          assignedDates,
          serviceDates,
          events,
        };
      }

      const currentSummary = monthSummaries[currentMonthKey];
      rows.push({
        customerKey: bucket.customerKey,
        customerName: bucket.customerName,
        customerMobileNo: bucket.customerMobileNo,
        branchNames: Array.from(bucket.branchSet),
        activePackageCount: bucket.activePackageCount,
        totalPendingBalance: bucket.totalPendingBalance,
        latestAssignedAt: bucket.latestAssignedAt,
        months: monthSummaries,
        totalAssignedDays6M: bucket.allAssignedDates.size,
        totalServiceVisitDays6M: bucket.allServiceDates.size,
        currentMonthActivityCount: currentSummary
          ? currentSummary.assignedDates.length + currentSummary.serviceDates.length
          : 0,
      });
    }

    return rows;
  }, [
    activePackages,
    servicesByPkgId,
    months,
    monthKeySet,
    currentMonthKey,
    branches,
    managers,
    owners,
  ]);

  const filteredAndSortedRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const filtered = allRows.filter((row) => {
      if (activityFilter === 'has-visits' && row.totalServiceVisitDays6M === 0) {
        return false;
      }
      if (activityFilter === 'no-visits' && row.totalServiceVisitDays6M > 0) {
        return false;
      }
      if (
        activityFilter === 'no-visit-this-month' &&
        row.currentMonthActivityCount > 0
      ) {
        return false;
      }
      if (!q) return true;
      return (
        row.customerName.toLowerCase().includes(q) ||
        row.customerMobileNo.includes(q) ||
        row.branchNames.some((b) => b.toLowerCase().includes(q))
      );
    });

    return [...filtered].sort((a, b) => {
      if (sortOption === 'most-visits') {
        const diff = b.totalServiceVisitDays6M - a.totalServiceVisitDays6M;
        if (diff !== 0) return diff;
        return a.customerName.localeCompare(b.customerName);
      }
      if (sortOption === 'least-visits') {
        const diff = a.totalServiceVisitDays6M - b.totalServiceVisitDays6M;
        if (diff !== 0) return diff;
        return a.customerName.localeCompare(b.customerName);
      }
      if (sortOption === 'newest-package') {
        return (
          (new Date(b.latestAssignedAt).getTime() || 0) -
          (new Date(a.latestAssignedAt).getTime() || 0)
        );
      }
      return a.customerName.localeCompare(b.customerName);
    });
  }, [allRows, searchQuery, activityFilter, sortOption]);

  const summaryStats = useMemo(() => {
    let totalServiceVisits = 0;
    let totalPackagesAssigned = 0;
    for (const row of filteredAndSortedRows) {
      totalServiceVisits += row.totalServiceVisitDays6M;
      totalPackagesAssigned += row.totalAssignedDays6M;
    }
    return {
      activeCustomers: filteredAndSortedRows.length,
      totalServiceVisits,
      totalPackagesAssigned,
    };
  }, [filteredAndSortedRows]);

  const handleExportCsv = () => {
    if (filteredAndSortedRows.length === 0) return;
    const headers = [
      'S.No',
      'Customer Name',
      'Mobile No',
      'Branch',
      'Active Packages',
      'Balance Service Value',
      ...months.map((m) => m.fullLabel),
      'Service Visit Days (6M)',
      'Package Assigned Days (6M)',
    ];

    const lines = [headers.map(escapeCsvCell).join(',')];

    filteredAndSortedRows.forEach((row, idx) => {
      const monthCells = months.map((m) => {
        const cell = row.months[m.key];
        const parts: string[] = [];
        if (cell.assignedDates.length > 0) {
          parts.push(`Assigned: ${cell.assignedDates.length}`);
        }
        if (cell.serviceDates.length > 0) {
          parts.push(`Visits: ${cell.serviceDates.length}`);
        }
        return parts.length > 0 ? parts.join(' | ') : '0';
      });
      lines.push(
        [
          idx + 1,
          row.customerName,
          row.customerMobileNo,
          row.branchNames.join(' / ') || 'Unassigned',
          row.activePackageCount,
          row.totalPendingBalance,
          ...monthCells,
          row.totalServiceVisitDays6M,
          row.totalAssignedDays6M,
        ]
          .map(escapeCsvCell)
          .join(',')
      );
    });

    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    const suffix = activeBranchLabel.toLowerCase().replace(/[^a-z0-9]+/g, '_');
    link.download = `customer_performance_6m_${suffix}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const hasActiveFilters =
    searchQuery.trim() !== '' ||
    branchFilter !== 'all' ||
    activityFilter !== 'all';

  return (
    <div className="space-y-6">
      {/* 6-Month Performance Summary Strip */}
      <section aria-label="Customer performance summary">
        <div className="grid grid-cols-1 sm:grid-cols-3 bg-white border border-slate-200 rounded-xl divide-y sm:divide-y-0 sm:divide-x divide-slate-200">
          <div className="p-5 flex flex-col justify-between gap-1.5">
            <span className="text-xs font-medium text-slate-500">
              Active Package Customers · {activeBranchLabel}
            </span>
            <span className="font-display text-3xl font-semibold text-slate-900 tabular-nums tracking-tight">
              {summaryStats.activeCustomers}
            </span>
            <span className="text-xs text-slate-500 tabular-nums">
              {months[0]?.shortLabel} {months[0]?.year} – {months[5]?.shortLabel}{' '}
              {months[5]?.year}
            </span>
          </div>

          <div className="p-5 flex flex-col justify-between gap-1.5">
            <span className="text-xs font-medium text-slate-500 flex items-center gap-1.5">
              <span
                className="w-2.5 h-2.5 rounded-xs bg-emerald-600 inline-block"
                aria-hidden="true"
              />
              Service Visit Days (Last 6 Months)
            </span>
            <span className="font-display text-3xl font-semibold text-emerald-700 tabular-nums tracking-tight">
              {summaryStats.totalServiceVisits}
            </span>
            <span className="text-xs text-slate-500">
              Unique follow-up service days across active customers
            </span>
          </div>

          <div className="p-5 flex flex-col justify-between gap-1.5">
            <span className="text-xs font-medium text-slate-500 flex items-center gap-1.5">
              <span
                className="w-2.5 h-2.5 rounded-xs bg-red-600 inline-block"
                aria-hidden="true"
              />
              Package Assigned Days (Last 6 Months)
            </span>
            <span className="font-display text-3xl font-semibold text-red-700 tabular-nums tracking-tight">
              {summaryStats.totalPackagesAssigned}
            </span>
            <span className="text-xs text-slate-500">
              Days a new package was purchased / assigned
            </span>
          </div>
        </div>
      </section>

      {/* Search & Filters */}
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
            placeholder="Search by customer name or mobile"
            aria-label="Search active customers"
            className="w-full pl-10 pr-3.5 py-2 text-sm text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-naturals-700/20 focus:border-naturals-700"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {(branches.length > 0 || hasUnassignedPackages) && (
            <select
              value={branchFilter}
              onChange={(e) => setBranchFilter(e.target.value)}
              aria-label="Filter by branch"
              className="px-3 py-2 text-sm text-slate-800 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-naturals-700/20 focus:border-naturals-700 cursor-pointer"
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

          <select
            value={activityFilter}
            onChange={(e) => setActivityFilter(e.target.value as ActivityFilter)}
            aria-label="Filter by visit activity"
            className="px-3 py-2 text-sm text-slate-800 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-naturals-700/20 focus:border-naturals-700 cursor-pointer"
          >
            <option value="all">All Active Customers</option>
            <option value="has-visits">With Service Visits (6M)</option>
            <option value="no-visits">No Service Visit Yet (6M)</option>
            <option value="no-visit-this-month">No Visit This Month</option>
          </select>

          <select
            value={sortOption}
            onChange={(e) => setSortOption(e.target.value as SortOption)}
            aria-label="Sort customers"
            className="px-3 py-2 text-sm text-slate-800 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-naturals-700/20 focus:border-naturals-700 cursor-pointer"
          >
            <option value="most-visits">Most Visits (6M)</option>
            <option value="least-visits">Least Visits (6M)</option>
            <option value="name-asc">Name (A–Z)</option>
            <option value="newest-package">Newest Package</option>
          </select>

          {hasActiveFilters && (
            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                setBranchFilter('all');
                setActivityFilter('all');
              }}
              className="px-3 py-2 text-xs font-medium text-naturals-700 hover:text-naturals-800 hover:bg-naturals-50 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Reset
            </button>
          )}
        </div>
      </div>

      {/* 6-Month Customer Performance Matrix */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-4">
            <div className="flex items-center gap-2 text-sm">
              <h2 className="font-display font-semibold text-slate-900">
                Customer Performance
              </h2>
              <span className="text-slate-300" aria-hidden="true">
                ·
              </span>
              <span className="text-xs font-mono tabular-nums text-slate-500">
                {filteredAndSortedRows.length} active{' '}
                {filteredAndSortedRows.length === 1 ? 'customer' : 'customers'}
              </span>
              {isLoadingServices && (
                <span className="inline-flex items-center gap-1 text-xs text-slate-500 ml-1">
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-naturals-700" aria-hidden="true" />
                  Loading visits…
                </span>
              )}
            </div>

            {/* Color Legend */}
            <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600">
              <span className="inline-flex items-center gap-1.5">
                <span
                  className="w-3.5 h-3.5 rounded-xs bg-red-600 inline-block shrink-0"
                  aria-hidden="true"
                />
                Package Assigned Day
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span
                  className="w-3.5 h-3.5 rounded-xs bg-emerald-600 inline-block shrink-0"
                  aria-hidden="true"
                />
                Service Visit Day
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span
                  className="w-3.5 h-3.5 rounded-xs bg-white border border-slate-300 inline-block shrink-0"
                  aria-hidden="true"
                />
                No Visit
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={handleExportCsv}
            disabled={filteredAndSortedRows.length === 0}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white hover:bg-slate-50 border border-slate-300 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
            Export CSV
          </button>
        </div>

        {loadError && (
          <div className="px-5 py-2.5 bg-amber-50 border-b border-amber-200 text-xs text-amber-800">
            {loadError}
          </div>
        )}

        {filteredAndSortedRows.length === 0 ? (
          <div className="py-16 px-6 text-center">
            <p className="text-sm font-medium text-slate-900">
              No active customers found
            </p>
            <p className="text-xs text-slate-500 mt-1">
              {activePackages.length === 0
                ? 'Customers with active packages (remaining balance > ₹0) will appear here.'
                : 'No customers match the current search or activity filter.'}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-medium text-slate-600">
                  <th className="py-3 px-3 text-center border-r border-slate-200 w-12 whitespace-nowrap sticky left-0 z-10 bg-slate-50">
                    S.No
                  </th>
                  <th className="py-3 px-4 border-r border-slate-200 min-w-[200px] whitespace-nowrap sticky left-12 z-10 bg-slate-50">
                    Customer
                  </th>
                  {months.map((m) => (
                    <th
                      key={m.key}
                      className="py-3 px-2.5 text-center border-r border-slate-200 min-w-[96px] whitespace-nowrap"
                    >
                      <span className="block font-semibold text-slate-800">
                        {m.fullLabel.split(' ')[0]}
                      </span>
                      {hasMultipleYears && (
                        <span className="block text-[10px] font-mono text-slate-400 font-normal">
                          {m.year}
                        </span>
                      )}
                    </th>
                  ))}
                  <th className="py-3 px-4 text-right whitespace-nowrap">
                    Total Visits (6M)
                  </th>
                </tr>
              </thead>

              <tbody className="divide-y divide-slate-200 text-sm">
                {filteredAndSortedRows.map((row, idx) => (
                  <tr
                    key={row.customerKey}
                    className="group hover:bg-slate-50/70 transition-colors"
                  >
                    <td className="py-2.5 px-3 text-center font-mono text-xs tabular-nums text-slate-500 border-r border-slate-200 sticky left-0 z-10 bg-white group-hover:bg-slate-50">
                      {idx + 1}
                    </td>

                    <td className="py-2.5 px-4 border-r border-slate-200 sticky left-12 z-10 bg-white group-hover:bg-slate-50">
                      <span className="font-medium text-slate-900 block leading-tight">
                        {row.customerName}
                      </span>
                      <span className="text-xs font-mono tabular-nums text-slate-500 block mt-0.5">
                        {row.customerMobileNo}
                      </span>
                      <span className="text-[11px] text-slate-500 tabular-nums block mt-0.5">
                        Bal: {formatCurrency(row.totalPendingBalance)}
                        {row.activePackageCount > 1
                          ? ` · ${row.activePackageCount} pkgs`
                          : ''}
                        {branchFilter === 'all' && row.branchNames.length > 0
                          ? ` · ${row.branchNames[0]}`
                          : ''}
                      </span>
                    </td>

                    {months.map((m) => {
                      const cell = row.months[m.key];
                      const assignedCount = cell.assignedDates.length;
                      const serviceCount = cell.serviceDates.length;
                      const hasAssigned = assignedCount > 0;
                      const hasService = serviceCount > 0;

                      if (!hasAssigned && !hasService) {
                        return (
                          <td
                            key={m.key}
                            className="p-0 border-r border-slate-200 bg-white"
                            aria-label={`${row.customerName}, ${m.fullLabel}: no visits`}
                          />
                        );
                      }

                      const titleParts: string[] = [];
                      if (hasAssigned) {
                        titleParts.push(
                          `Package Assigned (${assignedCount}): ${cell.assignedDates
                            .map((d) => formatDateShort(`${d}T12:00:00`))
                            .join(', ')}`
                        );
                      }
                      if (hasService) {
                        titleParts.push(
                          `Service Visits (${serviceCount}): ${cell.serviceDates
                            .map((d) => formatDateShort(`${d}T12:00:00`))
                            .join(', ')}`
                        );
                      }
                      const tooltip = `${titleParts.join(' • ')} — Click for details`;

                      if (hasAssigned && hasService) {
                        return (
                          <td
                            key={m.key}
                            className="p-1 border-r border-slate-200 align-middle"
                          >
                            <button
                              type="button"
                              onClick={() =>
                                setSelectedCell({ row, month: m, summary: cell })
                              }
                              title={tooltip}
                              aria-label={`${row.customerName}, ${m.fullLabel}: ${assignedCount} package assigned and ${serviceCount} service visits`}
                              className="w-full h-12 rounded-sm overflow-hidden flex cursor-pointer hover:opacity-90 transition-opacity focus:outline-none focus:ring-2 focus:ring-naturals-700/40"
                            >
                              <span className="flex-1 bg-red-600 text-white flex flex-col items-center justify-center leading-none">
                                <span className="font-mono text-xs font-bold tabular-nums">
                                  {assignedCount}
                                </span>
                                <span className="text-[9px] font-medium opacity-95 mt-0.5">
                                  Pkg
                                </span>
                              </span>
                              <span className="flex-1 bg-emerald-600 text-white flex flex-col items-center justify-center leading-none border-l border-white/40">
                                <span className="font-mono text-xs font-bold tabular-nums">
                                  {serviceCount}
                                </span>
                                <span className="text-[9px] font-medium opacity-95 mt-0.5">
                                  {serviceCount === 1 ? 'Visit' : 'Visits'}
                                </span>
                              </span>
                            </button>
                          </td>
                        );
                      }

                      if (hasAssigned) {
                        return (
                          <td
                            key={m.key}
                            className="p-1 border-r border-slate-200 align-middle"
                          >
                            <button
                              type="button"
                              onClick={() =>
                                setSelectedCell({ row, month: m, summary: cell })
                              }
                              title={tooltip}
                              aria-label={`${row.customerName}, ${m.fullLabel}: ${assignedCount} package assigned`}
                              className="w-full h-12 rounded-sm bg-red-600 hover:bg-red-700 text-white flex flex-col items-center justify-center leading-none transition-colors cursor-pointer focus:outline-none focus:ring-2 focus:ring-red-700/40"
                            >
                              <span className="font-mono text-sm font-bold tabular-nums">
                                {assignedCount}
                              </span>
                              <span className="text-[10px] font-medium opacity-95 mt-0.5">
                                {assignedCount === 1 ? 'Assigned' : 'Assigned'}
                              </span>
                            </button>
                          </td>
                        );
                      }

                      return (
                        <td
                          key={m.key}
                          className="p-1 border-r border-slate-200 align-middle"
                        >
                          <button
                            type="button"
                            onClick={() =>
                              setSelectedCell({ row, month: m, summary: cell })
                            }
                            title={tooltip}
                            aria-label={`${row.customerName}, ${m.fullLabel}: ${serviceCount} service ${serviceCount === 1 ? 'visit' : 'visits'}`}
                            className="w-full h-12 rounded-sm bg-emerald-600 hover:bg-emerald-700 text-white flex flex-col items-center justify-center leading-none transition-colors cursor-pointer focus:outline-none focus:ring-2 focus:ring-emerald-700/40"
                          >
                            <span className="font-mono text-sm font-bold tabular-nums">
                              {serviceCount}
                            </span>
                            <span className="text-[10px] font-medium opacity-95 mt-0.5">
                              {serviceCount === 1 ? 'Visit' : 'Visits'}
                            </span>
                          </button>
                        </td>
                      );
                    })}

                    <td className="py-2.5 px-4 text-right whitespace-nowrap">
                      <span
                        className={`font-mono text-sm font-semibold tabular-nums block ${
                          row.totalServiceVisitDays6M > 0
                            ? 'text-emerald-700'
                            : 'text-slate-400'
                        }`}
                      >
                        {row.totalServiceVisitDays6M}
                      </span>
                      {row.totalAssignedDays6M > 0 && (
                        <span className="text-[11px] font-mono tabular-nums text-red-600 block mt-0.5">
                          +{row.totalAssignedDays6M} pkg
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Month Cell Visit Details Modal */}
      {selectedCell && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="perf-detail-title"
          onClick={() => setSelectedCell(null)}
        >
          <div
            className="w-full max-w-md bg-white border border-slate-200 rounded-xl shadow-xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200">
              <div>
                <p className="text-xs font-mono text-slate-500">
                  {selectedCell.row.customerMobileNo} · {selectedCell.month.fullLabel}
                </p>
                <h3
                  id="perf-detail-title"
                  className="font-display text-base font-semibold text-slate-900 mt-0.5"
                >
                  {selectedCell.row.customerName}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setSelectedCell(null)}
                aria-label="Close visit details"
                className="p-2 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-3 max-h-[65vh] overflow-y-auto">
              <div className="flex items-center gap-3 text-xs pb-2 border-b border-slate-100">
                <span className="font-mono tabular-nums text-red-700 font-semibold">
                  {selectedCell.summary.assignedDates.length} Package Assigned{' '}
                  {selectedCell.summary.assignedDates.length === 1 ? 'Day' : 'Days'}
                </span>
                <span className="text-slate-300" aria-hidden="true">
                  ·
                </span>
                <span className="font-mono tabular-nums text-emerald-700 font-semibold">
                  {selectedCell.summary.serviceDates.length} Service Visit{' '}
                  {selectedCell.summary.serviceDates.length === 1 ? 'Day' : 'Days'}
                </span>
              </div>

              {selectedCell.summary.events.map((evt) => {
                const isAssigned = evt.type === 'assigned';
                return (
                  <div
                    key={evt.id}
                    className={`p-3 rounded-lg border ${
                      isAssigned
                        ? 'bg-red-50/70 border-red-200'
                        : 'bg-emerald-50/70 border-emerald-200'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span
                            className={`w-2 h-2 rounded-full shrink-0 ${
                              isAssigned ? 'bg-red-600' : 'bg-emerald-600'
                            }`}
                            aria-hidden="true"
                          />
                          <span
                            className={`text-xs font-semibold ${
                              isAssigned ? 'text-red-800' : 'text-emerald-800'
                            }`}
                          >
                            {evt.title}
                          </span>
                        </div>
                        <p className="text-xs font-mono text-slate-600 mt-1">
                          {formatDateShort(`${evt.dateYmd}T12:00:00`)} · {evt.receiptNo}
                        </p>
                        <p className="text-[11px] text-slate-500 mt-0.5">
                          {evt.packageLabel}
                          {evt.branchName ? ` · ${evt.branchName}` : ''}
                          {evt.staffTag && evt.staffTag !== '—'
                            ? ` · ${evt.staffTag}`
                            : ''}
                        </p>
                        {isAssigned && evt.initialServiceAmount ? (
                          <p className="text-[11px] text-red-700 mt-1">
                            Initial service same day:{' '}
                            <span className="font-mono font-semibold">
                              {formatCurrency(evt.initialServiceAmount)}
                            </span>
                          </p>
                        ) : null}
                      </div>
                      <span className="font-mono text-xs font-semibold tabular-nums text-slate-900 shrink-0">
                        {formatCurrency(evt.amount)}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
