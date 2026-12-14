import { memo, useCallback, useId, useMemo, useState, useSyncExternalStore } from 'react';
import type { HTMLAttributes, ReactNode } from 'react';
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
const imageFailedRecently = (url: string) => {
  const failedAt = imageFailures.get(url);
  return failedAt !== undefined && Date.now() - failedAt < IMAGE_FAILURE_TTL_MS;
};
const markImageFailure = (url: string) => {
  const now = Date.now();
  for (const [key, failedAt] of imageFailures) {
    if (now - failedAt < IMAGE_FAILURE_TTL_MS) break;
    imageFailures.delete(key);
  }
  imageFailures.delete(url);
  imageFailures.set(url, now);
};
const usableCandidates = (candidates: string[]) => candidates.filter((url) => !imageFailedRecently(url));
// Advance past candidates other badges have already failed, instead of
// re-requesting each dead URL once per crest on the card.
const nextUsableIndex = (candidates: string[], from: number) => {
  let next = from + 1;
  while (next < candidates.length && imageFailedRecently(candidates[next])) next += 1;
  return next;
};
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

export const Badge = memo(function Badge({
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
  const resetKey = `${team.id}|${team.logo ?? ''}|${theme}`;
  const [prevResetKey, setPrevResetKey] = useState(resetKey);
  if (prevResetKey !== resetKey) {
    setPrevResetKey(resetKey);
    setIndex(0);
    setLoadedSrc(null);
  }
  const src = candidates[index];
  const loaded = src !== undefined && src === loadedSrc;
  const initials = (team.short || team.name.slice(0, 3)).slice(0, 3).toUpperCase();
  // Condense initials by length so 3-letter codes stay strictly inside the
  // badge at any badge size (the shared 40cqi rule can overflow narrow badges).
  const initialsSpan = (
    <span
      className="badge-initials"
      data-chars={initials.length}
      style={{
        transform: initials.length >= 3 ? 'scaleX(0.72)' : initials.length === 2 ? 'scaleX(0.88)' : undefined,
        maxWidth: '100%',
        overflow: 'hidden',
        whiteSpace: 'nowrap',
      }}
    >
      {initials}
    </span>
  );
  // Keep the layout slot, but leave it blank when the caller already shows the code.
  if (!src && !fallback) return <span className="badge badge-blank" aria-hidden="true" />;
  return (
    <span
      className={'badge ' + (loaded || (src && !fallback) ? 'has-crest' : '')}
      data-crest-theme={theme}
      aria-hidden={decorative ? 'true' : undefined}
    >
      {src ? (
        <>
          {fallback && !loaded && initialsSpan}
          <img
            className={loaded ? 'is-loaded' : undefined}
            src={src}
            loading="lazy"
            decoding="async"
            draggable={false}
            onLoad={() => setLoadedSrc(src)}
            onError={() => {
              markImageFailure(src);
              setLoadedSrc(null);
              setIndex((i) => nextUsableIndex(candidates, i));
            }}
            alt=""
          />
        </>
      ) : (
        initialsSpan
      )}
    </span>
  );
});

/**
 * Players sent off. Decorative by default because match rows already state
 * the count in their accessible text; pass `announce` where no caller does.
 */
export function RedCardMark({
  match,
  side,
  announce = false,
}: {
  match: Match;
  side: 'home' | 'away';
  announce?: boolean;
}) {
  const raw = match.redCards?.[side] ?? 0;
  const count = Number.isFinite(raw) ? Math.max(0, Math.floor(raw)) : 0;
  if (!count) return null;
  const label = `${match[side].name}: ${count} red ${count === 1 ? 'card' : 'cards'}`;
  return (
    <span
      className={'red-card-mark' + (count > 1 ? ' has-count' : '')}
      data-count={count}
      role={announce ? 'img' : undefined}
      aria-label={announce ? label : undefined}
      aria-hidden={announce ? undefined : 'true'}
      title={label}
    >
      {count > 1 ? count : null}
    </span>
  );
}

function LeagueGlyph() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M3.8 5.3l3 2.2 2.2-3.8 3 3 3-3 2.2 3.8 3-2.2-1.5 6H5.3z" fill="currentColor" />
      <path
        d="M5.3 12.8h13.5v3c0 3.8-3 6-6.8 7.5-3.8-1.5-6.8-3.7-6.8-7.5z"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
      />
      <circle cx="12" cy="15.8" r="2.6" fill="none" stroke="currentColor" strokeWidth="1.75" />
      <path d="M12 13.5v4.5m-2.3-3 4.5 1.5m0-1.5-4.5 1.5" stroke="currentColor" strokeWidth="1.2" />
    </svg>
  );
}

