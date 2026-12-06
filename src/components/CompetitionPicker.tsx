import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import Check from 'lucide-react/icons/check';
import ChevronDown from 'lucide-react/icons/chevron-down';
import { CompetitionMark } from './WidgetUi';
import { LEAGUES } from '../leagues';
import type { CompetitionView } from '../types';

const COMPETITION_OPTIONS: ReadonlyArray<{
  value: CompetitionView;
  label: string;
  short: string;
  subtitle: string;
}> = [
  // Catalog order keeps the original entries where they were and adds the
  // domestic leagues after the Champions League.
  ...LEAGUES.map((league) => ({
    value: league.id as CompetitionView,
    label: league.name,
    short: league.short,
    subtitle: league.country,
  })),
  { value: 'both', label: 'Both competitions', short: 'PL+UCL', subtitle: 'Premier League & Champions League' },
];

export function CompetitionPicker({
  value,
  onChange,
  disabled = false,
  compact = false,
}: {
  value: CompetitionView;
  onChange: (value: CompetitionView) => void;
  disabled?: boolean;
  compact?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState({ top: 0, left: 0, minWidth: 224 });
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const optionsRef = useRef<Array<HTMLButtonElement | null>>([]);
  const menuId = useId();

  const current = COMPETITION_OPTIONS.find((option) => option.value === value) ?? COMPETITION_OPTIONS[0];
  const currentIndex = COMPETITION_OPTIONS.findIndex((option) => option.value === current.value);

  useLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      if (!trigger.current || !menu.current) return;
      const anchor = trigger.current.getBoundingClientRect();
      const bounds = menu.current.getBoundingClientRect();
      const width = Math.max(228, anchor.width);
      const below = anchor.bottom + 6;
      const fitsBelow = below + bounds.height <= window.innerHeight - 12;
      const top = fitsBelow ? below : Math.max(12, anchor.top - bounds.height - 6);
      const left = Math.max(12, Math.min(anchor.left, window.innerWidth - width - 12));
      setPosition({ top, left, minWidth: width });
    };
    place();
    optionsRef.current[Math.max(0, currentIndex)]?.focus({ preventScroll: true });
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [open, currentIndex]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (!trigger.current?.contains(target) && !menu.current?.contains(target)) setOpen(false);
    };
    const onBlur = () => setOpen(false);
    document.addEventListener('mousedown', onPointerDown);
    window.addEventListener('blur', onBlur);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('blur', onBlur);
    };
  }, [open]);

  const choose = (next: CompetitionView) => {
    onChange(next);
    setOpen(false);
    trigger.current?.focus({ preventScroll: true });
  };

  const onTriggerKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (disabled) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      setOpen(true);
    } else if (event.key === 'Escape' && open) {
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
    }
  };

  const onOptionKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const count = COMPETITION_OPTIONS.length;
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
      trigger.current?.focus({ preventScroll: true });
    } else if (event.key === 'ArrowDown') {
      event.preventDefault();
      optionsRef.current[(index + 1) % count]?.focus();
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      optionsRef.current[(index + count - 1) % count]?.focus();
    } else if (event.key === 'Home') {
      event.preventDefault();
      optionsRef.current[0]?.focus();
    } else if (event.key === 'End') {
      event.preventDefault();
      optionsRef.current[count - 1]?.focus();
    } else if (event.key === 'Tab') {
      setOpen(false);
    }
  };

  return (
    <div className="competition-picker">
      <button
        ref={trigger}
        type="button"
        className={'competition-trigger' + (compact ? ' is-compact' : '') + (open ? ' is-open' : '')}
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        title={`${current.label} · switch competition`}
        onClick={() => setOpen((was) => !was)}
        onKeyDown={onTriggerKeyDown}
      >
        <span className="competition-trigger-mark" aria-hidden="true">
          <CompetitionMark league={current.value} />
        </span>
        <span className="competition-trigger-label" aria-hidden="true">
          {compact ? current.short : current.label}
        </span>
        <span className="sr-only">
          {compact ? `Competition: ${current.label} (${current.short})` : `Competition: ${current.label}`}
        </span>
        <ChevronDown size={13} className="competition-chevron" aria-hidden="true" />
      </button>
      {open && (
        <div
          ref={menu}
          id={menuId}
          className="competition-menu"
          role="listbox"
          aria-label="Competition"
          style={{ top: position.top, left: position.left, minWidth: position.minWidth }}
        >
          {COMPETITION_OPTIONS.map((option, index) => {
            const selected = option.value === current.value;
            return (
              <button
                key={option.value}
                ref={(node) => {
                  optionsRef.current[index] = node;
                }}
                type="button"
                role="option"
                aria-label={option.label}
                aria-selected={selected}
                className={'competition-option' + (selected ? ' is-active' : '')}
                onClick={() => choose(option.value)}
                onKeyDown={(event) => onOptionKeyDown(event, index)}
              >
                <span className="competition-option-mark" aria-hidden="true">
                  <CompetitionMark league={option.value} />
                </span>
                <span className="competition-option-copy">
                  <strong>{option.label}</strong>
                  <small>{option.subtitle}</small>
                </span>
                {selected && <Check size={14} className="competition-check" aria-hidden="true" />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
