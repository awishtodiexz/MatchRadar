// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { MatchDetails } from './MatchDetails';
import { defaults, mockMatches } from '../test-fixtures/fixtures';
import { dateLabel, timeLabel } from '../presentation';
import { timezoneLabel } from '../countdown';
const summary = vi.hoisted(() => ({ data: null as unknown }));
vi.mock('../useMatchSummary', () => ({
  useMatchSummary: () => ({ data: summary.data, loading: false, error: null, retry: vi.fn() }),
}));
vi.mock('../countdown', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../countdown')>();
  return { ...actual, timezoneLabel: vi.fn(() => 'Local') };
});
afterEach(() => {
  cleanup();
  summary.data = null;
  vi.mocked(timezoneLabel).mockReturnValue('Local');
});

const makeScrollable = (body: Element) => {
  Object.defineProperty(body, 'scrollHeight', { value: 800, configurable: true });
  Object.defineProperty(body, 'clientHeight', { value: 300, configurable: true });
};

it('keeps the expanded hero on Overview (collapsing on scroll) and uses the compact scoreboard on other tabs', () => {
  const match = mockMatches[4];
  const { container } = render(<MatchDetails match={match} settings={defaults} back={() => {}} />);
  expect(document.querySelector('.detail-hero')).not.toBeNull();
  const body = container.querySelector('.detail-body')!;
  makeScrollable(body);
  // On Overview, the expanded hero stays at scrollTop 0 and collapses into the compact mini-score when scrolled.
  Object.defineProperty(body, 'scrollTop', { value: 0, writable: true });
  fireEvent.scroll(body);
  expect(document.querySelector('.mini-score')).toBeNull();
  Object.defineProperty(body, 'scrollTop', { value: 260, writable: true });
  fireEvent.scroll(body);
  expect(document.querySelector('.mini-score')?.getAttribute('aria-label')).toContain(match.home.name);
  expect(document.querySelector('.mini-score small')?.textContent).toBe('FT');
  expect(document.querySelector('.detail-hero')).not.toBeNull();
  Object.defineProperty(body, 'scrollTop', { value: 0, writable: true });
  fireEvent.scroll(body);
  expect(document.querySelector('.mini-score')).toBeNull();

  // Switching to Lineups immediately uses the compact scoreboard and omits the expanded hero.
  fireEvent.click(screen.getByRole('tab', { name: 'Lineups' }));
  expect(document.querySelector('.detail-hero')).toBeNull();
  expect(document.querySelector('.mini-score')?.getAttribute('aria-label')).toContain(match.home.name);
  expect(document.querySelector('.mini-score small')?.textContent).toBe('FT');

  // Switching back to Overview restores the expanded hero.
  fireEvent.click(screen.getByRole('tab', { name: 'Overview' }));
  expect(document.querySelector('.detail-hero')).not.toBeNull();
});

it('does not duplicate team codes in the compact scoreboard when crest fallback text is needed', () => {
  const base = mockMatches[4];
  const match = {
    ...base,
    home: { ...base.home, id: 'home-unresolved' },
    away: { ...base.away, id: 'away-unresolved' },
  };
  const { container } = render(<MatchDetails match={match} settings={defaults} back={() => {}} />);
  const body = container.querySelector('.detail-body')!;
  makeScrollable(body);
  Object.defineProperty(body, 'scrollTop', { value: 260, writable: true });
  fireEvent.scroll(body);
  expect(document.querySelector('.mini-score')?.textContent).toBe('BHA1 – 1FTEVE');
});

it.each([
  ['FT', 'FULL-TIME'],
  ['AET', 'AFTER EXTRA TIME'],
  ['PEN', 'AFTER PENALTIES'],
  ['Forfeit', 'FORFEIT'],
])('identifies a completed %s result in Match Centre', (detail, label) => {
  render(
    <MatchDetails match={{ ...mockMatches[0], status: 'fulltime', detail }} settings={defaults} back={() => {}} />,
  );
  expect(document.querySelector('.detail-status')?.textContent).toBe(label);
});

