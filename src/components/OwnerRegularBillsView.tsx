import React, { useMemo, useState } from 'react';
import { Download, Pencil, ReceiptText, Search, Trash2, X } from 'lucide-react';
import {
  compareRegularInvoicesNewestFirst,
  DEFAULT_BRANCH_ID,
  formatCurrency,
  formatDateShort,
  getTodayDateInputValue,
  normalizeMobile,
  parseDateToYmd,
  resolveStaffTag,
} from '../data/salonStore';
import { OwnerUpdateRegularInvoiceInput } from '../data/salonDataClient';
import {
  Customer,
  ManagerAccount,
  OwnerAccount,
  RegularInvoice,
  SalonBranch,
} from '../types/salon';
import { ThermalInvoiceData } from '../utils/thermalInvoicePdf';
import { DateFilterButton } from './DateFilterButton';
import { DateInputDDMMYY } from './DateInputDDMMYY';
import { SavedInvoiceModal } from './SavedInvoiceModal';

interface OwnerRegularBillsViewProps {
  regularInvoices: RegularInvoice[];
  customers: Customer[];
  branches: SalonBranch[];
  managers: ManagerAccount[];
  owners?: OwnerAccount[];
  canCrud: boolean;
  branchFilter?: string;
  onBranchFilterChange?: (branchId: string) => void;
  selectedDate?: string;
  onSelectedDateChange?: (dateYmd: string) => void;
  mobilePeriodFilter?: 'today' | 'month';
  onMobilePeriodFilterChange?: (period: 'today' | 'month') => void;
  isMobileViewport?: boolean;
  onUpdateRegularInvoice: (
    invoiceId: string,
    input: OwnerUpdateRegularInvoiceInput
  ) => Promise<void>;
  onDeleteRegularInvoice: (invoiceId: string) => Promise<void>;
}

const MONTH_OPTIONS = [
  { value: '01', label: 'January' },
  { value: '02', label: 'February' },
  { value: '03', label: 'March' },
  { value: '04', label: 'April' },
  { value: '05', label: 'May' },
  { value: '06', label: 'June' },
  { value: '07', label: 'July' },
  { value: '08', label: 'August' },
  { value: '09', label: 'September' },
  { value: '10', label: 'October' },
  { value: '11', label: 'November' },
  { value: '12', label: 'December' },
];

type SortOption = 'newest' | 'oldest' | 'amount-desc' | 'amount-asc' | 'name-asc';

