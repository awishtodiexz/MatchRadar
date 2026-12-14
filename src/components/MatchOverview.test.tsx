// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { goalScorers, MatchOverview } from './MatchOverview';
import { MatchOverviewTimeline } from './MatchOverviewTimeline';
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
  expect(within(container.querySelector<HTMLElement>('.overview-timeline')!).getByText("45+2'")).toBeTruthy();
  expect(screen.queryByText('Other Player')).toBeNull();
  expect(screen.queryByText('Keeper')).toBeNull();
});

it('shows the measured xG insight on live matches and suppresses the duplicated xG story', () => {
  show(
    { ...base, status: 'live', homeScore: 2, awayScore: 2 },
    {
      ...data,
      statistics: [
        { teamId: base.home.id, name: 'expectedGoals', label: 'Expected goals', value: '1.93' },
        { teamId: base.away.id, name: 'expectedGoals', label: 'Expected goals', value: '1.10' },
      ],
    },
  );
  expect(document.querySelector('.overview-story')).toBeNull();
  const insight = document.querySelector('.live-insight-text')?.textContent ?? '';
  expect(insight).toBe(`${base.home.name} has created the better chances so far (1.93 to 1.10 xG).`);
  expect(insight).not.toMatch(/goals than expected/);
  expect(document.querySelector('.live-insight-provenance')?.textContent).toBe('Match stats');
});

it('preserves the full-time xG story when both sides finish within half a goal of their xG', () => {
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
  expect(document.querySelector('.overview-story')?.textContent).toContain('1.20');
});

it('preserves the full-time xG story for the clear chance leader', () => {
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
  expect(document.querySelector('.overview-story')?.textContent).toContain('2.03');
});

