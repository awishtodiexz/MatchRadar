import { useCallback, useEffect, useId, useMemo, useState, useSyncExternalStore } from 'react';
import type { ReactNode } from 'react';
import ArrowLeft from 'lucide-react/icons/arrow-left';
import { crestCandidates, competitionLogoCandidates } from '../teams';
import { leagueInfo } from '../leagues';
import { useApp } from '../store';
import type { Competition, Match, Team } from '../types';

let schemeQuery: MediaQueryList | undefined;
let schemeFactory: typeof window.matchMedia | undefined;
let listeningSchemeQuery: MediaQueryList | undefined;
const schemeListeners = new Set<() => void>();
const notifySchemeListeners = () => {
  for (const listener of schemeListeners) listener();
};
function colorSchemeQuery() {
  const factory = window.matchMedia;
  if (!factory) return undefined;
  if (!schemeQuery || schemeFactory !== factory) {
    schemeQuery = factory.call(window, '(prefers-color-scheme: light)');
    schemeFactory = factory;
  }
  return schemeQuery;
}
const subscribeTheme = (notify: () => void) => {
  const query = colorSchemeQuery();
  if (!query) return () => {};
  if (!listeningSchemeQuery) {
    listeningSchemeQuery = query;
    query.addEventListener('change', notifySchemeListeners);
  }
  schemeListeners.add(notify);
  return () => {
    schemeListeners.delete(notify);
    if (!schemeListeners.size && listeningSchemeQuery) {
      listeningSchemeQuery.removeEventListener('change', notifySchemeListeners);
      listeningSchemeQuery = undefined;
    }
  };
};
const systemTheme = (): 'light' | 'dark' => (colorSchemeQuery()?.matches ? 'light' : 'dark');

const IMAGE_FAILURE_TTL_MS = 15 * 60 * 1000;
const imageFailures = new Map<string, number>();
const pruneImageFailures = () => {
  const cutoff = Date.now() - IMAGE_FAILURE_TTL_MS;
  for (const [url, failedAt] of imageFailures) if (failedAt < cutoff) imageFailures.delete(url);
};
const imageFailedRecently = (url: string) => {
  pruneImageFailures();
  const failedAt = imageFailures.get(url);
  return failedAt !== undefined && Date.now() - failedAt < IMAGE_FAILURE_TTL_MS;
};
const markImageFailure = (url: string) => {
  imageFailures.set(url, Date.now());
};
const usableCandidates = (candidates: string[]) => candidates.filter((url) => !imageFailedRecently(url));
export const clearImageFailureCache = () => imageFailures.clear();
if (typeof window !== 'undefined') window.addEventListener('online', clearImageFailureCache);

function useCrestTheme(): 'light' | 'dark' {
  const preference = useApp((state) => state.snapshot?.settings.theme ?? 'dark');
  const subscribe = useCallback(
    (notify: () => void) => (preference === 'system' ? subscribeTheme(notify) : () => {}),
    [preference],
  );
  const read = useCallback(() => (preference === 'system' ? systemTheme() : preference), [preference]);
  const system = useSyncExternalStore(subscribe, read, read);
  return preference === 'system' ? system : preference;
}

export function Badge({
  team,
  fallback = true,
  decorative = true,
}: {
  team: Team;
  fallback?: boolean;
  decorative?: boolean;
}) {
  const theme = useCrestTheme();
  const candidates = useMemo(() => usableCandidates(crestCandidates(team, theme)), [team, theme]);
  const [index, setIndex] = useState(0);
  const [loadedSrc, setLoadedSrc] = useState<string | null>(null);
  useEffect(() => setIndex(0), [team.id, team.logo, theme]);
  const src = candidates[index];
  const loaded = src !== undefined && src === loadedSrc;
  const initials = (team.short || team.name.slice(0, 3)).slice(0, 3).toUpperCase();
  // Keep the layout slot, but leave it blank when the caller already shows the code.
  if (!src && !fallback) return <span className="badge badge-blank" aria-hidden="true" />;
  return (
    <span
      className={'badge ' + (loaded || (src && !fallback) ? 'has-crest' : '')}
      aria-hidden={decorative ? 'true' : undefined}
    >
      {src ? (
        <>
          {fallback && !loaded && <span>{initials}</span>}
          <img
            className={loaded ? 'is-loaded' : undefined}
            src={src}
            loading="lazy"
            decoding="async"
            onLoad={() => setLoadedSrc(src)}
            onError={() => {
              markImageFailure(src);
              setIndex((i) => i + 1);
            }}
            alt=""
          />
        </>
      ) : (
        <span>{initials}</span>
      )}
    </span>
  );
}

