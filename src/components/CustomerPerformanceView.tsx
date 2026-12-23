import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Download, Loader2, Search, X } from 'lucide-react';
import { fetchSoldPackageServices } from '../data/salonDataClient';
import {
  formatCurrency,
  formatDateShort,
  formatPackagePayGetLabel,
  getSoldPackageServicesUsed,
  getSoldPackageSortTimestampMs,
  parseDateToYmd,
  resolveStaffTag,
} from '../data/salonStore';
import {
  ManagerAccount,
  OwnerAccount,
  RegularInvoice,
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
  regularInvoices?: RegularInvoice[];
  branches: SalonBranch[];
  managers: ManagerAccount[];
  owners?: OwnerAccount[];
  branchFilter?: string;
  onBranchFilterChange?: (branchId: string) => void;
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
  type: 'assigned' | 'service' | 'regular';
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
  regularDates: string[];
  events: CellDayEvent[];
}

export type CustomerSegment = 'package' | 'regular' | 'both';

interface CustomerPerfRow {
  customerKey: string;
  customerName: string;
  customerMobileNo: string;
  customerType: CustomerSegment;
  branchNames: string[];
  activePackageCount: number;
  totalPendingBalance: number;
  regularSpend6M: number;
  regularBillsCount6M: number;
  latestActivityAt: string;
  months: Record<string, MonthCellSummary>;
  totalAssignedDays6M: number;
  totalPackageVisitDays6M: number;
  totalRegularVisitDays6M: number;
  totalServiceVisitDays6M: number;
  currentMonthActivityCount: number;
}

type SegmentFilter = 'all' | 'package-any' | 'regular-only' | 'both';
type ActivityFilter = 'all' | 'has-visits' | 'no-visits' | 'no-visit-this-month';
type SortOption =
  | 'most-visits'
  | 'least-visits'
  | 'highest-regular-spend'
  | 'name-asc'
  | 'newest-activity';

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

