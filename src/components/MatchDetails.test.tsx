// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { MatchDetails } from './MatchDetails';
import { defaults, mockMatches } from '../test-fixtures/fixtures';
import { dateLabel, timeLabel } from '../presentation';
import { timezoneLabel } from '../countdown';
import { createMatchMemory, getMatchScroll } from '../matchMemory';
import type { MatchMemory } from '../matchMemory';
const summary = vi.hoisted(() => ({ data: null as unknown, calls: [] as unknown[][] }));
vi.mock('../useMatchSummary', () => ({
  useMatchSummary: (...args: unknown[]) => {
    summary.calls.push(args);
    return { data: summary.data, loading: false, error: null, retry: vi.fn(), refresh: vi.fn(), refreshing: false };
  },
}));
vi.mock('../countdown', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../countdown')>();
  return { ...actual, timezoneLabel: vi.fn(() => 'Local') };
});
afterEach(() => {
  cleanup();
  summary.data = null;
  summary.calls = [];
  vi.unstubAllGlobals();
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

const setBodyTop = (body: Element, value: number) =>
  Object.defineProperty(body, 'scrollTop', { value, writable: true, configurable: true });

it('collapses the hero only past the enter threshold and re-expands below the leave threshold', () => {
  const match = mockMatches[4];
  const { container } = render(<MatchDetails match={match} settings={defaults} back={() => {}} />);
  const body = container.querySelector('.detail-body')!;
  makeScrollable(body);
  const scrollTo = (value: number) => {
    setBodyTop(body, value);
    fireEvent.scroll(body);
  };
  // The hero falls back to 96px in jsdom: enter at 43px, leave below 29px.
  scrollTo(42);
  expect(document.querySelector('.mini-score')).toBeNull();
  scrollTo(43);
  expect(document.querySelector('.mini-score')).not.toBeNull();
  scrollTo(30);
  expect(document.querySelector('.mini-score')).not.toBeNull();
  scrollTo(29);
  expect(document.querySelector('.mini-score')).not.toBeNull();
  scrollTo(28);
  expect(document.querySelector('.mini-score')).toBeNull();
  scrollTo(30);
  expect(document.querySelector('.mini-score')).toBeNull();
  scrollTo(43);
  expect(document.querySelector('.mini-score')).not.toBeNull();
});

it('shows the penalty tally beside the hero score and a compact PEN label', () => {
  const base = mockMatches[4];
  const match = {
    ...base,
    status: 'fulltime' as const,
    detail: 'Full-time',
    homeScore: 2,
    awayScore: 2,
    shootout: { home: 4, away: 2 },
    leg: '2nd Leg',
    aggregate: '3-3',
  };
  const { container } = render(<MatchDetails match={match} settings={defaults} back={() => {}} />);
  expect(document.querySelector('.detail-status')?.textContent).toBe('AFTER PENALTIES');
  expect(document.querySelector('.detail-score .score-shootout')?.textContent).toBe('(4–2 pens)');
  expect(document.querySelector('.detail-score .score-line')?.getAttribute('aria-label')).toContain('on penalties');
  expect(document.querySelector('.detail-date')?.textContent).toContain('on penalties');
  const body = container.querySelector('.detail-body')!;
  makeScrollable(body);
  setBodyTop(body, 260);
  fireEvent.scroll(body);
  const mini = document.querySelector('.mini-score');
  expect(mini?.querySelector('small')?.textContent).toBe('PEN 4–2');
  expect(mini?.getAttribute('aria-label')).toContain('Aggregate 3-3');
});

it('keeps multiple red cards beside each crest and does not let a bench dismissal inflate the count', () => {
  const base = mockMatches[4];
  const match = { ...base, redCards: { home: 2, away: 1 } };
  summary.data = {
    ...summaryWith(match.id),
    events: [
      {
        id: 'bench-dismissal',
        minute: "80'",
        period: 2,
        seconds: 4800,
        kind: 'red-card',
        text: 'A member of the home bench is sent off.',
        teamId: match.home.id,
        benchDismissal: true,
      },
    ],
  };
  render(<MatchDetails match={match} settings={{ ...defaults, favorites: [match.home.id] }} back={() => {}} />);
  const marks = [...document.querySelectorAll('.crest-ring .red-card-mark')];
  expect(marks.map((mark) => mark.getAttribute('data-count'))).toEqual(['2', '1']);
  expect(marks.map((mark) => mark.textContent)).toEqual(['2', '']);
  const summaryText = [...document.querySelectorAll('.detail-score .sr-only')]
    .map((el) => el.textContent ?? '')
    .join(' ');
  expect(summaryText).toContain('2 red cards');
  expect(summaryText).toContain('1 red card');
  expect(summaryText).not.toContain('3 red cards');
});

it('keeps long club names in the hero and full names plus codes in the compact bar', () => {
  const base = mockMatches[4];
  const match = {
    ...base,
    home: { id: 'borussia-mg', name: 'Borussia Mönchengladbach', short: 'BMG' },
    away: { id: 'brighton', name: 'Brighton & Hove Albion', short: 'BHA' },
    homeScore: 3,
    awayScore: 3,
  };
  const { container } = render(<MatchDetails match={match} settings={defaults} back={() => {}} />);
  expect([...document.querySelectorAll('.versus-name b')].map((el) => el.textContent)).toEqual([
    'Borussia Mönchengladbach',
    'Brighton & Hove Albion',
  ]);
  const body = container.querySelector('.detail-body')!;
  makeScrollable(body);
  setBodyTop(body, 260);
  fireEvent.scroll(body);
  const mini = document.querySelector('.mini-score');
  expect(mini?.getAttribute('aria-label')).toContain('Borussia Mönchengladbach 3 – 3 Brighton & Hove Albion');
  expect(mini?.textContent).toContain('BMG');
  expect(mini?.textContent).toContain('BHA');
});

const mockRafQueue = () => {
  const queue = new Map<number, FrameRequestCallback>();
  let nextId = 1;
  let scheduled = 0;
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
    const id = nextId++;
    queue.set(id, callback);
    scheduled += 1;
    return id;
  });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => queue.delete(id));
  return {
    queue,
    get scheduled() {
      return scheduled;
    },
    flush: (count = 1) => {
      for (let i = 0; i < count; i++) {
        const first = queue.entries().next();
        if (first.done) return;
        queue.delete(first.value[0]);
        first.value[1](0);
      }
    },
  };
};

