import { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { CSSProperties, KeyboardEvent as ReactKeyboardEvent } from 'react';

export interface ComboboxOption {
  value: string;
  label: string;
  disabled?: boolean;
}

export interface ComboboxProps {
  value: string;
  onChange: (value: string) => void;
  options: ComboboxOption[];
  label?: string;
  ariaLabel?: string;
  labelClassName?: string;
  placeholder?: string;
  disabled?: boolean;
  required?: boolean;
  searchable?: boolean;
  className?: string;
  size?: 'md' | 'sm';
}

const VIEWPORT_PADDING = 12;
const POPUP_GAP = 4;
const POPUP_MAX_HEIGHT = 260;
const POPUP_MIN_HEIGHT = 120;
const TYPEAHEAD_RESET_MS = 600;

interface PopupPosition {
  left: number;
  minWidth: number;
  maxWidth: number;
  top?: number;
  bottom?: number;
  maxHeight: number;
}

function normalizeVietnamese(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase();
}

function findFirstEnabledIndex(list: ComboboxOption[]): number {
  return list.findIndex(option => !option.disabled);
}

function findLastEnabledIndex(list: ComboboxOption[]): number {
  for (let index = list.length - 1; index >= 0; index -= 1) {
    if (!list[index].disabled) return index;
  }
  return -1;
}

function findNextEnabledIndex(list: ComboboxOption[], current: number, direction: 1 | -1): number {
  if (!list.length) return -1;
  if (current < 0 || current >= list.length) {
    return direction === 1 ? findFirstEnabledIndex(list) : findLastEnabledIndex(list);
  }
  let index = current + direction;
  while (index >= 0 && index < list.length) {
    if (!list[index].disabled) return index;
    index += direction;
  }
  if (!list[current].disabled) return current;
  return direction === 1 ? findFirstEnabledIndex(list) : findLastEnabledIndex(list);
}

function guardParentDialogCancel(wrapper: HTMLElement | null) {
  const parentDialog = wrapper?.closest('dialog');
  if (!parentDialog) return;
  const preventCancel = (cancelEvent: Event) => {
    cancelEvent.preventDefault();
  };
  parentDialog.addEventListener('cancel', preventCancel, { capture: true, once: true });
  queueMicrotask(() => {
    parentDialog.removeEventListener('cancel', preventCancel, { capture: true });
  });
}

function computePopupPosition(trigger: HTMLElement | null): PopupPosition {
  const viewportWidth = document.documentElement.clientWidth || window.innerWidth || 0;
  const viewportHeight = document.documentElement.clientHeight || window.innerHeight || 0;
  if (!trigger) {
    return {
      left: VIEWPORT_PADDING,
      minWidth: 0,
      maxWidth: 320,
      top: VIEWPORT_PADDING,
      maxHeight: POPUP_MAX_HEIGHT,
    };
  }

  const rect = trigger.getBoundingClientRect();
  if (viewportWidth <= 0) {
    return {
      left: rect.left,
      minWidth: rect.width,
      maxWidth: Math.max(rect.width, 320),
      top: rect.bottom + POPUP_GAP,
      maxHeight: POPUP_MAX_HEIGHT,
    };
  }

  const availableWidth = Math.max(0, viewportWidth - VIEWPORT_PADDING * 2);
  const minWidth = Math.min(rect.width, availableWidth);
  const maxLeft = viewportWidth - VIEWPORT_PADDING - minWidth;
  const left = Math.max(VIEWPORT_PADDING, Math.min(rect.left, maxLeft));
  const maxWidth = Math.max(minWidth, viewportWidth - VIEWPORT_PADDING - left);

  if (viewportHeight <= 0) {
    return {
      left,
      minWidth,
      maxWidth,
      top: rect.bottom + POPUP_GAP,
      maxHeight: POPUP_MAX_HEIGHT,
    };
  }

  const spaceBelow = viewportHeight - rect.bottom - VIEWPORT_PADDING - POPUP_GAP;
  const spaceAbove = rect.top - VIEWPORT_PADDING - POPUP_GAP;

  if (spaceBelow < POPUP_MAX_HEIGHT && spaceAbove > spaceBelow) {
    return {
      left,
      minWidth,
      maxWidth,
      bottom: viewportHeight - rect.top + POPUP_GAP,
      maxHeight: Math.max(POPUP_MIN_HEIGHT, Math.min(POPUP_MAX_HEIGHT, spaceAbove)),
    };
  }

  return {
    left,
    minWidth,
    maxWidth,
    top: rect.bottom + POPUP_GAP,
    maxHeight: Math.max(POPUP_MIN_HEIGHT, Math.min(POPUP_MAX_HEIGHT, spaceBelow)),
  };
}

export function Combobox({
  value,
  onChange,
  options,
  label,
  ariaLabel,
  labelClassName,
  placeholder,
  disabled = false,
  required = false,
  searchable,
  className,
  size = 'md',
}: ComboboxProps) {
  const labelId = useId();
  const listboxId = useId();
  const optionIdPrefix = useId();

  const wrapperRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popupRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const optionRefs = useRef<Map<number, HTMLDivElement>>(new Map());
  const typeaheadRef = useRef<{ query: string; timer: ReturnType<typeof setTimeout> | null }>({
    query: '',
    timer: null,
  });

  const [open, setOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(-1);
  const [popupPos, setPopupPos] = useState<PopupPosition>({
    left: VIEWPORT_PADDING,
    minWidth: 0,
    maxWidth: 320,
    top: 0,
    maxHeight: POPUP_MAX_HEIGHT,
  });

  const isOpen = open && !disabled;
  const isSearchable = searchable ?? options.length > 8;
  const normalizedQuery = isSearchable ? normalizeVietnamese(searchQuery.trim()) : '';

  const filteredOptions = useMemo(() => {
    if (!normalizedQuery) return options;
    return options.filter(option => normalizeVietnamese(option.label).includes(normalizedQuery));
  }, [options, normalizedQuery]);

  const resolvedActiveIndex =
    activeIndex >= 0 && activeIndex < filteredOptions.length && !filteredOptions[activeIndex].disabled
      ? activeIndex
      : findFirstEnabledIndex(filteredOptions);

  const selectedOption = options.find(option => option.value === value);
  const activeOptionId = isOpen && resolvedActiveIndex >= 0
    ? `${optionIdPrefix}-${resolvedActiveIndex}`
    : undefined;

  useEffect(() => {
    const typeahead = typeaheadRef.current;
    return () => {
      if (typeahead.timer !== null) {
        clearTimeout(typeahead.timer);
      }
    };
  }, []);

  function resetTypeahead() {
    if (typeaheadRef.current.timer !== null) {
      clearTimeout(typeaheadRef.current.timer);
      typeaheadRef.current.timer = null;
    }
    typeaheadRef.current.query = '';
  }

  function closeAndFocusTrigger() {
    resetTypeahead();
    setOpen(false);
    setSearchQuery('');
    triggerRef.current?.focus();
  }

  function closeWithoutFocus() {
    resetTypeahead();
    setOpen(false);
    setSearchQuery('');
  }

  function openListbox(initialTarget?: 'selected' | 'first' | 'last' | 'arrowUp' | number) {
    if (disabled) return;
    let nextIndex: number;
    if (typeof initialTarget === 'number') {
      nextIndex = initialTarget;
    } else if (initialTarget === 'first') {
      nextIndex = findFirstEnabledIndex(options);
    } else if (initialTarget === 'last') {
      nextIndex = findLastEnabledIndex(options);
    } else {
      const selectedIdx = options.findIndex(option => option.value === value && !option.disabled);
      if (selectedIdx >= 0) {
        nextIndex = selectedIdx;
      } else {
        nextIndex = initialTarget === 'arrowUp'
          ? findLastEnabledIndex(options)
          : findFirstEnabledIndex(options);
      }
    }
    setSearchQuery('');
    setActiveIndex(nextIndex);
    setPopupPos(computePopupPosition(triggerRef.current));
    setOpen(true);
  }

  function selectOption(nextValue: string) {
    onChange(nextValue);
    closeAndFocusTrigger();
  }

  useEffect(() => {
    if (!isOpen) return;

    function handleOutsideInteraction(event: MouseEvent) {
      if (wrapperRef.current && !wrapperRef.current.contains(event.target as Node)) {
        setOpen(false);
        setSearchQuery('');
      }
    }

    function handleDocumentKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        guardParentDialogCancel(wrapperRef.current);
        setOpen(false);
        setSearchQuery('');
        triggerRef.current?.focus();
      }
    }

    function handleResize() {
      setPopupPos(computePopupPosition(triggerRef.current));
    }

    function handleScroll(event: Event) {
      if (popupRef.current && event.target && popupRef.current.contains(event.target as Node)) {
        return;
      }
      setPopupPos(computePopupPosition(triggerRef.current));
    }

    const parentDialog = wrapperRef.current?.closest('dialog') ?? null;
    function handleDialogCancel(event: Event) {
      event.preventDefault();
      setOpen(false);
      setSearchQuery('');
      triggerRef.current?.focus();
    }

    document.addEventListener('mousedown', handleOutsideInteraction);
    document.addEventListener('click', handleOutsideInteraction);
    document.addEventListener('keydown', handleDocumentKeyDown);
    window.addEventListener('resize', handleResize);
    window.addEventListener('scroll', handleScroll, true);
    parentDialog?.addEventListener('cancel', handleDialogCancel, { capture: true });

    return () => {
      document.removeEventListener('mousedown', handleOutsideInteraction);
      document.removeEventListener('click', handleOutsideInteraction);
      document.removeEventListener('keydown', handleDocumentKeyDown);
      window.removeEventListener('resize', handleResize);
      window.removeEventListener('scroll', handleScroll, true);
      parentDialog?.removeEventListener('cancel', handleDialogCancel, { capture: true });
    };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen || !isSearchable) return;
    searchInputRef.current?.focus();
  }, [isOpen, isSearchable]);

  useEffect(() => {
    if (!isOpen || resolvedActiveIndex < 0) return;
    const optionEl = optionRefs.current.get(resolvedActiveIndex);
    if (optionEl && typeof optionEl.scrollIntoView === 'function') {
      optionEl.scrollIntoView({ block: 'nearest' });
    }
  }, [isOpen, resolvedActiveIndex, filteredOptions]);

  function findTypeaheadIndex(char: string, startFrom: number): number {
    const normalizedChar = normalizeVietnamese(char);
    if (!normalizedChar) return -1;

    const state = typeaheadRef.current;
    if (state.timer !== null) {
      clearTimeout(state.timer);
    }
    const nextQuery = state.query + normalizedChar;
    state.query = nextQuery;
    state.timer = setTimeout(() => {
      typeaheadRef.current.query = '';
      typeaheadRef.current.timer = null;
    }, TYPEAHEAD_RESET_MS);

    const searchWith = (query: string, offset: number): number => {
      for (let i = 0; i < options.length; i += 1) {
        const idx = (offset + i) % options.length;
        const opt = options[idx];
        if (!opt.disabled && normalizeVietnamese(opt.label).startsWith(query)) {
          return idx;
        }
      }
      return -1;
    };

    if (nextQuery.length === 1) {
      const start = startFrom >= 0 ? (startFrom + 1) % Math.max(1, options.length) : 0;
      return searchWith(nextQuery, start);
    }

    const multiMatch = searchWith(nextQuery, 0);
    if (multiMatch >= 0) return multiMatch;

    state.query = normalizedChar;
    const start = startFrom >= 0 ? (startFrom + 1) % Math.max(1, options.length) : 0;
    return searchWith(normalizedChar, start);
  }

  function handleTriggerClick() {
    if (disabled) return;
    if (isOpen) {
      closeAndFocusTrigger();
    } else {
      openListbox('selected');
    }
  }

  function handleTriggerKeyDown(event: ReactKeyboardEvent<HTMLButtonElement>) {
    if (disabled) return;

    if (!isOpen) {
      switch (event.key) {
        case 'Enter':
        case ' ':
          event.preventDefault();
          openListbox('selected');
          return;
        case 'ArrowDown':
          event.preventDefault();
          openListbox('selected');
          return;
        case 'ArrowUp':
          event.preventDefault();
          openListbox('arrowUp');
          return;
        case 'Home':
          event.preventDefault();
          openListbox('first');
          return;
        case 'End':
          event.preventDefault();
          openListbox('last');
          return;
        default:
          if (!isSearchable && event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
            event.preventDefault();
            const matched = findTypeaheadIndex(event.key, -1);
            if (matched >= 0) {
              openListbox(matched);
            }
          }
          return;
      }
    }

    switch (event.key) {
      case 'ArrowDown':
        event.preventDefault();
        setActiveIndex(findNextEnabledIndex(filteredOptions, resolvedActiveIndex, 1));
        return;
      case 'ArrowUp':
        event.preventDefault();
        setActiveIndex(findNextEnabledIndex(filteredOptions, resolvedActiveIndex, -1));
        return;
      case 'Home':
        event.preventDefault();
        setActiveIndex(findFirstEnabledIndex(filteredOptions));
        return;
      case 'End':
        event.preventDefault();
        setActiveIndex(findLastEnabledIndex(filteredOptions));
        return;
      case 'Enter':
        event.preventDefault();
        event.stopPropagation();
        if (resolvedActiveIndex >= 0 && filteredOptions[resolvedActiveIndex] && !filteredOptions[resolvedActiveIndex].disabled) {
          selectOption(filteredOptions[resolvedActiveIndex].value);
        }
        return;
      case ' ':
        event.preventDefault();
        if (!isSearchable && typeaheadRef.current.query !== '') {
          const matched = findTypeaheadIndex(' ', resolvedActiveIndex);
          if (matched >= 0) setActiveIndex(matched);
        } else if (resolvedActiveIndex >= 0 && filteredOptions[resolvedActiveIndex] && !filteredOptions[resolvedActiveIndex].disabled) {
          selectOption(filteredOptions[resolvedActiveIndex].value);
        }
        return;
      case 'Escape':
        event.preventDefault();
        event.stopPropagation();
        event.nativeEvent.stopPropagation();
        guardParentDialogCancel(wrapperRef.current);
        closeAndFocusTrigger();
        return;
      case 'Tab':
        closeWithoutFocus();
        return;
      default:
        if (!isSearchable && event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
          event.preventDefault();
          const matched = findTypeaheadIndex(event.key, resolvedActiveIndex);
          if (matched >= 0) {
            setActiveIndex(matched);
          }
        }
    }
  }

  function handleSearchChange(nextQuery: string) {
    setSearchQuery(nextQuery);
    const norm = normalizeVietnamese(nextQuery.trim());
    const nextFiltered = norm
      ? options.filter(option => normalizeVietnamese(option.label).includes(norm))
      : options;
    const selectedIdx = nextFiltered.findIndex(option => option.value === value && !option.disabled);
    setActiveIndex(selectedIdx >= 0 ? selectedIdx : findFirstEnabledIndex(nextFiltered));
  }

  function handleSearchKeyDown(event: ReactKeyboardEvent<HTMLInputElement>) {
    switch (event.key) {
      case 'ArrowDown':
        event.preventDefault();
        setActiveIndex(findNextEnabledIndex(filteredOptions, resolvedActiveIndex, 1));
        return;
      case 'ArrowUp':
        event.preventDefault();
        setActiveIndex(findNextEnabledIndex(filteredOptions, resolvedActiveIndex, -1));
        return;
      case 'Home':
        event.preventDefault();
        setActiveIndex(findFirstEnabledIndex(filteredOptions));
        return;
      case 'End':
        event.preventDefault();
        setActiveIndex(findLastEnabledIndex(filteredOptions));
        return;
      case 'Enter':
        event.preventDefault();
        event.stopPropagation();
        if (resolvedActiveIndex >= 0 && filteredOptions[resolvedActiveIndex] && !filteredOptions[resolvedActiveIndex].disabled) {
          selectOption(filteredOptions[resolvedActiveIndex].value);
        }
        return;
      case 'Escape':
        event.preventDefault();
        event.stopPropagation();
        event.nativeEvent.stopPropagation();
        guardParentDialogCancel(wrapperRef.current);
        closeAndFocusTrigger();
        return;
      case 'Tab':
        closeWithoutFocus();
        return;
      default:
        break;
    }
  }

  const sizeClass = size === 'sm'
    ? 'h-7 px-2.5 py-1 text-xs font-semibold leading-4'
    : 'h-[34px] px-3.5 py-1.5 text-sm leading-5';

  const triggerBorderClass = isOpen
    ? 'border-zinc-900'
    : 'border-zinc-200 hover:border-zinc-400 focus:border-zinc-900 focus-visible:border-zinc-900';

  const popupStyle: CSSProperties = {
    left: `${popupPos.left}px`,
    minWidth: `${popupPos.minWidth}px`,
    maxWidth: `${popupPos.maxWidth}px`,
    maxHeight: `${popupPos.maxHeight}px`,
    ...(popupPos.top !== undefined ? { top: `${popupPos.top}px` } : {}),
    ...(popupPos.bottom !== undefined ? { bottom: `${popupPos.bottom}px` } : {}),
  };

  const searchAriaLabel = label
    ? `Tìm ${label.toLowerCase()}`
    : ariaLabel
      ? `Tìm ${ariaLabel.toLowerCase()}`
      : 'Tìm lựa chọn';

  return (
    <div
      ref={wrapperRef}
      className={className ? `relative flex min-w-0 flex-col gap-1.5 ${className}` : 'relative flex min-w-0 flex-col gap-1.5'}
    >
      {label && (
        <span
          id={labelId}
          onClick={() => {
            if (!disabled) triggerRef.current?.focus();
          }}
          className={labelClassName ?? 'text-sm font-medium text-zinc-700'}
        >
          {label}
        </span>
      )}

      <button
        ref={triggerRef}
        type="button"
        role="combobox"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        aria-controls={isOpen ? listboxId : undefined}
        aria-activedescendant={isOpen && !isSearchable ? activeOptionId : undefined}
        aria-labelledby={label ? labelId : undefined}
        aria-label={ariaLabel}
        aria-required={required || undefined}
        onClick={handleTriggerClick}
        onKeyDown={handleTriggerKeyDown}
        className={`inline-flex w-full min-w-0 items-center justify-between gap-2 rounded-xl border bg-white text-left outline-none transition disabled:cursor-not-allowed disabled:opacity-50 ${sizeClass} ${triggerBorderClass}`}
      >
        <span className={`min-w-0 flex-1 truncate ${selectedOption ? 'text-zinc-900' : 'text-zinc-400'}`}>
          {selectedOption ? selectedOption.label : (placeholder ?? '')}
        </span>
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          aria-hidden="true"
          className={`${size === 'sm' ? 'h-3.5 w-3.5' : 'h-4 w-4'} shrink-0 text-zinc-500 transition-transform duration-150 motion-reduce:transition-none ${isOpen ? 'rotate-180' : ''}`}
        >
          <path strokeLinecap="round" strokeLinejoin="round" d="m6 9 6 6 6-6" />
        </svg>
      </button>

      {required && (
        <input
          type="text"
          tabIndex={-1}
          aria-hidden="true"
          required
          disabled={disabled}
          value={value}
          onChange={() => {}}
          onFocus={() => {
            if (!disabled) triggerRef.current?.focus();
          }}
          className="sr-only pointer-events-none bottom-0 left-1/2"
        />
      )}

      {isOpen && (
        <div
          ref={popupRef}
          style={popupStyle}
          className="combobox-popup-enter fixed z-50 flex flex-col overflow-hidden whitespace-normal rounded-xl border border-zinc-200 bg-white p-1 shadow-lg"
        >
          {isSearchable && (
            <div className="mb-1 shrink-0 border-b border-zinc-100 p-1">
              <input
                ref={searchInputRef}
                type="text"
                role="combobox"
                aria-autocomplete="list"
                aria-expanded={true}
                aria-controls={listboxId}
                aria-activedescendant={activeOptionId}
                aria-label={searchAriaLabel}
                placeholder="Tìm..."
                value={searchQuery}
                onChange={event => handleSearchChange(event.target.value)}
                onKeyDown={handleSearchKeyDown}
                className="h-8 w-full rounded-lg border border-zinc-200 bg-white px-2.5 text-sm text-zinc-900 outline-none placeholder:text-zinc-400 focus:border-zinc-900"
              />
            </div>
          )}

          <div
            id={listboxId}
            role="listbox"
            aria-labelledby={label ? labelId : undefined}
            aria-label={!label ? ariaLabel : undefined}
            className="min-h-0 flex-1 overflow-y-auto"
          >
            {filteredOptions.length === 0 ? (
              <div className="px-2.5 py-2 text-center text-sm text-zinc-500">
                Không có lựa chọn phù hợp
              </div>
            ) : (
              filteredOptions.map((option, index) => {
                const isSelected = option.value === value;
                const isActive = index === resolvedActiveIndex;
                return (
                  <div
                    key={option.value}
                    id={`${optionIdPrefix}-${index}`}
                    ref={el => {
                      if (el) {
                        optionRefs.current.set(index, el);
                      } else {
                        optionRefs.current.delete(index);
                      }
                    }}
                    role="option"
                    aria-selected={isSelected}
                    aria-disabled={option.disabled || undefined}
                    onMouseEnter={() => {
                      if (!option.disabled) setActiveIndex(index);
                    }}
                    onMouseDown={event => {
                      event.preventDefault();
                    }}
                    onClick={() => {
                      if (!option.disabled) {
                        selectOption(option.value);
                      }
                    }}
                    className={`flex items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-sm ${
                      option.disabled
                        ? 'cursor-not-allowed text-zinc-400 opacity-50'
                        : isActive
                          ? 'cursor-pointer bg-zinc-100 text-zinc-900'
                          : 'cursor-pointer text-zinc-800'
                    } ${isSelected ? 'font-semibold text-zinc-950' : ''}`}
                  >
                    <span className="min-w-0 flex-1 break-words">{option.label}</span>
                    {isSelected && (
                      <svg
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2.5"
                        aria-hidden="true"
                        className="h-4 w-4 shrink-0 text-zinc-950"
                      >
                        <path strokeLinecap="round" strokeLinejoin="round" d="m5 13 4 4L19 7" />
                      </svg>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}