/** Players sent off. Decorative: callers state the count in their accessible text. */
export function RedCardMark({ match, side }: { match: Match; side: 'home' | 'away' }) {
  const count = match.redCards?.[side] ?? 0;
  if (!count) return null;
  return (
    <span
      className={'red-card-mark' + (count > 1 ? ' has-count' : '')}
      aria-hidden="true"
      title={`${match[side].name}: ${count} red ${count === 1 ? 'card' : 'cards'}`}
    >
      {count > 1 && count}
    </span>
  );
}

function LeagueGlyph() {
  return (
    <svg viewBox="0 0 32 32" aria-hidden="true">
      <path d="M5 7l4 3 3-5 4 4 4-4 3 5 4-3-2 8H7z" fill="currentColor" />
      <path d="M7 17h18v4c0 5-4 8-9 10-5-2-9-5-9-10z" fill="none" stroke="currentColor" strokeWidth="2" />
      <circle cx="16" cy="21" r="3.5" fill="none" stroke="currentColor" strokeWidth="1.5" />
      <path d="M16 18v6m-3-4 6 2m0-2-6 2" stroke="currentColor" strokeWidth=".8" />
    </svg>
  );
}

function ChampionsGlyph() {
  return (
    <svg viewBox="0 0 32 32" aria-hidden="true">
      <circle cx="16" cy="16" r="11" fill="none" stroke="currentColor" strokeWidth="1.8" />
      <path d="M16 5.5l2.9 6 6.6.9-4.8 4.6 1.2 6.5L16 20.4l-5.9 3.1 1.2-6.5-4.8-4.6 6.6-.9z" fill="currentColor" />
    </svg>
  );
}

function AllCompetitionsGlyph() {
  return (
    <svg viewBox="0 0 32 32" aria-hidden="true">
      <circle cx="16" cy="16" r="11" fill="none" stroke="currentColor" strokeWidth="1.8" />
      <path
        d="M5.5 12.5h21M5.5 19.5h21M16 5c-5.8 6.4-5.8 15.6 0 22M16 5c5.8 6.4 5.8 15.6 0 22"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
    </svg>
  );
}

// Official competition badges from the same ESPN CDN as club crests. The
// inline glyph stays as the offline fallback.
function CompetitionArt({ league }: { league: Competition }) {
  const theme = useCrestTheme();
  const candidates = useMemo(() => usableCandidates(competitionLogoCandidates(league, theme)), [league, theme]);
  const [index, setIndex] = useState(0);
  const [loadedSrc, setLoadedSrc] = useState<string | null>(null);
  useEffect(() => setIndex(0), [league, theme]);
  const src = candidates[index];
  const loaded = src !== undefined && src === loadedSrc;
  const glyph = league === 'championsLeague' ? <ChampionsGlyph /> : <LeagueGlyph />;
  if (!src) return glyph;
  return (
    <>
      {!loaded && glyph}
      <img
        className={loaded ? 'is-loaded' : undefined}
        src={src}
        alt=""
        decoding="async"
        onLoad={() => setLoadedSrc(src)}
        onError={() => {
          markImageFailure(src);
          setIndex((i) => i + 1);
        }}
      />
    </>
  );
}

export function CompetitionMark({ league }: { league: Competition | 'all' | 'multi' }) {
  if (league === 'all' || league === 'multi')
    return (
      <span
        className="league-mark both-mark"
        role="img"
        aria-label={league === 'all' ? 'All competitions' : 'Multiple competitions'}
      >
        <AllCompetitionsGlyph />
      </span>
    );
  return (
    <span
      className="league-mark"
      data-league={league}
      role="img"
      aria-label={`${leagueInfo(league).name} competition emblem`}
    >
      <CompetitionArt league={league} />
    </span>
  );
}

export function Toggle({
  label,
  description,
  value,
  onChange,
  disabled = false,
}: {
  label: string;
  description?: string;
  value: boolean;
  onChange: (v: boolean) => void;
  disabled?: boolean;
}) {
  const id = useId();
  return (
    <label className={'setting-row ' + (disabled ? 'is-disabled' : '')}>
      <span>
        <b>{label}</b>
        {description && <small id={id}>{description}</small>}
      </span>
      <input
        type="checkbox"
        aria-label={label}
        aria-describedby={description ? id : undefined}
        checked={value}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span className="switch" aria-hidden="true" />
    </label>
  );
}

export function ViewHeading({
  title,
  eyebrow,
  back,
  actions,
  backLabel = 'Back to matches',
}: {
  title: string;
  eyebrow: string;
  back: () => void;
  actions?: ReactNode;
  backLabel?: string;
}) {
  return (
    <div className="subhead">
      <button className="icon-button" onClick={back} aria-label={backLabel} title={`${backLabel} (Esc)`}>
        <ArrowLeft size={18} aria-hidden="true" />
      </button>
      <div>
        <span className="sr-only">{eyebrow}</span>
        <h2 data-view-heading tabIndex={-1}>
          {title}
        </h2>
      </div>
      {actions && <div className="subhead-actions">{actions}</div>}
    </div>
  );
}