const clampScrollTop = (max: () => number) => {
  let stored = 0;
  Object.defineProperty(window.HTMLElement.prototype, 'scrollTop', {
    configurable: true,
    get: () => stored,
    set: (value: number) => {
      stored = Math.max(0, Math.min(value, max()));
    },
  });
  return {
    restore: () => Reflect.deleteProperty(window.HTMLElement.prototype, 'scrollTop'),
  };
};

it('retries a clamped restore until the content grows enough to reach the saved position', () => {
  const match = mockMatches[4];
  summary.data = summaryWith(match.id);
  const memory = createMatchMemory();
  memory.scroll.Overview = 260;
  const sessions = new Map<string, MatchMemory>([[match.id, memory]]);
  const raf = mockRafQueue();
  let limit = 120;
  const clamp = clampScrollTop(() => limit);
  try {
    const { container } = render(
      <MatchDetails match={match} settings={defaults} back={() => {}} sessions={sessions} />,
    );
    const body = container.querySelector('.detail-body') as HTMLElement;
    expect(body.scrollTop).toBe(120);
    expect(getMatchScroll(memory, 'Overview')).toBe(260);
    act(() => raf.flush(3));
    expect(body.scrollTop).toBe(120);
    expect(raf.queue.size).toBeGreaterThan(0);
    limit = 500;
    act(() => raf.flush(1));
    expect(body.scrollTop).toBe(260);
    expect(getMatchScroll(memory, 'Overview')).toBe(260);
    expect(raf.queue.size).toBe(0);
  } finally {
    clamp.restore();
  }
});

