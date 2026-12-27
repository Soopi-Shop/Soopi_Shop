import { useEffect, useId, useRef, useState } from 'react';
import type { FocusEvent } from 'react';

export interface InfoHintProps {
  label: string;
  content: string;
}

const VIEWPORT_PADDING = 12;
const TOOLTIP_MAX_WIDTH = 256;

interface TooltipPosition {
  left: number | null;
  width: number;
}

function computeTooltipPosition(wrapper: HTMLElement | null): TooltipPosition {
  const viewportWidth = document.documentElement.clientWidth;
  if (!wrapper || viewportWidth <= 0) {
    return { left: null, width: TOOLTIP_MAX_WIDTH };
  }

  const width = Math.max(0, Math.min(TOOLTIP_MAX_WIDTH, viewportWidth - VIEWPORT_PADDING * 2));
  const rect = wrapper.getBoundingClientRect();
  const naturalLeft = rect.right - width;
  const maxViewportLeft = viewportWidth - VIEWPORT_PADDING - width;
  const clampedViewportLeft = Math.max(VIEWPORT_PADDING, Math.min(naturalLeft, maxViewportLeft));

  return {
    left: clampedViewportLeft - rect.left,
    width,
  };
}

export function InfoHint({ label, content }: InfoHintProps) {
  const tooltipId = useId();
  const wrapperRef = useRef<HTMLSpanElement>(null);
  const [isHovered, setIsHovered] = useState(false);
  const [isFocused, setIsFocused] = useState(false);
  const [isPinned, setIsPinned] = useState(false);
  const [isDismissed, setIsDismissed] = useState(false);
  const [popupPosition, setPopupPosition] = useState<TooltipPosition>({
    left: null,
    width: TOOLTIP_MAX_WIDTH,
  });

  const isOpen = !isDismissed && (isHovered || isFocused || isPinned);

  useEffect(() => {
    if (!isOpen) return;

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setIsPinned(false);
        setIsDismissed(true);
      }
    }

    function handleMouseDown(event: MouseEvent) {
      if (wrapperRef.current && !wrapperRef.current.contains(event.target as Node)) {
        setIsPinned(false);
        setIsHovered(false);
        setIsFocused(false);
        setIsDismissed(false);
      }
    }

    function handleWindowResize() {
      setPopupPosition(computeTooltipPosition(wrapperRef.current));
    }

    document.addEventListener('keydown', handleKeyDown);
    document.addEventListener('mousedown', handleMouseDown);
    window.addEventListener('resize', handleWindowResize);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('mousedown', handleMouseDown);
      window.removeEventListener('resize', handleWindowResize);
    };
  }, [isOpen]);

  function handleBlur(event: FocusEvent<HTMLSpanElement>) {
    if (!wrapperRef.current?.contains(event.relatedTarget as Node | null)) {
      setIsFocused(false);
      setIsPinned(false);
      setIsDismissed(false);
    }
  }

  function handleClick() {
    if (isPinned) {
      setIsPinned(false);
      setIsDismissed(true);
      return;
    }
    setPopupPosition(computeTooltipPosition(wrapperRef.current));
    setIsDismissed(false);
    setIsPinned(true);
  }

  return (
    <span
      ref={wrapperRef}
      className="relative inline-flex shrink-0"
      onMouseEnter={() => {
        setPopupPosition(computeTooltipPosition(wrapperRef.current));
        setIsDismissed(false);
        setIsHovered(true);
      }}
      onMouseLeave={() => {
        setIsHovered(false);
        if (!isFocused && !isPinned) {
          setIsDismissed(false);
        }
      }}
      onBlur={handleBlur}
    >
      <button
        type="button"
        aria-label={`Giải thích: ${label}`}
        aria-describedby={isOpen ? tooltipId : undefined}
        onFocus={() => {
          setPopupPosition(computeTooltipPosition(wrapperRef.current));
          setIsDismissed(false);
          setIsFocused(true);
        }}
        onClick={handleClick}
        className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-zinc-400 transition hover:bg-zinc-900/5 hover:text-zinc-700 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-zinc-900"
      >
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-4 w-4" aria-hidden="true">
          <circle cx="12" cy="12" r="9" />
          <path strokeLinecap="round" d="M12 8v4.5" />
          <circle cx="12" cy="16" r="0.75" fill="currentColor" stroke="none" />
        </svg>
      </button>

      {isOpen && (
        <span
          id={tooltipId}
          role="tooltip"
          style={
            popupPosition.left === null
              ? { right: '0px', width: `${popupPosition.width}px` }
              : { left: `${popupPosition.left}px`, width: `${popupPosition.width}px` }
          }
          className="absolute top-full z-30 mt-1.5 rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-left text-xs leading-relaxed font-normal text-white shadow-lg"
        >
          {content}
        </span>
      )}
    </span>
  );
}
