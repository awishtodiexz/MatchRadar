// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { goalScorers, MatchOverview } from './MatchOverview';
import { mockSnapshot } from '../test-fixtures/fixtures';
import type { Match } from '../types';
import type { MatchSummary } from '../useMatchSummary';

afterEach(cleanup);
const base = mockSnapshot.matches[0];
const data: MatchSummary = {
  matchId: base.id,
  updatedAt: '2026-11-08T17:00:00Z',
  stale: false,
  error: null,
  venue: null,
  events: [],
  statistics: [],
  players: [],
};
const show = (match: Match, summary: MatchSummary | null = null) =>
  render(<MatchOverview match={match} data={summary} />);

it('sorts merged stored and event-derived scorer minutes chronologically', () => {
  const scorer = (minute: string) => ({
    teamId: base.home.id,
    teamName: base.home.name,
    name: 'Thierno Barry',
    minute,
    penalty: false,
    ownGoal: false,
  });
  const event = (id: string, minute: string, seconds: number) => ({
    id,
    teamId: base.home.id,
    minute,
    period: 2,
    seconds,
    kind: 'goal',
    text: 'Goal.',
    participants: ['Thierno Barry'],
  });
  const scorers = goalScorers({
    ...data,
    scorers: [scorer("61'")],
    events: [event('first', "56'", 3356), event('second', "61'", 3624)],
  });
  expect(scorers.filter((row) => row.name === 'Thierno Barry').map((row) => row.minute)).toEqual(["56'", "61'"]);
});

it('keeps the duplicated match headline out of Overview in all match states', () => {
  for (const status of ['live', 'fulltime', 'scheduled', 'unknown'] as const) {
    const { container, unmount } = show({ ...base, status });
    expect(container.querySelector('.overview-intro')).toBeNull();
    expect(screen.queryByRole('heading', { level: 2 })).toBeNull();
    expect(screen.getByRole('region', { name: 'Match information' })).toBeTruthy();
    unmount();
  }
});

it('shows structured incidents instead of repeating the scorer list and excludes disallowed goals and goal kicks', () => {
  const { container } = show(base, {
    ...data,
    scorers: [
      {
        teamId: base.home.id,
        teamName: base.home.name,
        name: 'Bukayo Saka',
        minute: "23'",
        penalty: true,
        ownGoal: false,
      },
    ],
    events: [
      {
        id: 'goal',
        teamId: base.home.id,
        minute: '23′',
        period: 1,
        seconds: 1380,
        kind: 'penalty---scored',
        text: 'Provider goal.',
        participants: ['Bukayo Saka'],
      },
      {
        id: 'goal2',
        teamId: base.home.id,
        minute: "45+2'",
        period: 1,
        seconds: 2820,
        kind: 'goal---header',
        text: 'Provider header.',
        participants: ['Bukayo Saka'],
      },
      {
        id: 'disallowed',
        teamId: base.home.id,
        minute: "60'",
        period: 2,
        seconds: 3600,
        kind: 'goal---disallowed',
        text: 'Disallowed.',
        participants: ['Other Player'],
      },
      {
        id: 'goal-kick',
        teamId: base.away.id,
        minute: "61'",
        period: 2,
        seconds: 3660,
        kind: 'goal-kick',
        text: 'Goal kick.',
        participants: ['Keeper'],
      },
    ],
  });
  expect(container.querySelectorAll('.overview-timeline .ov-timeline-event')).toHaveLength(2);
  expect(container.querySelectorAll('.overview-scorers li')).toHaveLength(0);
  expect(screen.getByText("23'")).toBeTruthy();
  expect(screen.getByText("45+2'")).toBeTruthy();
  expect(screen.queryByText('Other Player')).toBeNull();
  expect(screen.queryByText('Keeper')).toBeNull();
});

it('shows a compact headline stats snapshot in Overview for live/completed matches', () => {
  show(base, {
    ...data,
    statistics: [{ teamId: base.home.id, name: 'totalShots', label: 'Shots', value: '12' }],
  });
  expect(screen.getByRole('region', { name: 'Key stats snapshot' })).toBeTruthy();
  expect(screen.getByText('Shots')).toBeTruthy();
  expect(screen.getByText('12')).toBeTruthy();
});

