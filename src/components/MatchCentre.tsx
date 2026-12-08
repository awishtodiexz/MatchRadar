import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import ArrowDownWideNarrow from 'lucide-react/icons/arrow-down-wide-narrow';
import ArrowUpNarrowWide from 'lucide-react/icons/arrow-up-narrow-wide';
import Check from 'lucide-react/icons/check';
import ChevronDown from 'lucide-react/icons/chevron-down';
import Clock from 'lucide-react/icons/clock';
import RefreshCw from 'lucide-react/icons/refresh-cw';
import type { Match, TemperatureUnit } from '../types';
import { dateLabel, relativeAge, timeLabel, unannouncedLineupNote } from '../presentation';
import type { useMatchSummary } from '../useMatchSummary';
import { MatchStats } from './MatchStats';
import { MatchLineups } from './MatchLineups';
import { dedupeMatchEndEvents, groupSameIncidentEvents, MatchEvents } from './MatchEvents';
import { MatchOverview } from './MatchOverview';
import { isCard, isGoal, isMatchMilestone, isSubstitution, isVarReview, keyEvent } from './matchEventKinds';
import { createMatchMemory, MATCH_SECTIONS } from '../matchMemory';
import type { CommentaryType, MatchMemory, MatchSection } from '../matchMemory';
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

const andList = (items: string[]) =>
  items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;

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
}: {
  match: Match;
  summary: MatchSummaryState;
  onSectionChange?: (section: MatchSection) => void;
  memory?: MatchMemory;
  temperatureUnit?: TemperatureUnit;
  heroShowsScorers?: boolean;
}) {
  const { loading, error, retry } = summary;
  const data = summary.data;
  const [view, setView] = useState(() => memory?.view ?? createMatchMemory().view);
  const [filterMenuOpen, setFilterMenuOpen] = useState(false);
  const filterMenuRef = useRef<HTMLDivElement>(null);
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
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setFilterMenuOpen(false);
        event.stopPropagation();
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
  const timelineEvents =
    eventType === 'all' && !events.some((event) => event.period === 1) && events.some((event) => event.period === 2)
      ? [
          {
            id: 'quiet-first-half',
            minute: 'HT',
            period: 1,
            seconds: 2700,
            kind: 'half-time',
            text: 'No key events in the first half.',
            teamId: null,
          },
          ...visibleEvents,
        ]
      : visibleEvents;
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
  const enabledTabs = tabs.filter((name) => !upcomingSection(name));
  const missingSections = tabs.filter((name) => upcomingSection(name));
  const lockedNote = preKickoffNote(missingSections, match.kickoff);
  const lockedNoteId = sectionId + '-prekickoff';
  const select = (name: MatchSection) => {
    setView((current) => ({ ...current, section: name }));
    onSectionChange?.(name);
    if (onSectionChange) return;
    requestAnimationFrame(() => {
      const body = document.querySelector<HTMLElement>('.detail-body');
      if (body) body.scrollTo({ top: 0 });
    });
  };
  useLayoutEffect(() => {
    if (!upcomingSection(tab)) return;
    setView((current) => ({ ...current, section: 'Overview' }));
    onSectionChange?.('Overview');
  }, [tab, onSectionChange, upcomingSection]);
  useEffect(() => {
    const active = tabsRef.current?.querySelector<HTMLElement>('[aria-selected="true"]');
    active?.scrollIntoView?.({ block: 'nearest', inline: 'center' });
  }, [tab, lockedNote]);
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
        aria-describedby={lockedNote ? lockedNoteId : undefined}
      >
        {tabs.map((name) => {
          const upcoming = upcomingSection(name);
          const hint = name === 'Lineups' ? unannouncedLineupNote(match.kickoff) : 'Available once the match starts';
          return (
            <button
              key={name}
              role="tab"
              id={sectionId + '-' + name}
              className={upcoming ? 'tab-upcoming' : undefined}
              aria-controls={sectionId + '-panel'}
              aria-selected={tab === name}
              aria-description={upcoming ? hint : undefined}
              title={upcoming ? hint : undefined}
              disabled={upcoming}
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
              </span>
            </button>
          );
        })}
      </div>
      {lockedNote && (
        <p className="prekickoff-note" id={lockedNoteId}>
          <Clock size={12} aria-hidden="true" />
          <span>{lockedNote}</span>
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
                Number.isNaN(Date.parse(data.updatedAt))
                  ? undefined
                  : `${dateLabel(data.updatedAt)} ${timeLabel(data.updatedAt)}`
              }
            >
              Saved details · updated {relativeAge(data.updatedAt)}
              {error && ` · ${error}`}
            </span>
            <button
              type="button"
              className="text-button refresh-details"
              aria-label="Refresh match details"
              title="Refresh lineups, statistics and commentary"
              onClick={() => void summary.refresh()}
              disabled={summary.refreshing || loading}
              aria-busy={summary.refreshing}
            >
              <RefreshCw size={13} className={summary.refreshing ? 'spin' : ''} aria-hidden="true" />
              Retry
            </button>
          </div>
        )}
        {loading && !data && (
          <div className="skeletons" role="status" aria-label="Loading match details">
            <div />
          </div>
        )}
        {error && !data && (
          <p role="status">
            {error}{' '}
            <button className="text-button" onClick={retry}>
              Retry details
            </button>
          </p>
        )}

        {tab === 'Overview' && (!loading || data) && (
          <MatchOverview
            match={match}
            data={data}
            temperatureUnit={temperatureUnit}
            heroShowsScorers={heroShowsScorers}
            hideLineupTimingNote={missingSections.includes('Lineups')}
            onOpenLineups={() => select('Lineups')}
            onOpenStats={sectionAvailable('Stats') ? () => select('Stats') : undefined}
          />
        )}
        {tab === 'Commentary' &&
          (!loading || data) &&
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
                        title={`${chip.events.length} ${chip.events.length === 1 ? 'event' : 'events'}`}
                        onClick={() => {
                          setFilterMenuOpen(false);
                          setView((current) => ({ ...current, eventType: chip.value }));
                        }}
                      >
                        {chip.label} ({chip.events.length})
                      </button>
                    ))}
                    {overflowChips.length > 0 && (
                      <div className="commentary-filter-overflow" ref={filterMenuRef}>
                        <button
                          type="button"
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
              <MatchEvents
                match={match}
                events={timelineEvents}
                commentary
                newestFirst={newestFirst}
                lastPeriod={lastPeriod}
              />
            </>
          ) : (
            <p className="field-note">
              {match.status === 'scheduled'
                ? 'Commentary will be available once the match starts.'
                : 'No commentary is available for this match.'}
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
        {((tab === 'Stats' && !data) || (tab === 'Lineups' && !data?.players.length)) && !loading && (
          <p className="field-note">
            {match.status === 'scheduled'
              ? tab === 'Lineups'
                ? unannouncedLineupNote(match.kickoff)
                : 'Statistics will be available once the match starts.'
              : `No ${tab.toLowerCase()} are available for this match.`}
          </p>
        )}
      </div>
    </section>
  );
}
