import { useMemo, useState } from 'react';
import type { MouseEvent } from 'react';
import Check from 'lucide-react/icons/check';
import Search from 'lucide-react/icons/search';
import { allBundledClubs, championsLeagueClubs, clubs, clubMatchesSearch, searchText } from '../teams';
import type { CompetitionView, Settings, Team } from '../types';
import { Badge } from './WidgetUi';

const FEATURED_PL = ['359', '362', '363', '364', '382', '360', '361', '367'];
const FEATURED_UCL = ['86', '83', '132', '160', '110', '103', '111', '124'];

export function OnboardingCard({
  settings,
  saving,
  onComplete,
}: {
  settings: Settings;
  saving: boolean;
  onComplete: (patch: Partial<Settings>, trigger: HTMLButtonElement) => void;
}) {
  const [competitionView, setCompetitionView] = useState<CompetitionView>(settings.competitionView);
  const [selected, setSelected] = useState<string[]>(settings.favorites);
  const [query, setQuery] = useState('');

  const byId = useMemo(() => new Map(allBundledClubs.map((club) => [club.id, club])), []);
  const visibleClubs = useMemo(() => {
    const needle = searchText(query);
    if (needle) {
      return allBundledClubs.filter((club) => clubMatchesSearch(club, needle));
    }
    const ids =
      competitionView === 'premierLeague'
        ? FEATURED_PL
        : competitionView === 'championsLeague'
          ? FEATURED_UCL
          : [...FEATURED_PL.slice(0, 6), ...FEATURED_UCL.slice(0, 6)];
    const featured = ids.map((id) => byId.get(id)).filter((c): c is Team => !!c);
    const pool = competitionView === 'championsLeague' ? championsLeagueClubs : clubs;
    return featured.length ? featured : pool.slice(0, 8);
  }, [query, competitionView, byId]);

  const toggle = (id: string) =>
    setSelected((prev) => (prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]));

  const finish = (event: MouseEvent<HTMLButtonElement>, skip: boolean) => {
    if (saving) return;
    const favorites = skip ? [] : selected;
    const favoriteClubs: Record<string, Team> = {};
    for (const id of favorites) {
      const club = byId.get(id);
      if (club) favoriteClubs[id] = club;
    }
    onComplete({ onboardingCompleted: true, competitionView, favorites, favoriteClubs }, event.currentTarget);
  };

  return (
    <section className="onboarding-card" aria-label="Pick your clubs">
      <div className="onboarding-head">
        <div>
          <h2>Pick your clubs</h2>
          <p>Highlight your teams and get kick-off alerts. Change anytime in Settings.</p>
        </div>
        <button type="button" className="text-button" aria-disabled={saving} onClick={(event) => finish(event, true)}>
          Skip
        </button>
      </div>
      <div className="onboarding-comps" role="group" aria-label="Preferred competition">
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
          placeholder="Search clubs…"
          readOnly={saving}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </label>
      {!visibleClubs.length && <p role="status">No clubs match “{query.trim()}”.</p>}
      <div className="onboarding-grid">
        {visibleClubs.slice(0, 12).map((club) => {
          const active = selected.includes(club.id);
          return (
            <button
              key={club.id}
              type="button"
              disabled={saving}
              className={'onboarding-club' + (active ? ' is-selected' : '')}
              aria-pressed={active}
              onClick={() => toggle(club.id)}
            >
              <Badge team={club} fallback={false} />
              <span>{club.name}</span>
              {active && <Check size={12} aria-hidden="true" />}
            </button>
          );
        })}
      </div>
      <div className="onboarding-actions">
        <button
          type="button"
          className="outline-button primary-action"
          aria-disabled={saving}
          aria-busy={saving}
          onClick={(event) => finish(event, false)}
        >
          {saving
            ? 'Saving…'
            : selected.length
              ? `Follow ${selected.length} ${selected.length === 1 ? 'club' : 'clubs'}`
              : 'Continue'}
        </button>
      </div>
    </section>
  );
}