it('names the side that out-finished its chances instead of averaging both teams', () => {
  show(
    { ...base, status: 'fulltime', homeScore: 2, awayScore: 2 },
    {
      ...data,
      statistics: [
        { teamId: base.home.id, name: 'expectedGoals', label: 'Expected goals', value: '1.93' },
        { teamId: base.away.id, name: 'expectedGoals', label: 'Expected goals', value: '1.10' },
      ],
    },
  );
  const story = document.querySelector('.overview-story')?.textContent ?? '';
  expect(story).toContain(`${base.home.name} had the better chances (1.93 xG to 1.10)`);
  expect(story).toContain(`${base.away.name}: 2 goals from 1.10 xG`);
  expect(story).not.toMatch(/goals than expected/);
});

it('does not claim an over-performance when both sides finish within half a goal of their xG', () => {
  show(
    { ...base, status: 'fulltime', homeScore: 1, awayScore: 0 },
    {
      ...data,
      statistics: [
        { teamId: base.home.id, name: 'expectedGoals', label: 'Expected goals', value: '1.20' },
        { teamId: base.away.id, name: 'expectedGoals', label: 'Expected goals', value: '0.40' },
      ],
    },
  );
  const story = document.querySelector('.overview-story')?.textContent ?? '';
  expect(story).toContain('Both teams finished close to their xG');
});

it('highlights an under-finishing side even when the opponent finished on par', () => {
  show(
    { ...base, status: 'fulltime', homeScore: 2, awayScore: 0 },
    {
      ...data,
      statistics: [
        { teamId: base.home.id, name: 'expectedGoals', label: 'Expected goals', value: '2.03' },
        { teamId: base.away.id, name: 'expectedGoals', label: 'Expected goals', value: '1.08' },
      ],
    },
  );
  const story = document.querySelector('.overview-story')?.textContent ?? '';
  expect(story).toContain(`${base.away.name}: 0 goals from 1.08 xG`);
});

it('includes red cards as compact incidents rather than commentary paragraphs', () => {
  show(base, {
    ...data,
    events: [
      {
        id: 'red',
        teamId: base.away.id,
        minute: "50'",
        period: 2,
        seconds: 3000,
        kind: 'second-yellow-card',
        text: 'Second yellow card.',
        participants: ['Defender'],
      },
    ],
  });
  expect(screen.getByText('Defender')).toBeTruthy();
  expect(screen.getByRole('img', { name: 'Second yellow card' })).toBeTruthy();
  expect(screen.queryByText('Second yellow card.')).toBeNull();
});

it('shows the supplied match facts and omits missing fields', () => {
  const { unmount } = show(base, {
    ...data,
    referee: 'Referee Name',
    venue: 'Test Stadium',
    venueCity: 'Test City',
    capacity: 31876,
    attendance: 31629,
  });
  expect(screen.getByText('Referee Name')).toBeTruthy();
  expect(screen.getByText('Test Stadium')).toBeTruthy();
  expect(screen.getByText('Test City · Capacity 31,876')).toBeTruthy();
  expect(screen.getByText('31,629')).toBeTruthy();
  unmount();
  show({ ...base, competition: '' }, data);
  expect(screen.queryByText('Not provided')).toBeNull();
  expect(screen.getByText(/have not been announced/)).toBeTruthy();
});

