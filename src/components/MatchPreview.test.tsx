// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { MatchPreview, leaderStat } from './MatchPreview';
import { mockSnapshot } from '../test-fixtures/fixtures';
import type { Match } from '../types';
import type { MatchSummary } from '../useMatchSummary';

afterEach(cleanup);
type Leader = NonNullable<MatchSummary['leaders']>[number];
const base = mockSnapshot.matches[0];
// Pinned kickoff, after every form date below except the ones a test sets
// explicitly, so the fixture never drifts with the run date's clock.
const match: Match = {
  ...base,
  home: { id: 'h', name: 'Liverpool', short: 'LIV' },
  away: { id: 'a', name: 'Chelsea', short: 'CHE' },
  status: 'scheduled',
  kickoff: '2026-12-20T20:00:00Z',
};
const summary = (over: Partial<MatchSummary> = {}): MatchSummary => ({
  matchId: base.id,
  updatedAt: '2026-11-08T17:00:00Z',
  stale: false,
  error: null,
  venue: null,
  events: [],
  statistics: [],
  players: [],
  ...over,
});
const lead = (teamId: string, category: string, name: string, value: string, extra: Partial<Leader> = {}): Leader => ({
  teamId,
  category,
  name,
  position: 'FW',
  value,
  ...extra,
});
const show = (data: MatchSummary | null, m: Match = match) => render(<MatchPreview match={m} data={data} />);

const fullLeaders: Leader[] = [
  lead('h', 'Goals', 'Erling Haaland', 'Matches: 10, Goals: 9', { athleteId: '10', jersey: '9' }),
  lead('h', 'Assists', 'Kevin De Bruyne', 'Matches: 9, Assists: 3', { athleteId: '20' }),
  lead('h', 'Shots', 'E. Haaland', '38', { athleteId: '10' }),
  lead('h', 'Passes', 'K. De Bruyne', '846', { athleteId: '20' }),
  lead('a', 'Goals', 'Cole Palmer', 'Matches: 8, Goals: 2', { athleteId: '30', jersey: '20' }),
  lead('a', 'Assists', 'Cole Palmer', 'Matches: 8, Assists: 4', { athleteId: '30' }),
  lead('a', 'Shots', 'Cole Palmer', '41', { athleteId: '30' }),
  lead('a', 'Passes', 'Cole Palmer', '912', { athleteId: '30' }),
];

it('reduces ESPN leader strings to the category figure with appearances as context', () => {
  expect(leaderStat('Goals', 'Matches: 10, Goals: 9')).toEqual({ main: '9', apps: '10' });
  expect(leaderStat('Shots', '38')).toEqual({ main: '38' });
});

it('renders nothing without summary data', () => {
  const { container } = show(null);
  expect(container.innerHTML).toBe('');
});

it('shows appearances uniformly on every row when every leader resolves them, including via athleteId', () => {
  const { container } = show(summary({ leaders: fullLeaders }));
  const meta = [...container.querySelectorAll('.leader-player small')].map((node) => node.textContent);
  // Row order: Goals, Assists, Shots, Passes; each row home then away.
  expect(meta).toEqual(['10 apps', '8 apps', '9 apps', '8 apps', '10 apps', '8 apps', '9 apps', '8 apps']);
});

it('omits appearances on every row when one shots leader cannot resolve them', () => {
  const leaders = fullLeaders.map((leader) =>
    leader.teamId === 'a' && leader.category === 'Shots' ? { ...leader, athleteId: '31' } : leader,
  );
  const { container } = show(summary({ leaders }));
  expect(container.textContent).not.toMatch(/apps/);
  expect(container.querySelectorAll('.leader-player small')).toHaveLength(0);
});

