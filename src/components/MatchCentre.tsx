import { useCallback, useId, useLayoutEffect, useState } from 'react';
import ArrowDown from 'lucide-react/icons/arrow-down';
import ArrowUp from 'lucide-react/icons/arrow-up';
import RefreshCw from 'lucide-react/icons/refresh-cw';
import type { Match, TemperatureUnit } from '../types';
import { dateLabel, relativeAge, timeLabel } from '../presentation';
import type { useMatchSummary } from '../useMatchSummary';
import { MatchStats } from './MatchStats';
import { MatchLineups } from './MatchLineups';
import { MatchPreview } from './MatchPreview';
import { dedupeMatchEndEvents, groupSameIncidentEvents, MatchEvents } from './MatchEvents';
import { MatchOverview } from './MatchOverview';
import { isCard, isGoal, isSubstitution, isVarReview, keyEvent } from './matchEventKinds';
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
function preKickoffNote(missing: MatchSection[]): string | null {
  const atKickoff = missing.filter((name): name is 'Stats' | 'Commentary' => name === 'Stats' || name === 'Commentary');
  if (!atKickoff.length) return null;
  return `Not available before kick-off: ${andList(atKickoff.map((name) => LOCKED_SECTION_NAMES[name]))}.`;
}

const COMMENTARY_CHIPS: ReadonlyArray<{
  value: CommentaryType;
  label: string;
  includes: (kind: CommentaryEvent['kind']) => boolean;
}> = [
  { value: 'all', label: 'All', includes: () => true },
  { value: 'key', label: 'Key moments', includes: keyEvent },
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
  const sectionAvailable = useCallback(
    (name: MatchSection) =>
      name === 'Overview' ||
      (name === 'Stats'
        ? (data?.statistics.length ?? 0) > 0
        : name === 'Lineups'
          ? (data?.players.length ?? 0) > 0
          : (data?.events.length ?? 0) > 0),
    [data?.statistics.length, data?.players.length, data?.events.length],
  );
  const upcomingSection = useCallback(
    (name: MatchSection) => match.status === 'scheduled' && !sectionAvailable(name),
    [match.status, sectionAvailable],
  );
  const enabledTabs = tabs.filter((name) => !upcomingSection(name));
  const lockedNote = preKickoffNote(tabs.filter((name) => upcomingSection(name)));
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
  return (
    <section className="match-centre" aria-label="Match centre" aria-busy={loading}>
      <div
        className="centre-tabs scoped-tabs"
        role="tablist"
        aria-label="Match centre sections"
        aria-describedby={lockedNote ? lockedNoteId : undefined}
      >
        {tabs.map((name) => {
          const upcoming = upcomingSection(name);
          const hint =
            name === 'Lineups'
              ? 'Lineups usually appear about an hour before kick-off.'
              : 'Available once the match starts';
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
              {upcoming && <small className="tab-soon">Soon</small>}
            </button>
          );
        })}
      </div>
      {lockedNote && (
        <p className="prekickoff-note" id={lockedNoteId}>
          {lockedNote}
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
              <RefreshCw size={13} className={summary.refreshing ? 'spin' : ''} />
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
          <>
            <MatchOverview
              match={match}
              data={data}
              temperatureUnit={temperatureUnit}
              heroShowsScorers={heroShowsScorers}
            />
            <MatchPreview match={match} data={data} />
          </>
        )}
        {tab === 'Commentary' &&
          (!loading || data) &&
          (events.length ? (
            <>
              <div className="commentary-controls">
                <div className="timeline-toolbar">
                  <div
                    ref={wheelScrollX}
                    className="commentary-filter-chips chip-strip"
                    role="group"
                    aria-label="Commentary event type"
                  >
                    {chips
                      .filter((chip) => chip.events.length > 0)
                      .map((chip) => (
                        <button
                          key={chip.value}
                          type="button"
                          className={eventType === chip.value ? 'is-active' : undefined}
                          aria-pressed={eventType === chip.value}
                          title={`${chip.events.length} ${chip.events.length === 1 ? 'event' : 'events'}`}
                          onClick={() => setView((current) => ({ ...current, eventType: chip.value }))}
                        >
                          {chip.label} ({chip.events.length})
                        </button>
                      ))}
                  </div>
                  <div className="commentary-toolbar-meta">
                    <button
                      type="button"
                      className="sort-toggle"
                      title={
                        newestFirst
                          ? 'Showing newest first · click for oldest first'
                          : 'Showing oldest first · click for newest first'
                      }
                      onClick={toggleSort}
                    >
                      {newestFirst ? (
                        <ArrowDown size={12} aria-hidden="true" />
                      ) : (
                        <ArrowUp size={12} aria-hidden="true" />
                      )}
                      {newestFirst ? 'Newest first' : 'Oldest first'}
                    </button>
                    {filtered && (
                      <span className="timeline-count" role="status">
                        {visibleEvents.length} of {events.length} events
                      </span>
                    )}
                  </div>
                </div>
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
                ? 'Lineups usually appear about an hour before kick-off.'
                : 'Statistics will be available once the match starts.'
              : `No ${tab.toLowerCase()} are available for this match.`}
          </p>
        )}
      </div>
    </section>
  );
}