it('lists competition, broadcast, referee, weather and attendance rows in order when fully supplied', () => {
  show(
    { ...base, competition: 'Premier League' },
    {
      ...data,
      seasonName: '2026-27 English Premier League',
      matchweek: 12,
      broadcasts: ['Sky Sports', 'TNT Sports'],
      referee: 'Referee Name',
      venue: 'Test Stadium',
      venueCity: 'Test City',
      capacity: 31876,
      attendance: 31629,
      weather: { temperatureF: 54, condition: 'Partly Cloudy' },
    },
  );
  const info = screen.getByRole('region', { name: 'Match information' });
  expect([...info.querySelectorAll('dt')].map((dt) => dt.textContent)).toEqual([
    'Competition',
    'Stadium',
    'Broadcast',
    'Referee',
    'Weather',
    'Attendance',
  ]);
  expect(within(info).getByText('Premier League')).toBeTruthy();
  expect(within(info).getByText('Matchweek 12')).toBeTruthy();
  expect(within(info).getByText('Sky Sports · TNT Sports')).toBeTruthy();
  expect(within(info).getByText('Referee Name')).toBeTruthy();
  expect(within(info).getByText('12°C')).toBeTruthy();
  expect(within(info).getByText('Partly Cloudy')).toBeTruthy();
  expect(within(info).getByText('Test Stadium')).toBeTruthy();
  expect(within(info).getByText('31,629')).toBeTruthy();
});

it('collapses long broadcast lists to three names with a count and the full list in title', () => {
  show(
    { ...base, competition: 'Premier League' },
    { ...data, broadcasts: ['Sky Sports', 'TNT Sports', 'Peacock', 'ESPN+'] },
  );
  const row = screen.getByText('Sky Sports · TNT Sports · Peacock (US)').closest('dd');
  expect(row?.getAttribute('title')).toBe('Sky Sports · TNT Sports · Peacock (US) · ESPN+');
  expect(screen.getByText('+1 more')).toBeTruthy();
});

it('shows only competition and stadium when only the venue is supplied, with no placeholder text', () => {
  const { unmount } = show({ ...base, competition: 'Premier League' }, { ...data, venue: 'Test Stadium' });
  const info = screen.getByRole('region', { name: 'Match information' });
  expect([...info.querySelectorAll('dt')].map((dt) => dt.textContent)).toEqual(['Competition', 'Stadium']);
  expect(screen.queryByText('Broadcast')).toBeNull();
  expect(screen.queryByText('Referee')).toBeNull();
  expect(screen.queryByText('Kick-off weather')).toBeNull();
  expect(info.textContent).not.toMatch(/undefined|NaN|null|°F/);
  unmount();
});

it('drops the lineups timing hint once a team sheet is published and keeps it while lineups are unknown', () => {
  const scheduled = { ...base, status: 'scheduled' as const };
  const hint = '.ov-hint';
  const unannounced = show(scheduled, data);
  expect(unannounced.container.querySelector(hint)?.textContent).toBe(
    'Lineups usually appear about an hour before kick-off.',
  );
  unannounced.unmount();
  const announced = show(scheduled, {
    ...data,
    players: [
      { teamId: base.home.id, name: 'Declan Rice', position: 'CM', starter: true },
      { teamId: base.away.id, name: 'Cole Palmer', position: 'AM', starter: true },
    ],
  });
  expect(announced.container.querySelector(hint)).toBeNull();
  expect(screen.getByRole('region', { name: 'Match information' })).toBeTruthy();
  announced.unmount();
  // Only the stale timing promise is hidden: a real status note still shows up.
  const postponed = show({ ...scheduled, status: 'postponed' }, { ...data, players: [] });
  expect(postponed.container.querySelector(hint)?.textContent).toBe('This match has been postponed.');
});

it('chooses a snow icon for snow showers instead of a rain icon', () => {
  const { container } = show(base, { ...data, weather: { temperatureF: 34, condition: 'Light snow showers' } });
  expect(container.querySelector('.lucide-cloud-snow')).toBeTruthy();
  expect(container.querySelector('.lucide-cloud-rain')).toBeNull();
});

it('falls back to the season years when the matchweek is absent', () => {
  show(
    { ...base, competition: 'Premier League' },
    { ...data, seasonName: '2026-27 English Premier League', matchweek: null },
  );
  expect(screen.getByText('Season 2026-27')).toBeTruthy();
});

it('surfaces triple-hyphen VAR reviews without treating them as goals', () => {
  const { container } = show(base, {
    ...data,
    events: [
      {
        id: 'var',
        teamId: base.away.id,
        minute: "23'",
        period: 1,
        seconds: 1380,
        kind: 'var---referee-decision-cancelled',
        text: 'VAR Decision: Card upgraded Igor Thiago (Brentford).',
        participants: ['Igor Thiago'],
      },
    ],
  });
  expect(container.querySelector('.overview-timeline .ov-timeline-event.goal')).toBeNull();
  expect(screen.getByRole('img', { name: 'VAR review · Referee decision cancelled' })).toBeTruthy();
  expect(screen.getByText('Igor Thiago')).toBeTruthy();
});

