import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';
import ArrowDownWideNarrow from 'lucide-react/icons/arrow-down-wide-narrow';
import ArrowUp from 'lucide-react/icons/arrow-up';
import ArrowUpNarrowWide from 'lucide-react/icons/arrow-up-narrow-wide';
import Check from 'lucide-react/icons/check';
import ChevronDown from 'lucide-react/icons/chevron-down';
import Clock from 'lucide-react/icons/clock';
import OctagonAlert from 'lucide-react/icons/octagon-alert';
import RefreshCw from 'lucide-react/icons/refresh-cw';
import type { Match, TemperatureUnit } from '../types';
import { isInProgress } from '../fixtures';
import { dateLabel, relativeAge, timeLabel, unannouncedLineupNote } from '../presentation';
import type { useMatchSummary } from '../useMatchSummary';
import { MatchStats } from './MatchStats';
import { MatchLineups } from './MatchLineups';
import { dedupeMatchEndEvents, groupSameIncidentEvents, MatchEvents } from './MatchEvents';
import { MatchOverview } from './MatchOverview';
import { isCard, isGoal, isMatchMilestone, isSubstitution, isVarReview, keyEvent } from './matchEventKinds';
import { createMatchMemory, MATCH_SECTIONS } from '../matchMemory';
import type { CommentaryType, MatchMemory, MatchSection } from '../matchMemory';
import { EmptyState, SkeletonRows } from './WidgetUi';
import { wheelScrollX } from '../wheelScrollX';
import './commentary.css';
import './MatchCentre.css';

type MatchSummaryState = ReturnType<typeof useMatchSummary>;

const SORT_KEY = 'matchradar.commentarySort';
type CommentaryEvent = NonNullable<MatchSummaryState['data']>['events'][number];

const LOCKED_SECTION_NAMES: Record<'Stats' | 'Commentary', string> = {
  Stats: 'statistics',
  Commentary: 'commentary',
};

const EMPTY_SECTION_NAMES: Record<'Stats' | 'Lineups' | 'Commentary', string> = {
  Stats: 'statistics',
  Lineups: 'lineups',
  Commentary: 'commentary',
};

const andList = (items: string[]) =>
  items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;

function publishedNote(missing: MatchSection[]): string | null {
  const names = missing
    .filter((name): name is 'Stats' | 'Lineups' | 'Commentary' => name !== 'Overview')
    .map((name) => EMPTY_SECTION_NAMES[name]);
  if (!names.length) return null;
  const verb = names.length === 1 && names[0] === 'commentary' ? 'was' : 'were';
  return `No ${andList(names)} ${verb} published for this match.`;
}

function prefersReducedMotion(): boolean {
  try {
    if (typeof document !== 'undefined' && document.querySelector('.reduced, .reduced-motion')) return true;
    return (
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    );
  } catch {
    return false;
  }
}

/**
 * A disabled tab cannot be focused, so its title and aria-description never reach a
 * keyboard or screen reader user. This spells out in visible text which sections wait
 * for kick-off; unannounced lineups keep their own timing note inside Overview.
 */
function preKickoffNote(missing: MatchSection[], kickoff: string): string | null {
  const parts: string[] = [];
  if (missing.includes('Lineups')) parts.push(unannouncedLineupNote(kickoff));
  const atKickoff = missing.filter((name): name is 'Stats' | 'Commentary' => name === 'Stats' || name === 'Commentary');
  if (atKickoff.length) {
    parts.push(`Not available before kick-off: ${andList(atKickoff.map((name) => LOCKED_SECTION_NAMES[name]))}.`);
  }
  return parts.length ? parts.join(' ') : null;
}

const COMMENTARY_CHIPS: ReadonlyArray<{
  value: CommentaryType;
  label: string;
  includes: (kind: CommentaryEvent['kind']) => boolean;
}> = [
  { value: 'all', label: 'All', includes: () => true },
  { value: 'key', label: 'Key moments', includes: (kind) => keyEvent(kind) || isMatchMilestone(kind) },
  { value: 'goals', label: 'Goals', includes: isGoal },
  { value: 'cards', label: 'Cards', includes: isCard },
  { value: 'substitutions', label: 'Substitutions', includes: isSubstitution },
  { value: 'shots', label: 'Shots', includes: (kind) => /shot|attempt|chance/i.test(kind) },
  { value: 'stoppages', label: 'VAR', includes: isVarReview },
];

