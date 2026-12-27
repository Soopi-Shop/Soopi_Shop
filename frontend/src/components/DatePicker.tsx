import { useEffect, useId, useRef, useState } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent } from 'react';
import { formatDisplayDate, formatIsoDateUtc } from '../lib/dashboard';
import { guardParentDialogCancel } from '../lib/dialogGuard';

export interface DatePickerProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
  min?: string;
  max?: string;
  today?: string;
  placeholder?: string;
  hideLabel?: boolean;
  className?: string;
  triggerClassName?: string;
  popupStrategy?: 'absolute' | 'fixed';
}

const WEEKDAYS = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'] as const;
const DAY_MS = 86_400_000;
const VIEWPORT_PADDING = 12;
const POPUP_MAX_WIDTH = 272;
const POPUP_GAP = 6;
const POPUP_ESTIMATED_HEIGHT = 340;

interface PopupPosition {
  left: number;
  width: number;
}

interface FixedPopupPosition {
  left: number;
  width: number;
  top?: number;
  bottom?: number;
  maxHeight?: number;
}

function computeCalendarPosition(wrapper: HTMLElement | null): PopupPosition {
  const viewportWidth = document.documentElement.clientWidth;
  if (!wrapper || viewportWidth <= 0) {
    return { left: 0, width: POPUP_MAX_WIDTH };
  }

  const width = Math.max(0, Math.min(POPUP_MAX_WIDTH, viewportWidth - VIEWPORT_PADDING * 2));
  const wrapperLeft = wrapper.getBoundingClientRect().left;
  const maxViewportLeft = viewportWidth - VIEWPORT_PADDING - width;
  const clampedViewportLeft = Math.max(VIEWPORT_PADDING, Math.min(wrapperLeft, maxViewportLeft));

  return {
    left: clampedViewportLeft - wrapperLeft,
    width,
  };
}

function computeFixedCalendarPosition(trigger: HTMLElement | null): FixedPopupPosition {
  const viewportWidth = document.documentElement.clientWidth;
  const viewportHeight = document.documentElement.clientHeight;
  if (!trigger || viewportWidth <= 0) {
    return { left: 0, width: POPUP_MAX_WIDTH, top: 0 };
  }

  const width = Math.max(0, Math.min(POPUP_MAX_WIDTH, viewportWidth - VIEWPORT_PADDING * 2));
  const rect = trigger.getBoundingClientRect();
  const maxViewportLeft = viewportWidth - VIEWPORT_PADDING - width;
  const left = Math.max(VIEWPORT_PADDING, Math.min(rect.left, maxViewportLeft));

  if (viewportHeight <= 0) {
    return { left, width, top: rect.bottom + POPUP_GAP };
  }

  const spaceBelow = viewportHeight - rect.bottom - VIEWPORT_PADDING;
  const spaceAbove = rect.top - VIEWPORT_PADDING;
  if (spaceBelow < POPUP_ESTIMATED_HEIGHT && spaceAbove > spaceBelow) {
    return {
      left,
      width,
      bottom: viewportHeight - rect.top + POPUP_GAP,
      maxHeight: Math.max(160, spaceAbove - POPUP_GAP),
    };
  }

  return {
    left,
    width,
    top: rect.bottom + POPUP_GAP,
    maxHeight: Math.max(160, spaceBelow - POPUP_GAP),
  };
}

interface ParsedUtcDate {
  year: number;
  monthIndex: number;
  day: number;
}

function parseIsoUtc(iso: string): ParsedUtcDate | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return null;
  const [year, month, day] = iso.split('-').map(Number);
  const dt = new Date(Date.UTC(year, month - 1, day));
  if (dt.getUTCFullYear() !== year || dt.getUTCMonth() !== month - 1 || dt.getUTCDate() !== day) {
    return null;
  }
  return { year, monthIndex: month - 1, day };
}