it('bounds a clamped restore to about 30 frames and never overwrites the saved target with the clamp', () => {
  const match = mockMatches[4];
  summary.data = summaryWith(match.id);
  const memory = createMatchMemory();
  memory.scroll.Overview = 260;
  const sessions = new Map<string, MatchMemory>([[match.id, memory]]);
  const raf = mockRafQueue();
  const clamp = clampScrollTop(() => 120);
  try {
    const { container } = render(
      <MatchDetails match={match} settings={defaults} back={() => {}} sessions={sessions} />,
    );
    const body = container.querySelector('.detail-body') as HTMLElement;
    act(() => raf.flush(60));
    expect(raf.scheduled).toBeLessThanOrEqual(31);
    expect(raf.queue.size).toBe(0);
    expect(body.scrollTop).toBe(120);
    expect(getMatchScroll(memory, 'Overview')).toBe(260);
  } finally {
    clamp.restore();
  }
});

it('cancels a pending restore on user wheel input and keeps the user position', () => {
  const match = mockMatches[4];
  summary.data = summaryWith(match.id);
  const memory = createMatchMemory();
  memory.scroll.Overview = 260;
  const sessions = new Map<string, MatchMemory>([[match.id, memory]]);
  const raf = mockRafQueue();
  let limit = 120;
  const clamp = clampScrollTop(() => limit);
  try {
    const { container } = render(
      <MatchDetails match={match} settings={defaults} back={() => {}} sessions={sessions} />,
    );
    const body = container.querySelector('.detail-body')!;
    expect(raf.queue.size).toBeGreaterThan(0);
    fireEvent.wheel(body);
    expect(getMatchScroll(memory, 'Overview')).toBe(120);
    limit = 500;
    act(() => raf.flush(5));
    expect(body.scrollTop).toBe(120);
  } finally {
    clamp.restore();
  }
});

it('syncs section memory on tab change, restores per-section scroll and promotes the session', () => {
  const match = mockMatches[4];
  summary.data = {
    ...summaryWith(match.id),
    players: [{ teamId: match.home.id, name: 'Declan Rice', position: 'CM', starter: true }],
  };
  const memory = createMatchMemory();
  const sessions = new Map<string, MatchMemory>([[match.id, memory]]);
  const { container, unmount } = render(
    <MatchDetails match={match} settings={defaults} back={() => {}} sessions={sessions} />,
  );
  const body = container.querySelector('.detail-body') as HTMLElement;
  makeScrollable(body);
  setBodyTop(body, 150);
  fireEvent.scroll(body);
  expect(getMatchScroll(memory, 'Overview')).toBe(150);
  sessions.set('other-match', createMatchMemory());
  fireEvent.click(screen.getByRole('tab', { name: 'Lineups' }));
  expect(memory.view.section).toBe('Lineups');
  expect([...sessions.keys()].at(-1)).toBe(match.id);
  expect(getMatchScroll(memory, 'Overview')).toBe(150);
  expect(body.scrollTop).toBe(0);
  fireEvent.click(screen.getByRole('tab', { name: 'Overview' }));
  expect(body.scrollTop).toBe(150);
  sessions.set('later-match', createMatchMemory());
  unmount();
  expect([...sessions.keys()].at(-1)).toBe(match.id);
  expect(sessions.get(match.id)).toBe(memory);
});

