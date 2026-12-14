import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import Check from 'lucide-react/icons/check';
import ChevronDown from 'lucide-react/icons/chevron-down';
import { CompetitionMark } from './WidgetUi';
import {
  competitionSelectionAccessibleName,
  competitionSelectionLabel,
  competitionSelectionSummary,
  isAllCompetitions,
  LEAGUES,
  leagueInfo,
  selectedCompetitions,
  singleCompetition,
  toggleCompetitionSelection,
} from '../leagues';
import type { Competition, CompetitionSelection, CompetitionView } from '../types';

function usePopoverPosition(
  open: boolean,
  trigger: React.RefObject<HTMLButtonElement | null>,
  menu: React.RefObject<HTMLDivElement | null>,
  initialFocusIndex: number,
  optionsRef: React.RefObject<Array<HTMLButtonElement | null>>,
  onClose: () => void,
) {
  const [position, setPosition] = useState<{ top: number; left: number; minWidth: number; maxHeight?: number }>({
    top: 0,
    left: 0,
    minWidth: 224,
  });

  useLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      if (!trigger.current || !menu.current) return;
      const anchor = trigger.current.getBoundingClientRect();
      const bounds = menu.current.getBoundingClientRect();
      const width = Math.max(228, anchor.width);
      const menuWidth = Math.max(width, bounds.width);
      const below = anchor.bottom + 6;
      const naturalHeight = menu.current.scrollHeight + menu.current.offsetHeight - menu.current.clientHeight;
      const roomBelow = window.innerHeight - 12 - below;
      const roomAbove = anchor.top - 18;
      const opensBelow = naturalHeight <= roomBelow || roomBelow >= roomAbove;
      const maxHeight = opensBelow ? roomBelow : roomAbove;
      const top = opensBelow ? below : anchor.top - 6 - Math.min(naturalHeight, maxHeight);
      const left = Math.max(12, Math.min(anchor.left, window.innerWidth - menuWidth - 12));
      setPosition({ top, left, minWidth: width, maxHeight });
    };
    place();
    optionsRef.current[Math.max(0, initialFocusIndex)]?.focus({ preventScroll: true });
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
    // Only focus when the menu opens; do not steal focus on selection changes while open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (!trigger.current?.contains(target) && !menu.current?.contains(target)) onClose();
    };
    const onBlur = () => onClose();
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      onClose();
      trigger.current?.focus({ preventScroll: true });
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    window.addEventListener('blur', onBlur);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('blur', onBlur);
    };
  }, [open, trigger, menu, onClose]);

  return position;
}

function useListboxKeys({
  disabled = false,
  count,
  focusIndex,
  onActivate,
}: {
  disabled?: boolean;
  count: number;
  focusIndex: (openFocusLast: boolean) => number;
  onActivate: (index: number) => void;
}) {
  const [open, setOpen] = useState(false);
  const [openFocusLast, setOpenFocusLast] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const optionsRef = useRef<Array<HTMLButtonElement | null>>([]);
  const menuId = useId();
  const position = usePopoverPosition(open, trigger, menu, focusIndex(openFocusLast), optionsRef, () => setOpen(false));

  const onTriggerKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (disabled) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      setOpenFocusLast(event.key === 'ArrowUp');
      setOpen(true);
    } else if (event.key === 'Escape' && open) {
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
    }
  };

  const onOptionKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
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
      trigger.current?.focus({ preventScroll: true });
      if (event.shiftKey) event.preventDefault();
    } else if ((event.key === 'Enter' || event.key === ' ') && !event.repeat) {
      event.preventDefault();
      onActivate(index);
    }
  };

  const toggle = () => {
    setOpenFocusLast(false);
    setOpen((was) => !was);
  };

  return { open, setOpen, trigger, menu, optionsRef, menuId, position, onTriggerKeyDown, onOptionKeyDown, toggle };
}

/**
 * Multi-selection competition filter for the main match list.
 * Derived directly from the shared `LEAGUES` registry with an "All competitions"
 * entry at the top; stays open while toggling individual competitions and
 * prevents an accidental empty selection.
 */