export function getPackageServiceSignature(pkg: SoldPackage): string {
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
  regularInvoices = [],
  branches,
  managers,
  owners = [],
  branchFilter: controlledBranchFilter,
  onBranchFilterChange,
  servicesCacheRef,
}) => {
  const fallbackCacheRef = useRef<Map<string, CachedPackageServicesEntry>>(new Map());
  const cacheMapRef = servicesCacheRef ?? fallbackCacheRef;

  const [searchQuery, setSearchQuery] = useState('');
  const [localBranchFilter, setLocalBranchFilter] = useState<string>('all');
  const branchFilter = controlledBranchFilter ?? localBranchFilter;
  const setBranchFilter = onBranchFilterChange ?? setLocalBranchFilter;
  const [segmentFilter, setSegmentFilter] = useState<SegmentFilter>('all');
  const [activityFilter, setActivityFilter] = useState<ActivityFilter>('all');
  const [sortOption, setSortOption] = useState<SortOption>('newest-activity');
  const [servicesByPkgId, setServicesByPkgId] = useState<Record<string, SoldServiceItem[]>>({});
  const [isLoadingServices, setIsLoadingServices] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [selectedCell, setSelectedCell] = useState<{
    row: CustomerPerfRow;
    month: MonthBucket;
    summary: MonthCellSummary;
  } | null>(null);
  const [mobileDetailRow, setMobileDetailRow] = useState<CustomerPerfRow | null>(null);

  const months = useMemo(() => buildLastSixMonths(), []);
  const monthKeySet = useMemo(() => new Set(months.map((m) => m.key)), [months]);
  const currentMonthKey = months[months.length - 1]?.key || '';
  const hasMultipleYears = useMemo(
    () => new Set(months.map((m) => m.year)).size > 1,
    [months]
  );

  const hasUnassignedPackages = useMemo(
    () =>
      soldPackages.some((item) => !item.branchId) ||
      regularInvoices.some((item) => !item.branchId),
    [soldPackages, regularInvoices]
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
      regularSpend6M: number;
      regularBillsCount6M: number;
      latestActivityAt: string;
      monthAssignedDates: Map<string, Set<string>>;
      monthServiceDates: Map<string, Set<string>>;
      monthRegularDates: Map<string, Set<string>>;
      monthEvents: Map<string, CellDayEvent[]>;
      allAssignedDates: Set<string>;
      allPackageVisitDates: Set<string>;
      allRegularVisitDates: Set<string>;
      allVisitDates: Set<string>;
    }

    const customerMap = new Map<string, InternalBucket>();

    const ensureBucket = (
      mobileNo: string,
      fallbackId: string,
      customerName: string,
      activityIso: string
    ): InternalBucket => {
      const key = (mobileNo || fallbackId).trim();
      let bucket = customerMap.get(key);
      if (!bucket) {
        bucket = {
          customerKey: key,
          customerName,
          customerMobileNo: mobileNo,
          branchSet: new Set<string>(),
          activePackageCount: 0,
          totalPendingBalance: 0,
          regularSpend6M: 0,
          regularBillsCount6M: 0,
          latestActivityAt: activityIso,
          monthAssignedDates: new Map(),
          monthServiceDates: new Map(),
          monthRegularDates: new Map(),
          monthEvents: new Map(),
          allAssignedDates: new Set(),
          allPackageVisitDates: new Set(),
          allRegularVisitDates: new Set(),
          allVisitDates: new Set(),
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
      const pkgActivityIso = new Date(getSoldPackageSortTimestampMs(pkg)).toISOString();
      const bucket = ensureBucket(
        pkg.customerMobileNo,
        pkg.customerId || pkg.id,
        pkg.customerName,
        pkgActivityIso
      );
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
        (new Date(pkgActivityIso).getTime() || 0) >=
        (new Date(bucket.latestActivityAt).getTime() || 0)
      ) {
        bucket.latestActivityAt = pkgActivityIso;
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
          bucket.allVisitDates.add(assignedYmd);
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
        bucket.allPackageVisitDates.add(dateYmd);
        bucket.allVisitDates.add(dateYmd);
        const srvIso = srv.createdAt || `${dateYmd}T12:00:00`;
        if (
          (new Date(srvIso).getTime() || 0) >=
          (new Date(bucket.latestActivityAt).getTime() || 0)
        ) {
          bucket.latestActivityAt = srvIso;
        }
        pushEvent(bucket.monthEvents, monthKey, {
          id: srv.id || `srv_${pkg.id}_${idx}`,
          dateYmd,
          type: 'service',
          title: srv.serviceName || 'Package Service Visit',
          receiptNo: pkg.receiptNo,
          packageLabel: pkgLabel,
          amount: Number.isFinite(srv.priceInclGst) ? srv.priceInclGst : 0,
          branchName: pkg.branchName,
          staffTag: resolveStaffTag(srv.createdByName, srv.createdBy, managers, owners),
        });
      }
    }

    // Include ALL regular service bills in the last 6 months (both active-package & regular-only customers)
    for (const inv of regularInvoices) {
      if (branchFilter !== 'all') {
        if (branchFilter === '__unassigned__') {
          if (inv.branchId) continue;
        } else if (inv.branchId !== branchFilter) {
          continue;
        }
      }
      const invYmd = parseDateToYmd(inv.date || inv.createdAt);
      if (!invYmd) continue;
      const monthKey = invYmd.slice(0, 7);
      if (!monthKeySet.has(monthKey)) continue;

      const invIso = inv.createdAt || `${invYmd}T12:00:00`;
      const bucket = ensureBucket(
        inv.customerMobileNo,
        inv.customerId || inv.id,
        inv.customerName,
        invIso
      );
      if (inv.branchName) {
        bucket.branchSet.add(inv.branchName);
      } else if (inv.branchId) {
        const matchedBranch = branches.find((b) => b.id === inv.branchId);
        if (matchedBranch) bucket.branchSet.add(matchedBranch.name);
      }
      if (
        (new Date(invIso).getTime() || 0) >=
        (new Date(bucket.latestActivityAt).getTime() || 0)
      ) {
        bucket.latestActivityAt = invIso;
        if (inv.customerName) bucket.customerName = inv.customerName;
      }

      const amount = Number.isFinite(inv.serviceValue) ? inv.serviceValue : 0;
      bucket.regularSpend6M += amount;
      bucket.regularBillsCount6M += 1;

      pushDate(bucket.monthRegularDates, monthKey, invYmd);
      bucket.allRegularVisitDates.add(invYmd);
      bucket.allVisitDates.add(invYmd);
      pushEvent(bucket.monthEvents, monthKey, {
        id: `reg_${inv.id}`,
        dateYmd: invYmd,
        type: 'regular',
        title: 'Regular Service Bill',
        receiptNo: inv.receiptNo,
        packageLabel: 'Regular Service',
        amount,
        branchName: inv.branchName,
        staffTag: resolveStaffTag(inv.createdByName, inv.createdBy, managers, owners),
      });
    }

    const typeOrder: Record<CellDayEvent['type'], number> = {
      assigned: 0,
      service: 1,
      regular: 2,
    };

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
        const regularDates = Array.from(
          bucket.monthRegularDates.get(m.key) ?? []
        ).sort();
        const events = [...(bucket.monthEvents.get(m.key) ?? [])].sort((a, b) => {
          const cmp = a.dateYmd.localeCompare(b.dateYmd);
          if (cmp !== 0) return cmp;
          return typeOrder[a.type] - typeOrder[b.type];
        });
        monthSummaries[m.key] = {
          monthKey: m.key,
          assignedDates,
          serviceDates,
          regularDates,
          events,
        };
      }

      const customerType: CustomerSegment =
        bucket.activePackageCount > 0 && bucket.regularBillsCount6M > 0
          ? 'both'
          : bucket.activePackageCount > 0
          ? 'package'
          : 'regular';

      const currentSummary = monthSummaries[currentMonthKey];
      rows.push({
        customerKey: bucket.customerKey,
        customerName: bucket.customerName,
        customerMobileNo: bucket.customerMobileNo,
        customerType,
        branchNames: Array.from(bucket.branchSet),
        activePackageCount: bucket.activePackageCount,
        totalPendingBalance: bucket.totalPendingBalance,
        regularSpend6M: bucket.regularSpend6M,
        regularBillsCount6M: bucket.regularBillsCount6M,
        latestActivityAt: bucket.latestActivityAt,
        months: monthSummaries,
        totalAssignedDays6M: bucket.allAssignedDates.size,
        totalPackageVisitDays6M: bucket.allPackageVisitDates.size,
        totalRegularVisitDays6M: bucket.allRegularVisitDates.size,
        totalServiceVisitDays6M: bucket.allVisitDates.size,
        currentMonthActivityCount: currentSummary
          ? currentSummary.assignedDates.length +
            currentSummary.serviceDates.length +
            currentSummary.regularDates.length
          : 0,
      });
    }

    return rows;
  }, [
    activePackages,
    regularInvoices,
    branchFilter,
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
      if (segmentFilter === 'package-any' && row.customerType === 'regular') {
        return false;
      }
      if (segmentFilter === 'regular-only' && row.customerType !== 'regular') {
        return false;
      }
      if (segmentFilter === 'both' && row.customerType !== 'both') {
        return false;
      }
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
      if (sortOption === 'highest-regular-spend') {
        const diff = b.regularSpend6M - a.regularSpend6M;
        if (diff !== 0) return diff;
        return a.customerName.localeCompare(b.customerName);
      }
      if (sortOption === 'newest-activity') {
        const diff =
          (new Date(b.latestActivityAt).getTime() || 0) -
          (new Date(a.latestActivityAt).getTime() || 0);
        if (diff !== 0) return diff;
        return a.customerName.localeCompare(b.customerName);
      }
      return a.customerName.localeCompare(b.customerName);
    });
  }, [allRows, searchQuery, segmentFilter, activityFilter, sortOption]);

  const summaryStats = useMemo(() => {
    let packageOnlyCount = 0;
    let regularOnlyCount = 0;
    let bothCount = 0;
    let totalPackageVisits = 0;
    let totalRegularVisitDays = 0;
    let totalRegularSpend = 0;
    let totalPackagesAssigned = 0;

    for (const row of filteredAndSortedRows) {
      if (row.customerType === 'package') packageOnlyCount += 1;
      else if (row.customerType === 'regular') regularOnlyCount += 1;
      else bothCount += 1;

      totalPackageVisits += row.totalPackageVisitDays6M;
      totalRegularVisitDays += row.totalRegularVisitDays6M;
      totalRegularSpend += row.regularSpend6M;
      totalPackagesAssigned += row.totalAssignedDays6M;
    }

    return {
      totalCustomers: filteredAndSortedRows.length,
      packageCustomers: packageOnlyCount + bothCount,
      regularOnlyCount,
      bothCount,
      totalPackageVisits,
      totalRegularVisitDays,
      totalRegularSpend,
      totalPackagesAssigned,
    };
  }, [filteredAndSortedRows]);

  const getSegmentLabel = (seg: CustomerSegment): string => {
    if (seg === 'both') return 'Package + Regular';
    if (seg === 'package') return 'Package';
    return 'Regular';
  };

  const handleExportCsv = () => {
    if (filteredAndSortedRows.length === 0) return;
    const headers = [
      'S.No',
      'Customer Name',
      'Mobile No',
      'Customer Type',
      'Branch',
      'Active Packages',
      'Balance Service Value',
      'Regular Spend (6M)',
      ...months.map((m) => m.fullLabel),
      'Total Visits (6M)',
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
          parts.push(`Pkg Visits: ${cell.serviceDates.length}`);
        }
        if (cell.regularDates.length > 0) {
          parts.push(`Regular: ${cell.regularDates.length}`);
        }
        return parts.length > 0 ? parts.join(' | ') : '0';
      });
      lines.push(
        [
          idx + 1,
          row.customerName,
          row.customerMobileNo,
          getSegmentLabel(row.customerType),
          row.branchNames.join(' / ') || 'Unassigned',
          row.activePackageCount,
          row.totalPendingBalance,
          row.regularSpend6M,
          ...monthCells,
          row.totalServiceVisitDays6M,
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
    const segSuffix = segmentFilter === 'all' ? 'all' : segmentFilter;
    link.download = `customer_performance_6m_${segSuffix}_${suffix}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const hasActiveFilters =
    searchQuery.trim() !== '' ||
    branchFilter !== 'all' ||
    segmentFilter !== 'all' ||
    activityFilter !== 'all';

  return (
    <div className="space-y-6">
      {/* 6-Month Performance Summary Strip */}
      <section aria-label="Customer performance summary">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 bg-white border border-slate-200 rounded-xl divide-y sm:divide-y-0 sm:divide-x divide-slate-200">
          <div className="p-5 flex flex-col justify-between gap-1.5">
            <span className="text-xs font-medium text-slate-500">
              Customers · {activeBranchLabel}
            </span>
            <span className="font-display text-3xl font-semibold text-slate-900 tabular-nums tracking-tight">
              {summaryStats.totalCustomers}
            </span>
            <span className="text-xs text-slate-500 tabular-nums">
              {summaryStats.packageCustomers} Package · {summaryStats.regularOnlyCount}{' '}
              Regular only
            </span>
          </div>

          <div className="p-5 flex flex-col justify-between gap-1.5">
            <span className="text-xs font-medium text-slate-500 flex items-center gap-1.5">
              <span
                className="w-2.5 h-2.5 rounded-xs bg-emerald-600 inline-block"
                aria-hidden="true"
              />
              Package Visit Days (6M)
            </span>
            <span className="font-display text-3xl font-semibold text-emerald-700 tabular-nums tracking-tight">
              {summaryStats.totalPackageVisits}
            </span>
            <span className="text-xs text-slate-500">
              Follow-up visits deducted from packages
            </span>
          </div>

          <div className="p-5 flex flex-col justify-between gap-1.5">
            <span className="text-xs font-medium text-slate-500 flex items-center gap-1.5">
              <span
                className="w-2.5 h-2.5 rounded-xs bg-sky-600 inline-block"
                aria-hidden="true"
              />
              Regular Bill Days (6M)
            </span>
            <span className="font-display text-3xl font-semibold text-sky-700 tabular-nums tracking-tight">
              {summaryStats.totalRegularVisitDays}
            </span>
            <span className="text-xs text-slate-500 tabular-nums">
              {formatCurrency(summaryStats.totalRegularSpend)} regular spend
            </span>
          </div>

          <div className="p-5 flex flex-col justify-between gap-1.5">
            <span className="text-xs font-medium text-slate-500 flex items-center gap-1.5">
              <span
                className="w-2.5 h-2.5 rounded-xs bg-red-600 inline-block"
                aria-hidden="true"
              />
              Package Assigned Days (6M)
            </span>
            <span className="font-display text-3xl font-semibold text-red-700 tabular-nums tracking-tight">
              {summaryStats.totalPackagesAssigned}
            </span>
            <span className="text-xs text-slate-500 tabular-nums">
              {months[0]?.shortLabel} {months[0]?.year} – {months[5]?.shortLabel}{' '}
              {months[5]?.year}
            </span>
          </div>
        </div>
      </section>

      {/* Search & Marketing Filters */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 min-w-0">
        <div className="relative w-full lg:flex-1 lg:max-w-sm">
          <Search
            className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search by customer name or mobile"
            aria-label="Search customers"
            className="w-full pl-10 pr-3.5 py-2 text-base sm:text-sm text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-naturals-700/20 focus:border-naturals-700"
          />
        </div>

        <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-2 sm:gap-2.5 w-full lg:w-auto">
          {(branches.length > 0 || hasUnassignedPackages) && (
            <select
              value={branchFilter}
              onChange={(e) => setBranchFilter(e.target.value)}
              aria-label="Filter by branch"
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

          <select
            value={activityFilter}
            onChange={(e) => setActivityFilter(e.target.value as ActivityFilter)}
            aria-label="Filter by visit activity"
            className="w-full sm:w-auto max-w-full min-w-0 px-3 py-2 text-base sm:text-sm text-slate-800 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-naturals-700/20 focus:border-naturals-700 cursor-pointer"
          >
            <option value="all">All Activity</option>
            <option value="has-visits">With Visits (6M)</option>
            <option value="no-visits">No Visits (6M)</option>
            <option value="no-visit-this-month">No Visit This Month</option>
          </select>

          <select
            value={sortOption}
            onChange={(e) => setSortOption(e.target.value as SortOption)}
            aria-label="Sort customers"
            className="w-full sm:w-auto max-w-full min-w-0 px-3 py-2 text-base sm:text-sm text-slate-800 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-naturals-700/20 focus:border-naturals-700 cursor-pointer"
          >
            <option value="most-visits">Most Visits (6M)</option>
            <option value="least-visits">Least Visits (6M)</option>
            <option value="highest-regular-spend">Highest Regular Spend (6M)</option>
            <option value="name-asc">Name (A–Z)</option>
            <option value="newest-activity">Most Recent Activity</option>
          </select>

          {hasActiveFilters && (
            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                setBranchFilter('all');
                setSegmentFilter('all');
                setActivityFilter('all');
              }}
              className="self-start sm:self-auto px-3 py-2 text-xs font-medium text-naturals-700 hover:text-naturals-800 hover:bg-naturals-50 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Reset
            </button>
          )}
        </div>
      </div>

      {/* 6-Month Customer Performance Matrix */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3 sm:gap-4 min-w-0">
            <div className="flex items-center gap-2 text-sm">
              <h2 className="font-display font-semibold text-slate-900">
                Customer Performance
              </h2>
              <span className="text-slate-300" aria-hidden="true">
                ·
              </span>
              <span className="text-xs font-mono tabular-nums text-slate-500">
                {filteredAndSortedRows.length}{' '}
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
                Package Assigned
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span
                  className="w-3.5 h-3.5 rounded-xs bg-emerald-600 inline-block shrink-0"
                  aria-hidden="true"
                />
                Package Visit
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span
                  className="w-3.5 h-3.5 rounded-xs bg-sky-600 inline-block shrink-0"
                  aria-hidden="true"
                />
                Regular Bill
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

          <div className="flex flex-wrap items-center gap-2 sm:gap-2.5 w-full sm:w-auto sm:ml-auto">
            <select
              value={segmentFilter}
              onChange={(e) => setSegmentFilter(e.target.value as SegmentFilter)}
              aria-label="Filter by customer type"
              className="flex-1 sm:flex-none min-w-0 max-w-full px-2.5 py-1.5 text-xs font-medium text-slate-800 bg-slate-50 hover:bg-slate-100 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-naturals-700/20 focus:border-naturals-700 cursor-pointer"
            >
              <option value="all">All Customers</option>
              <option value="package-any">Package Customers</option>
              <option value="regular-only">Regular Customers</option>
              <option value="both">Package + Regular</option>
            </select>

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
        </div>

        {loadError && (
          <div className="px-5 py-2.5 bg-amber-50 border-b border-amber-200 text-xs text-amber-800">
            {loadError}
          </div>
        )}

        {filteredAndSortedRows.length === 0 ? (
          <div className="py-16 px-6 text-center">
            <p className="text-sm font-medium text-slate-900">
              No customers found
            </p>
            <p className="text-xs text-slate-500 mt-1">
              {allRows.length === 0
                ? 'Customers with active packages or regular service bills in the last 6 months will appear here.'
                : 'No customers match the current search, customer type, or activity filter.'}
            </p>
          </div>
        ) : (
          <>
            {/* Mobile Compact Table: Customer Name + Clickable Mobile No */}
            <div className="lg:hidden">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-xs font-medium text-slate-600">
                    <th className="py-2.5 px-4">Customer Name</th>
                    <th className="py-2.5 px-4 text-right whitespace-nowrap">
                      Mobile No
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 text-sm">
                  {filteredAndSortedRows.map((row) => (
                    <tr key={row.customerKey} className="hover:bg-slate-50/70 transition-colors">
                      <td className="py-3 px-4 font-medium text-slate-900 break-words">
                        {row.customerName}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => setMobileDetailRow(row)}
                          aria-label={`View performance details for ${row.customerName} (${row.customerMobileNo})`}
                          className="font-mono text-xs font-semibold tabular-nums text-naturals-700 underline underline-offset-2 decoration-naturals-300 hover:text-naturals-900 cursor-pointer"
                        >
                          {row.customerMobileNo}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Desktop Full Matrix Table */}
            <div className="hidden lg:block overflow-x-auto">
              <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-medium text-slate-600">
                  <th className="py-3 px-2.5 text-center border-r border-slate-200 w-11 whitespace-nowrap sticky left-0 z-10 bg-slate-50">
                    S.No
                  </th>
                  <th className="py-3 px-3 border-r border-slate-200 min-w-[175px] whitespace-nowrap sticky left-11 z-10 bg-slate-50">
                    Customer
                  </th>
                  {months.map((m) => (
                    <th
                      key={m.key}
                      className="py-3 px-1.5 text-center border-r border-slate-200 min-w-[78px] whitespace-nowrap"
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
                  <th className="py-3 px-3 text-right whitespace-nowrap w-[108px]">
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
                    <td className="py-2.5 px-2.5 text-center font-mono text-xs tabular-nums text-slate-500 border-r border-slate-200 sticky left-0 z-10 bg-white group-hover:bg-slate-50">
                      {idx + 1}
                    </td>

                    <td className="py-2.5 px-3 border-r border-slate-200 sticky left-11 z-10 bg-white group-hover:bg-slate-50">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-medium text-slate-900 leading-tight truncate">
                          {row.customerName}
                        </span>
                        <span
                          className={`text-[10px] font-semibold uppercase tracking-wide shrink-0 ${
                            row.customerType === 'both'
                              ? 'text-naturals-800'
                              : row.customerType === 'package'
                              ? 'text-emerald-700'
                              : 'text-sky-700'
                          }`}
                        >
                          {row.customerType === 'both'
                            ? 'Pkg + Reg'
                            : row.customerType === 'package'
                            ? 'Package'
                            : 'Regular'}
                        </span>
                      </div>
                      <span className="text-xs font-mono tabular-nums text-slate-500 block mt-0.5">
                        {row.customerMobileNo}
                      </span>
                      <span className="text-[11px] text-slate-500 tabular-nums block mt-0.5">
                        {row.activePackageCount > 0 ? (
                          <>
                            Bal: {formatCurrency(row.totalPendingBalance)}
                            {row.activePackageCount > 1
                              ? ` (${row.activePackageCount})`
                              : ''}
                          </>
                        ) : (
                          <>6M Regular: {formatCurrency(row.regularSpend6M)}</>
                        )}
                        {row.customerType === 'both' && row.regularSpend6M > 0
                          ? ` · Reg: ${formatCurrency(row.regularSpend6M)}`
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
                      const regularCount = cell.regularDates.length;

                      const segments: {
                        key: string;
                        count: number;
                        shortLabel: string;
                        fullLabel: string;
                        bgClass: string;
                        hoverClass: string;
                        ringClass: string;
                      }[] = [];

                      if (assignedCount > 0) {
                        segments.push({
                          key: 'assigned',
                          count: assignedCount,
                          shortLabel: 'Pkg',
                          fullLabel: 'Assigned',
                          bgClass: 'bg-red-600',
                          hoverClass: 'hover:bg-red-700',
                          ringClass: 'focus:ring-red-700/40',
                        });
                      }
                      if (serviceCount > 0) {
                        segments.push({
                          key: 'service',
                          count: serviceCount,
                          shortLabel: 'PkgV',
                          fullLabel: serviceCount === 1 ? 'Pkg Visit' : 'Pkg Visits',
                          bgClass: 'bg-emerald-600',
                          hoverClass: 'hover:bg-emerald-700',
                          ringClass: 'focus:ring-emerald-700/40',
                        });
                      }
                      if (regularCount > 0) {
                        segments.push({
                          key: 'regular',
                          count: regularCount,
                          shortLabel: 'Reg',
                          fullLabel: regularCount === 1 ? 'Regular' : 'Regular',
                          bgClass: 'bg-sky-600',
                          hoverClass: 'hover:bg-sky-700',
                          ringClass: 'focus:ring-sky-700/40',
                        });
                      }

                      if (segments.length === 0) {
                        return (
                          <td
                            key={m.key}
                            className="p-0 border-r border-slate-200 bg-white"
                            aria-label={`${row.customerName}, ${m.fullLabel}: no visits`}
                          />
                        );
                      }

                      const titleParts: string[] = [];
                      if (assignedCount > 0) {
                        titleParts.push(
                          `Package Assigned (${assignedCount}): ${cell.assignedDates
                            .map((d) => formatDateShort(`${d}T12:00:00`))
                            .join(', ')}`
                        );
                      }
                      if (serviceCount > 0) {
                        titleParts.push(
                          `Package Visits (${serviceCount}): ${cell.serviceDates
                            .map((d) => formatDateShort(`${d}T12:00:00`))
                            .join(', ')}`
                        );
                      }
                      if (regularCount > 0) {
                        titleParts.push(
                          `Regular Bills (${regularCount}): ${cell.regularDates
                            .map((d) => formatDateShort(`${d}T12:00:00`))
                            .join(', ')}`
                        );
                      }
                      const tooltip = `${titleParts.join(' • ')} — Click for details`;

                      if (segments.length === 1) {
                        const seg = segments[0];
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
                              aria-label={`${row.customerName}, ${m.fullLabel}: ${seg.count} ${seg.fullLabel}`}
                              className={`w-full h-12 rounded-sm ${seg.bgClass} ${seg.hoverClass} text-white flex flex-col items-center justify-center leading-none transition-colors cursor-pointer focus:outline-none focus:ring-2 ${seg.ringClass}`}
                            >
                              <span className="font-mono text-sm font-bold tabular-nums">
                                {seg.count}
                              </span>
                              <span className="text-[10px] font-medium opacity-95 mt-0.5">
                                {seg.fullLabel}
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
                            aria-label={`${row.customerName}, ${m.fullLabel}: ${titleParts.join(', ')}`}
                            className="w-full h-12 rounded-sm overflow-hidden flex cursor-pointer hover:opacity-90 transition-opacity focus:outline-none focus:ring-2 focus:ring-naturals-700/40"
                          >
                            {segments.map((seg, sIdx) => (
                              <span
                                key={seg.key}
                                className={`flex-1 ${seg.bgClass} text-white flex flex-col items-center justify-center leading-none ${
                                  sIdx > 0 ? 'border-l border-white/40' : ''
                                }`}
                              >
                                <span className="font-mono text-xs font-bold tabular-nums">
                                  {seg.count}
                                </span>
                                <span className="text-[9px] font-medium opacity-95 mt-0.5">
                                  {seg.shortLabel}
                                </span>
                              </span>
                            ))}
                          </button>
                        </td>
                      );
                    })}

                    <td className="py-2.5 px-3 text-right whitespace-nowrap">
                      <span
                        className={`font-mono text-sm font-semibold tabular-nums block ${
                          row.totalServiceVisitDays6M > 0
                            ? 'text-slate-900'
                            : 'text-slate-400'
                        }`}
                      >
                        {row.totalServiceVisitDays6M}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            </div>
          </>
        )}
      </div>

      {/* Month Cell Visit Details Modal */}
      {selectedCell && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-950/50 p-4"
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
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs pb-2 border-b border-slate-100">
                <span className="font-semibold text-slate-700">
                  {getSegmentLabel(selectedCell.row.customerType)} Customer
                </span>
                <span className="text-slate-300" aria-hidden="true">
                  ·
                </span>
                <span className="font-mono tabular-nums text-red-700 font-semibold">
                  {selectedCell.summary.assignedDates.length} Assigned
                </span>
                <span className="font-mono tabular-nums text-emerald-700 font-semibold">
                  {selectedCell.summary.serviceDates.length} Pkg Visit
                </span>
                <span className="font-mono tabular-nums text-sky-700 font-semibold">
                  {selectedCell.summary.regularDates.length} Regular
                </span>
              </div>

              {selectedCell.summary.events.map((evt) => {
                const isAssigned = evt.type === 'assigned';
                const isRegular = evt.type === 'regular';
                const cardClass = isAssigned
                  ? 'bg-red-50/70 border-red-200'
                  : isRegular
                  ? 'bg-sky-50/70 border-sky-200'
                  : 'bg-emerald-50/70 border-emerald-200';
                const dotClass = isAssigned
                  ? 'bg-red-600'
                  : isRegular
                  ? 'bg-sky-600'
                  : 'bg-emerald-600';
                const titleClass = isAssigned
                  ? 'text-red-800'
                  : isRegular
                  ? 'text-sky-800'
                  : 'text-emerald-800';
                return (
                  <div
                    key={evt.id}
                    className={`p-3 rounded-lg border ${cardClass}`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span
                            className={`w-2 h-2 rounded-full shrink-0 ${dotClass}`}
                            aria-hidden="true"
                          />
                          <span className={`text-xs font-semibold ${titleClass}`}>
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

      {/* Mobile Customer Performance Details Popup */}
      {mobileDetailRow && (
        <div
          className="lg:hidden fixed inset-0 z-50 flex items-end bg-slate-950/50"
          role="dialog"
          aria-modal="true"
          aria-labelledby="perf-mobile-detail-title"
          onClick={() => setMobileDetailRow(null)}
        >
          <div
            className="w-full bg-white rounded-t-2xl shadow-2xl overflow-hidden pb-[env(safe-area-inset-bottom)]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <h2
                  id="perf-mobile-detail-title"
                  className="font-display text-base font-semibold text-slate-900 truncate"
                >
                  {mobileDetailRow.customerName}
                </h2>
                <p className="text-xs font-mono tabular-nums text-slate-500 mt-0.5">
                  {mobileDetailRow.customerMobileNo}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setMobileDetailRow(null)}
                aria-label="Close customer details"
                className="p-2 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4 text-sm max-h-[75vh] overflow-y-auto">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <span className="text-[11px] font-medium text-slate-500 block">
                    Customer Type
                  </span>
                  <span
                    className={`text-xs font-semibold ${
                      mobileDetailRow.customerType === 'both'
                        ? 'text-naturals-800'
                        : mobileDetailRow.customerType === 'package'
                        ? 'text-emerald-700'
                        : 'text-sky-700'
                    }`}
                  >
                    {getSegmentLabel(mobileDetailRow.customerType)}
                  </span>
                </div>
                <div>
                  <span className="text-[11px] font-medium text-slate-500 block">
                    Total Visits (6M)
                  </span>
                  <span className="font-mono text-sm font-semibold tabular-nums text-slate-900">
                    {mobileDetailRow.totalServiceVisitDays6M}
                  </span>
                </div>
                {mobileDetailRow.activePackageCount > 0 && (
                  <div>
                    <span className="text-[11px] font-medium text-slate-500 block">
                      Pending Balance
                    </span>
                    <span className="font-mono text-sm font-semibold tabular-nums text-naturals-700">
                      {formatCurrency(mobileDetailRow.totalPendingBalance)}
                      {mobileDetailRow.activePackageCount > 1
                        ? ` (${mobileDetailRow.activePackageCount})`
                        : ''}
                    </span>
                  </div>
                )}
                {mobileDetailRow.regularSpend6M > 0 && (
                  <div>
                    <span className="text-[11px] font-medium text-slate-500 block">
                      6M Regular Spend
                    </span>
                    <span className="font-mono text-sm font-semibold tabular-nums text-slate-900">
                      {formatCurrency(mobileDetailRow.regularSpend6M)}
                    </span>
                  </div>
                )}
                {mobileDetailRow.branchNames.length > 0 && (
                  <div className="col-span-2">
                    <span className="text-[11px] font-medium text-slate-500 block">
                      Branch
                    </span>
                    <span className="text-xs text-slate-800">
                      {mobileDetailRow.branchNames.join(', ')}
                    </span>
                  </div>
                )}
              </div>

              <div className="pt-3 border-t border-slate-200">
                <span className="text-xs font-semibold text-slate-700 block mb-2">
                  6-Month Visits (tap a month for details)
                </span>
                <div className="grid grid-cols-3 gap-2">
                  {months.map((m) => {
                    const cell = mobileDetailRow.months[m.key];
                    const a = cell.assignedDates.length;
                    const s = cell.serviceDates.length;
                    const r = cell.regularDates.length;
                    const hasAny = a > 0 || s > 0 || r > 0;
                    return (
                      <button
                        key={m.key}
                        type="button"
                        disabled={!hasAny}
                        onClick={() => {
                          if (!hasAny) return;
                          setSelectedCell({
                            row: mobileDetailRow,
                            month: m,
                            summary: cell,
                          });
                        }}
                        className={`p-2 rounded-lg border text-center transition-colors ${
                          hasAny
                            ? 'bg-slate-50 border-slate-300 cursor-pointer active:bg-slate-100'
                            : 'bg-white border-slate-200 opacity-50 cursor-default'
                        }`}
                      >
                        <span className="block text-[11px] font-medium text-slate-700">
                          {m.shortLabel}
                          {hasMultipleYears ? ` '${String(m.year).slice(-2)}` : ''}
                        </span>
                        {hasAny ? (
                          <div className="mt-1 flex items-center justify-center gap-1 flex-wrap text-[10px] font-mono font-bold">
                            {a > 0 && <span className="text-red-700">{a}P</span>}
                            {s > 0 && <span className="text-emerald-700">{s}V</span>}
                            {r > 0 && <span className="text-sky-700">{r}R</span>}
                          </div>
                        ) : (
                          <span className="mt-1 block text-[10px] text-slate-400">—</span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