function toIsoUtc(year: number, monthIndex: number, day: number): string {
  return formatIsoDateUtc(new Date(Date.UTC(year, monthIndex, day)));
}

function daysInMonthUtc(year: number, monthIndex: number): number {
  return new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();
}

function addDaysUtc(iso: string, deltaDays: number): string {
  const time = Date.parse(`${iso}T00:00:00Z`);
  return formatIsoDateUtc(new Date(time + deltaDays * DAY_MS));
}

function addMonthsUtc(iso: string, deltaMonths: number): string {
  const parsed = parseIsoUtc(iso);
  if (!parsed) return iso;
  const targetFirst = new Date(Date.UTC(parsed.year, parsed.monthIndex + deltaMonths, 1));
  const targetYear = targetFirst.getUTCFullYear();
  const targetMonthIndex = targetFirst.getUTCMonth();
  const clampedDay = Math.min(parsed.day, daysInMonthUtc(targetYear, targetMonthIndex));
  return toIsoUtc(targetYear, targetMonthIndex, clampedDay);
}

function isDateDisabled(iso: string, min?: string, max?: string): boolean {
  if (min && iso < min) return true;
  if (max && iso > max) return true;
  return false;
}

function resolveInitialFocusDate(value: string, todayIso: string, min?: string, max?: string): string {
  if (value && parseIsoUtc(value)) return value;
  if (!isDateDisabled(todayIso, min, max)) return todayIso;
  if (max && parseIsoUtc(max) && todayIso > max) return max;
  if (min && parseIsoUtc(min) && todayIso < min) return min;
  return todayIso;
}