export function MatchCentreView({
  match,
  summary,
  onSectionChange,
  memory,
  temperatureUnit = 'celsius',
  heroShowsScorers = false,
  scrollContainerRef,
}: {
  match: Match;
  summary: MatchSummaryState;
  onSectionChange?: (section: MatchSection) => void;
  memory?: MatchMemory;
  temperatureUnit?: TemperatureUnit;
  heroShowsScorers?: boolean;
  scrollContainerRef?: RefObject<HTMLElement | null>;
}) {
  const { loading, error, retry } = summary;
  const data = summary.data;
  const [view, setView] = useState(() => memory?.view ?? createMatchMemory().view);
  const [filterMenuOpen, setFilterMenuOpen] = useState(false);
  const filterMenuRef = useRef<HTMLDivElement>(null);
  const filterTriggerRef = useRef<HTMLButtonElement>(null);
  const tabsRef = useRef<HTMLDivElement | null>(null);
  const [newestFirst, setNewestFirst] = useState(() => {
    try {
      return window.localStorage.getItem(SORT_KEY) !== 'oldest';
    } catch {
      return true;
    }
  });
  const toggleSort = () => {
    const next = !newestFirst;
    setNewestFirst(next);
    try {
      window.localStorage.setItem(SORT_KEY, next ? 'newest' : 'oldest');
    } catch {
      return;
    }
  };
  useLayoutEffect(() => {
    if (memory) memory.view = view;
  }, [memory, view]);
  useEffect(() => {
    if (!filterMenuOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!filterMenuRef.current?.contains(event.target as Node)) setFilterMenuOpen(false);
    };
    // Move focus into the menu on open; Escape returns it to the trigger,
    // and Tabbing away closes the menu instead of leaving it orphaned open.
    const menu = filterMenuRef.current;
    const items = () => Array.from(menu?.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]') ?? []);
    const options = items();
    (options.find((item) => item.getAttribute('aria-checked') === 'true') ?? options[0])?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        setFilterMenuOpen(false);
        filterTriggerRef.current?.focus();
      } else if (event.key === 'Tab') {
        setFilterMenuOpen(false);
      } else if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
        const buttons = items();
        const index = buttons.findIndex((item) => item === document.activeElement);
        if (index < 0) return;
        event.preventDefault();
        event.stopPropagation();
        const step = event.key === 'ArrowDown' ? 1 : -1;
        const next = (index + step + buttons.length) % buttons.length;
        buttons[event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1 : next].focus();
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown, true);
    };
  }, [filterMenuOpen]);
  const { section: tab, lineupTeamId, inspectedPlayer, statisticGroup } = view;
  const tabs = MATCH_SECTIONS;
  const sectionId = useId();
  const [recentEventIds, setRecentEventIds] = useState<ReadonlySet<string>>(new Set());
  const [unseenCommentaryCount, setUnseenCommentaryCount] = useState(0);
  const [tabUpdates, setTabUpdates] = useState<Partial<Record<MatchSection, boolean>>>({});
  const seenTrackerRef = useRef<{
    matchId: string;
    ids: Set<string>;
    statsKey: string;
    lastKey: string;
  } | null>(null);
  const prevScrollHeightRef = useRef(0);
  const statsKey = data ? data.statistics.map((stat) => `${stat.teamId}:${stat.name}=${stat.value}`).join('|') : '';
  const processedKey = data ? `${match.id}|${statsKey}|${data.events.map((event) => event.id).join(',')}` : null;
  useLayoutEffect(() => {
    if (!data || !processedKey) return;
    const container = scrollContainerRef?.current ?? null;
    const tracker = seenTrackerRef.current;
    if (!tracker || tracker.matchId !== match.id) {
      seenTrackerRef.current = {
        matchId: match.id,
        ids: new Set(data.events.map((event) => event.id)),
        statsKey,
        lastKey: processedKey,
      };
      setRecentEventIds(new Set());
      setUnseenCommentaryCount(0);
      setTabUpdates({});
      if (container) prevScrollHeightRef.current = container.scrollHeight || 0;
      return;
    }
    if (tracker.lastKey === processedKey) return;
    const newEvents = data.events.filter((event) => !tracker.ids.has(event.id));
    for (const event of newEvents) tracker.ids.add(event.id);
    const statsChanged = tracker.statsKey !== statsKey;
    tracker.statsKey = statsKey;
    tracker.lastKey = processedKey;
    const hasNew = newEvents.length > 0;
    if (!hasNew && !statsChanged) return;
    if (hasNew) setRecentEventIds(new Set(newEvents.map((event) => event.id)));
    setTabUpdates((current) => {
      let next = current;
      const ensure = (name: MatchSection) => {
        if (next === current) next = { ...current };
        next[name] = true;
      };
      if (hasNew && tab !== 'Commentary') ensure('Commentary');
      const hasKeyMoment = newEvents.some(
        (event) =>
          keyEvent(event.kind) ||
          isMatchMilestone(event.kind) ||
          isGoal(event.kind) ||
          isCard(event.kind) ||
          isVarReview(event.kind),
      );
      if (hasKeyMoment && tab !== 'Overview') ensure('Overview');
      if (statsChanged && tab !== 'Stats') ensure('Stats');
      if (statsChanged && tab !== 'Overview') ensure('Overview');
      return next;
    });
    if (hasNew && tab === 'Commentary' && newestFirst) {
      const top = container?.scrollTop ?? 0;
      if (container && top > 48) {
        const delta = (container.scrollHeight || 0) - prevScrollHeightRef.current;
        if (delta > 0) container.scrollTop = top + delta;
        setUnseenCommentaryCount((count) => count + newEvents.length);
      } else {
        setUnseenCommentaryCount(0);
      }
    }
    if (container) prevScrollHeightRef.current = container.scrollHeight || 0;
  }, [data, processedKey, match.id, statsKey, tab, newestFirst, scrollContainerRef]);
  useLayoutEffect(() => {
    const container = scrollContainerRef?.current;
    if (container) prevScrollHeightRef.current = container.scrollHeight || 0;
  });
  useEffect(() => {
    const container = scrollContainerRef?.current;
    if (!container) return;
    const onScroll = () => {
      if (container.scrollTop <= 24) setUnseenCommentaryCount(0);
    };
    container.addEventListener('scroll', onScroll);
    return () => container.removeEventListener('scroll', onScroll);
  }, [scrollContainerRef]);
  const scrollToNewestCommentary = () => {
    const container = scrollContainerRef?.current;
    if (container) {
      container.scrollTo({ top: 0, behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
    }
    setUnseenCommentaryCount(0);
  };
  const events = tab === 'Commentary' ? groupSameIncidentEvents(dedupeMatchEndEvents(data?.events ?? [])) : [];
  const lastPeriod = events.reduce((max, event) => Math.max(max, event.period), 0);
  const chips =
    tab === 'Commentary'
      ? COMMENTARY_CHIPS.map((chip) => ({
          ...chip,
          events: chip.value === 'all' ? events : events.filter((event) => chip.includes(event.kind)),
        }))
      : [];
  const requestedEventType: CommentaryType = view.eventType ?? 'all';
  const selectedChip = chips.find((chip) => chip.value === requestedEventType && chip.events.length > 0);
  const eventType = selectedChip?.value ?? 'all';
  const visibleEvents = selectedChip?.events ?? events;
  const filtered = eventType !== 'all';
  const availableChips = chips.filter((chip) => chip.events.length > 0);
  const primaryChips = availableChips.filter((chip) => chip.value === 'all' || chip.value === 'key');
  const overflowChips = availableChips.filter((chip) => chip.value !== 'all' && chip.value !== 'key');
  const activeOverflowChip = overflowChips.find((chip) => chip.value === eventType) ?? null;
  const sectionAvailable = useCallback(
    (name: MatchSection) =>
      name === 'Overview' ||
      (name === 'Stats'
        ? match.status !== 'scheduled' && (data?.statistics.length ?? 0) > 0
        : name === 'Lineups'
          ? (data?.players.length ?? 0) > 0
          : match.status !== 'scheduled' && (data?.events.length ?? 0) > 0),
    [match.status, data?.statistics.length, data?.players.length, data?.events.length],
  );
  const upcomingSection = useCallback(
    (name: MatchSection) => match.status === 'scheduled' && !sectionAvailable(name),
    [match.status, sectionAvailable],
  );
  const settled = match.status !== 'scheduled' && !isInProgress(match);
  const unavailableSection = useCallback(
    (name: MatchSection) =>
      upcomingSection(name) ||
      (settled && !!data && !sectionAvailable(name)) ||
      (name !== 'Overview' && !!error && !data),
    [upcomingSection, sectionAvailable, settled, data, error],
  );
  const enabledTabs = tabs.filter((name) => !unavailableSection(name));
  const missingSections = tabs.filter((name) => upcomingSection(name));
  const emptySections = tabs.filter((name) => settled && !!data && !upcomingSection(name) && !sectionAvailable(name));
  const lockedNote = preKickoffNote(missingSections, match.kickoff);
  const visibleTabNote = lockedNote ?? publishedNote(emptySections);
  const lockedNoteId = sectionId + '-prekickoff';
  const select = (name: MatchSection) => {
    setTabUpdates((current) => {
      if (!current[name]) return current;
      const next = { ...current };
      delete next[name];
      return next;
    });
    if (memory) memory.view.section = name;
    setView((current) => ({ ...current, section: name }));
    onSectionChange?.(name);
    if (onSectionChange) return;
    requestAnimationFrame(() => {
      const body = document.querySelector<HTMLElement>('.detail-body');
      if (body) body.scrollTo({ top: 0 });
    });
  };
  useLayoutEffect(() => {
    if (!unavailableSection(tab)) return;
    if (memory) memory.view.section = 'Overview';
    setView((current) => ({ ...current, section: 'Overview' }));
    onSectionChange?.('Overview');
  }, [tab, onSectionChange, unavailableSection, memory]);
  useEffect(() => {
    const active = tabsRef.current?.querySelector<HTMLElement>('[aria-selected="true"]');
    active?.scrollIntoView?.({ block: 'nearest', inline: 'center' });
  }, [tab, visibleTabNote]);
  return (
    <section className="match-centre" aria-label="Match centre" aria-busy={loading}>
      <div
        ref={(node) => {
          tabsRef.current = node;
          return wheelScrollX(node);
        }}
        className="centre-tabs scoped-tabs"
        role="tablist"
        aria-label="Match centre sections"
        aria-describedby={visibleTabNote ? lockedNoteId : undefined}
      >
        {tabs.map((name) => {
          const unavailable = unavailableSection(name);
          const hint = emptySections.includes(name)
            ? 'Not available for this match'
            : error && !data
              ? 'Match details unavailable'
              : name === 'Lineups'
                ? unannouncedLineupNote(match.kickoff)
                : 'Available once the match starts';
          return (
            <button
              key={name}
              role="tab"
              id={sectionId + '-' + name}
              className={unavailable ? 'tab-upcoming' : undefined}
              aria-controls={sectionId + '-panel'}
              aria-selected={tab === name}
              aria-description={
                unavailable ? hint : tabUpdates[name] && tab !== name ? 'New updates available' : undefined
              }
              title={unavailable ? hint : undefined}
              disabled={unavailable}
              tabIndex={tab === name ? 0 : -1}
              onClick={() => select(name)}
              onKeyDown={(event) => {
                const current = Math.max(0, enabledTabs.indexOf(tab));
                const next =
                  event.key === 'ArrowRight'
                    ? (current + 1) % enabledTabs.length
                    : event.key === 'ArrowLeft'
                      ? (current + enabledTabs.length - 1) % enabledTabs.length
                      : event.key === 'Home'
                        ? 0
                        : event.key === 'End'
                          ? enabledTabs.length - 1
                          : undefined;
                if (next === undefined || !enabledTabs.length) return;
                event.preventDefault();
                select(enabledTabs[next]);
                document.getElementById(sectionId + '-' + enabledTabs[next])?.focus();
              }}
            >
              <span className="tab-label" data-label={name}>
                <span>{name}</span>
                {tabUpdates[name] && tab !== name && (
                  <span className="tab-update-dot" aria-label="New updates available" title="New updates available" />
                )}
              </span>
            </button>
          );
        })}
      </div>
      {visibleTabNote && (
        <p className="prekickoff-note" id={lockedNoteId}>
          <Clock size={12} aria-hidden="true" />
          <span>{visibleTabNote}</span>
        </p>
      )}
      <div
        className="centre-panel"
        role="tabpanel"
        id={sectionId + '-panel'}
        aria-labelledby={sectionId + '-' + tab}
        tabIndex={0}
      >
        {data && (data.stale || error) && (
          <div className="detail-freshness is-stale" role="status">
            <span
              title={
                [
                  Number.isNaN(Date.parse(data.updatedAt))
                    ? undefined
                    : `${dateLabel(data.updatedAt)} ${timeLabel(data.updatedAt)}`,
                  error ?? undefined,
                ]
                  .filter(Boolean)
                  .join(' · ') || undefined
              }
            >
              Saved details · updated {relativeAge(data.updatedAt)}
              {error && ' · update failed'}
            </span>
            <button
              type="button"
              className="text-button refresh-details"
              aria-label="Retry: refresh match details"
              title="Refresh lineups, statistics and commentary"
              onClick={() => void summary.refresh()}
              disabled={summary.refreshing || loading}
              aria-busy={summary.refreshing}
            >
              <RefreshCw size={14} className={summary.refreshing ? 'spin' : ''} aria-hidden="true" />
              Retry
            </button>
          </div>
        )}
        {loading && !data && <SkeletonRows rows={3} label="Loading match details" variant="detail" />}
        {error && !data && (
          <EmptyState
            tone="warning"
            icon={<OctagonAlert size={24} aria-hidden="true" />}
            title="Match details unavailable"
            description="Stats, lineups and commentary could not be loaded."
            action={
              <button type="button" className="outline-button" onClick={retry}>
                Retry
              </button>
            }
          />
        )}

        {tab === 'Overview' && (!loading || data) && !(error && !data) && (
          <MatchOverview
            match={match}
            data={data}
            temperatureUnit={temperatureUnit}
            heroShowsScorers={heroShowsScorers}
            hideLineupTimingNote={missingSections.includes('Lineups')}
            onOpenLineups={() => select('Lineups')}
          />
        )}
        {tab === 'Commentary' &&
          (!loading || data) &&
          !(error && !data) &&
          (events.length ? (
            <>
              <div className="commentary-controls">
                <div className="timeline-toolbar">
                  <div className="commentary-filter-chips" role="group" aria-label="Commentary event type">
                    {primaryChips.map((chip) => (
                      <button
                        key={chip.value}
                        type="button"
                        className={eventType === chip.value ? 'is-active' : undefined}
                        aria-pressed={eventType === chip.value}
                        aria-label={`${chip.label} (${chip.events.length})`}
                        title={`${chip.events.length} ${chip.events.length === 1 ? 'event' : 'events'}`}
                        onClick={() => {
                          setFilterMenuOpen(false);
                          setView((current) => ({ ...current, eventType: chip.value }));
                        }}
                      >
                        {chip.value === 'key' ? (
                          <>
                            Key<span className="key-moments-label"> moments</span>
                          </>
                        ) : (
                          chip.label
                        )}{' '}
                        ({chip.events.length})
                      </button>
                    ))}
                    {overflowChips.length > 0 && (
                      <div className="commentary-filter-overflow" ref={filterMenuRef}>
                        <button
                          type="button"
                          ref={filterTriggerRef}
                          className={'commentary-filter-trigger' + (activeOverflowChip ? ' is-active' : '')}
                          aria-haspopup="menu"
                          aria-expanded={filterMenuOpen}
                          aria-controls={filterMenuOpen ? sectionId + '-filter-menu' : undefined}
                          title={
                            activeOverflowChip
                              ? `${activeOverflowChip.label}: ${activeOverflowChip.events.length} ${activeOverflowChip.events.length === 1 ? 'event' : 'events'}`
                              : 'More commentary filters'
                          }
                          onClick={() => setFilterMenuOpen((open) => !open)}
                          onKeyDown={(event) => {
                            if (event.key === 'ArrowDown' && !filterMenuOpen) {
                              event.preventDefault();
                              setFilterMenuOpen(true);
                            }
                          }}
                        >
                          <span className="commentary-filter-trigger-label">
                            {activeOverflowChip
                              ? `${activeOverflowChip.label} (${activeOverflowChip.events.length})`
                              : 'More'}
                          </span>
                          <ChevronDown size={12} aria-hidden="true" />
                        </button>
                        {filterMenuOpen && (
                          <div
                            id={sectionId + '-filter-menu'}
                            className="commentary-filter-menu"
                            role="menu"
                            aria-label="More commentary filters"
                          >
                            {overflowChips.map((chip) => {
                              const selected = eventType === chip.value;
                              return (
                                <button
                                  key={chip.value}
                                  type="button"
                                  role="menuitemradio"
                                  aria-checked={selected}
                                  className={selected ? 'is-active' : undefined}
                                  onClick={() => {
                                    setView((current) => ({ ...current, eventType: chip.value }));
                                    setFilterMenuOpen(false);
                                    filterTriggerRef.current?.focus();
                                  }}
                                >
                                  <span className="filter-menu-check" aria-hidden="true">
                                    {selected && <Check size={12} />}
                                  </span>
                                  <span className="filter-menu-label">{chip.label}</span>
                                  <span className="filter-menu-count">{chip.events.length}</span>
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                  <button
                    type="button"
                    className="sort-toggle"
                    aria-label={newestFirst ? 'Newest first' : 'Oldest first'}
                    title={
                      newestFirst
                        ? 'Showing newest first · click for oldest first'
                        : 'Showing oldest first · click for newest first'
                    }
                    onClick={toggleSort}
                  >
                    {newestFirst ? (
                      <ArrowDownWideNarrow size={12} aria-hidden="true" />
                    ) : (
                      <ArrowUpNarrowWide size={12} aria-hidden="true" />
                    )}
                    <span className="sort-toggle-label">{newestFirst ? 'Newest' : 'Oldest'}</span>
                  </button>
                </div>
                {filtered && (
                  <span className="sr-only timeline-count" role="status">
                    {visibleEvents.length} of {events.length} events
                  </span>
                )}
              </div>
              {unseenCommentaryCount > 0 && (
                <div className="commentary-new-bar">
                  <button type="button" className="commentary-new-button" onClick={scrollToNewestCommentary}>
                    <ArrowUp size={12} aria-hidden="true" />
                    <span>
                      {unseenCommentaryCount} new event{unseenCommentaryCount === 1 ? '' : 's'}
                    </span>
                  </button>
                </div>
              )}
              <MatchEvents
                match={match}
                events={visibleEvents}
                commentary
                newestFirst={newestFirst}
                lastPeriod={lastPeriod}
                recentEventIds={recentEventIds}
              />
            </>
          ) : (
            <p className="field-note">
              {match.status === 'scheduled'
                ? 'Commentary will be available once the match starts.'
                : 'No commentary published for this match.'}
            </p>
          ))}
        {tab === 'Stats' && data && (
          <>
            {data.statisticsNote && (
              <p className="field-note" role="status">
                {data.statisticsNote}
              </p>
            )}
            <MatchStats
              match={match}
              statistics={data.statistics}
              selection={{
                group: statisticGroup,
                onChange: ({ group }) => setView((current) => ({ ...current, statisticGroup: group })),
              }}
            />
          </>
        )}
        {tab === 'Lineups' && !!data?.players.length && (
          <MatchLineups
            match={match}
            players={data.players}
            substitutions={data.substitutions}
            formations={data.formations}
            coaches={data.coaches}
            events={data.events}
            selection={{
              teamId: lineupTeamId,
              inspectedPlayer,
              onChange: (lineupTeamId) => setView((current) => ({ ...current, lineupTeamId })),
              onInspect: (inspectedPlayer) => setView((current) => ({ ...current, inspectedPlayer })),
            }}
          />
        )}
        {((tab === 'Stats' && !data) || (tab === 'Lineups' && !data?.players.length)) &&
          !loading &&
          !(error && !data) && (
            <p className="field-note">
              {match.status === 'scheduled'
                ? tab === 'Lineups'
                  ? unannouncedLineupNote(match.kickoff)
                  : 'Statistics will be available once the match starts.'
                : tab === 'Stats'
                  ? 'No statistics published for this match.'
                  : 'No lineups published for this match.'}
            </p>
          )}
      </div>
    </section>
  );
}
