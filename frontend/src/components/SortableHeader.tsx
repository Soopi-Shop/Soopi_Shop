export type SortDirection = 'asc' | 'desc';

export interface SortableHeaderProps {
  label: string;
  field: string;
  currentSort: string;
  defaultDirection: SortDirection;
  allowClear?: boolean;
  align?: 'left' | 'right';
  className?: string;
  onSort: (nextSort: string) => void;
}

export function SortableHeader({
  label,
  field,
  currentSort,
  defaultDirection,
  allowClear = true,
  align = 'left',
  className,
  onSort,
}: SortableHeaderProps) {
  const ascValue = `${field},asc`;
  const descValue = `${field},desc`;
  const activeDirection: SortDirection | null = currentSort === ascValue
    ? 'asc'
    : currentSort === descValue
      ? 'desc'
      : null;

  const ariaSort: 'ascending' | 'descending' | 'none' = activeDirection === 'asc'
    ? 'ascending'
    : activeDirection === 'desc'
      ? 'descending'
      : 'none';

  function handleClick() {
    const reverseDirection: SortDirection = defaultDirection === 'asc' ? 'desc' : 'asc';
    if (activeDirection === null) {
      onSort(`${field},${defaultDirection}`);
      return;
    }
    if (activeDirection === defaultDirection) {
      onSort(`${field},${reverseDirection}`);
      return;
    }
    if (allowClear) {
      onSort('');
      return;
    }
    onSort(`${field},${defaultDirection}`);
  }

  return (
    <th scope="col" aria-sort={ariaSort} className={className}>
      <button
        type="button"
        onClick={handleClick}
        className={`inline-flex cursor-pointer items-center gap-1 rounded-md [font-size:inherit] [font-weight:inherit] [letter-spacing:inherit] [text-transform:inherit] transition hover:text-zinc-950 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zinc-900 ${
          activeDirection ? 'text-zinc-900' : 'text-inherit'
        } ${align === 'right' ? 'flex-row-reverse justify-end' : ''}`}
      >
        <span>{label}</span>
        {activeDirection === 'asc' && (
          <svg
            viewBox="0 0 16 16"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            className="h-3.5 w-3.5 shrink-0 text-zinc-900"
            aria-hidden="true"
          >
            <path strokeLinecap="round" strokeLinejoin="round" d="M4.5 9.75 8 6.25l3.5 3.5" />
          </svg>
        )}
        {activeDirection === 'desc' && (
          <svg
            viewBox="0 0 16 16"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            className="h-3.5 w-3.5 shrink-0 text-zinc-900"
            aria-hidden="true"
          >
            <path strokeLinecap="round" strokeLinejoin="round" d="M4.5 6.25 8 9.75l3.5-3.5" />
          </svg>
        )}
        {activeDirection === null && (
          <svg
            viewBox="0 0 16 16"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.75"
            className="h-3.5 w-3.5 shrink-0 text-zinc-300"
            aria-hidden="true"
          >
            <path strokeLinecap="round" strokeLinejoin="round" d="M5 6.25 8 3.25l3 3" />
            <path strokeLinecap="round" strokeLinejoin="round" d="M5 9.75 8 12.75l3-3" />
          </svg>
        )}
      </button>
    </th>
  );
}
