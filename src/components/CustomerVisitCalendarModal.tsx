import React, { useEffect, useMemo, useState } from 'react';
import { CalendarDays, ChevronLeft, ChevronRight, Loader2, X } from 'lucide-react';
import { fetchSoldPackagesWithServices } from '../data/firestoreSalonStore';
import {
  formatCurrency,
  formatDateShort,
  formatPackagePayGetLabel,
  getTodayDateInputValue,
  parseDateToYmd,
  resolveStaffTag,
} from '../data/salonStore';
import { ManagerAccount, OwnerAccount, SoldPackage, SoldServiceItem } from '../types/salon';

interface CustomerVisitCalendarModalProps {
  customer: { mobileNo: string; customerName: string } | null;
  soldPackages: SoldPackage[];
  managers: ManagerAccount[];
  owners?: OwnerAccount[];
  onClose: () => void;
}

interface CalendarDayVisit {
  id: string;
  dateYmd: string;
  type: 'service' | 'assigned';
  title: string;
  amount: number;
  receiptNo: string;
  packageLabel: string;
  staffTag: string;
}

const WEEKDAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

function toYmd(year: number, monthIndex: number, day: number): string {
  return `${String(year).padStart(4, '0')}-${String(monthIndex + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export const CustomerVisitCalendarModal: React.FC<CustomerVisitCalendarModalProps> = ({
  customer,
  soldPackages,
  managers,
  owners = [],
  onClose,
}) => {
  const [populatedPackages, setPopulatedPackages] = useState<SoldPackage[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [loadError, setLoadError] = useState('');

  const [viewYear, setViewYear] = useState(() => new Date().getFullYear());
  const [viewMonth, setViewMonth] = useState(() => new Date().getMonth());
  const [selectedDayYmd, setSelectedDayYmd] = useState<string | null>(null);

  const customerPackages = useMemo(() => {
    if (!customer) return [];
    return soldPackages.filter((sp) => sp.customerMobileNo === customer.mobileNo);
  }, [customer, soldPackages]);

  useEffect(() => {
    if (!customer) {
      setPopulatedPackages([]);
      setLoadError('');
      setIsLoading(false);
      setSelectedDayYmd(null);
      return;
    }

    let cancelled = false;
    setIsLoading(true);
    setLoadError('');

    fetchSoldPackagesWithServices(customerPackages)
      .then((items) => {
        if (cancelled) return;
        setPopulatedPackages(items);

        // Focus calendar on most recent service visit or package assignment date
        const allYmds: string[] = [];
        for (const pkg of items) {
          for (const srv of pkg.services) {
            const ymd =
              (srv.date ? parseDateToYmd(srv.date) : null) ||
              parseDateToYmd(pkg.assignedAt);
            if (ymd) allYmds.push(ymd);
          }
          const assignedYmd = parseDateToYmd(pkg.assignedAt);
          if (assignedYmd) allYmds.push(assignedYmd);
        }
        allYmds.sort((a, b) => b.localeCompare(a));
        const latest = allYmds[0] || getTodayDateInputValue();
        const [yr, mo] = latest.split('-').map(Number);
        if (Number.isFinite(yr) && Number.isFinite(mo)) {
          setViewYear(yr);
          setViewMonth(mo - 1);
        }
        setSelectedDayYmd(allYmds[0] ?? null);
      })
      .catch((err) => {
        if (cancelled) return;
        setLoadError(
          err instanceof Error ? err.message : 'Unable to load customer visits.'
        );
      })
      .finally(() => {
        if (!cancelled) {
          setIsLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [customer, customerPackages]);

  const { eventsByDate, sortedVisitDates, totalServiceVisits, totalServiceSpend } =
    useMemo(() => {
      const map = new Map<string, CalendarDayVisit[]>();
      const serviceDateSet = new Set<string>();
      let visitsCount = 0;
      let spendSum = 0;

      const pushEvent = (dateYmd: string, evt: CalendarDayVisit) => {
        const list = map.get(dateYmd) ?? [];
        list.push(evt);
        map.set(dateYmd, list);
      };

      for (const pkg of populatedPackages) {
        const pkgLabel = formatPackagePayGetLabel(
          pkg.packageValue,
          pkg.serviceValue
        );
        const assignedYmd = parseDateToYmd(pkg.assignedAt);

        if (assignedYmd) {
          pushEvent(assignedYmd, {
            id: `assign_${pkg.id}`,
            dateYmd: assignedYmd,
            type: 'assigned',
            title: 'Package Purchased / Assigned',
            amount: pkg.packageValue,
            receiptNo: pkg.receiptNo,
            packageLabel: pkgLabel,
            staffTag: resolveStaffTag(pkg.createdByName, pkg.createdBy, managers, owners),
          });
        }

        pkg.services.forEach((srv: SoldServiceItem, idx: number) => {
          const ymd =
            (srv.date ? parseDateToYmd(srv.date) : null) ||
            assignedYmd ||
            getTodayDateInputValue();
          serviceDateSet.add(ymd);
          visitsCount += 1;
          spendSum += Number.isFinite(srv.priceInclGst) ? srv.priceInclGst : 0;

          const addedBy = resolveStaffTag(
            srv.createdByName,
            srv.createdBy,
            managers,
            owners
          );
          const editedBy =
            srv.updatedBy || srv.updatedByName
              ? resolveStaffTag(srv.updatedByName, srv.updatedBy, managers, owners)
              : '';
          const staffTag =
            editedBy && editedBy !== '—' && editedBy !== addedBy
              ? `${addedBy} (edited by ${editedBy})`
              : addedBy;

          pushEvent(ymd, {
            id: srv.id || `srv_${pkg.id}_${idx}`,
            dateYmd: ymd,
            type: 'service',
            title: srv.serviceName || 'Service Visit',
            amount: srv.priceInclGst,
            receiptNo: pkg.receiptNo,
            packageLabel: pkgLabel,
            staffTag,
          });
        });
      }

      const sortedDates = Array.from(map.keys()).sort((a, b) =>
        b.localeCompare(a)
      );

      return {
        eventsByDate: map,
        sortedVisitDates: sortedDates,
        totalServiceVisits: visitsCount,
        totalServiceSpend: spendSum,
        uniqueServiceDays: serviceDateSet.size,
      };
    }, [populatedPackages, managers, owners]);

  if (!customer) return null;

  const todayYmd = getTodayDateInputValue();
  const firstDayWeekday = new Date(viewYear, viewMonth, 1).getDay();
  const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();

  const calendarCells: (number | null)[] = [];
  for (let i = 0; i < firstDayWeekday; i += 1) {
    calendarCells.push(null);
  }
  for (let d = 1; d <= daysInMonth; d += 1) {
    calendarCells.push(d);
  }
  while (calendarCells.length % 7 !== 0) {
    calendarCells.push(null);
  }

  const handlePrevMonth = () => {
    if (viewMonth === 0) {
      setViewYear((y) => y - 1);
      setViewMonth(11);
    } else {
      setViewMonth((m) => m - 1);
    }
  };

  const handleNextMonth = () => {
    if (viewMonth === 11) {
      setViewYear((y) => y + 1);
      setViewMonth(0);
    } else {
      setViewMonth((m) => m + 1);
    }
  };

  const handleJumpToDate = (ymd: string) => {
    const [yr, mo] = ymd.split('-').map(Number);
    if (Number.isFinite(yr) && Number.isFinite(mo)) {
      setViewYear(yr);
      setViewMonth(mo - 1);
    }
    setSelectedDayYmd(ymd);
  };

  const selectedDayEvents = selectedDayYmd
    ? eventsByDate.get(selectedDayYmd) ?? []
    : [];

  const serviceDaysCount = Array.from(eventsByDate.values()).filter((list) =>
    list.some((e) => e.type === 'service')
  ).length;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="customer-calendar-title"
    >
      <div className="w-full max-w-4xl bg-white border border-slate-200 rounded-xl shadow-xl overflow-hidden flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <span className="inline-flex items-center justify-center w-9 h-9 rounded-lg bg-naturals-50 border border-naturals-200 text-naturals-700 shrink-0">
              <CalendarDays className="w-4 h-4" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <p className="text-xs font-mono tabular-nums text-slate-500">
                Mobile {customer.mobileNo}
              </p>
              <h2
                id="customer-calendar-title"
                className="font-display text-lg font-semibold text-slate-900 truncate"
              >
                {customer.customerName} — Salon Visit Calendar
              </h2>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="p-2 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-6 space-y-5 overflow-y-auto flex-1">
          {/* Customer Visit Summary Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-4 bg-slate-50 border border-slate-200 rounded-lg divide-y sm:divide-y-0 sm:divide-x divide-slate-200">
            <div className="p-3.5">
              <p className="text-xs text-slate-500">Service Visit Days</p>
              <p className="text-lg font-mono font-semibold tabular-nums text-naturals-700 mt-0.5">
                {isLoading ? '…' : serviceDaysCount}
              </p>
            </div>
            <div className="p-3.5">
              <p className="text-xs text-slate-500">Total Service Entries</p>
              <p className="text-lg font-mono font-semibold tabular-nums text-slate-900 mt-0.5">
                {isLoading ? '…' : totalServiceVisits}
              </p>
            </div>
            <div className="p-3.5">
              <p className="text-xs text-slate-500">Total Packages</p>
              <p className="text-lg font-mono font-semibold tabular-nums text-slate-900 mt-0.5">
                {customerPackages.length}
              </p>
            </div>
            <div className="p-3.5">
              <p className="text-xs text-slate-500">Total Services Availed</p>
              <p className="text-lg font-mono font-semibold tabular-nums text-slate-900 mt-0.5">
                {isLoading ? '…' : formatCurrency(totalServiceSpend)}
              </p>
            </div>
          </div>

          {isLoading ? (
            <div className="py-14 px-4 text-center border border-slate-200 rounded-lg bg-slate-50 flex flex-col items-center gap-2">
              <Loader2
                className="w-6 h-6 text-naturals-700 animate-spin"
                aria-hidden="true"
              />
              <p className="text-xs text-slate-500">
                Loading salon visit dates across customer packages…
              </p>
            </div>
          ) : loadError ? (
            <div className="p-4 border border-red-200 rounded-lg bg-red-50 text-sm text-red-700">
              {loadError}
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
              {/* Calendar Grid */}
              <div className="lg:col-span-7 border border-slate-200 rounded-xl overflow-hidden bg-white">
                <div className="px-4 py-3 border-b border-slate-200 bg-slate-50 flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={handlePrevMonth}
                    aria-label="Previous month"
                    className="p-1.5 text-slate-600 hover:text-slate-900 hover:bg-white border border-transparent hover:border-slate-300 rounded-lg transition-colors cursor-pointer"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>

                  <h3 className="font-display text-sm font-semibold text-slate-900 tabular-nums">
                    {MONTH_NAMES[viewMonth]} {viewYear}
                  </h3>

                  <button
                    type="button"
                    onClick={handleNextMonth}
                    aria-label="Next month"
                    className="p-1.5 text-slate-600 hover:text-slate-900 hover:bg-white border border-transparent hover:border-slate-300 rounded-lg transition-colors cursor-pointer"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>

                {/* Weekday Headers */}
                <div className="grid grid-cols-7 border-b border-slate-200 bg-white text-center">
                  {WEEKDAY_LABELS.map((wd) => (
                    <div
                      key={wd}
                      className="py-2 text-[11px] font-medium text-slate-500"
                    >
                      {wd}
                    </div>
                  ))}
                </div>

                {/* Day Cells */}
                <div className="grid grid-cols-7 divide-x divide-y divide-slate-100">
                  {calendarCells.map((dayNum, idx) => {
                    if (dayNum === null) {
                      return (
                        <div
                          key={`empty_${idx}`}
                          className="min-h-[60px] bg-slate-50/50"
                        />
                      );
                    }

                    const cellYmd = toYmd(viewYear, viewMonth, dayNum);
                    const dayEvents = eventsByDate.get(cellYmd) ?? [];
                    const serviceEvents = dayEvents.filter(
                      (e) => e.type === 'service'
                    );
                    const assignedEvents = dayEvents.filter(
                      (e) => e.type === 'assigned'
                    );
                    const hasServiceVisit = serviceEvents.length > 0;
                    const hasAssigned = assignedEvents.length > 0;
                    const isSelected = selectedDayYmd === cellYmd;
                    const isToday = todayYmd === cellYmd;
                    const dayServiceSum = serviceEvents.reduce(
                      (s, e) => s + e.amount,
                      0
                    );

                    return (
                      <button
                        key={cellYmd}
                        type="button"
                        onClick={() => setSelectedDayYmd(cellYmd)}
                        className={`min-h-[60px] p-1.5 flex flex-col items-start justify-between text-left transition-colors cursor-pointer ${
                          isSelected
                            ? 'bg-naturals-700 text-white'
                            : hasServiceVisit
                            ? 'bg-naturals-50 hover:bg-naturals-100 text-naturals-950'
                            : hasAssigned
                            ? 'bg-emerald-50 hover:bg-emerald-100 text-emerald-950'
                            : 'bg-white hover:bg-slate-50 text-slate-700'
                        } ${isToday && !isSelected ? 'ring-1 ring-inset ring-naturals-500' : ''}`}
                      >
                        <span
                          className={`text-xs font-mono tabular-nums font-semibold ${
                            isSelected
                              ? 'text-white'
                              : hasServiceVisit
                              ? 'text-naturals-800'
                              : 'text-slate-700'
                          }`}
                        >
                          {dayNum}
                        </span>

                        {hasServiceVisit ? (
                          <span
                            className={`text-[10px] font-mono tabular-nums leading-tight truncate w-full ${
                              isSelected ? 'text-naturals-100' : 'text-naturals-700 font-medium'
                            }`}
                          >
                            {dayServiceSum > 0
                              ? formatCurrency(dayServiceSum)
                              : `${serviceEvents.length} visit`}
                          </span>
                        ) : hasAssigned ? (
                          <span
                            className={`text-[10px] font-medium leading-tight truncate w-full ${
                              isSelected ? 'text-naturals-100' : 'text-emerald-700'
                            }`}
                          >
                            Joined
                          </span>
                        ) : null}
                      </button>
                    );
                  })}
                </div>

                {/* Legend */}
                <div className="px-4 py-2.5 border-t border-slate-200 bg-slate-50 flex flex-wrap items-center gap-4 text-[11px] text-slate-600">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-3 h-3 rounded-xs bg-naturals-100 border border-naturals-300 inline-block" />
                    Service Visit
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-3 h-3 rounded-xs bg-emerald-50 border border-emerald-300 inline-block" />
                    Package Assigned
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-3 h-3 rounded-xs bg-naturals-700 inline-block" />
                    Selected Day
                  </span>
                </div>
              </div>

              {/* Selected Day & All Visit Dates Panel */}
              <div className="lg:col-span-5 space-y-4 flex flex-col">
                <div className="border border-slate-200 rounded-xl p-4 bg-white">
                  <p className="text-xs font-medium text-slate-500">
                    {selectedDayYmd
                      ? `Activity on ${formatDateShort(selectedDayYmd)}`
                      : 'Select a date on the calendar'}
                  </p>

                  {selectedDayEvents.length === 0 ? (
                    <p className="text-xs text-slate-500 mt-2">
                      No salon visits or package purchases recorded on this date.
                    </p>
                  ) : (
                    <div className="mt-3 space-y-2.5">
                      {selectedDayEvents.map((evt) => (
                        <div
                          key={evt.id}
                          className="p-3 rounded-lg bg-slate-50 border border-slate-200 space-y-1"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <span className="text-xs font-semibold text-slate-900">
                              {evt.title}
                            </span>
                            <span className="text-xs font-mono font-semibold tabular-nums text-naturals-700 shrink-0">
                              {formatCurrency(evt.amount)}
                            </span>
                          </div>
                          <p className="text-[11px] font-mono text-slate-500">
                            {evt.receiptNo} · {evt.packageLabel}
                          </p>
                          <p className="text-[11px] text-slate-600">
                            Staff: {evt.staffTag}
                          </p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* All Visit Dates Quick Jump */}
                <div className="border border-slate-200 rounded-xl p-4 bg-white flex-1">
                  <h4 className="text-xs font-semibold text-slate-800 mb-2.5">
                    All Visit & Package Dates ({sortedVisitDates.length})
                  </h4>
                  {sortedVisitDates.length === 0 ? (
                    <p className="text-xs text-slate-500">No dated records yet.</p>
                  ) : (
                    <div className="max-h-52 overflow-y-auto divide-y divide-slate-100">
                      {sortedVisitDates.map((ymd) => {
                        const list = eventsByDate.get(ymd) ?? [];
                        const serviceList = list.filter(
                          (e) => e.type === 'service'
                        );
                        const daySum = serviceList.reduce(
                          (s, e) => s + e.amount,
                          0
                        );
                        const activeBtn = selectedDayYmd === ymd;

                        return (
                          <button
                            key={ymd}
                            type="button"
                            onClick={() => handleJumpToDate(ymd)}
                            className={`w-full py-2 px-2.5 flex items-center justify-between gap-2 text-left rounded-md transition-colors cursor-pointer ${
                              activeBtn
                                ? 'bg-naturals-50 text-naturals-900'
                                : 'hover:bg-slate-50 text-slate-700'
                            }`}
                          >
                            <span className="font-mono text-xs tabular-nums font-medium">
                              {formatDateShort(ymd)}
                            </span>
                            <span className="text-xs text-slate-500 tabular-nums">
                              {serviceList.length > 0
                                ? `${serviceList.length} visit${serviceList.length > 1 ? 's' : ''} · ${formatCurrency(daySum)}`
                                : 'Package assigned'}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex justify-end px-6 py-4 border-t border-slate-200 bg-slate-50 shrink-0">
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
  );
};
