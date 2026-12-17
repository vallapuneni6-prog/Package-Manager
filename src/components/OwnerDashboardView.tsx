import React, { useMemo, useState } from 'react';
import { ArrowUpDown, Download, History, Search, Upload } from 'lucide-react';
import { fetchSoldPackagesWithServices } from '../data/firestoreSalonStore';
import {
  formatCurrency,
  formatDateShort,
  formatPackagePayGetLabel,
  getSoldPackageServicesUsed,
  ImportedPackageInput,
} from '../data/salonStore';
import { SoldPackage } from '../types/salon';
import { exportPackagesToCsv } from '../utils/packageCsv';
import { ImportPackagesModal } from './ImportPackagesModal';

interface OwnerDashboardViewProps {
  soldPackages: SoldPackage[];
  onOpenHistory: (soldPackage: SoldPackage) => void;
  onImportPackages: (items: ImportedPackageInput[]) => Promise<void>;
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

export const OwnerDashboardView: React.FC<OwnerDashboardViewProps> = ({
  soldPackages,
  onOpenHistory,
  onImportPackages,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedMonth, setSelectedMonth] = useState<string>('all');
  const [selectedYear, setSelectedYear] = useState<string>('all');
  const [sortOrder, setSortOrder] = useState<DateSortOrder>('newest');
  const [isImportOpen, setIsImportOpen] = useState(false);
  const [isExporting, setIsExporting] = useState(false);

  const handleExportCsv = async () => {
    if (soldPackages.length === 0 || isExporting) return;
    setIsExporting(true);
    try {
      const populated = await fetchSoldPackagesWithServices(soldPackages);
      exportPackagesToCsv(populated);
    } finally {
      setIsExporting(false);
    }
  };

  const stats = useMemo(() => {
    let totalPackagesValue = 0;
    let pendingServicesValue = 0;
    let activePackagesCount = 0;
    let closedPackagesCount = 0;

    for (const item of soldPackages) {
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
  }, [soldPackages]);

  const activePackages = useMemo(() => {
    return soldPackages.filter((item) => {
      const used = getSoldPackageServicesUsed(item);
      return item.serviceValue > 0 && item.serviceValue - used > 0;
    });
  }, [soldPackages]);

  const availableYears = useMemo(() => {
    const yearSet = new Set<number>();
    for (const item of activePackages) {
      const d = new Date(item.assignedAt);
      if (!Number.isNaN(d.getTime())) {
        yearSet.add(d.getFullYear());
      }
    }
    if (yearSet.size === 0) {
      yearSet.add(new Date().getFullYear());
    }
    return Array.from(yearSet).sort((a, b) => b - a);
  }, [activePackages]);

  const filteredAndSortedPackages = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();

    const filtered = activePackages.filter((item) => {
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

      if (!q) return true;

      const pkgLabel = formatPackagePayGetLabel(
        item.packageValue,
        item.serviceValue
      ).toLowerCase();
      return (
        item.customerName.toLowerCase().includes(q) ||
        item.customerMobileNo.includes(q) ||
        pkgLabel.includes(q) ||
        item.receiptNo.toLowerCase().includes(q)
      );
    });

    return [...filtered].sort((a, b) => {
      const timeA = new Date(a.assignedAt).getTime() || 0;
      const timeB = new Date(b.assignedAt).getTime() || 0;
      return sortOrder === 'newest' ? timeB - timeA : timeA - timeB;
    });
  }, [activePackages, searchQuery, selectedMonth, selectedYear, sortOrder]);

  const hasActiveFilters =
    searchQuery.trim() !== '' || selectedMonth !== 'all' || selectedYear !== 'all';

  const handleClearFilters = () => {
    setSearchQuery('');
    setSelectedMonth('all');
    setSelectedYear('all');
  };