it('says an abandoned match was abandoned, not cancelled', () => {
  const { unmount } = show({ ...base, status: 'cancelled', detail: 'Abandoned', homeScore: null, awayScore: null });
  expect(screen.getByText('This match was abandoned.')).toBeTruthy();
  expect(screen.queryByText('This match was cancelled.')).toBeNull();
  unmount();
  show({ ...base, status: 'cancelled', detail: 'Canceled', homeScore: null, awayScore: null });
  expect(screen.getByText('This match was cancelled.')).toBeTruthy();
});

it('marks a forfeit as an awarded result without inventing goalscorers', () => {
  show({ ...base, status: 'fulltime', detail: 'Forfeit', homeScore: 3, awayScore: 0 });
  expect(screen.getByText(/Result awarded by forfeit/)).toBeTruthy();
  expect(screen.queryByLabelText('Goalscorers')).toBeNull();
  expect(screen.queryByText('Scorers unavailable')).toBeNull();
});

it('reduces ESPN leader strings to the category figure with appearances as context', async () => {
  const { leaderStat } = await import('./MatchPreview');
  expect(leaderStat('Goals', 'Matches: 10, Goals: 9')).toEqual({ main: '9', apps: '10' });
  expect(leaderStat('Assists', 'Matches: 10, Assists: 3')).toEqual({ main: '3', apps: '10' });
  expect(leaderStat('Shots', '38')).toEqual({ main: '38' });
  expect(leaderStat('Rating', 'n/a')).toEqual({ main: 'n/a' });
});

it("writes added time as 90+7' and names VAR rows in key moments", () => {
  show(base, {
    ...data,
    events: [
      {
        id: 'g',
        teamId: base.home.id,
        minute: "90'+7'",
        period: 2,
        seconds: 5820,
        kind: 'goal',
        text: 'Late goal.',
        participants: ['Late Scorer'],
      },
      {
        id: 'v',
        teamId: base.away.id,
        minute: "34'",
        period: 1,
        seconds: 2040,
        kind: 'var-decision',
        text: 'VAR Decision: Goal disallowed Matheus Cunha (Wolves).',
        participants: ['Matheus Cunha'],
      },
    ],
  });
  expect(screen.getByText("90+7'")).toBeTruthy();
  expect(screen.queryByText("90'+7'")).toBeNull();
  expect(screen.getByText('VAR · Goal disallowed')).toBeTruthy();
  expect(screen.getByText('Matheus Cunha')).toBeTruthy();
});

it('clamps a long broadcast value to two lines with the full list in a tooltip instead of cutting it', () => {
  show({ ...base, competition: 'Premier League' }, { ...data, broadcasts: ['USA Network', 'Telemundo Deportes'] });
  const value = screen.getByText('USA Network · Telemundo Deportes');
  expect(value.closest('dd')?.classList.contains('ov-clamp')).toBe(true);
  expect(value.closest('dd')?.getAttribute('title')).toBe('USA Network · Telemundo Deportes');
});

it.each([
  ['fulltime', 'No goals in this match.'],
  ['live', 'No goals yet.'],
] as const)('distinguishes an unknown %s score from a confirmed goalless one', (status, goallessCopy) => {
  const { unmount } = show({ ...base, status, homeScore: null, awayScore: null }, data);
  expect(screen.getByText('Score unavailable.')).toBeTruthy();
  expect(screen.queryByText('No goals in this match.')).toBeNull();
  expect(screen.queryByText('No goals yet.')).toBeNull();
  unmount();

  show({ ...base, status, homeScore: 0, awayScore: 0 }, data);
  expect(screen.getByText(goallessCopy)).toBeTruthy();
  expect(screen.queryByText('Score unavailable.')).toBeNull();
});