function ChampionsGlyph() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r="10" fill="none" stroke="currentColor" strokeWidth="2" />
      <path d="M12 2.5l2.6 5.4 6 .8-4.3 4.1 1.1 5.9L12 16l-5.4 2.7 1.1-5.9-4.3-4.1 6-.8z" fill="currentColor" />
    </svg>
  );
}

function AllCompetitionsGlyph() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r="10" fill="none" stroke="currentColor" strokeWidth="2" />
      <path
        d="M2.6 8.8h18.8M2.6 15.2h18.8M12 2c-5.3 5.8-5.3 14.2 0 20M12 2c5.3 5.8 5.3 14.2 0 20"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
      />
    </svg>
  );
}

// Official competition badges from the same ESPN CDN as club crests. The
// inline glyph stays as the offline fallback.
function BundledLeagueIcon({ league, theme }: { league: Competition; theme: 'light' | 'dark' }) {
  const [failed, setFailed] = useState(false);
  if (failed) return league === 'championsLeague' ? <ChampionsGlyph /> : <LeagueGlyph />;
  return (
    <img
      className="competition-logo is-loaded"
      data-crest-theme={theme}
      src={`/league-icons/${league}-${theme}.png`}
      alt=""
      draggable={false}
      onError={() => setFailed(true)}
    />
  );
}

function CompetitionArt({ league, iconOnly = false }: { league: Competition; iconOnly?: boolean }) {
  const theme = useCrestTheme();
  const candidates = useMemo(() => usableCandidates(competitionLogoCandidates(league, theme)), [league, theme]);
  const [index, setIndex] = useState(0);
  const [loadedSrc, setLoadedSrc] = useState<string | null>(null);
  const resetKey = `${league}|${theme}`;
  const [prevResetKey, setPrevResetKey] = useState(resetKey);
  if (prevResetKey !== resetKey) {
    setPrevResetKey(resetKey);
    setIndex(0);
    setLoadedSrc(null);
  }
  const src = candidates[index];
  const loaded = src !== undefined && src === loadedSrc;
  if (iconOnly) return <BundledLeagueIcon key={`${league}-${theme}`} league={league} theme={theme} />;
  const glyph = league === 'championsLeague' ? <ChampionsGlyph /> : <LeagueGlyph />;
  if (!src) return glyph;
  // ESPN light assets are dark ink and its 500-dark assets are white
  // silhouettes, so a fallback to the wrong variant (e.g. after a cached
  // image failure) disappears on that theme — the near-black UCL starball
  // on a dark ground reads as faint. Correct the effective variant in
  // place instead of putting a light box behind the mark.
  const variant = src.includes('/500-dark/') ? 'dark' : 'light';
  const filter =
    theme === 'dark' && variant === 'light'
      ? league === 'championsLeague'
        ? 'invert(1)'
        : 'brightness(1.55) contrast(1.08) saturate(1.15)'
      : theme === 'light' && variant === 'dark'
        ? 'brightness(0.35) contrast(1.4)'
        : undefined;
  return (
    <>
      {!loaded && glyph}
      <img
        className={'competition-logo' + (loaded ? ' is-loaded' : '')}
        data-variant={variant}
        data-crest-theme={theme}
        style={filter ? { filter } : undefined}
        src={src}
        alt=""
        draggable={false}
        loading="lazy"
        decoding="async"
        onLoad={() => setLoadedSrc(src)}
        onError={() => {
          markImageFailure(src);
          setLoadedSrc(null);
          setIndex((i) => nextUsableIndex(candidates, i));
        }}
      />
    </>
  );
}