const summaryWith = (matchId: string, standings?: unknown) => ({
  matchId,
  updatedAt: new Date().toISOString(),
  stale: false,
  error: null,
  venue: null,
  events: [],
  statistics: [],
  players: [],
  ...(standings ? { standings } : {}),
});

it('shows kick-off time and an explicit note for a postponed match', () => {
  const match = mockMatches[5];
  render(<MatchDetails match={match} settings={defaults} back={() => {}} />);
  expect(document.querySelector('.detail-score > span')?.textContent).toBe(timeLabel(match.kickoff));
  expect(screen.getByText('POSTPONED')).toBeTruthy();
  expect(screen.getByText('This match has been postponed.')).toBeTruthy();
  expect(screen.getByText('Match information')).toBeTruthy();
});

it('shows kick-off time and an explicit note for a cancelled match', () => {
  const match = mockMatches[9];
  render(<MatchDetails match={match} settings={defaults} back={() => {}} />);
  expect(document.querySelector('.detail-score > span')?.textContent).toBe(timeLabel(match.kickoff));
  expect(screen.getByText('CANCELLED')).toBeTruthy();
  expect(screen.getByText('This match was cancelled.')).toBeTruthy();
});

it('keeps the score and scoreboard for a played match', () => {
  const match = mockMatches[4];
  render(<MatchDetails match={match} settings={defaults} back={() => {}} />);
  expect(document.querySelector('.detail-score > span')?.textContent).toBe('1 – 1');
  expect(screen.getByText('FULL-TIME')).toBeTruthy();
});

it('shows knockout leg and aggregate context when the provider supplies it', () => {
  const match = { ...mockMatches[4], leg: '2nd Leg', aggregate: '6-4' };
  render(<MatchDetails match={match} settings={defaults} back={() => {}} />);
  expect(screen.getByText(/2nd Leg · Aggregate 6-4/)).toBeTruthy();
});

it('omits knockout context for league matches', () => {
  render(<MatchDetails match={mockMatches[4]} settings={defaults} back={() => {}} />);
  expect(screen.queryByText(/Aggregate/)).toBeNull();
});

it('shows a countdown in place of a date that is already in the status pill', () => {
  // Eight days out, so relativeDay returns the calendar date rather than "Today"/"Tomorrow".
  const kickoff = new Date(Date.now() + (8 * 24 + 4) * 3600_000 + 30 * 60_000).toISOString();
  const dateText = dateLabel(kickoff);
  render(<MatchDetails match={{ ...mockMatches[2], kickoff }} settings={defaults} back={() => {}} />);
  expect(document.querySelector('.detail-date .countdown')?.textContent).toMatch(/^Starts in \d+d \d+h$/);
  expect(document.querySelector('.detail-date .tz-badge')?.textContent).toBeTruthy();
  expect(document.querySelector('.detail-date')?.textContent).not.toContain(dateText);
  const heroText = document.querySelector('.detail-hero')?.textContent ?? '';
  expect(heroText.split(dateText).length - 1).toBe(1);
});

it('shows league position and points under each club when the summary has standings', () => {
  const match = mockMatches[2];
  summary.data = summaryWith(match.id, [
    { teamId: match.home.id, rank: 1, points: 27, played: 10 },
    { teamId: match.away.id, rank: 12, points: 14, played: 10 },
  ]);
  render(<MatchDetails match={match} settings={defaults} back={() => {}} />);
  const pills = [...document.querySelectorAll('.table-pill')].map((el) => el.textContent);
  expect(pills).toEqual(['1st · 27 pts', '12th · 14 pts']);
  const homePill = screen.getByText('1st · 27 pts');
  expect(homePill.getAttribute('title')).toBe('1st in the table · 27 points from 10 matches');
  expect(homePill.parentElement?.querySelector('b')?.textContent).toBe(match.home.name);
  expect(screen.getByText('12th · 14 pts').parentElement?.querySelector('b')?.textContent).toBe(match.away.name);
});