it('anchors the content below the hero when the scorer list expands while scrolled', () => {
  const base = mockMatches[4];
  const match = { ...base, homeScore: 5, awayScore: 0 };
  const names = ['Marc Pubill', 'Giuliano Simeone', 'Álex Baena', 'Jonathan David', 'Alejandro Grimaldo'];
  summary.data = {
    ...summaryWith(match.id),
    scorers: names.map((name, i) => ({
      teamId: match.home.id,
      teamName: match.home.name,
      name,
      minute: `${10 + i * 10}'`,
      penalty: false,
      ownGoal: i === names.length - 1,
    })),
  };
  const memory = createMatchMemory();
  const sessions = new Map<string, MatchMemory>([[match.id, memory]]);
  const { container } = render(<MatchDetails match={match} settings={defaults} back={() => {}} sessions={sessions} />);
  const body = container.querySelector('.detail-body') as HTMLElement;
  setBodyTop(body, 200);
  const hero = container.querySelector('.detail-hero')!;
  let heightCalls = 0;
  Object.defineProperty(hero, 'offsetHeight', {
    configurable: true,
    get: () => {
      heightCalls += 1;
      return heightCalls === 1 ? 100 : 160;
    },
  });
  fireEvent.click(screen.getByRole('button', { name: '+3 more scorers' }));
  expect([...document.querySelectorAll('.hero-scorers .scorer-name')]).toHaveLength(5);
  expect(document.querySelector('.hero-scorers')?.textContent).toContain("50' (OG)");
  expect(body.scrollTop).toBe(260);
  expect(getMatchScroll(memory, 'Overview')).toBe(260);
});

it('passes the match status into useMatchSummary for adaptive polling', () => {
  const match = mockMatches[0];
  render(<MatchDetails match={match} settings={defaults} back={() => {}} />);
  expect(summary.calls.length).toBeGreaterThan(0);
  expect(summary.calls.at(-1)).toEqual([match.id, true, false, match.kickoff, { status: match.status }]);
});

it('renders the live clock with a playing dot and stoppage minute in the hero', () => {
  const match = { ...mockMatches[0], status: 'live' as const, detail: "45+2'" };
  render(<MatchDetails match={match} settings={defaults} back={() => {}} />);
  const statusEl = document.querySelector('.detail-status');
  expect(statusEl?.textContent).toContain("45+2'");
  expect(statusEl?.querySelector('.dot')).toBeTruthy();
});

it('shows ET HT without a live-playing dot', () => {
  const match = { ...mockMatches[0], status: 'halftime' as const, detail: 'ET HT', period: 3 };
  render(<MatchDetails match={match} settings={defaults} back={() => {}} />);
  const statusEl = document.querySelector('.detail-status');
  expect(statusEl?.textContent).toContain('ET HT');
  expect(statusEl?.querySelector('.dot')).toBeNull();
});

it('shows PEN and SUSPENDED without a live-playing dot while penalties or suspended', () => {
  const pens = { ...mockMatches[0], status: 'live' as const, detail: 'PEN', period: 5 };
  const { unmount } = render(<MatchDetails match={pens} settings={defaults} back={() => {}} />);
  expect(document.querySelector('.detail-status')?.textContent).toContain('PEN');
  expect(document.querySelector('.detail-status .dot')).toBeNull();
  unmount();
  const suspended = { ...mockMatches[0], status: 'suspended' as const, detail: 'SUSP' };
  render(<MatchDetails match={suspended} settings={defaults} back={() => {}} />);
  expect(document.querySelector('.detail-status')?.textContent).toBe('SUSPENDED');
  expect(document.querySelector('.detail-status .dot')).toBeNull();
});

it('shows an estimated-clock tooltip and saved tooltip honestly', () => {
  const estimated = {
    ...mockMatches[0],
    status: 'live' as const,
    detail: "67'",
    scoreUpdatedAt: new Date(Date.now() - 70_000).toISOString(),
    scoreStale: false,
  };
  const { unmount } = render(<MatchDetails match={estimated} settings={defaults} back={() => {}} />);
  const estimatedStatus = document.querySelector('.detail-status');
  expect(estimatedStatus?.textContent).toContain("68'");
  expect(estimatedStatus?.getAttribute('title')).toContain('Estimated clock');
  unmount();

  const saved = { ...mockMatches[0], status: 'live' as const, detail: "67'", scoreStale: true };
  render(<MatchDetails match={saved} settings={defaults} back={() => {}} />);
  const savedStatus = document.querySelector('.detail-status');
  expect(savedStatus?.textContent).toContain('Saved');
  expect(savedStatus?.getAttribute('title')).toContain('Saved score');
  expect(savedStatus?.querySelector('.dot')).toBeNull();
});