export const CompetitionMark = memo(function CompetitionMark({
  league,
  iconOnly = false,
}: {
  league: Competition | 'all' | 'multi';
  iconOnly?: boolean;
}) {
  const theme = useCrestTheme();
  if (league === 'all' || league === 'multi')
    return (
      <span
        className={`league-mark both-mark on-${theme}`}
        data-crest-theme={theme}
        role="img"
        aria-label={league === 'all' ? 'All competitions' : 'Multiple competitions'}
      >
        <AllCompetitionsGlyph />
      </span>
    );
  return (
    <span
      className={`league-mark on-${theme}`}
      data-league={league}
      data-crest-theme={theme}
      role="img"
      aria-label={`${leagueInfo(league).name} competition emblem`}
    >
      <CompetitionArt league={league} iconOnly={iconOnly} />
    </span>
  );
});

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
        <ArrowLeft size={16} aria-hidden="true" />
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

/** Loading rows matching the existing `.skeletons` treatment in Match Centre / standings. */
export function SkeletonRows({
  rows = 3,
  label = 'Loading',
  className = '',
  variant = 'list',
}: {
  rows?: number;
  label?: string;
  className?: string;
  variant?: 'list' | 'detail';
}) {
  const count = Math.min(12, Math.max(1, Math.floor(rows) || 1));
  return (
    <div
      className={`skeletons skeleton-rows${variant === 'detail' ? ' skeleton-rows--detail' : ''}${className ? ` ${className}` : ''}`}
      role="status"
      aria-label={label}
    >
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="skeleton-row" aria-hidden="true" />
      ))}
    </div>
  );
}

/** Centred empty/error block matching the existing `.empty` treatment. */
export function EmptyState({
  title,
  description,
  action,
  icon,
  tone = 'neutral',
  className = '',
}: {
  title: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  icon?: ReactNode;
  tone?: 'neutral' | 'warning';
  className?: string;
}) {
  return (
    <div
      className={`empty empty-state tone-${tone}${tone === 'warning' ? ' is-warning' : ''}${className ? ` ${className}` : ''}`}
      role={tone === 'warning' ? 'alert' : 'status'}
    >
      {icon && (
        <span className="empty-state-icon" aria-hidden="true">
          {icon}
        </span>
      )}
      <h2>{title}</h2>
      {description && <p>{description}</p>}
      {action && <div className="empty-actions">{action}</div>}
    </div>
  );
}

/** One grid for event rows (minute / icon / body / chip / team slots).
 *  Density carries each surface's gap and padding rhythm; the summary
 *  density mirrors the grid for away rows, the others keep a left rail. */
export function EventRow({
  side = 'neutral',
  density,
  className = '',
  children,
  ...props
}: {
  side?: 'home' | 'away' | 'neutral';
  density: 'summary' | 'commentary' | 'overview';
  className?: string;
  children?: ReactNode;
} & Omit<HTMLAttributes<HTMLLIElement>, 'className'>) {
  return (
    <li
      className={`event event-row${className ? ` ${className}` : ''}`}
      data-event-side={side}
      data-event-density={density}
      {...props}
    >
      {children}
    </li>
  );
}

/** Labelled single-choice control matching the Settings segmented rows. */
export function SegmentedControl<T extends string | number>({
  label,
  options,
  value,
  onChange,
  disabled = false,
}: {
  label: string;
  options: ReadonlyArray<{ value: T; label: ReactNode; disabled?: boolean }>;
  value: T;
  onChange: (value: T) => void;
  disabled?: boolean;
}) {
  return (
    <div className="segmented-row">
      <span className="segmented-label">{label}</span>
      <div className="segmented-control" role="group" aria-label={label}>
        {options.map((option) => (
          <button
            key={String(option.value)}
            type="button"
            disabled={disabled || option.disabled}
            aria-pressed={value === option.value}
            onClick={() => onChange(option.value)}
          >
            {option.label}
          </button>
        ))}
      </div>
    </div>
  );
}