it('puts the headline stats snapshot before key moments', () => {
  show(base, {
    ...data,
    statistics: [
      { teamId: base.home.id, name: 'expectedGoals', label: 'Expected goals', value: '1.20' },
      { teamId: base.away.id, name: 'expectedGoals', label: 'Expected goals', value: '0.80' },
      { teamId: base.home.id, name: 'totalShots', label: 'Shots', value: '8' },
      { teamId: base.away.id, name: 'totalShots', label: 'Shots', value: '5' },
    ],
    events: [
      {
        id: 'goal',
        teamId: base.home.id,
        minute: "20'",
        period: 1,
        seconds: 1200,
        kind: 'goal',
        text: 'Goal.',
        participants: ['Scorer'],
      },
    ],
  });
  const stats = screen.getByRole('region', { name: 'Key stats snapshot' });
  const moments = screen.getByRole('region', { name: 'Key moments' });
  expect(stats.compareDocumentPosition(moments) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
});

it('keeps the halftime score but removes redundant full-time score furniture from the timeline', () => {
  show(
    { ...base, status: 'fulltime', homeScore: 2, awayScore: 0 },
    {
      ...data,
      events: [
        {
          id: 'first',
          teamId: base.home.id,
          minute: "42'",
          period: 1,
          seconds: 2520,
          kind: 'goal',
          text: 'First goal.',
          participants: ['First Scorer'],
        },
        {
          id: 'second',
          teamId: base.home.id,
          minute: "88'",
          period: 2,
          seconds: 5280,
          kind: 'goal',
          text: 'Second goal.',
          participants: ['Second Scorer'],
        },
      ],
    },
  );
  const timeline = document.querySelector('.overview-timeline');
  expect(timeline?.textContent).toContain('HT');
  expect(timeline?.textContent).toContain('1–0');
  expect(screen.queryByText(/^FT/)).toBeNull();
  expect(screen.queryByText(/^Score ·/)).toBeNull();
});

it('collapses substitutions into one compact row with every change available inside', () => {
  const minute = "73'";
  show(base, {
    ...data,
    events: [1, 2, 3].map((n) => ({
      id: `sub-${n}`,
      teamId: base.home.id,
      minute,
      period: 2,
      seconds: 4380 + n,
      kind: 'substitution',
      text: `Substitution ${n}.`,
      participants: [`On ${n}`, `Off ${n}`],
    })),
  });
  expect(screen.getByText('Substitutions')).toBeTruthy();
  expect(document.querySelector('.ov-substitution-teams')?.textContent).toContain('3');
  expect(document.querySelectorAll('.moment-subs')).toHaveLength(1);
  expect(document.querySelectorAll('.moment-subs .event')).toHaveLength(3);
  expect(document.querySelector('.moment-subs details')?.hasAttribute('open')).toBe(false);
  expect(screen.getByText('On 1')).toBeTruthy();
  expect(screen.getByText('On 3')).toBeTruthy();
});

it('orders substitution counts home first then away regardless of which team subbed first', () => {
  show(base, {
    ...data,
    events: [
      {
        id: 'away-1',
        teamId: base.away.id,
        minute: "58'",
        period: 2,
        seconds: 3480,
        kind: 'substitution',
        text: 'Away sub.',
        participants: ['Away On', 'Away Off'],
      },
      {
        id: 'home-1',
        teamId: base.home.id,
        minute: "70'",
        period: 2,
        seconds: 4200,
        kind: 'substitution',
        text: 'Home sub.',
        participants: ['Home On', 'Home Off'],
      },
      {
        id: 'away-2',
        teamId: base.away.id,
        minute: "75'",
        period: 2,
        seconds: 4500,
        kind: 'substitution',
        text: 'Away sub 2.',
        participants: ['Away On 2', 'Away Off 2'],
      },
    ],
  });
  expect(document.querySelector('.ov-substitution-teams')?.textContent).toBe('ARS 1·CHE 2');
});

it('explains the pressure weighting, relative scale, direction, baseline and team colours', () => {
  show(base, {
    ...data,
    events: [
      {
        id: 'corner',
        teamId: base.home.id,
        minute: "10'",
        period: 1,
        seconds: 600,
        kind: 'corner',
        text: 'Corner.',
      },
    ],
  });
  const card = screen.getByRole('region', { name: 'Attacking pressure' });
  expect(card.querySelector('.pressure-explain')).toBeNull();
  expect(card.textContent).toContain("Busiest: 8'–15'");
  expect(card.querySelector('.pressure-strip')?.getAttribute('aria-label')).toContain(
    "busiest 7.5 minute stretch is 8'–15' (1 weighted events)",
  );
  expect(card.querySelector('.pressure-strip')?.getAttribute('title')).toContain('scaled to the busiest');
  expect(
    [...card.querySelectorAll('.pressure-bin')].some((bin) =>
      bin.getAttribute('title')?.includes(`${base.home.name} 1`),
    ),
  ).toBe(true);
});

it('keeps first-half stoppage pressure before the halftime baseline instead of merging it into the second half', () => {
  show(base, {
    ...data,
    events: [
      {
        id: 'late-first',
        teamId: base.home.id,
        minute: "45+2'",
        period: 1,
        seconds: 2820,
        kind: 'corner',
        text: 'Home corner.',
      },
      {
        id: 'early-second',
        teamId: base.away.id,
        minute: "46'",
        period: 2,
        seconds: 2760,
        kind: 'corner',
        text: 'Away corner.',
      },
    ],
  });
  const bins = [...document.querySelectorAll('.pressure-bin')];
  expect(bins).toHaveLength(9);
  expect(bins[5].querySelector('.pressure-home')?.getAttribute('style')).toContain('20px');
  expect(bins[5].querySelector('.pressure-away')?.getAttribute('style') ?? '').not.toContain('20px');
  expect(bins[6].querySelector('.pressure-away')?.getAttribute('style')).toContain('20px');
});

it('stops the pressure plot at the live clock instead of plotting unplayed time as zero', () => {
  const { container } = show(base, {
    ...data,
    events: [
      { id: 'c1', teamId: base.home.id, minute: "10'", period: 1, seconds: 600, kind: 'corner', text: 'Corner.' },
    ],
  });
  const card = screen.getByRole('region', { name: 'Attacking pressure' });
  expect(container.querySelectorAll('.pressure-bin')).toHaveLength(9);
  const unplayed = container.querySelector<HTMLElement>('.pressure-unplayed');
  expect(unplayed?.style.left).toBe(`${(9 / 12) * 100}%`);
  expect(unplayed?.getAttribute('title')).toContain('Not yet played');
  expect(card.querySelector('.pressure-caption')?.textContent).toContain("Chart covers 0'–67'");
  expect(card.querySelector('.pressure-strip')?.getAttribute('aria-label')).toContain(
    "chart covers play up to 67' and the rest of the match is unplayed",
  );
  expect([...container.querySelectorAll('.pressure-axis span.is-unplayed')].map((mark) => mark.textContent)).toEqual([
    "75'",
    "90+'",
  ]);
});

it('charts the whole match after full-time and only the first half at half-time', () => {
  show(
    { ...base, status: 'halftime', detail: 'Half-time' },
    {
      ...data,
      events: [
        { id: 'c1', teamId: base.home.id, minute: "10'", period: 1, seconds: 600, kind: 'corner', text: 'Corner.' },
      ],
    },
  );
  expect(document.querySelectorAll('.pressure-bin')).toHaveLength(6);
  expect(document.querySelector('.pressure-caption')?.textContent).toContain("Chart covers 0'–45'");
  cleanup();
  show(
    { ...base, status: 'fulltime', detail: 'Full-time' },
    {
      ...data,
      events: [
        { id: 'c1', teamId: base.home.id, minute: "10'", period: 1, seconds: 600, kind: 'corner', text: 'Corner.' },
      ],
    },
  );
  expect(document.querySelectorAll('.pressure-bin')).toHaveLength(12);
  expect(document.querySelector('.pressure-unplayed')).toBeNull();
});

it('says a thin summary has no pressure events yet instead of drawing a flat match', () => {
  show({ ...base, status: 'suspended', detail: 'Suspended' }, { ...data, events: [] });
  const card = screen.getByRole('region', { name: 'Attacking pressure' });
  expect(card.textContent).toContain('No pressure events in the available match data.');
  expect(document.querySelector('.pressure-strip')).toBeNull();
});

it('never promotes a provider goal sentence into a key moment headline', () => {
  const { container } = show(base, {
    ...data,
    events: [
      {
        id: 'stub-goal',
        teamId: base.home.id,
        minute: "30'",
        period: 1,
        seconds: 1800,
        kind: 'goal',
        text: 'A goal is scored.',
      },
    ],
  });
  const row = container.querySelector('.ov-timeline-event');
  expect(row?.querySelector('.ov-event-primary')?.textContent).toBe('Goal');
  expect(row?.textContent).not.toContain('A goal is scored');
});

it('keeps the provider sentence for incidents that carry a fact', () => {
  const { container } = show(base, {
    ...data,
    events: [
      {
        id: 'var',
        teamId: base.away.id,
        minute: "52'",
        period: 2,
        seconds: 3120,
        kind: 'var-review',
        text: 'possible offside in the build-up',
      },
    ],
  });
  expect(container.querySelector('.ov-timeline-event')?.textContent).toContain('possible offside in the build-up');
});

it('deduplicates broadcast channels case-insensitively after name normalization', () => {
  show(
    { ...base, competition: 'Premier League' },
    { ...data, broadcasts: ['USA Network', 'Universo', 'USA Net', 'usa network'] },
  );
  expect(screen.getByText('USA Network · Universo')).toBeTruthy();
});

it('renders goal markers and zero baseline on the attacking pressure chart', () => {
  const { container } = show(
    { ...base, status: 'fulltime', homeScore: 1, awayScore: 0 },
    {
      ...data,
      events: [
        {
          id: 'g1',
          teamId: base.home.id,
          minute: "42'",
          period: 1,
          seconds: 2520,
          kind: 'goal',
          text: 'Goal!',
          participants: ['Brandon Thomas-Asante'],
        },
      ],
    },
  );
  expect(container.querySelector('.pressure-zero-line')).toBeTruthy();
  expect(container.querySelectorAll('.pressure-goal.is-home')).toHaveLength(1);
  expect(screen.getByText("90+'")).toBeTruthy();
});

it('omits the finishing comparison when match scores are unavailable', () => {
  show(
    { ...base, status: 'live', homeScore: null, awayScore: null },
    {
      ...data,
      statistics: [
        { teamId: base.home.id, name: 'expectedGoals', label: 'Expected goals', value: '1.85' },
        { teamId: base.away.id, name: 'expectedGoals', label: 'Expected goals', value: '0.40' },
      ],
    },
  );
  const story = document.querySelector('.overview-story')?.textContent;
  expect(story).toBe(`${base.home.name} had the better chances (1.85 xG to 0.40)`);
});

it('combines xG and finishing into one clause when the same team led both and omits trailing HT dividers at full-time', () => {
  const { container } = show(
    { ...base, status: 'fulltime', homeScore: 2, awayScore: 0 },
    {
      ...data,
      statistics: [
        { teamId: base.home.id, name: 'expectedGoals', label: 'Expected goals', value: '1.08' },
        { teamId: base.away.id, name: 'expectedGoals', label: 'Expected goals', value: '0.40' },
      ],
      events: [
        {
          id: 'g1',
          teamId: base.home.id,
          minute: "40'",
          period: 1,
          seconds: 2400,
          kind: 'goal',
          text: 'Goal!',
          participants: ['Scorer'],
        },
      ],
    },
  );
  const story = document.querySelector('.overview-story')?.textContent;
  expect(story).toBe(
    `${base.home.name} had the better chances (1.08 xG to 0.40) · ${base.home.name}: 2 goals from 1.08 xG`,
  );
  expect(container.querySelector('.ov-timeline-phase')).toBeNull();
  const goalMarker = container.querySelector<HTMLElement>('.pressure-goal');
  expect(goalMarker?.style.left).toBe(`${((5 + 0.5) / 12) * 100}%`);
});