it('marks the hero and mini status as estimated, with an estimated hero aria-label', () => {
  const estimated = {
    ...mockMatches[0],
    status: 'live' as const,
    detail: "67'",
    scoreUpdatedAt: new Date(Date.now() - 70_000).toISOString(),
    scoreStale: false,
  };
  const { container, unmount } = render(<MatchDetails match={estimated} settings={defaults} back={() => {}} />);
  const heroStatus = document.querySelector('.detail-status');
  expect(heroStatus?.textContent).toContain("68'");
  expect(heroStatus?.classList.contains('is-estimated')).toBe(true);
  expect(heroStatus?.getAttribute('aria-label')).toContain('estimated');

  const body = container.querySelector('.detail-body')!;
  makeScrollable(body);
  Object.defineProperty(body, 'scrollTop', { value: 260, writable: true, configurable: true });
  fireEvent.scroll(body);
  const miniStatus = document.querySelector('.mini-score small');
  expect(miniStatus?.textContent).toContain("68'");
  expect(miniStatus?.classList.contains('is-estimated')).toBe(true);
  unmount();

  const fresh = { ...estimated, scoreUpdatedAt: new Date(Date.now() - 10_000).toISOString() };
  render(<MatchDetails match={fresh} settings={defaults} back={() => {}} />);
  const freshStatus = document.querySelector('.detail-status');
  expect(freshStatus?.textContent).toContain("67'");
  expect(freshStatus?.classList.contains('is-estimated')).toBe(false);
  expect(freshStatus?.getAttribute('aria-label')).toBeNull();
});

const goalTransition = (seq: number, kind: string, matchId: string) => ({
  id: `t-${seq}`,
  seq,
  matchId,
  kind: kind as never,
  label: kind,
  at: Date.now(),
  source: 'scoreboard' as const,
});

it('flashes only on a genuinely new goal transition after mount, never on initial open', () => {
  const match = mockMatches[0];
  const { rerender } = render(
    <MatchDetails
      match={match}
      settings={defaults}
      back={() => {}}
      goalTransition={goalTransition(1, 'goal', match.id)}
    />,
  );
  expect(document.querySelector('.detail-hero')?.classList.contains('is-goal-flash')).toBe(false);
  expect(document.querySelector('.goal-flash-badge')).toBeNull();
  rerender(
    <MatchDetails
      match={match}
      settings={defaults}
      back={() => {}}
      goalTransition={goalTransition(2, 'goal', match.id)}
    />,
  );
  expect(document.querySelector('.detail-hero')?.classList.contains('is-goal-flash')).toBe(true);
  expect(document.querySelector('.goal-flash-badge')?.textContent).toBe('GOAL');
  rerender(
    <MatchDetails
      match={match}
      settings={defaults}
      back={() => {}}
      goalTransition={goalTransition(3, 'goal-disallowed', match.id)}
    />,
  );
  expect(document.querySelector('.detail-hero')?.classList.contains('is-correction-flash')).toBe(true);
  expect(document.querySelector('.goal-flash-badge')?.textContent).toBe('NO GOAL');
});

it('does not flash when live highlighting is disabled', () => {
  const match = mockMatches[0];
  const { rerender } = render(
    <MatchDetails
      match={match}
      settings={defaults}
      back={() => {}}
      goalTransition={goalTransition(1, 'goal', match.id)}
      liveHighlightEnabled={false}
    />,
  );
  rerender(
    <MatchDetails
      match={match}
      settings={defaults}
      back={() => {}}
      goalTransition={goalTransition(2, 'goal', match.id)}
      liveHighlightEnabled={false}
    />,
  );
  expect(document.querySelector('.is-goal-flash')).toBeNull();
  expect(document.querySelector('.goal-flash-badge')).toBeNull();
});