  return (
    <div className="space-y-6">
      {/* Package Statistics Strip */}
      <section aria-label="Package statistics">
        <div className="grid grid-cols-1 sm:grid-cols-2 bg-white border border-slate-200 rounded-xl divide-y sm:divide-y-0 sm:divide-x divide-slate-200">
          <div className="p-6 flex flex-col justify-between gap-2">
            <span className="text-xs font-medium text-slate-500">
              Total Packages Value
            </span>
            <span className="font-display text-3xl font-semibold text-slate-900 tabular-nums tracking-tight">
              {formatCurrency(stats.totalPackagesValue)}
            </span>
            <span className="text-xs text-slate-500 tabular-nums">
              Total package amount received till date · {soldPackages.length} sold ({stats.activePackagesCount} active, {stats.closedPackagesCount} closed)
            </span>
          </div>

          <div className="p-6 flex flex-col justify-between gap-2">
            <span className="text-xs font-medium text-slate-500">
              Pending Services Value
            </span>
            <span className="font-display text-3xl font-semibold text-naturals-700 tabular-nums tracking-tight">
              {formatCurrency(stats.pendingServicesValue)}
            </span>
            <span className="text-xs text-slate-500 tabular-nums">
              Remaining services value till date · {stats.activePackagesCount} active packages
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
            placeholder="Search by customer name, mobile no, or package"
            aria-label="Search active customer packages"
            className="w-full pl-10 pr-3.5 py-2 text-sm text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-naturals-700/20 focus:border-naturals-700"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <select
            value={selectedMonth}
            onChange={(e) => setSelectedMonth(e.target.value)}
            aria-label="Filter active packages by month"
            className="px-3 py-2 text-sm text-slate-800 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-naturals-700/20 focus:border-naturals-700 cursor-pointer"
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
            aria-label="Filter active packages by year"
            className="px-3 py-2 text-sm font-mono tabular-nums text-slate-800 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-naturals-700/20 focus:border-naturals-700 cursor-pointer"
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
            className="inline-flex items-center gap-1.5 px-3 py-2 text-sm font-medium text-slate-700 bg-white hover:bg-slate-50 border border-slate-300 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <ArrowUpDown className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
            <span>{sortOrder === 'newest' ? 'Newest First' : 'Oldest First'}</span>
          </button>

          {hasActiveFilters && (
            <button
              type="button"
              onClick={handleClearFilters}
              className="px-3 py-2 text-xs font-medium text-naturals-700 hover:text-naturals-800 hover:bg-naturals-50 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Reset
            </button>
          )}
        </div>
      </div>

      {/* Active Packages Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-sm">
            <h2 className="font-display font-semibold text-slate-900">
              Active Packages
            </h2>
            <span className="text-slate-300" aria-hidden="true">
              ·
            </span>
            <span className="text-xs font-mono tabular-nums text-slate-500">
              Showing {filteredAndSortedPackages.length} of {activePackages.length} active
            </span>
          </div>

          <div className="flex items-center gap-2">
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
              disabled={soldPackages.length === 0 || isExporting}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-naturals-700 hover:bg-naturals-800 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              {isExporting ? 'Exporting...' : 'Export'}
            </button>
          </div>
        </div>

        {filteredAndSortedPackages.length === 0 ? (
          <div className="py-16 px-6 text-center">
            <p className="text-sm font-medium text-slate-900">
              No active packages found
            </p>
            <p className="text-xs text-slate-500 mt-1">
              {activePackages.length === 0
                ? 'Customers with remaining service balance will appear here.'
                : 'No active packages match the selected month, year, or search query.'}
            </p>
            {hasActiveFilters && (
              <button
                type="button"
                onClick={handleClearFilters}
                className="mt-4 inline-flex items-center px-3.5 py-2 text-xs font-medium text-slate-700 bg-white hover:bg-slate-50 border border-slate-300 rounded-lg transition-colors cursor-pointer"
              >
                Clear Filters
              </button>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-medium text-slate-500">
                  <th className="py-3 px-5 whitespace-nowrap">Name</th>
                  <th className="py-3 px-5 whitespace-nowrap">Mobile No</th>
                  <th className="py-3 px-5 whitespace-nowrap">Package Name</th>
                  <th className="py-3 px-5 text-right whitespace-nowrap">
                    Balance Service Value
                  </th>
                  <th className="py-3 px-5 text-right whitespace-nowrap">History</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-sm">
                {filteredAndSortedPackages.map((item) => {
                  const used = getSoldPackageServicesUsed(item);
                  const balance = item.serviceValue - used;

                  return (
                    <tr key={item.id} className="hover:bg-slate-50/90 transition-colors">
                      <td className="py-3.5 px-5 font-medium text-slate-900 whitespace-nowrap">
                        {item.customerName}
                      </td>
                      <td className="py-3.5 px-5 font-mono tabular-nums text-slate-600 whitespace-nowrap">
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
                        <span className="font-mono font-semibold tabular-nums text-naturals-700">
                          {formatCurrency(balance)}
                        </span>
                      </td>
                      <td className="py-3.5 px-5 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => onOpenHistory(item)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white hover:bg-slate-100 border border-slate-300 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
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
        )}
      </div>

      <ImportPackagesModal
        isOpen={isImportOpen}
        onClose={() => setIsImportOpen(false)}
        onConfirmImport={onImportPackages}
      />
    </div>
  );
};
