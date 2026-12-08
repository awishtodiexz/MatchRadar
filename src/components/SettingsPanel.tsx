import { useEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties, KeyboardEvent } from 'react';
import { isTauri, invoke } from '@tauri-apps/api/core';
import { enable, disable, isEnabled } from '@tauri-apps/plugin-autostart';
import Bell from 'lucide-react/icons/bell';
import Check from 'lucide-react/icons/check';
import ClipboardCopy from 'lucide-react/icons/clipboard-copy';
import Info from 'lucide-react/icons/info';
import Power from 'lucide-react/icons/power';
import Search from 'lucide-react/icons/search';
import X from 'lucide-react/icons/x';
import { allBundledClubs, clubMatchesSearch, domesticClubs, legacyPremierLeagueClubs, searchText } from '../teams';
import { TEXT_SIZES } from '../types';
import type { Competition, FixtureGrouping, Match, Settings, Team, TemperatureUnit, TimeFormat } from '../types';
import { Badge, Toggle, ViewHeading } from './WidgetUi';
import { APP_VERSION } from '../version';
import { competitionViewKey, domesticLeagueIds, LEAGUES } from '../leagues';
import { useApp } from '../store';

const sections = ['Teams', 'Appearance', 'Alerts', 'App'] as const;
type Section = (typeof sections)[number];

const SINGLE_KEY_SHORTCUTS = [
  { keys: ['1–5'], label: 'Switch to All, Live, Upcoming, Results or Table' },
  { keys: ['/'], label: 'Filter matches' },
  { keys: ['R'], label: 'Refresh scores' },
  { keys: ['[', ']'], label: 'Previous / next match' },
];