it('omits shirt numbers and empty meta lines when a player has no appearances', () => {
  const { container } = show(summary({ leaders: [lead('h', 'Shots', 'A', '38'), lead('a', 'Shots', 'B', '41')] }));
  expect(container.querySelectorAll('.leader-player small')).toHaveLength(0);
  expect(container.textContent).not.toMatch(/apps|#\d+/);
});

it('does not highlight a tie', () => {
  const { container } = show(
    summary({
      leaders: [lead('h', 'Goals', 'A', 'Matches: 10, Goals: 9'), lead('a', 'Goals', 'B', 'Matches: 8, Goals: 9')],
    }),
  );
  expect(container.querySelectorAll('.is-leading')).toHaveLength(0);
  expect(container.querySelectorAll('.leader-bar')).toHaveLength(1);
  expect(container.querySelectorAll('.leader-bar i.lead')).toHaveLength(0);
});

it('highlights only the away side when it leads', () => {
  const { container } = show(summary({ leaders: [lead('h', 'Shots', 'A', '38'), lead('a', 'Shots', 'B', '41')] }));
  const leading = container.querySelectorAll('.leader-value.is-leading');
  expect(leading).toHaveLength(1);
  expect(leading[0].className).toContain('away');
  expect(leading[0].textContent).toBe('41');
});

it('parses thousands separators so 1,024 beats 900', () => {
  const { container } = show(summary({ leaders: [lead('h', 'Shots', 'A', '1,024'), lead('a', 'Shots', 'B', '900')] }));
  const leading = container.querySelectorAll('.leader-value.is-leading');
  expect(leading).toHaveLength(1);
  expect(leading[0].className).toContain('home');
  expect(leading[0].textContent).toBe('1,024');
  const [home, away] = container.querySelectorAll<HTMLElement>('.leader-bar i');
  // Bars are share of the pair total: 1024 / (1024 + 900).
  expect(home.style.width).toBe('53.22%');
  expect(away.style.width).toBe('46.78%');
  expect(home.classList.contains('is-leading')).toBe(true);
  expect(away.classList.contains('is-leading')).toBe(false);
});

it('stays neutral and draws no bar for non-numeric figures', () => {
  const { container } = show(summary({ leaders: [lead('h', 'Rating', 'A', 'n/a'), lead('a', 'Rating', 'B', '7.2')] }));
  expect(container.querySelectorAll('.is-leading')).toHaveLength(0);
  expect(container.querySelectorAll('.leader-bar')).toHaveLength(0);
});

it('follows the deliberate leader allowlist for Duels and Passes', () => {
  for (const category of ['Duels', 'Passes']) {
    const { container } = show(summary({ leaders: [lead('h', category, 'A', '11'), lead('a', category, 'B', '9')] }));
    expect(container.querySelectorAll('.leader-value.is-leading')).toHaveLength(0);
  }
  const { container } = show(
    summary({ leaders: [lead('h', 'Duels Won', 'A', '11'), lead('a', 'Duels Won', 'B', '9')] }),
  );
  const leading = container.querySelectorAll('.leader-value.is-leading');
  expect(leading).toHaveLength(1);
  expect(leading[0].className).toContain('home');
});

it('renders the shared mirrored comparison bar from the figures', () => {
  const { container } = show(summary({ leaders: [lead('h', 'Shots', 'A', '38'), lead('a', 'Shots', 'B', '41')] }));
  const [home, away] = container.querySelectorAll<HTMLElement>('.leader-bar i');
  // Bars are share of the pair total: 38 / (38 + 41) and 41 / (38 + 41).
  expect(home.style.width).toBe('48.1%');
  expect(away.style.width).toBe('51.9%');
  expect(home.classList.contains('is-leading')).toBe(false);
  expect(away.classList.contains('is-leading')).toBe(true);
});

it('shows form tooltips with opponent, score and date', () => {
  const form = {
    h: [
      { opponent: 'Arsenal', opponentId: 'ars', result: 'W', score: '2-1', atHome: true, date: '2026-11-07T12:00:00Z' },
    ],
  };
  const { container } = show(summary({ form }));
  const tip = container.querySelector('.form-tip');
  expect(tip?.textContent).toMatch(/2–1 vs Arsenal/);
  expect(tip?.textContent).toMatch(/Nov/);
  expect(screen.getByRole('button', { name: /Win against Arsenal, 2–1, Nov/ })).toBeTruthy();
});

it('flips the form tooltip perspective for away games and omits an unparseable date', () => {
  const form = {
    h: [{ opponent: 'Arsenal', opponentId: 'ars', result: 'L', score: '2-1', atHome: false, date: 'not a date' }],
  };
  const { container } = show(summary({ form }));
  expect(container.querySelector('.form-tip')?.textContent).toBe('1–2 at ArsenalLoss · Away · Latest');
});

it('does not duplicate team codes in leader labels when crest fallback text is needed', () => {
  const { container } = show(summary({ leaders: fullLeaders }));
  expect(container.querySelector('.leader-teams')?.textContent).toBe('LIVCHE');
});

it('does not duplicate team codes in predictor labels when crest fallback text is needed', () => {
  const { container } = show(summary({ predictor: { home: 66, draw: 22, away: 12, source: 'espn' } }));
  expect(container.querySelector('.predictor-home')?.textContent).toBe('LIV66%');
  expect(container.querySelector('.predictor-away')?.textContent).toBe('12%CHE');
});

it('uses recognizable team names in form rows without duplicating crest fallback text', () => {
  const { container } = show(
    summary({
      form: {
        h: [{ opponent: 'Arsenal', opponentId: 'ars', result: 'W', score: '2-1', atHome: true, date: null }],
      },
    }),
  );
  expect(container.querySelector('.form-row')?.textContent?.startsWith('LIV')).toBe(false);
  expect(container.querySelector('.form-team strong')?.textContent).toBe('Liverpool');
});

it('shows the matchup predictor with three segments from an ESPN projection', () => {
  const { container } = show(summary({ predictor: { home: 66, draw: 22, away: 12, source: 'espn' } }));
  const card = container.querySelector('[aria-label="Matchup predictor"]');
  expect(card).not.toBeNull();
  expect(card?.querySelectorAll('.predictor-bar i')).toHaveLength(3);
  expect(screen.getByRole('img', { name: 'Liverpool 66%, draw 22%, Chelsea 12%' })).toBeTruthy();
  expect(card?.textContent).toContain('ESPN projection');
});

it('never shows bookmaker-implied odds as a prediction', () => {
  const { container } = show(
    summary({ predictor: { home: 66, draw: 22, away: 12, source: 'odds', provider: 'DraftKings' } }),
  );
  expect(container.querySelector('[aria-label="Matchup predictor"]')).toBeNull();
  expect(container.textContent).not.toContain('DraftKings');
});

it('keeps predictor percentages summing to 100', () => {
  const { container } = show(summary({ predictor: { home: 33.4, draw: 33.3, away: 33.3, source: 'espn' } }));
  const card = container.querySelector('[aria-label="Matchup predictor"]');
  const sum = [...(card?.querySelectorAll('.predictor-labels strong') ?? [])].reduce(
    (total, node) => total + parseInt(node.textContent ?? '0', 10),
    0,
  );
  expect(sum).toBe(100);
  expect(card?.textContent).toContain('ESPN projection');
});

it('hides the predictor when absent, not scheduled, or not finite', () => {
  expect(show(summary()).container.querySelector('[aria-label="Matchup predictor"]')).toBeNull();
  expect(
    show(summary({ predictor: { home: 50, draw: 25, away: 25, source: 'espn' } }), {
      ...match,
      status: 'fulltime',
    }).container.querySelector('[aria-label="Matchup predictor"]'),
  ).toBeNull();
  const { container } = show(summary({ predictor: { home: NaN, draw: 25, away: 25, source: 'espn' } }));
  expect(container.querySelector('[aria-label="Matchup predictor"]')).toBeNull();
  expect(container.textContent).not.toMatch(/NaN/);
});

it('never renders undefined or NaN in a full summary', () => {
  const { container } = show(
    summary({
      leaders: fullLeaders,
      form: {
        h: [
          { opponent: 'Arsenal', opponentId: 'ars', result: 'W', score: '2-1', atHome: true, date: null },
          { opponent: 'Spurs', opponentId: 'tot', result: 'D', score: '1-1', atHome: false },
        ],
      },
      predictor: { home: 60, draw: 25, away: 15, source: 'espn' },
    }),
  );
  expect(container.textContent).not.toMatch(/undefined|NaN/);
});

it.each(['1-0', '0-1'])('renders a home-loss form score %s from the team perspective', (score) => {
  const form = {
    h: [{ opponent: 'Arsenal', opponentId: 'ars', result: 'L', score, atHome: true, date: null }],
  };
  const { container } = show(summary({ form }));
  expect(container.querySelector('.form-tip')?.textContent).toContain('0–1 vs Arsenal');
  expect(container.querySelector('.form-last')?.textContent).toContain('Last: 0–1 vs Arsenal');
});

it.each(['2-1', '1-2'])('renders an away-win form score %s from the team perspective', (score) => {
  const form = {
    h: [{ opponent: 'Arsenal', opponentId: 'ars', result: 'W', score, atHome: false, date: null }],
  };
  const { container } = show(summary({ form }));
  expect(container.querySelector('.form-tip')?.textContent).toContain('2–1 at Arsenal');
  expect(container.querySelector('.form-last')?.textContent).toContain('Last: 2–1 at Arsenal');
});

it('orders newest-first form arrays chronologically so the newest match is on the right', () => {
  const form = {
    h: [
      { opponent: 'Newest FC', opponentId: '1', result: 'W', score: '3-0', atHome: true, date: '2026-10-24T14:00:00Z' },
      {
        opponent: 'Middle FC',
        opponentId: '2',
        result: 'D',
        score: '1-1',
        atHome: false,
        date: '2026-10-17T14:00:00Z',
      },
      { opponent: 'Oldest FC', opponentId: '3', result: 'L', score: '0-2', atHome: true, date: '2026-10-10T14:00:00Z' },
    ],
  };
  const { container } = show(summary({ form }));
  const pills = [...container.querySelectorAll('.form-pill')];
  expect(pills.map((pill) => pill.childNodes[0].textContent)).toEqual(['L', 'D', 'W']);
  expect(pills[2].classList.contains('is-latest')).toBe(true);
  expect(container.querySelector('.form-last')?.textContent).toContain('Last: 3–0 vs Newest FC');
});

it('distinguishes a confirmed zero team leader from an unavailable statistic', () => {
  const completed = { ...match, status: 'fulltime' as const, homeScore: 0, awayScore: 0 };
  const { container } = show(
    summary({
      leaders: [lead('a', 'Saves', 'Nicolas Kocik', '8'), lead('a', 'Crosses', 'Other Player', '5')],
      statistics: [
        { teamId: 'h', name: 'saves', label: 'Saves', value: '0' },
        { teamId: 'a', name: 'saves', label: 'Saves', value: '8' },
      ],
    }),
    completed,
  );
  const rows = [...container.querySelectorAll('.leader-row')];
  expect(rows).toHaveLength(2);
  // Saves: home has confirmed 0 from statistics -> shows 0, a dash for the player, and a comparison bar
  expect(rows[0].querySelector('.leader-value.home')?.textContent).toBe('0');
  expect(rows[0].querySelector('.leader-player.home .leader-zero')?.textContent).toBe('—');
  expect(rows[0].querySelector('.leader-player.home')?.textContent).not.toContain('None');
  expect(rows[0].querySelector('.leader-value.away')?.textContent).toBe('8');
  expect(rows[0].querySelector('.leader-bar')).not.toBeNull();
  // Crosses: no confirming zero stat -> shows dash, dash value, and no comparison bar
  expect(rows[1].querySelector('.leader-player.home')?.textContent).toBe('— not available');
  expect(rows[1].querySelector('.leader-value.home')?.textContent).toContain('—');
  expect(rows[1].querySelector('.leader-bar')).toBeNull();
});

it('abbreviates hyphenated leader names cleanly and labels completed-match form as Pre-match form', () => {
  show(
    summary({
      form: { h: [{ opponent: 'Leeds United', opponentId: '357', result: 'L', score: '3-0', atHome: false }] },
      leaders: [lead('h', 'Shots', 'Brandon Thomas-Asante', '6', { jersey: '23' })],
    }),
    { ...match, status: 'fulltime' },
  );
  expect(screen.getByRole('heading', { name: 'Pre-match form' })).toBeTruthy();
  const leader = screen.getByText('B. Thomas-Asante');
  expect(leader.getAttribute('title')).toBe('Brandon Thomas-Asante');
});

const kickoffMatch: Match = { ...match, kickoff: '2026-11-08T17:00:00Z' };
const datedForm = {
  h: [
    {
      opponent: 'Before FC',
      opponentId: 'before',
      result: 'W',
      score: '2-1',
      atHome: true,
      date: '2026-11-01T12:00:00Z',
    },
    {
      opponent: 'Viewed FC',
      opponentId: 'viewed',
      result: 'W',
      score: '3-0',
      atHome: true,
      date: '2026-11-08T17:00:00Z',
    },
    {
      opponent: 'After FC',
      opponentId: 'after',
      result: 'W',
      score: '4-0',
      atHome: true,
      date: '2026-11-15T12:00:00Z',
    },
    { opponent: 'Undated FC', opponentId: 'undated', result: 'D', score: '1-1', atHome: false, date: null },
  ],
};

it('defensively excludes the viewed match and later matches from a scheduled match form', () => {
  const { container } = show(summary({ form: datedForm }), kickoffMatch);
  const text = container.textContent ?? '';
  expect(text).toContain('Before FC');
  expect(text).toContain('Undated FC');
  expect(text).not.toContain('Viewed FC');
  expect(text).not.toContain('After FC');
  expect(container.querySelectorAll('.form-pill')).toHaveLength(2);
  // The record tallies only the surviving pre-match games.
  expect(container.querySelector('.form-record')?.textContent).toBe('1W 1D 0L');
});

it('applies the same kickoff cutoff to a completed match form', () => {
  const { container } = show(summary({ form: datedForm }), { ...kickoffMatch, status: 'fulltime' });
  expect(container.textContent).not.toContain('Viewed FC');
  expect(container.textContent).not.toContain('After FC');
  expect(container.querySelectorAll('.form-pill')).toHaveLength(2);
});

it('says no recent form is available when the form section arrives empty', () => {
  const { container } = show(summary({ form: { h: [], a: [] } }));
  expect(screen.getByRole('heading', { name: 'Form' })).toBeTruthy();
  expect(container.textContent).toContain('No recent form available');
  expect(container.querySelectorAll('.form-pill')).toHaveLength(0);
});

it('says no recent form is available when every entry falls at or after kickoff', () => {
  const { container } = show(
    summary({
      form: {
        h: [
          {
            opponent: 'Viewed FC',
            opponentId: 'viewed',
            result: 'W',
            score: '3-0',
            atHome: true,
            date: '2026-11-08T17:00:00Z',
          },
          {
            opponent: 'After FC',
            opponentId: 'after',
            result: 'W',
            score: '4-0',
            atHome: true,
            date: '2026-11-15T12:00:00Z',
          },
        ],
      },
    }),
    kickoffMatch,
  );
  expect(container.textContent).toContain('No recent form available');
  expect(container.querySelectorAll('.form-pill')).toHaveLength(0);
});

it('hides the form card entirely when the payload carries no form section', () => {
  const { container } = show(summary());
  expect(container.querySelector('[aria-label="Form"]')).toBeNull();
  expect(container.textContent).not.toContain('No recent form available');
});

it('tallies fewer than five matches accurately, with a singular-aware record label', () => {
  const form = {
    h: [
      { opponent: 'A', opponentId: 'a1', result: 'W', score: '1-0', atHome: true, date: '2026-11-01T12:00:00Z' },
      { opponent: 'B', opponentId: 'b1', result: 'D', score: '1-1', atHome: false, date: '2026-11-08T12:00:00Z' },
      { opponent: 'C', opponentId: 'c1', result: 'W', score: '2-0', atHome: true, date: '2026-11-15T12:00:00Z' },
    ],
  };
  const { container } = show(summary({ form }));
  const record = container.querySelector('.form-record');
  expect(record?.textContent).toBe('2W 1D 0L');
  expect(record?.getAttribute('aria-label')).toBe('2 wins, 1 draw, 0 losses');
});

it('labels direction and the latest match in the note, tooltips, and pill names', () => {
  const form = {
    h: [
      { opponent: 'Newest FC', opponentId: '1', result: 'W', score: '3-0', atHome: true, date: '2026-10-24T14:00:00Z' },
      {
        opponent: 'Oldest FC',
        opponentId: '3',
        result: 'L',
        score: '0-2',
        atHome: true,
        date: '2026-10-10T14:00:00Z',
      },
    ],
  };
  const { container } = show(summary({ form }));
  expect(container.querySelector('.ov-card-note')?.textContent).toBe('All comps · oldest → latest');
  expect(container.textContent).toContain('rightmost pill is the most recent match');
  const pills = [...container.querySelectorAll<HTMLButtonElement>('.form-pill')];
  expect(pills).toHaveLength(2);
  const [oldest, newest] = pills;
  expect(oldest.getAttribute('aria-label')).not.toMatch(/most recent/);
  expect(oldest.querySelector('.form-tip')?.textContent).not.toContain('Latest');
  expect(newest.getAttribute('aria-label')).toMatch(/most recent match/);
  expect(newest.getAttribute('aria-label')).toMatch(/2026/);
  expect(newest.querySelector('.form-tip')?.textContent).toContain('Latest');
  expect(newest.querySelector('.form-tip')?.textContent).toContain('Win · Home');
  expect(newest.hasAttribute('title')).toBe(false);
});

it('keeps long team and opponent names intact for inspection while pills stay put', () => {
  const longMatch: Match = {
    ...match,
    home: { id: 'h', name: 'Borussia Mönchengladbach', short: 'BMG' },
  };
  const form = {
    h: [
      {
        opponent: 'Brighton & Hove Albion',
        opponentId: 'bha',
        result: 'W',
        score: '2-1',
        atHome: true,
        date: '2026-11-01T12:00:00Z',
      },
    ],
  };
  const { container } = show(summary({ form }), longMatch);
  const teamName = container.querySelector('.form-team strong');
  expect(teamName?.textContent).toBe('Borussia Mönchengladbach');
  expect(teamName?.getAttribute('title')).toBe('Borussia Mönchengladbach');
  expect(container.querySelectorAll('.form-pill')).toHaveLength(1);
  expect(screen.getByRole('button', { name: /Win against Brighton & Hove Albion, 2–1/ })).toBeTruthy();
  expect(container.querySelector('.form-last')).toHaveProperty('title', 'Last: 2–1 vs Brighton & Hove Albion');
});

it('updates the summary line to the selected pill and restores Last on deselect', () => {
  const form = {
    h: [
      { opponent: 'Newest FC', opponentId: '1', result: 'W', score: '3-0', atHome: true, date: '2026-10-24T14:00:00Z' },
      {
        opponent: 'Oldest FC',
        opponentId: '3',
        result: 'L',
        score: '0-2',
        atHome: true,
        date: '2026-10-10T14:00:00Z',
      },
    ],
  };
  const { container } = show(summary({ form }));
  const last = () => container.querySelector('.form-last')?.textContent;
  const pills = [...container.querySelectorAll<HTMLButtonElement>('.form-pill')];
  expect(last()).toBe('Last: 3–0 vs Newest FC');
  fireEvent.click(pills[0]);
  expect(last()).toMatch(/Oct 10: 0–2 vs Oldest FC/);
  fireEvent.click(pills[0]);
  expect(last()).toBe('Last: 3–0 vs Newest FC');
  fireEvent.click(pills[1]);
  expect(last()).toBe('Last: 3–0 vs Newest FC');
});