export function CompetitionPicker({
  value,
  onChange,
  disabled = false,
  compact = false,
}: {
  value: CompetitionView;
  onChange: (value: CompetitionSelection) => void;
  disabled?: boolean;
  compact?: boolean;
}) {
  const allSelected = isAllCompetitions(value);
  const selected = selectedCompetitions(value);
  const single = singleCompetition(value);
  const selectedSet = new Set(selected);
  const triggerLabel = competitionSelectionLabel(value);
  const accessibleName = competitionSelectionAccessibleName(value);
  const summaryLabel = competitionSelectionSummary(value);

  const optionCount = LEAGUES.length + 1;

  const selectAll = () => {
    if (!allSelected) onChange('all');
  };

  const toggleLeague = (league: Competition) => {
    const next = toggleCompetitionSelection(value, league);
    if (next !== value) onChange(next);
  };

  const activateOption = (index: number) => {
    if (index === 0) {
      selectAll();
      return;
    }
    const league = LEAGUES[index - 1];
    if (league && !(selectedSet.has(league.id) && selected.length === 1)) toggleLeague(league.id);
  };

  const { open, trigger, menu, optionsRef, menuId, position, onTriggerKeyDown, onOptionKeyDown, toggle } =
    useListboxKeys({
      disabled,
      count: optionCount,
      focusIndex: (openFocusLast) =>
        openFocusLast
          ? optionCount - 1
          : allSelected
            ? 0
            : Math.max(1, LEAGUES.findIndex((league) => league.id === selected[0]) + 1),
      onActivate: activateOption,
    });

  const triggerMark: Competition | 'all' | 'multi' = single ?? (allSelected ? 'all' : 'multi');

  return (
    <div className="competition-picker">
      <button
        ref={trigger}
        type="button"
        className={
          'competition-trigger' +
          (compact ? ' is-compact' : '') +
          (open ? ' is-open' : '') +
          (allSelected ? '' : ' is-filtered')
        }
        disabled={disabled}
        data-filtered={allSelected ? undefined : true}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        title={open ? undefined : `${summaryLabel} · filter competitions`}
        onClick={toggle}
        onKeyDown={onTriggerKeyDown}
      >
        <span className="competition-trigger-mark" aria-hidden="true">
          <CompetitionMark league={triggerMark} />
        </span>
        <span className="competition-trigger-label" aria-hidden="true">
          {triggerLabel}
        </span>
        {single && compact && (
          <span className="competition-abbreviation" aria-hidden="true">
            {leagueInfo(single).short}
          </span>
        )}
        <span className="sr-only">{accessibleName}</span>
        <ChevronDown size={12} className="competition-chevron" aria-hidden="true" />
      </button>
      {open && (
        <div
          ref={menu}
          id={menuId}
          className="competition-menu is-multi"
          role="listbox"
          aria-multiselectable="true"
          aria-label="Competition"
          style={position}
        >
          <button
            ref={(node) => {
              optionsRef.current[0] = node;
            }}
            type="button"
            role="option"
            aria-label="All competitions"
            aria-description="Every supported league"
            aria-selected={allSelected}
            aria-disabled={allSelected || undefined}
            className={'competition-option competition-option-all' + (allSelected ? ' is-active' : '')}
            onClick={() => activateOption(0)}
            onKeyDown={(event) => onOptionKeyDown(event, 0)}
          >
            <span className={'competition-checkbox' + (allSelected ? ' is-checked' : '')} aria-hidden="true">
              {allSelected && <Check size={12} />}
            </span>
            <span className="competition-option-mark" aria-hidden="true">
              <CompetitionMark league="all" />
            </span>
            <span className="competition-option-copy">
              <strong>All competitions</strong>
              <small data-subtitle="Every supported league" aria-hidden="true" />
            </span>
          </button>
          <div className="competition-menu-divider" aria-hidden="true" />
          {LEAGUES.map((league, idx) => {
            const optionIndex = idx + 1;
            const checked = selectedSet.has(league.id);
            const isOnlySelected = checked && selected.length === 1;
            return (
              <button
                key={league.id}
                ref={(node) => {
                  optionsRef.current[optionIndex] = node;
                }}
                type="button"
                role="option"
                aria-label={league.name}
                aria-description={league.country}
                aria-selected={checked}
                aria-disabled={isOnlySelected || undefined}
                title={isOnlySelected ? 'At least one competition must stay selected' : undefined}
                className={
                  'competition-option' + (checked ? ' is-active' : '') + (isOnlySelected ? ' is-last-selected' : '')
                }
                onClick={() => activateOption(optionIndex)}
                onKeyDown={(event) => onOptionKeyDown(event, optionIndex)}
              >
                <span
                  className={
                    'competition-checkbox' + (checked ? ' is-checked' : '') + (isOnlySelected ? ' is-locked' : '')
                  }
                  aria-hidden="true"
                >
                  {checked && <Check size={12} />}
                </span>
                <span className="competition-option-mark" aria-hidden="true">
                  <CompetitionMark league={league.id} />
                </span>
                <span className="competition-option-copy">
                  <strong>{league.name}</strong>
                  <small data-subtitle={league.country} aria-hidden="true" />
                </span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

/**
 * Single-selection competition selector for views tied to one competition
 * (such as the Table tab). Derived from the same `LEAGUES` registry and
 * sharing the exact dropdown styling, without checkboxes or "All competitions".
 */
export function SingleCompetitionPicker({
  value,
  onChange,
  disabled = false,
  compact = false,
  ariaLabel = 'Table competition',
}: {
  value: Competition;
  onChange: (value: Competition) => void;
  disabled?: boolean;
  compact?: boolean;
  ariaLabel?: string;
}) {
  const current = leagueInfo(value);
  const currentIndex = Math.max(
    0,
    LEAGUES.findIndex((league) => league.id === current.id),
  );

  const { open, setOpen, trigger, menu, optionsRef, menuId, position, onTriggerKeyDown, onOptionKeyDown, toggle } =
    useListboxKeys({
      disabled,
      count: LEAGUES.length,
      focusIndex: (openFocusLast) => (openFocusLast ? LEAGUES.length - 1 : currentIndex),
      onActivate: (index) => activateOption(index),
    });

  function activateOption(index: number) {
    const league = LEAGUES[index];
    if (league) {
      onChange(league.id);
      setOpen(false);
      trigger.current?.focus({ preventScroll: true });
    }
  }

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
        title={open ? undefined : `${current.name} · switch standings`}
        onClick={toggle}
        onKeyDown={onTriggerKeyDown}
      >
        <span className="competition-trigger-mark" aria-hidden="true">
          <CompetitionMark league={current.id} />
        </span>
        <span className="competition-trigger-label" aria-hidden="true">
          {current.name}
        </span>
        <span className="sr-only">
          {ariaLabel}: {current.name}
        </span>
        <ChevronDown size={12} className="competition-chevron" aria-hidden="true" />
      </button>
      {open && (
        <div ref={menu} id={menuId} className="competition-menu" role="listbox" aria-label={ariaLabel} style={position}>
          {LEAGUES.map((league, index) => {
            const selected = league.id === current.id;
            return (
              <button
                key={league.id}
                ref={(node) => {
                  optionsRef.current[index] = node;
                }}
                type="button"
                role="option"
                aria-label={league.name}
                aria-description={league.country}
                aria-selected={selected}
                className={'competition-option' + (selected ? ' is-active' : '')}
                onClick={() => activateOption(index)}
                onKeyDown={(event) => onOptionKeyDown(event, index)}
              >
                <span className="competition-option-mark" aria-hidden="true">
                  <CompetitionMark league={league.id} />
                </span>
                <span className="competition-option-copy">
                  <strong>{league.name}</strong>
                  <small data-subtitle={league.country} aria-hidden="true" />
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
