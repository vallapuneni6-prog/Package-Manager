import React, { useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { formatDateShort, getTodayDateInputValue } from '../data/salonStore';

interface CalendarPanelProps {
  value: string; // '' or 'YYYY-MM-DD'
  onSelectDate: (ymd: string) => void;
  onClear?: () => void;
  onClose: () => void;
  ariaLabel?: string;
  isModal?: boolean;
  panelRef?: React.RefObject<HTMLDivElement | null>;
}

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

const WEEKDAY_LABELS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];

function toYmd(year: number, monthIndex: number, day: number): string {
  const y = String(year).padStart(4, '0');
  const m = String(monthIndex + 1).padStart(2, '0');
  const d = String(day).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function parseViewFromYmd(ymd: string): { year: number; month: number } {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd);
  if (match) {
    return {
      year: Number(match[1]),
      month: Math.max(0, Math.min(11, Number(match[2]) - 1)),
    };
  }
  const now = new Date();
  return { year: now.getFullYear(), month: now.getMonth() };
}

export const CalendarPanel: React.FC<CalendarPanelProps> = ({
  value,
  onSelectDate,
  onClear,
  onClose,
  ariaLabel = 'Select date',
  isModal = false,
  panelRef,
}) => {
  const todayYmd = getTodayDateInputValue();
  const initialView = parseViewFromYmd(value || todayYmd);
  const [viewYear, setViewYear] = useState(initialView.year);
  const [viewMonth, setViewMonth] = useState(initialView.month);

  const yearOptions = useMemo(() => {
    const currentYear = new Date().getFullYear();
    const minYear = Math.min(2020, currentYear - 5, viewYear);
    const maxYear = Math.max(currentYear + 1, viewYear);
    const list: number[] = [];
    for (let y = maxYear; y >= minYear; y -= 1) {
      list.push(y);
    }
    return list;
  }, [viewYear]);

  const calendarDays = useMemo(() => {
    const firstDayOfMonth = new Date(viewYear, viewMonth, 1).getDay();
    const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
    const daysInPrevMonth = new Date(viewYear, viewMonth, 0).getDate();

    const cells: Array<{ ymd: string; day: number; inCurrentMonth: boolean }> = [];

    for (let i = firstDayOfMonth - 1; i >= 0; i -= 1) {
      const prevDate = new Date(viewYear, viewMonth - 1, daysInPrevMonth - i);
      cells.push({
        ymd: toYmd(prevDate.getFullYear(), prevDate.getMonth(), prevDate.getDate()),
        day: prevDate.getDate(),
        inCurrentMonth: false,
      });
    }

    for (let day = 1; day <= daysInMonth; day += 1) {
      cells.push({
        ymd: toYmd(viewYear, viewMonth, day),
        day,
        inCurrentMonth: true,
      });
    }

    const trailing = cells.length % 7 === 0 ? 0 : 7 - (cells.length % 7);
    for (let day = 1; day <= trailing; day += 1) {
      const nextDate = new Date(viewYear, viewMonth + 1, day);
      cells.push({
        ymd: toYmd(nextDate.getFullYear(), nextDate.getMonth(), nextDate.getDate()),
        day: nextDate.getDate(),
        inCurrentMonth: false,
      });
    }

    return cells;
  }, [viewYear, viewMonth]);

  const goPrevMonth = () => {
    if (viewMonth === 0) {
      setViewMonth(11);
      setViewYear((y) => y - 1);
    } else {
      setViewMonth((m) => m - 1);
    }
  };

  const goNextMonth = () => {
    if (viewMonth === 11) {
      setViewMonth(0);
      setViewYear((y) => y + 1);
    } else {
      setViewMonth((m) => m + 1);
    }
  };

  return (
    <div
      ref={panelRef}
      role="dialog"
      aria-modal={isModal ? 'true' : undefined}
      aria-label={ariaLabel}
      onClick={(e) => e.stopPropagation()}
      className="w-full max-w-[312px] sm:w-[304px] bg-white border border-slate-200 rounded-xl shadow-xl p-3.5 select-none"
    >
      {/* Header: Prev / Month & Year / Next */}
      <div className="flex items-center justify-between gap-1.5 mb-3">
        <button
          type="button"
          onClick={goPrevMonth}
          aria-label="Previous month"
          className="p-1.5 rounded-lg text-slate-600 hover:text-slate-900 hover:bg-slate-100 transition-colors cursor-pointer shrink-0"
        >
          <ChevronLeft className="w-4 h-4" aria-hidden="true" />
        </button>

        <div className="flex items-center justify-center gap-1.5 flex-1 min-w-0">
          <select
            value={viewMonth}
            onChange={(e) => setViewMonth(Number(e.target.value))}
            aria-label="Select month"
            className="min-w-0 flex-1 px-2 py-1 text-xs sm:text-sm font-semibold text-slate-900 bg-slate-50 border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-naturals-700/20 focus:border-naturals-700 cursor-pointer"
          >
            {MONTH_NAMES.map((name, idx) => (
              <option key={name} value={idx}>
                {name}
              </option>
            ))}
          </select>

          <select
            value={viewYear}
            onChange={(e) => setViewYear(Number(e.target.value))}
            aria-label="Select year"
            className="shrink-0 px-2 py-1 text-xs sm:text-sm font-semibold font-mono tabular-nums text-slate-900 bg-slate-50 border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-naturals-700/20 focus:border-naturals-700 cursor-pointer"
          >
            {yearOptions.map((yr) => (
              <option key={yr} value={yr}>
                {yr}
              </option>
            ))}
          </select>
        </div>

        <button
          type="button"
          onClick={goNextMonth}
          aria-label="Next month"
          className="p-1.5 rounded-lg text-slate-600 hover:text-slate-900 hover:bg-slate-100 transition-colors cursor-pointer shrink-0"
        >
          <ChevronRight className="w-4 h-4" aria-hidden="true" />
        </button>
      </div>

      {/* Weekday Labels */}
      <div className="grid grid-cols-7 gap-0.5 mb-1">
        {WEEKDAY_LABELS.map((label) => (
          <div
            key={label}
            className="h-7 flex items-center justify-center text-[11px] font-semibold text-slate-400 uppercase tracking-wide"
          >
            {label}
          </div>
        ))}
      </div>

      {/* Days Grid */}
      <div className="grid grid-cols-7 gap-0.5">
        {calendarDays.map((cell) => {
          const isSelected = value === cell.ymd;
          const isToday = todayYmd === cell.ymd;
          return (
            <button
              key={cell.ymd}
              type="button"
              onClick={() => onSelectDate(cell.ymd)}
              aria-label={formatDateShort(`${cell.ymd}T12:00:00`)}
              aria-pressed={isSelected}
              className={`h-9 w-full rounded-lg text-xs font-mono tabular-nums transition-colors cursor-pointer flex items-center justify-center ${
                isSelected
                  ? 'bg-naturals-700 text-white font-semibold shadow-xs hover:bg-naturals-800'
                  : isToday
                  ? 'border border-naturals-700/60 bg-naturals-50/70 text-naturals-900 font-semibold hover:bg-naturals-100'
                  : cell.inCurrentMonth
                  ? 'text-slate-800 hover:bg-slate-100 font-medium'
                  : 'text-slate-400 hover:bg-slate-50'
              }`}
            >
              {cell.day}
            </button>
          );
        })}
      </div>

      {/* Footer Actions */}
      <div className="flex items-center justify-between gap-2 mt-3 pt-2.5 border-t border-slate-200">
        <button
          type="button"
          onClick={() => onSelectDate(getTodayDateInputValue())}
          className="px-2.5 py-1.5 text-xs font-semibold text-naturals-700 hover:text-naturals-900 hover:bg-naturals-50 rounded-md transition-colors cursor-pointer"
        >
          Today
        </button>

        <div className="flex items-center gap-1.5">
          {onClear && value && (
            <button
              type="button"
              onClick={onClear}
              className="px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-md transition-colors cursor-pointer"
            >
              Clear
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-md transition-colors cursor-pointer"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};