export function SettingsPanel({
  settings,
  save,
  back,
  matches,
  backLabel,
  shortcutUnavailable = false,
}: {
  settings: Settings;
  save: (s: Partial<Settings>) => Promise<unknown>;
  back: () => void;
  matches: Match[];
  backLabel?: string;
  shortcutUnavailable?: boolean;
}) {
  const snapshot = useApp((state) => state.snapshot);
  const [section, setSection] = useState<Section>('Teams');
  const [query, setQuery] = useState('');
  const [notice, setNotice] = useState('');
  const noticeRef = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    noticeRef.current?.scrollIntoView?.({ block: 'nearest' });
  }, [notice]);
  const [autostart, setAutostart] = useState<boolean | null>(null);
  const [startupError, setStartupError] = useState(false);
  const [testing, setTesting] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const resetTrigger = useRef<HTMLButtonElement>(null);
  const resetConfirmation = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (confirmReset) resetConfirmation.current?.focus();
  }, [confirmReset]);
  const [expandedLeagues, setExpandedLeagues] = useState<Partial<Record<Competition, boolean>>>({});
  const [confirmClear, setConfirmClear] = useState(false);
  const clearTrigger = useRef<HTMLButtonElement>(null);
  const clearConfirmation = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (confirmClear) clearConfirmation.current?.focus();
  }, [confirmClear]);
  const [opacity, setOpacity] = useState(Math.max(70, settings.opacity));
  const opacityDirty = useRef(false);
  const opacityTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const latestOpacity = useRef(Math.max(70, settings.opacity));
  const setOpacityPreview = useApp((state) => state.setOpacityPreview);
  const panel = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const native = isTauri();
  useEffect(() => {
    if (!opacityDirty.current) setOpacity(Math.max(70, settings.opacity));
  }, [settings.opacity]);
  useEffect(() => {
    let disposed = false;
    if (native)
      void isEnabled()
        .then((value) => {
          if (!disposed) setAutostart(value);
        })
        .catch(() => {
          if (!disposed) setStartupError(true);
        });
    return () => {
      disposed = true;
    };
  }, [native]);

  const availableClubs = useMemo(() => {
    const teams = new Map<string, Team>();
    for (const team of allBundledClubs) teams.set(team.id, team);
    for (const [id, team] of Object.entries(settings.favoriteClubs ?? {})) {
      if (!teams.has(id)) teams.set(id, team);
    }
    for (const match of matches) {
      teams.set(match.home.id, match.home);
      teams.set(match.away.id, match.away);
    }
    return [...teams.values()];
  }, [matches, settings.favoriteClubs]);

  const byId = useMemo(() => new Map(availableClubs.map((team) => [team.id, team])), [availableClubs]);
  const favoriteIds = useMemo(() => [...new Set(settings.favorites)], [settings.favorites]);
  const favoriteSet = useMemo(() => new Set(favoriteIds), [favoriteIds]);

  const clubLeagues = useMemo(() => {
    const leagues = new Map<string, Competition>();
    for (const match of matches) {
      if (!domesticLeagueIds.includes(match.league)) continue;
      leagues.set(match.home.id, match.league);
      leagues.set(match.away.id, match.league);
    }
    for (const league of domesticLeagueIds)
      for (const club of domesticClubs[league] ?? []) if (!leagues.has(club.id)) leagues.set(club.id, league);
    return leagues;
  }, [matches]);
  const leagueOf = (id: string): Competition => clubLeagues.get(id) ?? 'championsLeague';

  const legacyById = useMemo(() => new Map(legacyPremierLeagueClubs.map((team) => [team.id, team])), []);
  const followedClubs = favoriteIds
    .map((id) => byId.get(id) ?? legacyById.get(id))
    .filter((club): club is Team => !!club)
    .sort((a, b) => a.name.localeCompare(b.name));
  const unknownFavoriteIds = favoriteIds.filter((id) => !byId.has(id) && !legacyById.has(id));

  const unfollowedClubs = useMemo(
    () => availableClubs.filter((club) => !favoriteSet.has(club.id)).sort((a, b) => a.name.localeCompare(b.name)),
    [availableClubs, favoriteSet],
  );

  const needle = searchText(query);
  const matchesQuery = (club: Team) => clubMatchesSearch(club, needle);
  const followedVisible = needle ? followedClubs.filter(matchesQuery) : followedClubs;
  const unfollowedVisible = needle ? unfollowedClubs.filter(matchesQuery) : unfollowedClubs;
  const unknownVisible = needle
    ? unknownFavoriteIds.filter((id) => `unavailable club ${id}`.toLocaleLowerCase().includes(needle))
    : unknownFavoriteIds;
  const anyVisible = !!followedVisible.length || !!unfollowedVisible.length || !!unknownVisible.length;

  const update = (patch: Partial<Settings>) => {
    void save(patch);
  };
  const commitOpacity = (value: number) => {
    if (!opacityDirty.current) return;
    opacityDirty.current = false;
    if (opacityTimer.current) {
      clearTimeout(opacityTimer.current);
      opacityTimer.current = undefined;
    }
    latestOpacity.current = value;
    update({ opacity: value });
    setOpacityPreview(null);
  };
  const commitRef = useRef(commitOpacity);
  commitRef.current = commitOpacity;
  useEffect(
    () => () => {
      if (opacityTimer.current) clearTimeout(opacityTimer.current);
      if (opacityDirty.current) commitRef.current(latestOpacity.current);
    },
    [],
  );
  const previewOpacity = (value: number) => {
    setOpacity(value);
    latestOpacity.current = value;
    opacityDirty.current = true;
    setOpacityPreview(value);
    if (opacityTimer.current) clearTimeout(opacityTimer.current);
    opacityTimer.current = setTimeout(() => {
      opacityTimer.current = undefined;
      commitOpacity(value);
    }, 300);
  };
  const toggleFavorite = (id: string) => {
    const following = favoriteSet.has(id);
    const favorites = following
      ? settings.favorites.filter((favorite) => favorite !== id)
      : [...settings.favorites, id];
    const favoriteClubs = { ...(settings.favoriteClubs ?? {}) };
    if (following) {
      delete favoriteClubs[id];
      if (byId.has(id)) setExpandedLeagues((current) => ({ ...current, [leagueOf(id)]: true }));
    } else {
      const club = byId.get(id);
      if (club) favoriteClubs[id] = club;
    }
    update({ favorites, favoriteClubs });
    setTimeout(() => (document.getElementById('club-' + id) ?? search.current)?.focus(), 0);
  };
  const clearAllFavorites = () => {
    update({ favorites: [], favoriteClubs: {} });
    setConfirmClear(false);
    search.current?.focus();
  };
  const clubButton = (club: Team) => (
    <button
      key={club.id}
      id={'club-' + club.id}
      className="club"
      title={club.name}
      aria-pressed={favoriteSet.has(club.id)}
      onClick={() => toggleFavorite(club.id)}
    >
      <Badge team={club} />
      <span>{club.name}</span>
      <span className={'check ' + (favoriteSet.has(club.id) ? 'selected' : '')} aria-hidden="true">
        {favoriteSet.has(club.id) && <Check size={13} />}
      </span>
    </button>
  );
  const activate = (next: Section) => {
    setSection(next);
    setNotice('');
    setConfirmReset(false);
    setConfirmClear(false);
    if (panel.current) panel.current.scrollTop = 0;
  };
  const tabKey = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const next =
      event.key === 'ArrowRight'
        ? (index + 1) % sections.length
        : event.key === 'ArrowLeft'
          ? (index + sections.length - 1) % sections.length
          : event.key === 'Home'
            ? 0
            : event.key === 'End'
              ? sections.length - 1
              : undefined;
    if (next === undefined) return;
    event.preventDefault();
    activate(sections[next]);
    document.getElementById('settings-tab-' + sections[next])?.focus();
  };
  const copyDiagnostics = async () => {
    const report = [
      `MatchRadar ${APP_VERSION} (${native ? 'desktop' : 'browser preview'})`,
      `User agent: ${navigator.userAgent}`,
      `Time zone: ${Intl.DateTimeFormat().resolvedOptions().timeZone}`,
      `Settings: theme=${settings.theme} view=${competitionViewKey(settings.competitionView)} compact=${settings.compact} onTop=${settings.alwaysOnTop} followed=${settings.favorites.length} bells=${Object.keys(settings.matchAlerts).length}`,
      `Snapshot: matches=${snapshot?.matches.length ?? 0} updated=${snapshot?.updatedAt ?? 'never'} partial=${!!snapshot?.partial} rateLimitedUntil=${snapshot?.rateLimitedUntil ?? 'none'}`,
      ...Object.entries(snapshot?.leagueStatus ?? {}).map(
        ([league, status]) =>
          `${league}: scores=${status.updatedAt ?? 'never'} fixtures=${status.fixtureUpdatedAt ?? 'never'} results=${status.recentUpdatedAt ?? 'never'}${status.scoreError ? ` scoreError="${status.scoreError}"` : ''}${status.fixtureError ? ` fixtureError="${status.fixtureError}"` : ''}${status.recentError ? ` resultsError="${status.recentError}"` : ''}`,
      ),
    ].join('\n');
    try {
      await navigator.clipboard.writeText(report);
      setNotice('Diagnostics copied. Paste them into a bug report.');
    } catch {
      setNotice('Could not copy diagnostics to the clipboard.');
    }
  };
  const test = async () => {
    setTesting(true);
    try {
      if (native) await invoke('test_notification');
      setNotice(
        native
          ? 'Test notification requested. Check Windows notification settings if it does not appear.'
          : 'Notifications are available in the desktop app.',
      );
    } catch {
      setNotice('Could not request a test notification. Check your Windows notification settings.');
    } finally {
      setTesting(false);
    }
  };
  const quitApp = () => {
    if (!native) return;
    void invoke('quit_app').catch(() => setNotice('Could not quit MatchRadar.'));
  };
  const matchAlertEntries = Object.entries(settings.matchAlerts).map(([id, pref]) => {
    const found = matches.find((m) => m.id === id);
    return {
      id,
      enabled: pref.enabled,
      label: found ? `${found.home.name} vs ${found.away.name}` : 'Scheduled match',
    };
  });
  const removeMatchAlert = (id: string) => {
    const next = { ...settings.matchAlerts };
    delete next[id];
    update({ matchAlerts: next });
  };
  return (
    <>
      <ViewHeading title="Settings" eyebrow="" back={back} backLabel={backLabel} />
      <div className="settings-tabs" role="tablist" aria-label="Settings sections">
        {sections.map((name, index) => (
          <button
            key={name}
            role="tab"
            id={'settings-tab-' + name}
            aria-controls="settings-panel"
            aria-selected={section === name}
            tabIndex={section === name ? 0 : -1}
            onKeyDown={(e) => tabKey(e, index)}
            onClick={() => activate(name)}
          >
            <span className="tab-label" data-label={name}>
              <span>{name}</span>
            </span>
          </button>
        ))}
      </div>
      <div
        ref={panel}
        className="settings-body"
        role="tabpanel"
        id="settings-panel"
        aria-labelledby={'settings-tab-' + section}
        tabIndex={0}
      >
        {section === 'Teams' && (
          <>
            <div className="section-intro">
              <h3>Your clubs</h3>
              <p>Follow clubs to filter matches and choose which teams can send alerts.</p>
            </div>
            <label className="search">
              <Search size={14} aria-hidden="true" />
              <input
                ref={search}
                type="search"
                aria-label="Search clubs"
                placeholder="Search all clubs…"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape' && query) {
                    e.preventDefault();
                    e.stopPropagation();
                    setQuery('');
                  }
                }}
              />
            </label>
            {!!followedVisible.length && (
              <section className="team-group" aria-labelledby="team-group-followed">
                <div className="team-group-title team-group-header">
                  <h4 id="team-group-followed">
                    Followed clubs <span>{followedVisible.length}</span>
                  </h4>
                  {favoriteIds.length > 1 && !needle && (
                    <>
                      {confirmClear ? (
                        <div className="confirm-inline" role="group" aria-label="Confirm unfollowing every club">
                          <button
                            ref={clearConfirmation}
                            type="button"
                            className="text-button danger"
                            onClick={clearAllFavorites}
                          >
                            Confirm
                          </button>
                          <button
                            type="button"
                            className="text-button"
                            onClick={() => {
                              setConfirmClear(false);
                              requestAnimationFrame(() => clearTrigger.current?.focus());
                            }}
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          ref={clearTrigger}
                          type="button"
                          className="text-button clear-clubs"
                          onClick={() => setConfirmClear(true)}
                        >
                          Unfollow all {favoriteIds.length}
                        </button>
                      )}
                    </>
                  )}
                </div>
                <div>{followedVisible.map(clubButton)}</div>
              </section>
            )}
            {!!unknownVisible.length && (
              <section className="team-group" aria-labelledby="team-group-unknown">
                <h4 id="team-group-unknown" className="team-group-title">
                  Saved clubs <span>{unknownVisible.length}</span>
                </h4>
                <div>
                  {unknownVisible.map((id, index) => {
                    const label = unknownFavoriteIds.length > 1 ? `Saved club ${index + 1}` : 'Saved club';
                    return (
                      <button
                        key={id}
                        className="club"
                        aria-pressed="true"
                        aria-label={`Unfollow ${label}`}
                        title={`Unfollow ${label}`}
                        onClick={() => toggleFavorite(id)}
                      >
                        <span className="badge" aria-hidden="true">
                          ?
                        </span>
                        <span>{label}</span>
                        <span className="check selected" aria-hidden="true">
                          <Check size={13} />
                        </span>
                      </button>
                    );
                  })}
                </div>
              </section>
            )}
            {LEAGUES.map(({ id: key, name: label }) => {
              const teams = unfollowedVisible.filter((club) => leagueOf(club.id) === key);
              if (!teams.length) return null;
              const open = !!needle || expandedLeagues[key];
              const bodyId = `team-group-${key}-clubs`;
              const titleId = `team-group-${key}`;
              return (
                <section className="team-group" aria-labelledby={titleId} key={key}>
                  <div className="team-group-title team-group-header">
                    <h4 id={titleId}>
                      {label} <span>{teams.length}</span>
                    </h4>
                    {!needle && (
                      <button
                        type="button"
                        className="text-button clear-clubs"
                        aria-expanded={!!open}
                        aria-controls={bodyId}
                        aria-label={`${open ? 'Hide' : 'Show'} all ${teams.length} ${label} clubs`}
                        onClick={() => setExpandedLeagues((current) => ({ ...current, [key]: !current[key] }))}
                      >
                        {open ? 'Hide all' : `Show all ${teams.length}`}
                      </button>
                    )}
                  </div>
                  <div id={bodyId}>{open && teams.map(clubButton)}</div>
                </section>
              );
            })}
            {!anyVisible && needle && (
              <div className="search-empty" role="status">
                <p>No clubs match “{query}”.</p>
                <button
                  className="text-button"
                  onClick={() => {
                    search.current?.focus();
                    setQuery('');
                  }}
                >
                  Clear search
                </button>
              </div>
            )}
          </>
        )}
        {section === 'Appearance' && (
          <>
            <div className="segmented-row">
              <span className="segmented-label">Theme</span>
              <div className="segmented-control" role="group" aria-label="Theme">
                {(
                  [
                    ['dark', 'Dark'],
                    ['light', 'Light'],
                    ['system', 'System'],
                  ] as const
                ).map(([value, label]) => (
                  <button
                    key={value}
                    type="button"
                    aria-pressed={settings.theme === value}
                    onClick={() => update({ theme: value })}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
            <div className="segmented-row">
              <span className="segmented-label">Text size</span>
              <div className="segmented-control" role="group" aria-label="Text size">
                {TEXT_SIZES.map((value) => (
                  <button
                    key={value}
                    type="button"
                    aria-pressed={(settings.textSize ?? 100) === value}
                    onClick={() => update({ textSize: value })}
                  >
                    {value}%
                  </button>
                ))}
              </div>
            </div>
            <div className="segmented-row">
              <span className="segmented-label">Clock</span>
              <div className="segmented-control" role="group" aria-label="Clock format">
                {(
                  [
                    ['system', 'System'],
                    ['12h', '12h'],
                    ['24h', '24h'],
                  ] as ReadonlyArray<[TimeFormat, string]>
                ).map(([value, label]) => (
                  <button
                    key={value}
                    type="button"
                    aria-pressed={(settings.timeFormat ?? 'system') === value}
                    onClick={() => update({ timeFormat: value })}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
            <div className="segmented-row">
              <span className="segmented-label">Group matches by</span>
              <div className="segmented-control" role="group" aria-label="Group matches by">
                {(
                  [
                    ['kickoff', 'Kick-off time'],
                    ['competition', 'Competition'],
                  ] as ReadonlyArray<[FixtureGrouping, string]>
                ).map(([value, label]) => (
                  <button
                    key={value}
                    type="button"
                    aria-pressed={(settings.fixtureGrouping ?? 'kickoff') === value}
                    onClick={() => update({ fixtureGrouping: value })}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
            <div className="segmented-row">
              <span className="segmented-label">Temperature</span>
              <div className="segmented-control" role="group" aria-label="Temperature unit">
                {(
                  [
                    ['celsius', '°C'],
                    ['fahrenheit', '°F'],
                  ] as ReadonlyArray<[TemperatureUnit, string]>
                ).map(([value, label]) => (
                  <button
                    key={value}
                    type="button"
                    aria-pressed={(settings.temperatureUnit ?? 'celsius') === value}
                    onClick={() => update({ temperatureUnit: value })}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
            <p className="field-note">Temperature appears in Match Centre when a forecast is available.</p>
            <Toggle
              label="Compact layout"
              description="Tighter row spacing and a smaller widget window"
              value={settings.compact}
              onChange={(compact) => update({ compact })}
            />
            {!native && (
              <p className="field-note">
                Browser preview changes spacing only. The desktop app also resizes the window.
              </p>
            )}
            <Toggle
              label="Reduce motion"
              description="Use fewer transitions and animations"
              value={settings.reducedMotion}
              onChange={(reducedMotion) => update({ reducedMotion })}
            />
            <label className="range-label">
              Panel opacity<span>{opacity}%</span>
              <input
                type="range"
                min="70"
                max="100"
                aria-label="Panel opacity"
                aria-valuetext={`${opacity} percent background opacity`}
                style={{ '--range-progress': `${((opacity - 70) / 30) * 100}%` } as CSSProperties}
                value={opacity}
                onChange={(e) => previewOpacity(Number(e.target.value))}
                onPointerUp={() => commitOpacity(opacity)}
                onBlur={() => commitOpacity(opacity)}
              />
            </label>
          </>
        )}
        {section === 'Alerts' && (
          <>
            <div className="section-intro">
              <h3>Alerts for your clubs</h3>
              <p>
                These are the defaults for clubs you follow. A match set to On always sends its alerts. Full-time alerts
                also need the Full-time result switch.
              </p>
            </div>
            {settings.favorites.length === 0 && (
              <div className="alerts-empty-hint" role="status">
                <span>You aren’t following any clubs yet.</span>
                <button type="button" className="text-button" onClick={() => activate('Teams')}>
                  Choose clubs
                </button>
              </div>
            )}
            <Toggle
              label="Goals"
              description="Notify when a goal is scored in a followed club’s match"
              value={settings.goals}
              onChange={(goals) => update({ goals })}
            />
            <Toggle
              label="Half-time score"
              description="Notify with the score at half-time"
              value={settings.halfTime !== false}
              onChange={(halfTime) => update({ halfTime })}
            />
            <Toggle
              label="Full-time result"
              description="Notify with the final score when a match ends, for followed clubs and match bells"
              value={!!settings.fullTime}
              onChange={(fullTime) => update({ fullTime })}
            />
            <Toggle
              label="Match kicks off"
              description="Notify when a followed club’s match starts"
              value={settings.starts}
              onChange={(starts) => update({ starts })}
            />
            <Toggle
              label="Red cards"
              description="Notify when a player is sent off"
              value={!!settings.redCards}
              onChange={(redCards) => update({ redCards })}
            />
            <Toggle
              label="Kick-off reminders"
              description="Remind before a followed club’s match begins"
              value={settings.reminders}
              onChange={(reminders) => update({ reminders })}
            />
            <label className="select-row">
              Remind me
              <select
                aria-label="Reminder time"
                aria-describedby="reminder-help"
                disabled={!settings.reminders && !Object.values(settings.matchAlerts).some((alert) => alert.enabled)}
                value={settings.reminderMinutes}
                onChange={(e) => update({ reminderMinutes: Number(e.target.value) })}
              >
                <option value="5">5 minutes before</option>
                <option value="15">15 minutes before</option>
                <option value="30">30 minutes before</option>
                <option value="60">1 hour before</option>
              </select>
            </label>
            <p id="reminder-help" className="field-note">
              {!settings.reminders && !Object.values(settings.matchAlerts).some((alert) => alert.enabled)
                ? 'Turn on kick-off reminders or a match bell to change the reminder time.'
                : 'Match bells use this time too.'}
            </p>
            <Toggle
              label="Notification sound"
              description="Play the Windows notification sound for match alerts"
              value={settings.notificationSound !== false}
              onChange={(notificationSound) => update({ notificationSound })}
            />
            <button className="outline-button" onClick={() => void test()} disabled={testing} aria-busy={testing}>
              <Bell size={14} aria-hidden="true" />
              {testing ? 'Requesting notification…' : 'Send test notification'}
            </button>
            {!!matchAlertEntries.length && (
              <div className="alert-overrides">
                <div className="alert-overrides-head">
                  <h4>Match overrides ({matchAlertEntries.length})</h4>
                  {confirmReset ? (
                    <div className="confirm-inline" role="group" aria-label="Confirm reset match bells">
                      <button
                        ref={resetConfirmation}
                        className="text-button danger"
                        onClick={() => {
                          setConfirmReset(false);
                          panel.current?.focus();
                          update({ matchAlerts: {} });
                        }}
                      >
                        Confirm
                      </button>
                      <button
                        className="text-button"
                        onClick={() => {
                          setConfirmReset(false);
                          requestAnimationFrame(() => resetTrigger.current?.focus());
                        }}
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <button ref={resetTrigger} className="text-button reset-all" onClick={() => setConfirmReset(true)}>
                      Reset all
                    </button>
                  )}
                </div>
                <ul className="override-list">
                  {matchAlertEntries.map((entry) => (
                    <li key={entry.id}>
                      <span className="override-match">{entry.label}</span>
                      <span className={'override-badge ' + (entry.enabled ? 'is-on' : 'is-muted')}>
                        {entry.enabled ? 'On' : 'Muted'}
                      </span>
                      <button
                        type="button"
                        className="icon-button override-remove"
                        aria-label={`Remove alert override for ${entry.label}`}
                        title="Reset to club default"
                        onClick={() => removeMatchAlert(entry.id)}
                      >
                        <X size={12} aria-hidden="true" />
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </>
        )}
        {section === 'App' && (
          <>
            <div className="section-intro">
              <h3>
                MatchRadar <span className="version">{APP_VERSION}</span>
              </h3>
            </div>
            <Toggle
              label="Always on top"
              description="Keep the widget above other windows"
              value={settings.alwaysOnTop}
              onChange={(alwaysOnTop) => update({ alwaysOnTop })}
            />
            <Toggle
              label="Close to system tray"
              description="Keep MatchRadar running in the tray when closed so alerts keep arriving"
              disabled={!native}
              value={settings.closeToTray !== false}
              onChange={(closeToTray) => update({ closeToTray })}
            />
            <Toggle
              label="Launch with Windows"
              description={
                !native
                  ? 'Available in the desktop app'
                  : startupError
                    ? 'Startup preference unavailable'
                    : autostart === null
                      ? 'Checking startup preference…'
                      : 'Open MatchRadar when you sign in'
              }
              disabled={!native || autostart === null}
              value={autostart ?? false}
              onChange={(value) => {
                void (value ? enable() : disable())
                  .then(() => setAutostart(value))
                  .catch(() => setNotice('Could not change the Windows startup setting.'));
              }}
            />
            <Toggle
              label="Start hidden in tray"
              description={
                !native
                  ? 'Available in the desktop app'
                  : autostart !== true
                    ? 'Enable Launch with Windows to use this setting'
                    : 'Start in the system tray without opening the window'
              }
              disabled={!native || autostart !== true}
              value={settings.startHidden}
              onChange={(startHidden) => update({ startHidden })}
            />
            {startupError && (
              <p className="notice" role="status">
                Could not read the Windows startup setting. Reopen Settings to try again.
              </p>
            )}
            <Toggle
              label="Single-key shortcuts"
              description="Navigate with single keys when not typing"
              value={settings.singleKeyShortcuts !== false}
              onChange={(singleKeyShortcuts) => update({ singleKeyShortcuts })}
            />
            <div
              className="shortcut-table"
              role="group"
              aria-label="Single-key navigation shortcuts"
              aria-description={
                settings.singleKeyShortcuts === false ? 'Single-key shortcuts are turned off' : undefined
              }
            >
              <h4>Navigation keys</h4>
              {SINGLE_KEY_SHORTCUTS.map(({ keys, label }) => (
                <div
                  className={'shortcut-row' + (settings.singleKeyShortcuts === false ? ' is-disabled' : '')}
                  key={label}
                >
                  <span>{label}</span>
                  <span className="shortcut-keys">
                    {keys.map((key) => (
                      <kbd key={key}>{key}</kbd>
                    ))}
                  </span>
                </div>
              ))}
            </div>
            <div className="shortcut-table" role="group" aria-labelledby="widget-shortcuts">
              <h4 id="widget-shortcuts">Widget controls</h4>
              <div className="shortcut-row">
                <span>Go back / close</span>
                <kbd>Esc</kbd>
              </div>
              <div className="shortcut-row">
                <span>Text size</span>
                <span className="shortcut-keys">
                  <kbd>Ctrl+=</kbd>
                  <kbd>Ctrl+−</kbd>
                  <kbd>Ctrl+0</kbd>
                </span>
              </div>
              <div className="shortcut-row">
                <span>Show or hide widget</span>
                {shortcutUnavailable ? <span>System tray icon</span> : <kbd>Ctrl+Shift+M</kbd>}
              </div>
            </div>
            <div className="about">
              <Info size={16} aria-hidden="true" />
              <p>
                Scores come from ESPN’s public endpoints and may be delayed or unavailable. Not affiliated with ESPN,
                the Premier League, or UEFA.
              </p>
            </div>
            <div className="app-footer-actions">
              <button
                type="button"
                className="outline-button"
                onClick={() => {
                  update({ onboardingCompleted: false });
                  back();
                }}
                title="Reopen the quick club picker"
              >
                Pick your clubs
              </button>
              <button
                className="outline-button"
                onClick={() => void copyDiagnostics()}
                title="Copy version, settings summary and feed status for a bug report"
              >
                <ClipboardCopy size={14} aria-hidden="true" />
                Copy diagnostics
              </button>
              <button
                type="button"
                className="outline-button quit-button"
                disabled={!native}
                title={native ? 'Exit MatchRadar completely' : 'Quit is available in the desktop app'}
                onClick={quitApp}
              >
                <Power size={14} aria-hidden="true" />
                Quit MatchRadar
              </button>
            </div>
          </>
        )}
        {notice && (
          <p className="notice" role="status" ref={noticeRef}>
            {notice}
          </p>
        )}
      </div>
    </>
  );
}
