import { useEffect, useMemo, useRef, useState } from 'react';
import type { MouseEvent } from 'react';
import Check from 'lucide-react/icons/check';
import Search from 'lucide-react/icons/search';
import X from 'lucide-react/icons/x';
import { useApp } from '../store';
import { allBundledClubs, championsLeagueClubs, clubs, clubMatchesSearch, searchText } from '../teams';
import type { CompetitionView, Settings, Team } from '../types';
import { Badge } from './WidgetUi';

const FEATURED_PL = ['359', '362', '363', '364', '382', '360', '361', '367'];
const FEATURED_UCL = ['86', '83', '132', '160', '110', '103', '111', '124'];
const GRID_ID = 'onboarding-clubs';

type Draft = { favorites: string[]; competitionView: CompetitionView };

let draft: { setup: string; value: Draft } | null = null;
const setupKey = (settings: Settings) =>
  JSON.stringify([settings.competitionView, settings.onboardingCompleted ?? null, settings.favorites]);
const readDraft = (settings: Settings) => (draft?.setup === setupKey(settings) ? draft.value : null);
const clearDraft = () => {
  draft = null;
};

const byName = (a: Team, b: Team) => a.name.localeCompare(b.name);

export function OnboardingCard({
  settings,
  saving,
  onComplete,
}: {
  settings: Settings;
  saving: boolean;
  onComplete: (patch: Partial<Settings>, trigger: HTMLButtonElement) => void;
}) {
  const [competitionView, setCompetitionView] = useState<CompetitionView>(
    () => readDraft(settings)?.competitionView ?? settings.competitionView,
  );
  const [selected, setSelected] = useState<string[]>(() => readDraft(settings)?.favorites ?? settings.favorites);
  const [query, setQuery] = useState('');
  const [browseAll, setBrowseAll] = useState(false);
  const [confirmSkip, setConfirmSkip] = useState(false);
  const skipTrigger = useRef<HTMLButtonElement>(null);
  const skipConfirmation = useRef<HTMLButtonElement>(null);
  const skipped = useRef(false);
  useEffect(() => {
    if (confirmSkip) skipConfirmation.current?.focus();
  }, [confirmSkip]);
  useEffect(() => {
    if (skipped.current) return;
    draft = { setup: setupKey(settings), value: { favorites: selected, competitionView } };
  }, [settings, selected, competitionView]);
  useEffect(
    () => () => {
      if (useApp.getState().snapshot?.settings.onboardingCompleted) clearDraft();
    },
    [],
  );

  const byId = useMemo(() => new Map(allBundledClubs.map((club) => [club.id, club])), []);
  const selectedClubs = useMemo(
    () => selected.map((id) => byId.get(id)).filter((club): club is Team => !!club),
    [selected, byId],
  );
  const pool = useMemo(
    () =>
      competitionView === 'championsLeague'
        ? championsLeagueClubs
        : competitionView === 'both'
          ? allBundledClubs
          : clubs,
    [competitionView],
  );
  const needle = searchText(query);
  const found = useMemo(() => {
    if (!needle) return [];
    return allBundledClubs
      .filter((club) => clubMatchesSearch(club, needle))
      .sort(
        (a, b) =>
          Number(!searchText(a.name).startsWith(needle)) - Number(!searchText(b.name).startsWith(needle)) ||
          byName(a, b),
      );
  }, [needle]);
  const featured = useMemo(() => {
    const ids =
      competitionView === 'premierLeague'
        ? FEATURED_PL
        : competitionView === 'championsLeague'
          ? FEATURED_UCL
          : [...FEATURED_PL.slice(0, 6), ...FEATURED_UCL.slice(0, 6)];
    const list = ids.map((id) => byId.get(id)).filter((club): club is Team => !!club);
    return list.length ? list : [...pool].sort(byName).slice(0, 8);
  }, [competitionView, byId, pool]);
  const visibleClubs = needle ? found : browseAll ? [...pool].sort(byName) : featured;

  const toggle = (id: string) => {
    skipped.current = false;
    setSelected((prev) => (prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]));
  };

  const finish = (event: MouseEvent<HTMLButtonElement>, skip: boolean) => {
    if (saving) return;
    const favorites = skip ? [] : selected;
    const favoriteClubs: Record<string, Team> = {};
    for (const id of favorites) {
      const club = byId.get(id);
      if (club) favoriteClubs[id] = club;
    }
    if (skip) {
      skipped.current = true;
      clearDraft();
      setSelected([]);
      setConfirmSkip(false);
    }
    onComplete({ onboardingCompleted: true, competitionView, favorites, favoriteClubs }, event.currentTarget);
  };

  const countLabel = needle
    ? `${found.length} ${found.length === 1 ? 'club matches' : 'clubs match'} “${query.trim()}”`
    : browseAll
      ? `All ${pool.length} clubs`
      : `${featured.length} featured clubs`;

  return (
    <section className="onboarding-card" aria-label="Pick your clubs">
      <div className="onboarding-head">
        <div>
          <h2>Pick your clubs</h2>
          <p>Follow clubs to filter their matches and choose alerts in Settings.</p>
        </div>
        <div className="onboarding-skip">
          {confirmSkip ? (
            <div className="confirm-inline" role="group" aria-label="Confirm skipping without following">
              <button
                ref={skipConfirmation}
                type="button"
                className="text-button danger"
                onClick={(event) => finish(event, true)}
              >
                Discard {selected.length} {selected.length === 1 ? 'pick' : 'picks'}
              </button>
              <button
                type="button"
                className="text-button"
                onClick={() => {
                  setConfirmSkip(false);
                  requestAnimationFrame(() => skipTrigger.current?.focus());
                }}
              >
                Keep picking
              </button>
            </div>
          ) : (
            <button
              ref={skipTrigger}
              type="button"
              className="text-button"
              aria-disabled={saving}
              title="Finish setup without following any club"
              onClick={(event) => (selected.length ? setConfirmSkip(true) : finish(event, true))}
            >
              Skip
            </button>
          )}
        </div>
      </div>
      <div className="onboarding-comps" role="group" aria-label="Leagues you follow">
        {(
          [
            ['premierLeague', 'Premier League'],
            ['championsLeague', 'Champions League'],
            ['both', 'Both'],
          ] as const
        ).map(([value, label]) => (
          <button
            key={value}
            type="button"
            disabled={saving}
            aria-pressed={competitionView === value}
            onClick={() => setCompetitionView(value)}
          >
            {label}
          </button>
        ))}
      </div>
      <label className="search onboarding-search">
        <Search size={14} aria-hidden="true" />
        <input
          type="search"
          aria-label="Search clubs to follow"
          placeholder="Search all clubs…"
          readOnly={saving}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </label>
      {selected.length ? (
        <div className="onboarding-actions">
          <button
            type="button"
            className="outline-button primary-action"
            aria-disabled={saving}
            aria-busy={saving}
            onClick={(event) => finish(event, false)}
          >
            {saving ? 'Saving…' : `Follow ${selected.length} ${selected.length === 1 ? 'club' : 'clubs'}`}
          </button>
        </div>
      ) : (
        <p className="field-note onboarding-hint">Pick at least one club, or skip for now.</p>
      )}
      {!!selectedClubs.length && (
        <div className="onboarding-selected">
          <span className="onboarding-selected-label">Selected ({selectedClubs.length})</span>
          <div className="onboarding-selected-list">
            {selectedClubs.map((club) => (
              <button
                key={club.id}
                type="button"
                className="text-button onboarding-selected-chip"
                disabled={saving}
                aria-label={`Remove ${club.name} from your selection`}
                title={`Remove ${club.name} from your selection`}
                onClick={() => toggle(club.id)}
              >
                <span>{club.name}</span>
                <X size={11} aria-hidden="true" />
              </button>
            ))}
          </div>
        </div>
      )}
      {needle && !found.length ? (
        <p role="status">No clubs match “{query.trim()}”.</p>
      ) : (
        <div className="onboarding-list-head">
          <p className="field-note onboarding-count">{countLabel}</p>
          {!needle && (
            <button
              type="button"
              className="text-button onboarding-browse"
              aria-expanded={browseAll}
              aria-controls={GRID_ID}
              disabled={saving}
              onClick={() => setBrowseAll((value) => !value)}
            >
              {browseAll ? 'Show featured clubs' : `Browse all ${pool.length} clubs`}
            </button>
          )}
        </div>
      )}
      <div className="onboarding-grid" id={GRID_ID}>
        {visibleClubs.map((club) => {
          const active = selected.includes(club.id);
          return (
            <button
              key={club.id}
              type="button"
              disabled={saving}
              className={'onboarding-club' + (active ? ' is-selected' : '')}
              aria-pressed={active}
              title={active ? `${club.name} is selected` : `Follow ${club.name}`}
              onClick={() => toggle(club.id)}
            >
              <Badge team={club} fallback={false} />
              <span>{club.name}</span>
              {active && <Check size={12} aria-hidden="true" />}
            </button>
          );
        })}
      </div>
    </section>
  );
}