it('preserves the full-time goalless xG domination story', () => {
  show(
    {
      ...base,
      home: { id: '3307', name: 'Paris FC', short: 'PAR' },
      away: { id: '3275', name: 'Le Mans', short: 'MNS' },
      status: 'fulltime',
      homeScore: 0,
      awayScore: 0,
    },
    {
      ...data,
      statistics: [
        { teamId: '3307', name: 'expectedGoals', label: 'Expected goals', value: '1.61' },
        { teamId: '3275', name: 'expectedGoals', label: 'Expected goals', value: '0.04' },
      ],
    },
  );
  expect(document.querySelector('.overview-story')?.textContent).toBe(
    'Paris FC dominated the chances but failed to convert 1.61 xG.',
  );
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
  const dtLabels = [...info.querySelectorAll('dt')].map((dt) => dt.textContent);
  expect(dtLabels.slice(0, 2)).toEqual(['Competition', 'Stadium']);
  expect(dtLabels[2]).toMatch(/^Broadcast \(US/);
  expect(dtLabels.slice(3)).toEqual(['Referee', 'Weather', 'Attendance']);
  expect(within(info).getByText('Premier League')).toBeTruthy();
  expect(within(info).getByText('Season 2026–27 · Matchweek 12')).toBeTruthy();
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
  const row = screen.getByText('Sky Sports · TNT Sports · Peacock').closest('dd');
  expect(row?.getAttribute('title')).toBe('Sky Sports · TNT Sports · Peacock · ESPN+');
  expect(row?.textContent).toContain('+1 more');
});

it('shows only competition and stadium when only the venue is supplied, with no placeholder text', () => {
  const { unmount } = show({ ...base, competition: 'Premier League' }, { ...data, venue: 'Test Stadium' });
  const info = screen.getByRole('region', { name: 'Match information' });
  expect([...info.querySelectorAll('dt')].map((dt) => dt.textContent)).toEqual(['Competition', 'Stadium']);
  expect(screen.queryByText('Broadcast (US)')).toBeNull();
  expect(screen.queryByText('Referee')).toBeNull();
  expect(screen.queryByText('Kick-off weather')).toBeNull();
  expect(info.textContent).not.toMatch(/undefined|NaN|null|°F/);
  unmount();
});

it('corrects known bad stadium city metadata for Stade de l’Aube and omits placeholder cities', () => {
  const { unmount } = show(
    { ...base, competition: 'Ligue 1' },
    { ...data, venue: "Stade de l'Aube", venueCity: 'Paris' },
  );
  const info = screen.getByRole('region', { name: 'Match information' });
  expect(within(info).getByText("Stade de l'Aube")).toBeTruthy();
  expect(within(info).getByText('Troyes')).toBeTruthy();
  expect(within(info).queryByText('Paris')).toBeNull();
  unmount();

  const { unmount: unmountPlaceholder } = show(
    { ...base, competition: 'Ligue 1' },
    { ...data, venue: 'Mystery Ground', venueCity: 'TBD' },
  );
  const placeholderInfo = screen.getByRole('region', { name: 'Match information' });
  expect(within(placeholderInfo).getByText('Mystery Ground')).toBeTruthy();
  expect(within(placeholderInfo).queryByText('TBD')).toBeNull();
  unmountPlaceholder();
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
  expect(screen.queryByText(/Starting XIs are confirmed/)).toBeNull();
  expect(screen.getByText('Partial lineups')).toBeTruthy();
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
  expect(screen.getByText('Season 2026–27')).toBeTruthy();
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
  const { container } = show(base, {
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
  expect(within(container.querySelector<HTMLElement>('.overview-timeline')!).getByText("90+7'")).toBeTruthy();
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

it.each(['fulltime', 'live'] as const)(
  'omits the redundant Goals section when a %s match has no goals or unknown score',
  (status) => {
    const { unmount } = show({ ...base, status, homeScore: null, awayScore: null }, data);
    expect(screen.queryByRole('region', { name: 'Goals' })).toBeNull();
    unmount();

    show({ ...base, status, homeScore: 0, awayScore: 0 }, data);
    expect(screen.queryByRole('region', { name: 'Goals' })).toBeNull();
    expect(screen.queryByText('No goals in this match.')).toBeNull();
    expect(screen.queryByText('No goals yet.')).toBeNull();
  },
);

it('leads with momentum while live and key moments after full-time without duplicating Stats', () => {
  const summaryWithStatsAndEvents = {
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
  };

  const { unmount } = show({ ...base, status: 'live' }, summaryWithStatsAndEvents);
  const liveMomentum = screen.getByRole('region', { name: 'Match momentum' });
  const liveMoments = screen.getByRole('region', { name: 'Key moments' });
  expect(liveMomentum.compareDocumentPosition(liveMoments) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(screen.queryByRole('heading', { name: 'Match stats' })).toBeNull();
  unmount();

  show({ ...base, status: 'fulltime' }, summaryWithStatsAndEvents);
  const ftMoments = screen.getByRole('region', { name: 'Key moments' });
  const ftMomentum = screen.getByRole('region', { name: 'Match momentum' });
  expect(ftMoments.compareDocumentPosition(ftMomentum) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(screen.queryByRole('heading', { name: 'Match stats' })).toBeNull();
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
  expect(document.querySelectorAll('.ov-substitution-row .ov-substitution-names svg')).toHaveLength(6);
  expect(document.querySelector('.ov-substitution-row strong svg')?.getAttribute('width')).toBe('12');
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

const momentumAt = (minute: number) => {
  const slider = screen.getByRole('slider', { name: /^Match momentum/ });
  fireEvent.keyDown(slider, { key: 'Home' });
  for (let step = 1; step < minute; step++) fireEvent.keyDown(slider, { key: 'ArrowRight' });
  return slider.getAttribute('aria-valuetext');
};
const momentumSlider = () => screen.getByRole('slider', { name: /^Match momentum/ });
const corner = (id: string, teamId: string, minute: string, period: number, seconds: number) => ({
  id,
  teamId,
  minute,
  period,
  seconds,
  kind: 'corner-awarded',
  text: 'Corner.',
});

it('explains momentum and reads out the actions behind a chosen minute', () => {
  show(base, { ...data, events: [corner('c1', base.home.id, "10'", 1, 590)] });
  expect(momentumAt(10)).toBe("8'–12'; ARS, 1 corner");
  expect(momentumAt(30)).toBe("28'–32'; no attacking actions");
  const info = screen.getByRole('button', { name: 'Explain Match momentum' });
  fireEvent.click(info);
  expect(info.getAttribute('aria-expanded')).toBe('true');
  expect(screen.getByRole('note').textContent).toContain('Pass positions are not available for this match');
});

it('fills a spell without shots from final-third touches and says what they were', () => {
  const events = [corner('c1', base.home.id, "10'", 1, 590)];
  const territory = { minutes: [{ teamId: base.away.id, period: 1, minute: 29, finalThird: 6, inBox: 2 }] };
  show(base, { ...data, events, territory });
  expect(momentumAt(30)).toBe("28'–32'; CHE, 6 final-third touches (2 in the box)");
  fireEvent.click(screen.getByRole('button', { name: 'Explain Match momentum' }));
  expect(screen.getByRole('note').textContent).toContain('plus passes and touches in the final third');
});

it('keeps first-half stoppage time in the first half', () => {
  show(base, {
    ...data,
    events: [corner('late', base.home.id, "45'+2'", 1, 2810), corner('early', base.away.id, "46'", 2, 2750)],
  });
  expect(momentumSlider().getAttribute('aria-valuemax')).toBe(String(47 + 22));
  expect(momentumAt(47)).toBe("45'–45+2'; ARS, 1 corner");
  expect(momentumAt(48)).toBe("46'–48'; CHE, 1 corner");
});

it('stops the momentum plot at the live clock instead of plotting unplayed time as zero', () => {
  const { container } = show(base, { ...data, events: [corner('c1', base.home.id, "10'", 1, 590)] });
  expect(momentumSlider().getAttribute('aria-label')).toContain("up to 67'");
  expect(momentumSlider().getAttribute('aria-valuemax')).toBe('67');
  expect(container.querySelector('.momentum-unplayed')).not.toBeNull();
  expect([...container.querySelectorAll('.momentum-ticks .is-unplayed')].map((tick) => tick.textContent)).toEqual([
    "75'",
    "90'",
  ]);
});

it('steps the momentum slider from the latest minute before a minute is chosen', () => {
  show(base, { ...data, events: [corner('c1', base.home.id, "10'", 1, 590)] });
  const slider = momentumSlider();
  expect(slider.getAttribute('aria-valuenow')).toBe('67');
  fireEvent.keyDown(slider, { key: 'ArrowLeft' });
  expect(slider.getAttribute('aria-valuenow')).toBe('66');
  fireEvent.keyDown(slider, { key: 'ArrowRight' });
  expect(slider.getAttribute('aria-valuenow')).toBe('67');
});

it('charts the whole match after full-time and only the first half at half-time', () => {
  const events = [corner('c1', base.home.id, "10'", 1, 590)];
  show({ ...base, status: 'halftime', detail: 'Half-time' }, { ...data, events });
  expect(momentumSlider().getAttribute('aria-valuemax')).toBe('45');
  expect(momentumSlider().getAttribute('aria-label')).toContain("up to 45'");
  cleanup();
  show({ ...base, status: 'fulltime', detail: 'Full-time' }, { ...data, events });
  expect(momentumSlider().getAttribute('aria-valuemax')).toBe('90');
  expect(document.querySelector('.momentum-unplayed')).toBeNull();
});

it('omits the momentum card for a thin summary instead of drawing a flat or empty match', () => {
  show({ ...base, status: 'suspended', detail: 'Suspended' }, { ...data, events: [] });
  expect(screen.queryByRole('region', { name: 'Match momentum' })).toBeNull();
  expect(document.querySelector('.momentum-chart')).toBeNull();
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

it('marks each goal on the momentum chart', () => {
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
  expect(container.querySelectorAll('.momentum-goal.is-home')).toHaveLength(1);
  expect(screen.getByText("90'")).toBeTruthy();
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
  // Live matches stay in the present tense: "dominated" was a final verdict on an unfinished game.
  expect(document.querySelector('.overview-story')).toBeNull();
  expect(document.querySelector('.live-insight-text')?.textContent).toBe(
    `${base.home.name} has created the better chances so far (1.85 to 0.40 xG).`,
  );
});

it('shows the measured xG insight and omits trailing HT dividers at full-time', () => {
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
  expect(document.querySelector('.overview-story')?.textContent).toContain('1.08');
  expect(container.querySelector('.ov-timeline-phase')).toBeNull();
  const goalMarker = container.querySelector<HTMLElement>('.momentum-goal');
  expect(parseFloat(goalMarker!.style.getPropertyValue('--at'))).toBeCloseTo((40 / 45) * 100, 2);
});

const xgStats = (home: string, away: string) => [
  { teamId: base.home.id, name: 'expectedGoals', label: 'Expected goals', value: home },
  { teamId: base.away.id, name: 'expectedGoals', label: 'Expected goals', value: away },
];
const xgStory = () => document.querySelector('.overview-story')?.textContent ?? null;
const liveInsightText = () =>
  [...document.querySelectorAll('.live-insight-text')].map((el) => el.textContent).join(' ') || null;

it('does not credit an own goal as a goal scored from xG', () => {
  show(
    { ...base, homeScore: 1, awayScore: 0 },
    {
      ...data,
      statistics: xgStats('0.47', '0.05'),
      scorers: [
        {
          teamId: base.home.id,
          teamName: base.home.name,
          name: 'Christian Kabasele',
          minute: "17'",
          penalty: false,
          ownGoal: true,
        },
      ],
    },
  );
  expect(xgStory()).toBeNull();
  expect(liveInsightText()).toContain('has created the better chances so far (0.47 to 0.05 xG)');
  expect(liveInsightText()).not.toMatch(/scored/);
});

it('waits for enough chances before judging a live match and keeps home xG first', () => {
  show({ ...base, homeScore: 0, awayScore: 0 }, { ...data, statistics: xgStats('0.15', '0.00') });
  expect(xgStory()).toBeNull();
  cleanup();
  show({ ...base, homeScore: 0, awayScore: 0 }, { ...data, statistics: xgStats('0.45', '0.30') });
  expect(xgStory()).toContain('(0.45 to 0.30 xG)');
  cleanup();
  show({ ...base, status: 'fulltime', homeScore: 1, awayScore: 1 }, { ...data, statistics: xgStats('0.00', '0.00') });
  expect(xgStory()).toBeNull();
});

it('deduplicates scorers across scorers and events when diacritics or eszett differ', async () => {
  const { goalScorers } = await import('./MatchOverview');
  const scorers = goalScorers({
    ...data,
    scorers: [
      {
        teamId: base.home.id,
        teamName: base.home.name,
        name: 'Pascal Groß',
        minute: "42'",
        ownGoal: false,
        penalty: true,
      },
    ],
    events: [
      {
        id: 'g1',
        minute: "42'",
        period: 1,
        seconds: 2520,
        kind: 'penalty---scored',
        text: 'Goal! Pascal Gross converts the penalty.',
        teamId: base.home.id,
        participants: ['Pascal Gross'],
      },
      {
        id: 'g2',
        minute: "65'",
        period: 2,
        seconds: 3900,
        kind: 'goal',
        text: 'Goal! Pascal Gross scores.',
        teamId: base.home.id,
        participants: ['Pascal Gross'],
      },
    ],
  });
  expect(scorers).toHaveLength(2);
  expect(scorers.map((s) => `${s.name}:${s.minute}`)).toEqual(["Pascal Groß:42'", "Pascal Groß:65'"]);
});

it('attributes an own goal team tag to the player club while naming the benefiting side in detail', () => {
  show(
    { ...base, status: 'fulltime', homeScore: 1, awayScore: 1 },
    {
      ...data,
      events: [
        {
          id: 'og-1',
          minute: "13'",
          period: 1,
          seconds: 780,
          kind: 'own-goal',
          text: 'Own Goal by Enrique Salas, Sevilla.',
          teamId: base.away.id,
          participants: ['Enrique Salas'],
        },
      ],
    },
  );
  const row = document.querySelector('.ov-timeline-event.own-goal');
  expect(row?.querySelector('.ov-event-detail')?.textContent).toContain(`Own goal for ${base.away.name}`);
  expect(row?.querySelector('.ov-event-team')?.textContent).toContain(base.home.short);
});

const withLocale = <T,>(locale: string, run: () => T): T => {
  const original = Intl.DateTimeFormat.prototype.resolvedOptions;
  Object.defineProperty(Intl.DateTimeFormat.prototype, 'resolvedOptions', {
    configurable: true,
    writable: true,
    value: () => ({ locale }),
  });
  try {
    return run();
  } finally {
    Object.defineProperty(Intl.DateTimeFormat.prototype, 'resolvedOptions', {
      configurable: true,
      writable: true,
      value: original,
    });
  }
};

it('labels US broadcast listings honestly for non-US locales and merges the extra-count note', () => {
  const { unmount } = withLocale('en-GB', () =>
    show(
      { ...base, competition: 'Premier League' },
      { ...data, broadcasts: ['Sky Sports', 'TNT Sports', 'Peacock', 'ESPN+'] },
    ),
  );
  const info = screen.getByRole('region', { name: 'Match information' });
  expect([...info.querySelectorAll('dt')].map((dt) => dt.textContent)).toContain('Broadcast (US feed)');
  const row = within(info).getByText('Sky Sports · TNT Sports · Peacock').closest('dd');
  expect(row?.textContent).toContain('US listings · may differ locally');
  expect(row?.textContent).toContain('+1 more');
  unmount();
});

it('keeps the plain US broadcast label for US locales', () => {
  withLocale('en-US', () => show({ ...base, competition: 'Premier League' }, { ...data, broadcasts: ['Sky Sports'] }));
  const info = screen.getByRole('region', { name: 'Match information' });
  expect([...info.querySelectorAll('dt')].map((dt) => dt.textContent)).toContain('Broadcast (US)');
  expect(info.textContent).not.toContain('may differ locally');
});

it('never renders placeholder venue, referee or weather facts and does not repeat the stadium as its city', () => {
  const { unmount } = show(
    { ...base, competition: 'Premier League' },
    { ...data, venue: 'TBD', venueCity: 'TBD', referee: 'Unknown', weather: { condition: 'N/A' } },
  );
  const info = screen.getByRole('region', { name: 'Match information' });
  expect([...info.querySelectorAll('dt')].map((dt) => dt.textContent)).toEqual(['Competition']);
  expect(info.textContent).not.toMatch(/TBD|Unknown|N\/A/);
  unmount();

  show({ ...base, competition: 'Premier League' }, { ...data, venue: 'Test Stadium', venueCity: 'test stadium' });
  const cityInfo = screen.getByRole('region', { name: 'Match information' });
  const stadium = within(cityInfo).getByText('Test Stadium').closest('dd');
  expect(stadium?.textContent).toBe('Test Stadium');
});

it('suppresses zero attendance instead of presenting it as a fact', () => {
  show({ ...base, competition: 'Premier League' }, { ...data, venue: 'Test Stadium', attendance: 0 });
  const info = screen.getByRole('region', { name: 'Match information' });
  expect([...info.querySelectorAll('dt')].map((dt) => dt.textContent)).not.toContain('Attendance');
});

it('falls back to matchweek alone and then to the leg when no season is supplied', () => {
  const { unmount } = show(
    { ...base, competition: 'Premier League' },
    { ...data, seasonName: undefined, matchweek: 9 },
  );
  expect(screen.getByText('Matchweek 9')).toBeTruthy();
  unmount();
  show({ ...base, competition: 'Cup', leg: 'Second leg' }, { ...data, matchweek: null });
  expect(screen.getByText('Second leg')).toBeTruthy();
});

it('keeps measured xG phrasing for a narrow full-time edge and the AEK scenario without claiming dominance', () => {
  const { unmount } = show(
    { ...base, status: 'fulltime', homeScore: 1, awayScore: 0 },
    { ...data, statistics: xgStats('1.20', '0.70') },
  );
  expect(xgStory()).toContain('edged the chances (1.20 xG)');
  expect(xgStory()).not.toContain('dominated');
  unmount();

  show(
    {
      ...base,
      home: { id: 'aek', name: 'AEK Athens', short: 'AEK' },
      away: { id: 'gal', name: 'Galatasaray', short: 'GAL' },
      status: 'fulltime',
      homeScore: 2,
      awayScore: 3,
    },
    {
      ...data,
      statistics: [
        { teamId: 'aek', name: 'expectedGoals', label: 'Expected goals', value: '2.52' },
        { teamId: 'gal', name: 'expectedGoals', label: 'Expected goals', value: '1.44' },
      ],
    },
  );
  expect(xgStory()).not.toContain('dominated');
  expect(xgStory()).toContain('2.52');
});

it('uses dominated at full-time when a clear xG gap is supported by shot volume', () => {
  show(
    { ...base, status: 'fulltime', homeScore: 2, awayScore: 0 },
    {
      ...data,
      statistics: [
        ...xgStats('2.00', '1.10'),
        { teamId: base.home.id, name: 'totalShots', label: 'Shots', value: '18' },
        { teamId: base.away.id, name: 'totalShots', label: 'Shots', value: '9' },
      ],
    },
  );
  expect(xgStory()).toContain('dominated the chances (2.00 xG)');
});

it('does not turn one goal from a small xG sample into a finishing verdict', () => {
  show({ ...base, status: 'fulltime', homeScore: 1, awayScore: 0 }, { ...data, statistics: xgStats('0.50', '0.40') });
  expect(xgStory()).toBe('Both teams had similar chances (0.50 to 0.40 xG).');
});

it('renders the second-yellow double card and the bench dismissal tag in Overview', () => {
  const { container } = show(base, {
    ...data,
    events: [
      {
        id: 'second-yellow',
        teamId: base.away.id,
        minute: "50'",
        period: 2,
        seconds: 3000,
        kind: 'second-yellow-card',
        text: 'Second yellow card.',
        participants: ['Defender'],
      },
      {
        id: 'bench-red',
        teamId: base.home.id,
        minute: "88'",
        period: 2,
        seconds: 5280,
        kind: 'red-card',
        text: 'Red card.',
        participants: ['Coach Name'],
        benchDismissal: true,
      },
    ],
  });
  const doubleCard = container.querySelector('.card-second-yellow');
  expect(doubleCard).toBeTruthy();
  expect(doubleCard?.querySelectorAll('.match-card-icon.card-yellow.is-pair')).toHaveLength(1);
  expect(doubleCard?.querySelectorAll('.match-card-icon.card-red.is-pair')).toHaveLength(1);
  expect(container.querySelector('.ov-bench-tag')?.textContent).toBe('After substitution');
});

it('renders no insights placeholder when no live insight qualifies', () => {
  const { container } = show({ ...base, homeScore: 0, awayScore: 0 }, data);
  expect(container.querySelector('.live-insights')).toBeNull();
  expect(container.querySelector('.live-insight')).toBeNull();
});

it('keeps the xG story as fallback when no xG insight qualifies', () => {
  show({ ...base, homeScore: 0, awayScore: 0 }, { ...data, statistics: xgStats('0.45', '0.30') });
  expect(document.querySelector('.live-insights')).toBeNull();
  expect(xgStory()).toContain('(0.45 to 0.30 xG)');
});

it('labels a derived recent-pressure insight with its timed-events provenance', () => {
  const shot = (id: string, minute: string, seconds: number) => ({
    id,
    teamId: base.home.id,
    minute,
    period: 2,
    seconds,
    kind: 'shot-on-target',
    text: 'Shot.',
  });
  show(base, {
    ...data,
    events: [shot('s1', "60'", 3600), shot('s2', "62'", 3720), shot('s3', "64'", 3840)],
  });
  const insight = document.querySelector('.live-insight');
  expect(insight?.querySelector('.live-insight-text')?.textContent).toContain('on top over the last 10');
  expect(insight?.querySelector('.live-insight-provenance')?.textContent).toBe('From timed events');
});

it('orders timeline events with a non-finite numeric clock at the start of their period', () => {
  const goal = (id: string, minute: string, seconds: number, name: string) => ({
    id,
    minute,
    period: 2,
    seconds,
    kind: 'goal',
    text: 'Goal',
    teamId: base.home.id,
    participants: [name],
  });
  const { container } = render(
    <MatchOverviewTimeline
      match={{ ...base, homeScore: null, awayScore: null }}
      events={[goal('goal', "46'", 2760, 'Second Half Scorer'), goal('garbled', '—', Number.NaN, 'Garbled Scorer')]}
      includeSubstitutions={false}
    />,
  );
  const text = container.textContent ?? '';
  expect(text.indexOf('Garbled Scorer')).toBeGreaterThanOrEqual(0);
  expect(text.indexOf('Garbled Scorer')).toBeLessThan(text.indexOf('Second Half Scorer'));
});