function escapeCsvCell(value: string | number): string {
  const str = String(value);
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export const OwnerRegularBillsView: React.FC<OwnerRegularBillsViewProps> = ({
  regularInvoices,
  customers,
  branches,
  managers,
  owners = [],
  canCrud,
  branchFilter: controlledBranchFilter,
  onBranchFilterChange,
  selectedDate: controlledSelectedDate,
  onSelectedDateChange,
  mobilePeriodFilter: controlledMobilePeriodFilter,
  onMobilePeriodFilterChange,
  isMobileViewport = false,
  onUpdateRegularInvoice,
  onDeleteRegularInvoice,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [localBranchFilter, setLocalBranchFilter] = useState<string>('all');
  const [localSelectedDate, setLocalSelectedDate] = useState<string>('');
  const [localMobilePeriodFilter, setLocalMobilePeriodFilter] = useState<'today' | 'month'>(
    'today'
  );
  const branchFilter = controlledBranchFilter ?? localBranchFilter;
  const setBranchFilter = onBranchFilterChange ?? setLocalBranchFilter;
  const selectedDate = controlledSelectedDate ?? localSelectedDate;
  const setSelectedDate = onSelectedDateChange ?? setLocalSelectedDate;
  const mobilePeriodFilter = controlledMobilePeriodFilter ?? localMobilePeriodFilter;
  const setMobilePeriodFilter =
    onMobilePeriodFilterChange ?? setLocalMobilePeriodFilter;
  const [selectedMonth, setSelectedMonth] = useState<string>('all');
  const [selectedYear, setSelectedYear] = useState<string>('all');
  const [sortOption, setSortOption] = useState<SortOption>('newest');

  const [viewingInvoice, setViewingInvoice] = useState<
    (ThermalInvoiceData & { savedAt?: string; recordedBy?: string }) | null
  >(null);

  const [editingBill, setEditingBill] = useState<RegularInvoice | null>(null);
  const [editReceiptNo, setEditReceiptNo] = useState('');
  const [editMobileNo, setEditMobileNo] = useState('');
  const [editCustomerName, setEditCustomerName] = useState('');
  const [editServiceValue, setEditServiceValue] = useState('');
  const [editDate, setEditDate] = useState('');
  const [editBranchId, setEditBranchId] = useState('');
  const [editError, setEditError] = useState('');
  const [isSavingEdit, setIsSavingEdit] = useState(false);

  const [deletingBill, setDeletingBill] = useState<RegularInvoice | null>(null);
  const [mobileDetailInvoice, setMobileDetailInvoice] = useState<RegularInvoice | null>(
    null
  );
  const [isDeleting, setIsDeleting] = useState(false);

  const availableYears = useMemo(() => {
    const years = new Set<string>();
    years.add(String(new Date().getFullYear()));
    for (const inv of regularInvoices) {
      const ymd = parseDateToYmd(inv.date || inv.createdAt);
      if (ymd) years.add(ymd.slice(0, 4));
    }
    return Array.from(years).sort((a, b) => b.localeCompare(a));
  }, [regularInvoices]);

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

  const branchScopedInvoices = useMemo(
    () =>
      regularInvoices.filter((inv) => {
        if (branchFilter === 'all') return true;
        if (branchFilter === '__unassigned__') return !inv.branchId;
        return (inv.branchId || DEFAULT_BRANCH_ID) === branchFilter;
      }),
    [regularInvoices, branchFilter]
  );

  const mobileCounts = useMemo(() => {
    let todayCount = 0;
    let monthCount = 0;
    for (const inv of branchScopedInvoices) {
      const ymd = parseDateToYmd(inv.date || inv.createdAt) || '';
      if (ymd.startsWith(currentMonthPrefix)) {
        monthCount += 1;
        if (ymd === todayYmd) todayCount += 1;
      }
    }
    return { todayCount, monthCount };
  }, [branchScopedInvoices, todayYmd, currentMonthPrefix]);

  const selectedDateLabel = useMemo(
    () => (selectedDate ? formatDateShort(`${selectedDate}T12:00:00`) : ''),
    [selectedDate]
  );

  const filteredInvoices = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = branchScopedInvoices.filter((inv) => {
      const ymd = parseDateToYmd(inv.date || inv.createdAt) || '';
      if (selectedDate) {
        if (ymd !== selectedDate) return false;
      } else if (isMobileViewport) {
        if (mobilePeriodFilter === 'today') {
          if (ymd !== todayYmd) return false;
        } else if (!ymd.startsWith(currentMonthPrefix)) {
          return false;
        }
      } else {
        if (selectedYear !== 'all' && ymd.slice(0, 4) !== selectedYear) return false;
        if (selectedMonth !== 'all' && ymd.slice(5, 7) !== selectedMonth) return false;
      }
      if (!q) return true;
      return (
        inv.customerName.toLowerCase().includes(q) ||
        inv.customerMobileNo.includes(q) ||
        inv.receiptNo.toLowerCase().includes(q) ||
        (inv.branchName || '').toLowerCase().includes(q)
      );
    });

    const effectiveSort: SortOption = isMobileViewport ? 'newest' : sortOption;
    return [...list].sort((a, b) => {
      if (effectiveSort === 'oldest') {
        return -compareRegularInvoicesNewestFirst(a, b);
      }
      if (effectiveSort === 'amount-desc') {
        const diff = (Number(b.serviceValue) || 0) - (Number(a.serviceValue) || 0);
        return diff !== 0 ? diff : compareRegularInvoicesNewestFirst(a, b);
      }
      if (effectiveSort === 'amount-asc') {
        const diff = (Number(a.serviceValue) || 0) - (Number(b.serviceValue) || 0);
        return diff !== 0 ? diff : compareRegularInvoicesNewestFirst(a, b);
      }
      if (effectiveSort === 'name-asc') {
        const nameCmp = a.customerName.localeCompare(b.customerName);
        return nameCmp !== 0 ? nameCmp : compareRegularInvoicesNewestFirst(a, b);
      }
      return compareRegularInvoicesNewestFirst(a, b);
    });
  }, [
    branchScopedInvoices,
    selectedDate,
    isMobileViewport,
    mobilePeriodFilter,
    todayYmd,
    currentMonthPrefix,
    selectedYear,
    selectedMonth,
    searchQuery,
    sortOption,
  ]);

  const totalRevenue = useMemo(
    () => filteredInvoices.reduce((acc, inv) => acc + (Number(inv.serviceValue) || 0), 0),
    [filteredInvoices]
  );

  const avgBill = filteredInvoices.length > 0 ? totalRevenue / filteredInvoices.length : 0;

  const activeBranchLabel = useMemo(() => {
    if (branchFilter === 'all') return 'All branches';
    if (branchFilter === '__unassigned__') return 'Unassigned (Legacy)';
    return branches.find((b) => b.id === branchFilter)?.name || branchFilter;
  }, [branchFilter, branches]);

  const openReceiptPreview = (inv: RegularInvoice) => {
    const matchedBranch = branches.find((b) => b.id === inv.branchId);
    const staffTag = resolveStaffTag(inv.createdByName, inv.createdBy, managers, owners);
    setViewingInvoice({
      invoiceKind: 'regular',
      customerName: inv.customerName,
      customerMobileNo: inv.customerMobileNo,
      receiptNo: inv.receiptNo,
      packageName: 'Regular Service',
      previousBalance: 0,
      servicesValueUsed: inv.serviceValue,
      balanceServicesValue: 0,
      latestServiceAmount: inv.serviceValue,
      date: parseDateToYmd(inv.date || inv.createdAt) || inv.date,
      actionType: 'updated',
      branchId: inv.branchId || matchedBranch?.id,
      branchName: inv.branchName || matchedBranch?.name,
      branchAddress: matchedBranch?.address,
      branchPhone: matchedBranch?.phone,
      branchGstin: matchedBranch?.gstin,
      branchLogoDataUrl: matchedBranch?.logoDataUrl,
      savedAt: inv.createdAt,
      recordedBy: staffTag !== '—' ? staffTag : undefined,
    });
  };

  const openEditModal = (inv: RegularInvoice) => {
    setEditingBill(inv);
    setEditReceiptNo(inv.receiptNo);
    setEditMobileNo(inv.customerMobileNo);
    setEditCustomerName(inv.customerName);
    setEditServiceValue(String(inv.serviceValue));
    setEditDate(parseDateToYmd(inv.date || inv.createdAt) || inv.date);
    setEditBranchId(inv.branchId || branches[0]?.id || DEFAULT_BRANCH_ID);
    setEditError('');
    setIsSavingEdit(false);
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingBill || isSavingEdit) return;
    const cleanMobile = normalizeMobile(editMobileNo);
    const amount = Number(editServiceValue);
    if (cleanMobile.length !== 10) {
      setEditError('Enter a valid 10-digit mobile number.');
      return;
    }
    if (!editCustomerName.trim()) {
      setEditError('Enter Customer Name.');
      return;
    }
    if (!Number.isFinite(amount) || amount <= 0) {
      setEditError('Service Value must be greater than ₹0.');
      return;
    }
    if (!editDate) {
      setEditError('Select a valid Date.');
      return;
    }

    const matchedBranch = branches.find((b) => b.id === editBranchId);
    setIsSavingEdit(true);
    setEditError('');
    try {
      await onUpdateRegularInvoice(editingBill.id, {
        receiptNo: editReceiptNo.trim() || editingBill.receiptNo,
        customerMobileNo: cleanMobile,
        customerName: editCustomerName.trim(),
        serviceValue: amount,
        date: editDate,
        branchId: matchedBranch?.id || editBranchId || editingBill.branchId,
        branchName: matchedBranch?.name || editingBill.branchName,
      });
      setEditingBill(null);
    } catch (err) {
      setEditError(err instanceof Error ? err.message : 'Unable to update bill.');
    } finally {
      setIsSavingEdit(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deletingBill || isDeleting) return;
    setIsDeleting(true);
    try {
      await onDeleteRegularInvoice(deletingBill.id);
      setDeletingBill(null);
    } finally {
      setIsDeleting(false);
    }
  };

  const handleExportCsv = () => {
    if (filteredInvoices.length === 0) return;
    const headers = [
      'S.No',
      'Date',
      'Bill No',
      'Customer Name',
      'Mobile No',
      'Branch',
      'Service Value (Incl. GST)',
      'Recorded By',
    ];
    const lines = [headers.map(escapeCsvCell).join(',')];
    filteredInvoices.forEach((inv, idx) => {
      lines.push(
        [
          idx + 1,
          formatDateShort(`${inv.date}T12:00:00`),
          inv.receiptNo,
          inv.customerName,
          inv.customerMobileNo,
          inv.branchName || '',
          inv.serviceValue,
          resolveStaffTag(inv.createdByName, inv.createdBy, managers, owners),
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
    link.download = `regular_service_bills_${suffix}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const hasFilters =
    searchQuery.trim() !== '' ||
    branchFilter !== 'all' ||
    selectedDate !== '' ||
    selectedMonth !== 'all' ||
    selectedYear !== 'all';

  return (
    <div className="space-y-6">
      {/* KPI Summary Strip (desktop only; mobile uses pinned footer bar) */}
      <section aria-label="Regular service bills summary" className="hidden lg:block">
        <div className="grid grid-cols-1 sm:grid-cols-3 bg-white border border-slate-200 rounded-xl divide-y sm:divide-y-0 sm:divide-x divide-slate-200">
          <div className="p-5 flex flex-col justify-between gap-1.5">
            <span className="text-xs font-medium text-slate-500">
              Regular Service Revenue · {activeBranchLabel}
            </span>
            <span className="font-display text-3xl font-semibold text-slate-900 tabular-nums tracking-tight">
              {formatCurrency(totalRevenue)}
            </span>
            <span className="text-xs text-slate-500">
              Total service value incl. GST (separate from packages)
            </span>
          </div>

          <div className="p-5 flex flex-col justify-between gap-1.5">
            <span className="text-xs font-medium text-slate-500">
              Total Regular Bills
            </span>
            <span className="font-display text-3xl font-semibold text-naturals-700 tabular-nums tracking-tight">
              {filteredInvoices.length}
            </span>
            <span className="text-xs text-slate-500">
              Standalone non-package invoices
            </span>
          </div>

          <div className="p-5 flex flex-col justify-between gap-1.5">
            <span className="text-xs font-medium text-slate-500">
              Average Bill Value
            </span>
            <span className="font-display text-3xl font-semibold text-slate-900 tabular-nums tracking-tight">
              {formatCurrency(avgBill)}
            </span>
            <span className="text-xs text-slate-500">
              Across matching regular invoices
            </span>
          </div>
        </div>
      </section>

      {/* Search & Filters */}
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
            placeholder="Search by customer, mobile, or bill no"
            aria-label="Search regular bills"
            className="w-full pl-10 pr-3.5 py-2 text-base sm:text-sm text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-naturals-700/20 focus:border-naturals-700"
          />
        </div>

        <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-2 sm:gap-2.5 w-full lg:w-auto">
          <div className="grid grid-cols-2 gap-2 w-full sm:w-auto sm:flex sm:items-center sm:gap-2.5">
            {branches.length > 0 && (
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
              ariaLabel="Filter regular bills by date"
            />
          </div>

          {/* Mobile Today / This Month Toggle */}
          <div
            role="group"
            aria-label="Filter regular bills list period"
            className="lg:hidden w-full sm:w-auto grid grid-cols-2 sm:inline-flex items-center p-0.5 bg-slate-200/70 border border-slate-200 rounded-lg text-xs"
          >
            {(
              [
                { id: 'today', label: `Today (${mobileCounts.todayCount})` },
                { id: 'month', label: `This Month (${mobileCounts.monthCount})` },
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
            aria-label="Filter by month"
            className="hidden lg:block px-3 py-2 text-sm text-slate-800 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-naturals-700/20 focus:border-naturals-700 cursor-pointer"
          >
            <option value="all">All Months</option>
            {MONTH_OPTIONS.map((m) => (
              <option key={m.value} value={m.value}>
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
            aria-label="Filter by year"
            className="hidden lg:block px-3 py-2 text-sm text-slate-800 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-naturals-700/20 focus:border-naturals-700 cursor-pointer"
          >
            <option value="all">All Years</option>
            {availableYears.map((yr) => (
              <option key={yr} value={yr}>
                {yr}
              </option>
            ))}
          </select>

          <select
            value={sortOption}
            onChange={(e) => setSortOption(e.target.value as SortOption)}
            aria-label="Sort regular bills"
            className="hidden lg:block px-3 py-2 text-sm text-slate-800 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-naturals-700/20 focus:border-naturals-700 cursor-pointer"
          >
            <option value="newest">Newest First</option>
            <option value="oldest">Oldest First</option>
            <option value="amount-desc">Highest Value</option>
            <option value="amount-asc">Lowest Value</option>
            <option value="name-asc">Name (A–Z)</option>
          </select>

          {hasFilters && (
            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                setBranchFilter('all');
                setSelectedDate('');
                setSelectedMonth('all');
                setSelectedYear('all');
              }}
              className="hidden lg:inline-flex px-3 py-2 text-xs font-medium text-naturals-700 hover:text-naturals-800 hover:bg-naturals-50 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Reset
            </button>
          )}
        </div>
      </div>

      {/* Regular Bills Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          {/* Mobile Header */}
          <div className="lg:hidden">
            <h2 className="font-display text-sm font-semibold text-slate-900">
              Regular Bills ·{' '}
              {selectedDate
                ? selectedDateLabel
                : mobilePeriodFilter === 'today'
                ? `Today (${formatDateShort(`${todayYmd}T12:00:00`)})`
                : currentMonthLabel}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
              {filteredInvoices.length}{' '}
              {filteredInvoices.length === 1 ? 'bill' : 'bills'} ·{' '}
              {formatCurrency(totalRevenue)} total
            </p>
          </div>

          {/* Desktop Header */}
          <div className="hidden lg:flex items-center gap-2 text-sm">
            <h2 className="font-display font-semibold text-slate-900">
              Regular Service Bills
            </h2>
            <span className="text-slate-300" aria-hidden="true">
              ·
            </span>
            <span className="text-xs font-mono tabular-nums text-slate-500">
              {filteredInvoices.length} {filteredInvoices.length === 1 ? 'bill' : 'bills'}
            </span>
          </div>

          <button
            type="button"
            onClick={handleExportCsv}
            disabled={filteredInvoices.length === 0}
            className="hidden lg:inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white hover:bg-slate-50 border border-slate-300 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
            Export CSV
          </button>
        </div>

        {filteredInvoices.length === 0 ? (
          <div className="py-16 px-6 text-center">
            <p className="text-sm font-medium text-slate-900">
              {selectedDate
                ? `No regular bills created on ${selectedDateLabel}`
                : isMobileViewport
                ? mobilePeriodFilter === 'today'
                  ? 'No regular bills created today yet'
                  : `No regular bills for ${currentMonthLabel} yet`
                : 'No regular service bills found'}
            </p>
            <p className="text-xs text-slate-500 mt-1">
              {selectedDate
                ? 'Choose another date or clear the date filter to view more bills.'
                : isMobileViewport
                ? mobilePeriodFilter === 'today'
                  ? 'Regular service bills created today will appear here.'
                  : 'Regular service bills created this month will appear here.'
                : regularInvoices.length === 0
                ? 'Regular bills created by salon managers will appear here separately from package records.'
                : 'No regular bills match your current search or filter settings.'}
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
              isMobileViewport &&
              mobilePeriodFilter === 'today' &&
              mobileCounts.monthCount > 0 && (
                <button
                  type="button"
                  onClick={() => setMobilePeriodFilter('month')}
                  className="mt-4 inline-flex items-center px-3.5 py-2 text-xs font-medium text-naturals-700 bg-white hover:bg-naturals-50 border border-naturals-200 rounded-lg transition-colors cursor-pointer"
                >
                  View This Month ({mobileCounts.monthCount})
                </button>
              )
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
                  {filteredInvoices.map((inv) => (
                    <tr key={inv.id} className="hover:bg-slate-50/90 transition-colors">
                      <td className="py-3 px-4 font-medium text-slate-900 break-words">
                        {inv.customerName}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => setMobileDetailInvoice(inv)}
                          aria-label={`View bill details for ${inv.customerName} (${inv.customerMobileNo})`}
                          className="font-mono text-xs font-semibold tabular-nums text-naturals-700 underline underline-offset-2 decoration-naturals-300 hover:text-naturals-900 cursor-pointer"
                        >
                          {inv.customerMobileNo}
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
                  <th className="py-3 px-5 whitespace-nowrap">Date</th>
                  <th className="py-3 px-5 whitespace-nowrap">Bill No</th>
                  <th className="py-3 px-5 whitespace-nowrap">Customer</th>
                  {branchFilter === 'all' && (
                    <th className="py-3 px-5 whitespace-nowrap">Branch</th>
                  )}
                  <th className="py-3 px-5 text-right whitespace-nowrap">
                    Service Value (incl. GST)
                  </th>
                  <th className="py-3 px-5 whitespace-nowrap">Recorded By</th>
                  <th className="py-3 px-5 text-right whitespace-nowrap">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-sm">
                {filteredInvoices.map((inv) => (
                  <tr key={inv.id} className="hover:bg-slate-50/90 transition-colors">
                    <td className="py-3.5 px-5 font-mono text-xs tabular-nums text-slate-600 whitespace-nowrap">
                      {formatDateShort(`${inv.date}T12:00:00`)}
                    </td>
                    <td className="py-3.5 px-5 font-mono text-xs font-medium text-slate-900 whitespace-nowrap">
                      {inv.receiptNo}
                    </td>
                    <td className="py-3.5 px-5 whitespace-nowrap">
                      <span className="font-medium text-slate-900 block">
                        {inv.customerName}
                      </span>
                      <span className="text-xs font-mono tabular-nums text-slate-500">
                        {inv.customerMobileNo}
                      </span>
                    </td>
                    {branchFilter === 'all' && (
                      <td className="py-3.5 px-5 text-xs text-slate-600 whitespace-nowrap">
                        {inv.branchName || '—'}
                      </td>
                    )}
                    <td className="py-3.5 px-5 text-right font-mono font-semibold tabular-nums text-slate-900 whitespace-nowrap">
                      {formatCurrency(inv.serviceValue)}
                    </td>
                    <td className="py-3.5 px-5 text-xs text-slate-600 whitespace-nowrap">
                      {resolveStaffTag(inv.createdByName, inv.createdBy, managers, owners)}
                    </td>
                    <td className="py-3.5 px-5 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => openReceiptPreview(inv)}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white hover:bg-slate-100 border border-slate-300 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          <ReceiptText className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
                          Invoice
                        </button>
                        {canCrud && (
                          <>
                            <button
                              type="button"
                              onClick={() => openEditModal(inv)}
                              aria-label={`Edit bill ${inv.receiptNo}`}
                              className="p-1.5 text-slate-500 hover:text-naturals-700 hover:bg-naturals-50 border border-transparent hover:border-naturals-200 rounded-lg transition-colors cursor-pointer"
                            >
                              <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeletingBill(inv)}
                              aria-label={`Delete bill ${inv.receiptNo}`}
                              className="p-1.5 text-slate-500 hover:text-red-700 hover:bg-red-50 border border-transparent hover:border-red-200 rounded-lg transition-colors cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            </div>
          </>
        )}
      </div>

      {/* View Saved Receipt Modal */}
      <SavedInvoiceModal
        invoice={viewingInvoice}
        onClose={() => setViewingInvoice(null)}
      />

      {/* Edit Regular Bill Modal (CRUD owners) */}
      {editingBill && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="edit-regular-bill-title"
        >
          <div className="w-full max-w-md bg-white border border-slate-200 rounded-xl shadow-xl overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
              <div>
                <h2
                  id="edit-regular-bill-title"
                  className="font-display text-lg font-semibold text-slate-900"
                >
                  Edit Regular Bill
                </h2>
                <p className="text-xs font-mono text-slate-500 mt-0.5">
                  {editingBill.receiptNo}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingBill(null)}
                aria-label="Close modal"
                className="p-2 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveEdit} className="p-6 space-y-4">
              {editError && (
                <div
                  role="alert"
                  className="p-3 rounded-lg bg-red-50 border border-red-200 text-sm text-red-700"
                >
                  {editError}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label
                    htmlFor="edit-reg-billno"
                    className="block text-sm font-medium text-slate-800 mb-1.5"
                  >
                    Bill No
                  </label>
                  <input
                    id="edit-reg-billno"
                    type="text"
                    value={editReceiptNo}
                    onChange={(e) => setEditReceiptNo(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-sm font-mono text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-naturals-700/20 focus:border-naturals-700"
                  />
                </div>

                <div>
                  <label
                    htmlFor="edit-reg-branch"
                    className="block text-sm font-medium text-slate-800 mb-1.5"
                  >
                    Branch
                  </label>
                  <select
                    id="edit-reg-branch"
                    value={editBranchId}
                    onChange={(e) => setEditBranchId(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-sm text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-naturals-700/20 focus:border-naturals-700 cursor-pointer"
                  >
                    {branches.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label
                    htmlFor="edit-reg-mobile"
                    className="block text-sm font-medium text-slate-800 mb-1.5"
                  >
                    Mobile
                  </label>
                  <input
                    id="edit-reg-mobile"
                    type="tel"
                    inputMode="numeric"
                    maxLength={10}
                    value={editMobileNo}
                    onChange={(e) => {
                      const cleaned = normalizeMobile(e.target.value);
                      setEditMobileNo(cleaned);
                      if (cleaned.length === 10) {
                        const match = customers.find((c) => c.mobileNo === cleaned);
                        if (match && !editCustomerName.trim()) {
                          setEditCustomerName(match.name);
                        }
                      }
                    }}
                    className="w-full px-3.5 py-2.5 text-sm font-mono tabular-nums text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-naturals-700/20 focus:border-naturals-700"
                  />
                </div>

                <div>
                  <label
                    htmlFor="edit-reg-name"
                    className="block text-sm font-medium text-slate-800 mb-1.5"
                  >
                    Customer Name
                  </label>
                  <input
                    id="edit-reg-name"
                    type="text"
                    value={editCustomerName}
                    onChange={(e) => setEditCustomerName(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-sm text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-naturals-700/20 focus:border-naturals-700"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label
                    htmlFor="edit-reg-value"
                    className="block text-sm font-medium text-slate-800 mb-1.5"
                  >
                    Service Value (incl. GST)
                  </label>
                  <div className="relative">
                    <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-sm font-mono text-slate-500 pointer-events-none">
                      ₹
                    </span>
                    <input
                      id="edit-reg-value"
                      type="number"
                      min="1"
                      step="any"
                      value={editServiceValue}
                      onChange={(e) => setEditServiceValue(e.target.value)}
                      className="w-full pl-8 pr-4 py-2.5 text-sm font-mono tabular-nums text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-naturals-700/20 focus:border-naturals-700"
                    />
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="edit-reg-date"
                    className="block text-sm font-medium text-slate-800 mb-1.5"
                  >
                    Date (DD-MM-YY)
                  </label>
                  <DateInputDDMMYY
                    id="edit-reg-date"
                    value={editDate}
                    onChange={setEditDate}
                    ariaLabel="Edit regular bill date"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-3 pt-2 border-t border-slate-200">
                <button
                  type="button"
                  disabled={isSavingEdit}
                  onClick={() => setEditingBill(null)}
                  className="px-4 py-2 text-sm font-medium text-slate-700 bg-white hover:bg-slate-50 border border-slate-300 rounded-lg cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSavingEdit}
                  className="px-5 py-2 text-sm font-medium text-white bg-naturals-700 hover:bg-naturals-800 disabled:opacity-50 rounded-lg cursor-pointer"
                >
                  {isSavingEdit ? 'Saving...' : 'Save Changes'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {deletingBill && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-regular-bill-title"
        >
          <div className="w-full max-w-sm bg-white border border-slate-200 rounded-xl shadow-xl p-6 space-y-4">
            <div>
              <h2
                id="delete-regular-bill-title"
                className="font-display text-base font-semibold text-slate-900"
              >
                Delete regular bill?
              </h2>
              <p className="text-sm text-slate-600 mt-1.5">
                Permanently remove bill{' '}
                <span className="font-mono font-semibold text-slate-900">
                  {deletingBill.receiptNo}
                </span>{' '}
                for {deletingBill.customerName} (
                {formatCurrency(deletingBill.serviceValue)}). This cannot be undone.
              </p>
            </div>
            <div className="flex items-center justify-end gap-3">
              <button
                type="button"
                disabled={isDeleting}
                onClick={() => setDeletingBill(null)}
                className="px-4 py-2 text-sm font-medium text-slate-700 bg-white hover:bg-slate-50 border border-slate-300 rounded-lg cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isDeleting}
                onClick={handleConfirmDelete}
                className="px-4 py-2 text-sm font-medium text-white bg-red-600 hover:bg-red-700 disabled:opacity-50 rounded-lg cursor-pointer"
              >
                {isDeleting ? 'Deleting...' : 'Delete'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Mobile Regular Bill Details Popup */}
      {mobileDetailInvoice && (() => {
        const inv = mobileDetailInvoice;
        const staffTag = resolveStaffTag(inv.createdByName, inv.createdBy, managers, owners);
        return (
          <div
            className="lg:hidden fixed inset-0 z-50 flex items-end bg-slate-950/50"
            role="dialog"
            aria-modal="true"
            aria-labelledby="owner-mobile-reg-detail-title"
            onClick={() => setMobileDetailInvoice(null)}
          >
            <div
              className="w-full bg-white rounded-t-2xl shadow-2xl overflow-hidden pb-[env(safe-area-inset-bottom)]"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <h2
                    id="owner-mobile-reg-detail-title"
                    className="font-display text-base font-semibold text-slate-900 truncate"
                  >
                    {inv.customerName}
                  </h2>
                  <p className="text-xs font-mono tabular-nums text-slate-500 mt-0.5">
                    {inv.customerMobileNo}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setMobileDetailInvoice(null)}
                  aria-label="Close bill details"
                  className="p-2 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg cursor-pointer shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="p-5 space-y-3 text-sm">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <span className="text-[11px] font-medium text-slate-500 block">
                      Date
                    </span>
                    <span className="font-mono text-xs tabular-nums text-slate-900">
                      {formatDateShort(`${inv.date}T12:00:00`)}
                    </span>
                  </div>
                  <div>
                    <span className="text-[11px] font-medium text-slate-500 block">
                      Bill No
                    </span>
                    <span className="font-mono text-xs font-medium text-slate-900">
                      {inv.receiptNo}
                    </span>
                  </div>
                  <div>
                    <span className="text-[11px] font-medium text-slate-500 block">
                      Branch
                    </span>
                    <span className="text-xs text-slate-800">
                      {inv.branchName || '—'}
                    </span>
                  </div>
                  <div>
                    <span className="text-[11px] font-medium text-slate-500 block">
                      Recorded By
                    </span>
                    <span className="text-xs text-slate-800">{staffTag}</span>
                  </div>
                  <div className="col-span-2">
                    <span className="text-[11px] font-medium text-slate-500 block">
                      Service Value (incl. GST)
                    </span>
                    <span className="font-mono text-lg font-semibold tabular-nums text-slate-900">
                      {formatCurrency(inv.serviceValue)}
                    </span>
                  </div>
                </div>

                <div className="pt-3 border-t border-slate-200 flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setMobileDetailInvoice(null);
                      openReceiptPreview(inv);
                    }}
                    className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2.5 text-xs font-medium text-slate-700 bg-white hover:bg-slate-100 border border-slate-300 rounded-lg cursor-pointer"
                  >
                    <ReceiptText className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
                    Invoice
                  </button>
                  {canCrud && (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          setMobileDetailInvoice(null);
                          openEditModal(inv);
                        }}
                        className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2.5 text-xs font-medium text-slate-700 bg-white hover:bg-slate-100 border border-slate-300 rounded-lg cursor-pointer"
                      >
                        <Pencil className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setMobileDetailInvoice(null);
                          setDeletingBill(inv);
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