export function DatePicker({
  label,
  value,
  onChange,
  min,
  max,
  today,
  placeholder,
  hideLabel = false,
  className,
  triggerClassName,
  popupStrategy = 'absolute',
}: DatePickerProps) {
  const triggerId = useId();
  const dialogId = useId();
  const valueId = useId();
  const wrapperRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const dayButtonRefs = useRef<Map<string, HTMLButtonElement>>(new Map());
  const shouldFocusDayRef = useRef(false);

  const [fallbackToday] = useState(() => formatIsoDateUtc(new Date()));
  const resolvedToday = today && parseIsoUtc(today) ? today : fallbackToday;
  const initialDate = resolveInitialFocusDate(value, resolvedToday, min, max);
  const initialParsed = parseIsoUtc(initialDate) ?? { year: 2026, monthIndex: 0, day: 1 };

  const [open, setOpen] = useState(false);
  const [popupPosition, setPopupPosition] = useState<PopupPosition>({ left: 0, width: POPUP_MAX_WIDTH });
  const [fixedPosition, setFixedPosition] = useState<FixedPopupPosition>({ left: 0, width: POPUP_MAX_WIDTH, top: 0 });
  const [viewYear, setViewYear] = useState(initialParsed.year);
  const [viewMonth, setViewMonth] = useState(initialParsed.monthIndex);
  const [focusedDate, setFocusedDate] = useState(initialDate);

  const isTodayDisabled = isDateDisabled(resolvedToday, min, max);

  useEffect(() => {
    if (!open) return;

    function handleDocumentMouseDown(event: MouseEvent) {
      if (wrapperRef.current && !wrapperRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    }

    function handleDocumentKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        guardParentDialogCancel(wrapperRef.current);
        setOpen(false);
        triggerRef.current?.focus();
      }
    }

    function handleWindowResize() {
      if (popupStrategy === 'fixed') {
        setFixedPosition(computeFixedCalendarPosition(triggerRef.current));
      } else {
        setPopupPosition(computeCalendarPosition(wrapperRef.current));
      }
    }

    const parentDialog = wrapperRef.current?.closest('dialog') ?? null;
    function handleDialogCancel(event: Event) {
      event.preventDefault();
      setOpen(false);
      triggerRef.current?.focus();
    }

    document.addEventListener('mousedown', handleDocumentMouseDown);
    document.addEventListener('keydown', handleDocumentKeyDown);
    window.addEventListener('resize', handleWindowResize);
    if (popupStrategy === 'fixed') {
      window.addEventListener('scroll', handleWindowResize, true);
    }
    parentDialog?.addEventListener('cancel', handleDialogCancel, { capture: true });
    return () => {
      document.removeEventListener('mousedown', handleDocumentMouseDown);
      document.removeEventListener('keydown', handleDocumentKeyDown);
      window.removeEventListener('resize', handleWindowResize);
      if (popupStrategy === 'fixed') {
        window.removeEventListener('scroll', handleWindowResize, true);
      }
      parentDialog?.removeEventListener('cancel', handleDialogCancel, { capture: true });
    };
  }, [open, popupStrategy]);

  useEffect(() => {
    if (!open || !shouldFocusDayRef.current) return;
    shouldFocusDayRef.current = false;

    const targetButton = dayButtonRefs.current.get(focusedDate);
    if (targetButton && !targetButton.disabled) {
      targetButton.focus();
      return;
    }

    for (const button of dayButtonRefs.current.values()) {
      if (!button.disabled) {
        button.focus();
        return;
      }
    }
    dialogRef.current?.focus();
  }, [open, focusedDate, viewYear, viewMonth]);

  function openCalendar() {
    const startIso = resolveInitialFocusDate(value, resolvedToday, min, max);
    const parsed = parseIsoUtc(startIso) ?? initialParsed;
    if (popupStrategy === 'fixed') {
      setFixedPosition(computeFixedCalendarPosition(triggerRef.current));
    } else {
      setPopupPosition(computeCalendarPosition(wrapperRef.current));
    }
    setViewYear(parsed.year);
    setViewMonth(parsed.monthIndex);
    setFocusedDate(startIso);
    shouldFocusDayRef.current = true;
    setOpen(true);
  }

  function closeAndFocusTrigger() {
    setOpen(false);
    triggerRef.current?.focus();
  }

  function handleToggle() {
    if (open) {
      closeAndFocusTrigger();
    } else {
      openCalendar();
    }
  }

  function selectDate(iso: string) {
    if (isDateDisabled(iso, min, max)) return;
    onChange(iso);
    closeAndFocusTrigger();
  }

  function shiftMonth(deltaMonths: number) {
    const nextFirst = new Date(Date.UTC(viewYear, viewMonth + deltaMonths, 1));
    const nextYear = nextFirst.getUTCFullYear();
    const nextMonth = nextFirst.getUTCMonth();
    const currentDay = parseIsoUtc(focusedDate)?.day ?? 1;
    const clampedDay = Math.min(currentDay, daysInMonthUtc(nextYear, nextMonth));
    setViewYear(nextYear);
    setViewMonth(nextMonth);
    setFocusedDate(toIsoUtc(nextYear, nextMonth, clampedDay));
  }

  function moveFocusTo(nextIso: string, allowDisabledMonthChange: boolean) {
    const parsed = parseIsoUtc(nextIso);
    if (!parsed) return;
    if (!allowDisabledMonthChange && isDateDisabled(nextIso, min, max)) {
      return;
    }
    setViewYear(parsed.year);
    setViewMonth(parsed.monthIndex);
    setFocusedDate(nextIso);
    shouldFocusDayRef.current = true;
  }

  function handleDialogKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      event.nativeEvent.stopPropagation();
      guardParentDialogCancel(wrapperRef.current);
      closeAndFocusTrigger();
    }
  }

  function handleGridKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    switch (event.key) {
      case 'ArrowLeft':
        event.preventDefault();
        moveFocusTo(addDaysUtc(focusedDate, -1), false);
        break;
      case 'ArrowRight':
        event.preventDefault();
        moveFocusTo(addDaysUtc(focusedDate, 1), false);
        break;
      case 'ArrowUp':
        event.preventDefault();
        moveFocusTo(addDaysUtc(focusedDate, -7), false);
        break;
      case 'ArrowDown':
        event.preventDefault();
        moveFocusTo(addDaysUtc(focusedDate, 7), false);
        break;
      case 'PageUp':
        event.preventDefault();
        moveFocusTo(addMonthsUtc(focusedDate, -1), true);
        break;
      case 'PageDown':
        event.preventDefault();
        moveFocusTo(addMonthsUtc(focusedDate, 1), true);
        break;
      default:
        break;
    }
  }

  function handleDayKeyDown(event: ReactKeyboardEvent<HTMLButtonElement>, iso: string, disabled: boolean) {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      if (!disabled) {
        selectDate(iso);
      }
    }
  }

  const totalDays = daysInMonthUtc(viewYear, viewMonth);
  const firstWeekdayUtc = new Date(Date.UTC(viewYear, viewMonth, 1)).getUTCDay();
  const leadingEmpty = (firstWeekdayUtc + 6) % 7;

  const days = Array.from({ length: totalDays }, (_, index) => {
    const day = index + 1;
    const iso = toIsoUtc(viewYear, viewMonth, day);
    return {
      day,
      iso,
      disabled: isDateDisabled(iso, min, max),
    };
  });

  const activeTabStop = days.some((d) => d.iso === focusedDate && !d.disabled)
    ? focusedDate
    : (days.find((d) => !d.disabled)?.iso ?? '');

  const popupStyle = popupStrategy === 'fixed'
    ? {
        left: `${fixedPosition.left}px`,
        width: `${fixedPosition.width}px`,
        ...(fixedPosition.top !== undefined ? { top: `${fixedPosition.top}px` } : {}),
        ...(fixedPosition.bottom !== undefined ? { bottom: `${fixedPosition.bottom}px` } : {}),
        ...(fixedPosition.maxHeight !== undefined ? { maxHeight: `${fixedPosition.maxHeight}px` } : {}),
      }
    : { left: `${popupPosition.left}px`, width: `${popupPosition.width}px` };

  const popupClassName = popupStrategy === 'fixed'
    ? 'fixed z-50 overflow-y-auto rounded-2xl border border-zinc-200 bg-white p-3 shadow-lg focus:outline-none'
    : 'absolute top-full z-40 mt-1.5 rounded-2xl border border-zinc-200 bg-white p-3 shadow-lg focus:outline-none';

  return (
    <div ref={wrapperRef} className={className ? `relative flex flex-col ${className}` : 'relative flex flex-col'}>
      {!hideLabel && (
        <label htmlFor={triggerId} className="text-xs font-semibold text-zinc-600">
          {label}
        </label>
      )}

      <button
        id={triggerId}
        ref={triggerRef}
        type="button"
        aria-label={label}
        aria-describedby={valueId}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? dialogId : undefined}
        onClick={handleToggle}
        className={
          triggerClassName
          ?? 'mt-1 inline-flex min-w-[140px] items-center justify-between gap-2 rounded-xl border border-zinc-200 bg-white px-3 py-1.5 text-xs font-medium text-zinc-900 transition hover:border-zinc-400 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-zinc-900'
        }
      >
        <span id={valueId} className={value ? 'tabular-nums text-zinc-900' : 'tabular-nums text-zinc-400'}>
          {value ? formatDisplayDate(value) : (placeholder ?? 'dd/mm/yyyy')}
        </span>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-4 w-4 shrink-0 text-zinc-500" aria-hidden="true">
          <rect x="3" y="4" width="18" height="18" rx="2" />
          <path d="M16 2v4M8 2v4M3 10h18" />
        </svg>
      </button>

      {open && (
        <div
          ref={dialogRef}
          id={dialogId}
          role="dialog"
          aria-modal="false"
          aria-label={`Chọn ${label.toLowerCase()}`}
          tabIndex={-1}
          onKeyDown={handleDialogKeyDown}
          style={popupStyle}
          className={popupClassName}
        >
          <div className="mb-2.5 flex items-center justify-between gap-1">
            <button
              type="button"
              aria-label="Tháng trước"
              onClick={() => shiftMonth(-1)}
              className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-zinc-600 transition hover:bg-zinc-100 hover:text-zinc-950"
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-4 w-4" aria-hidden="true">
                <path strokeLinecap="round" strokeLinejoin="round" d="m15 18-6-6 6-6" />
              </svg>
            </button>

            <span className="text-sm font-semibold text-zinc-900">
              {`Tháng ${viewMonth + 1}, ${viewYear}`}
            </span>

            <button
              type="button"
              aria-label="Tháng sau"
              onClick={() => shiftMonth(1)}
              className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-zinc-600 transition hover:bg-zinc-100 hover:text-zinc-950"
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-4 w-4" aria-hidden="true">
                <path strokeLinecap="round" strokeLinejoin="round" d="m9 18 6-6-6-6" />
              </svg>
            </button>
          </div>

          <div className="mb-1 grid grid-cols-7 gap-1 text-center text-[11px] font-semibold text-zinc-500">
            {WEEKDAYS.map((dayName) => (
              <span key={dayName} className="py-1">
                {dayName}
              </span>
            ))}
          </div>

          <div className="grid grid-cols-7 gap-1" onKeyDown={handleGridKeyDown}>
            {Array.from({ length: leadingEmpty }, (_, index) => (
              <span key={`empty-${index}`} aria-hidden="true" />
            ))}

            {days.map(({ day, iso, disabled }) => {
              const isSelected = value === iso;
              const isToday = resolvedToday === iso;
              const stateClass = isSelected
                ? `bg-zinc-950 font-semibold text-white${isToday ? ' ring-1 ring-zinc-950 ring-offset-1' : ''}`
                : disabled
                  ? 'cursor-not-allowed text-zinc-300 opacity-50'
                  : isToday
                    ? 'border border-zinc-900 font-semibold text-zinc-950 hover:bg-zinc-100'
                    : 'text-zinc-800 hover:bg-zinc-100';

              return (
                <button
                  key={iso}
                  ref={(el) => {
                    if (el) {
                      dayButtonRefs.current.set(iso, el);
                    } else {
                      dayButtonRefs.current.delete(iso);
                    }
                  }}
                  type="button"
                  disabled={disabled}
                  tabIndex={iso === activeTabStop ? 0 : -1}
                  aria-label={`Ngày ${day} tháng ${viewMonth + 1}, ${viewYear}`}
                  aria-pressed={isSelected}
                  aria-current={isToday ? 'date' : undefined}
                  data-date={iso}
                  onClick={() => selectDate(iso)}
                  onKeyDown={(event) => handleDayKeyDown(event, iso, disabled)}
                  className={`flex h-8 w-8 items-center justify-center rounded-lg text-xs font-medium transition focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-zinc-900 ${stateClass}`}
                >
                  {day}
                </button>
              );
            })}
          </div>

          <div className="mt-2.5 flex items-center justify-between border-t border-zinc-100 pt-2">
            <button
              type="button"
              onClick={() => {
                onChange('');
                closeAndFocusTrigger();
              }}
              className="rounded-lg px-2.5 py-1 text-xs font-semibold text-zinc-600 transition hover:bg-zinc-100 hover:text-zinc-950"
            >
              Xóa
            </button>

            <button
              type="button"
              disabled={isTodayDisabled}
              onClick={() => selectDate(resolvedToday)}
              className="rounded-lg px-2.5 py-1 text-xs font-semibold text-zinc-900 transition hover:bg-zinc-100 disabled:cursor-not-allowed disabled:text-zinc-300 disabled:hover:bg-transparent"
            >
              Hôm nay
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