it('uses singular units for a one-match standing row', () => {
  const match = mockMatches[2];
  summary.data = summaryWith(match.id, [{ teamId: match.home.id, rank: 1, points: 1, played: 1 }]);
  render(<MatchDetails match={match} settings={defaults} back={() => {}} />);
  const pill = screen.getByText('1st · 1 pt');
  expect(pill.getAttribute('title')).toBe('1st in the table · 1 point from 1 match');
});

it('renders no standings pill when the summary has no standings or only invalid rows', () => {
  const match = mockMatches[2];
  summary.data = summaryWith(match.id);
  const { unmount } = render(<MatchDetails match={match} settings={defaults} back={() => {}} />);
  expect(document.querySelectorAll('.table-pill')).toHaveLength(0);
  unmount();
  summary.data = summaryWith(match.id, [
    { teamId: match.home.id, rank: Number.NaN, points: 27 },
    { teamId: match.away.id, rank: 3, points: Number.NaN },
  ]);
  render(<MatchDetails match={match} settings={defaults} back={() => {}} />);
  expect(document.querySelectorAll('.table-pill')).toHaveLength(0);
  expect(document.body.textContent).not.toMatch(/NaN|undefined|null/);
});

it('never labels an unnamed local time zone as Local time · Local', () => {
  const kickoff = new Date(Date.now() + (8 * 24 + 4) * 3600_000).toISOString();
  const match = { ...mockMatches[2], kickoff };
  const zone = vi.mocked(timezoneLabel);

  zone.mockReturnValue('Local');
  const { unmount } = render(<MatchDetails match={match} settings={defaults} back={() => {}} />);
  expect(document.querySelector('.detail-date .tz-badge')?.textContent).toBe('Local time');
  unmount();

  zone.mockReturnValue('BST');
  render(<MatchDetails match={match} settings={defaults} back={() => {}} />);
  expect(document.querySelector('.detail-date .tz-badge')?.textContent).toBe('Local time · BST');
});

it('uses consistent compact scorer names with (pen) notation and collapses high-scoring hero lists', () => {
  const match = { ...mockMatches[4], homeScore: 5, awayScore: 2 };
  summary.data = {
    ...summaryWith(match.id),
    scorers: [
      {
        teamId: match.home.id,
        teamName: match.home.name,
        name: 'Marc Pubill',
        minute: "6'",
        penalty: false,
        ownGoal: false,
      },
      {
        teamId: match.home.id,
        teamName: match.home.name,
        name: 'Giuliano Simeone',
        minute: "31'",
        penalty: false,
        ownGoal: false,
      },
      {
        teamId: match.home.id,
        teamName: match.home.name,
        name: 'Álex Baena',
        minute: "64'",
        penalty: false,
        ownGoal: false,
      },
      {
        teamId: match.home.id,
        teamName: match.home.name,
        name: 'Jonathan David',
        minute: "67'",
        penalty: false,
        ownGoal: false,
      },
      {
        teamId: match.home.id,
        teamName: match.home.name,
        name: 'Alejandro Grimaldo',
        minute: "81'",
        penalty: true,
        ownGoal: false,
      },
    ],
  };
  render(<MatchDetails match={match} settings={defaults} back={() => {}} />);
  expect([...document.querySelectorAll('.hero-scorers .scorer-name')].map((el) => el.textContent)).toEqual([
    'M. Pubill',
    'G. Simeone',
  ]);
  const toggle = screen.getByRole('button', { name: '+3 more scorers' });
  expect(toggle.classList.contains('is-home')).toBe(true);
  expect(toggle.getAttribute('aria-expanded')).toBe('false');
  fireEvent.click(toggle);
  expect(toggle.getAttribute('aria-expanded')).toBe('true');
  expect([...document.querySelectorAll('.hero-scorers .scorer-name')].map((el) => el.textContent)).toEqual([
    'M. Pubill',
    'G. Simeone',
    'Á. Baena',
    'J. David',
    'A. Grimaldo',
  ]);
  expect(document.querySelector('.hero-scorers')?.textContent).toContain("81' (pen)");
  expect(document.querySelector('.hero-scorers')?.textContent).not.toContain('(P)');
});
