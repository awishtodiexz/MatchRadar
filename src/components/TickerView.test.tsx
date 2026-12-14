// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { TickerView } from './TickerView';
import { mockSnapshot } from '../test-fixtures/fixtures';
import { relativeDay, timeLabel } from '../presentation';
import type { Match } from '../types';
import type { LiveTransition, RecentActivity } from '../liveEvents';

afterEach(cleanup);

const scheduled: Match = { ...mockSnapshot.matches[2], kickoff: new Date(Date.now() + 5 * 3600000).toISOString() };
const live = mockSnapshot.matches[0]; // demo-1: live 2–1 at 67′

it('shows a scheduled kick-off with its time and day', () => {
  const { container } = render(<TickerView match={scheduled} onExpand={vi.fn()} />);
  expect(screen.getByText(timeLabel(scheduled.kickoff))).toBeTruthy();
  expect(screen.getByText(relativeDay(scheduled.kickoff))).toBeTruthy();
  expect(container.textContent).not.toMatch(/undefined|NaN/);
});

it('shows a live score with the match clock', () => {
  const { container } = render(<TickerView match={live} onExpand={vi.fn()} />);
  expect(container.querySelector('.ticker-score')?.textContent).toBe('2 – 1');
  expect(screen.getByText("67'")).toBeTruthy();
  expect(container.querySelector('.ticker-centre')?.classList.contains('is-live')).toBe(true);
  expect(container.textContent).not.toMatch(/undefined|NaN/);
});

it('renders a dash for a missing score instead of undefined', () => {
  const { container } = render(
    <TickerView match={{ ...live, homeScore: null, awayScore: undefined }} onExpand={vi.fn()} />,
  );
  expect(container.querySelector('.ticker-score')?.textContent).toBe('– – –');
  expect(container.textContent).not.toMatch(/undefined|NaN/);
});

it('labels saved scores and removes the live treatment', () => {
  const { container } = render(<TickerView match={{ ...live, scoreStale: true }} onExpand={vi.fn()} />);
  expect(screen.getByText(/Saved/)).toBeTruthy();
  expect(container.querySelector('.is-live')).toBeNull();
  expect(container.querySelector('.dot')).toBeNull();
});

it('keeps the score visible while a match is suspended', () => {
  const { container } = render(
    <TickerView match={{ ...live, status: 'suspended', detail: 'Suspended' }} onExpand={vi.fn()} />,
  );
  expect(container.querySelector('.ticker-score')?.textContent).toBe('2 – 1');
  expect(screen.getByText('SUSP')).toBeTruthy();
  expect(container.querySelector('.dot')).toBeNull();
});

it('shows the final score rather than the original kick-off time for a finished match', () => {
  const ended = { ...live, status: 'fulltime' as const, detail: 'Full-time', homeScore: 3, awayScore: 1 };
  render(<TickerView match={ended} onExpand={vi.fn()} />);
  expect(document.querySelector('.ticker-score')?.textContent).toBe('3 – 1');
  expect(screen.queryByText(timeLabel(ended.kickoff))).toBeNull();
});

it('does not present the original kick-off time as current for postponed or cancelled matches', () => {
  for (const status of ['postponed', 'cancelled'] as const) {
    const detail = status === 'postponed' ? 'Postponed' : 'Cancelled';
    const match = { ...scheduled, status, detail };
    const { unmount } = render(<TickerView match={match} onExpand={vi.fn()} />);
    expect(screen.queryByText(timeLabel(match.kickoff))).toBeNull();
    expect(screen.getByText(detail.toUpperCase())).toBeTruthy();
    expect(screen.getByText('–')).toBeTruthy();
    unmount();
  }
});

it('shows the empty message when there is no match', () => {
  render(<TickerView match={null} onExpand={vi.fn()} />);
  expect(screen.getByText('No recent, live or upcoming matches')).toBeTruthy();
});

it('announces a calm empty strip politely and offers the one action the strip can take', () => {
  render(<TickerView match={null} onExpand={vi.fn()} />);
  expect(screen.getByRole('status').textContent).toContain('No recent, live or upcoming matches');
  expect(screen.queryByRole('alert')).toBeNull();
  const action = screen.getByRole('button', { name: 'Expand MatchRadar' });
  expect(action.getAttribute('title')).toBe('Expand MatchRadar');
  expect(screen.queryByText('Open MatchRadar')).toBeNull();
});

it('reports a dead feed as an alert instead of a calm empty strip', () => {
  render(<TickerView match={null} feedError="Could not load matches." onExpand={vi.fn()} />);
  expect(screen.getByRole('alert').textContent).toBe('Could not load matches.');
  expect(screen.getByRole('button', { name: 'Expand MatchRadar' })).toBeTruthy();
});

it('expands the full widget when the card is clicked', () => {
  const onExpand = vi.fn();
  render(<TickerView match={live} onExpand={onExpand} />);
  fireEvent.click(screen.getByTitle('Expand MatchRadar'));
  expect(onExpand).toHaveBeenCalledTimes(1);
});

it('keeps the expand affordance available without a match', () => {
  const onExpand = vi.fn();
  render(<TickerView match={null} onExpand={onExpand} />);
  fireEvent.click(screen.getByTitle('Expand MatchRadar'));
  expect(onExpand).toHaveBeenCalledTimes(1);
});

it('names the card with the visible codes and the shootout outcome', () => {
  const pens: Match = {
    ...live,
    status: 'fulltime',
    detail: 'Full time',
    shootout: { home: 4, away: 3 },
  };
  render(<TickerView match={pens} onExpand={vi.fn()} />);
  // Content-derived name: visible text + the descriptive sr-only sentence, so
  // label-content-name-mismatch cannot fire on an author-provided label.
  const card = screen.getByRole('button', {
    name: /^ARS\b.*Arsenal \(ARS\) versus Chelsea \(CHE\), score 2 – 1, Full time, Arsenal won 4–3 on penalties\. Expand MatchRadar$/,
  });
  // The leading sentence boundary is pinned separately: it is what keeps the
  // sr-only sentence a word boundary away from the visible text for axe 2.5.3.
  expect(card.textContent).toContain('. Arsenal (ARS) versus');
  expect(card.textContent).toContain('ARS');
  expect(card.textContent).toContain('CHE');
});

it('shows that a pinned scheduled game is awaiting a provider update after kickoff', () => {
  render(
    <TickerView
      match={{ ...scheduled, kickoff: new Date(Date.now() - 10 * 60_000).toISOString() }}
      onExpand={vi.fn()}
    />,
  );
  expect(screen.getByText('Awaiting update')).toBeTruthy();
});

it('pins the visible match with a label that states the state, beside the step controls', () => {
  const onTogglePin = vi.fn();
  const navigation = (pinned: boolean) => ({
    canCycle: true,
    index: 1,
    total: 4,
    pinned,
    onTogglePin,
    onPrevious: vi.fn(),
    onNext: vi.fn(),
  });
  const { rerender } = render(<TickerView match={live} onExpand={vi.fn()} navigation={navigation(false)} />);
  const pin = screen.getByRole('button', { name: 'Pin this match on screen' });
  expect(pin.getAttribute('aria-pressed')).toBe('false');
  expect(pin.querySelector('span[aria-hidden="true"]')?.textContent).toBe('Pin');
  expect(pin.getAttribute('title')).toMatch(/updates stop replacing it/);
  expect(screen.getByText('Match 2 of 4')).toBeTruthy();
  expect(screen.getByText('2/4').getAttribute('aria-hidden')).toBe('true');
  expect(pin.closest('.ticker-nav-end')).toBeTruthy();
  fireEvent.click(pin);
  expect(onTogglePin).toHaveBeenCalledTimes(1);

  rerender(<TickerView match={live} onExpand={vi.fn()} navigation={navigation(true)} />);
  const pinned = screen.getByRole('button', { name: 'Pinned: updates keep this match on screen' });
  expect(pinned.getAttribute('aria-pressed')).toBe('true');
  expect(pinned.querySelector('span[aria-hidden="true"]')?.textContent).toBe('Pinned');
  expect(pinned.classList.contains('is-pinned')).toBe(true);
  expect(pinned.getAttribute('title')).toMatch(/^Pinned\./);
});

const nav = { canCycle: true, index: 1, total: 3, onPrevious: vi.fn(), onNext: vi.fn() };

it('shows the freshness state it is told and never invents a different one', () => {
  // A saved feed that is retrying must still say "Saved": the strip may not
  // trade an honest warning for a reassuring "Checking…".
  render(
    <TickerView
      match={live}
      checking
      onExpand={vi.fn()}
      navigation={nav}
      freshness={{ label: 'Saved', time: '12m ago', state: 'saved', title: 'Scores unavailable · saved' }}
    />,
  );
  const readout = document.querySelector('.ticker-freshness')!;
  expect(readout.querySelector('.ticker-freshness-label')?.textContent).toBe('Saved');
  expect(readout.textContent).not.toContain('Checking');
});

it('gives each freshness state its own hook, so the four states cannot look alike', () => {
  const nav = { canCycle: true, index: 1, total: 3, onPrevious: vi.fn(), onNext: vi.fn() };
  const phases = ['fresh', 'saved', 'checking', 'unavailable'] as const;
  const hooks = new Set<string>();
  for (const phase of phases) {
    const { container, unmount } = render(
      <TickerView match={live} onExpand={vi.fn()} navigation={nav} freshness={{ label: phase, state: phase }} />,
    );
    const readout = container.querySelector('.ticker-freshness')!;
    expect(readout.classList.contains(`is-${phase}`), `missing is-${phase}`).toBe(true);
    hooks.add([...readout.classList].filter((name) => name.startsWith('is-')).join(' '));
    unmount();
  }
  expect(hooks.size).toBe(phases.length);
});

it('renders the data age as a machine-readable time, not just a relative phrase', () => {
  const at = new Date(Date.now() - 12 * 60_000).toISOString();
  render(
    <TickerView
      match={live}
      onExpand={vi.fn()}
      navigation={nav}
      freshness={{ label: 'Updated', time: '12m ago', state: 'fresh', at, title: 'Updated' }}
    />,
  );
  const time = document.querySelector('.ticker-freshness time');
  expect(time?.textContent).toBe('12m ago');
  expect(time?.getAttribute('datetime')).toBe(at);
});

it('keeps the freshness readout to one line: a word, an age and the competition code', () => {
  const { container } = render(
    <TickerView
      match={live}
      onExpand={vi.fn()}
      navigation={nav}
      freshness={{ label: 'Saved', time: '12m ago', state: 'saved', at: new Date().toISOString() }}
    />,
  );
  const readout = container.querySelector('.ticker-freshness')!;
  // Nothing may be added to the readout: the nav row has one 27px line to give.
  expect(readout.childElementCount).toBe(3);
  expect([...readout.children].map((child) => child.className)).toEqual([
    'ticker-freshness-label',
    '',
    'ticker-competition',
  ]);
});

it('omits the readout when the ticker has no freshness to report', () => {
  const { container } = render(<TickerView match={live} onExpand={vi.fn()} navigation={nav} />);
  expect(container.querySelector('.ticker-freshness')).toBeNull();
});

it('hides the pin and counter when there is nowhere to navigate', () => {
  render(
    <TickerView
      match={live}
      onExpand={vi.fn()}
      navigation={{ canCycle: false, index: 0, total: 1, pinned: false, onPrevious: vi.fn(), onNext: vi.fn() }}
    />,
  );
  expect(screen.queryByRole('button', { name: /^Pin/ })).toBeNull();
  expect(screen.queryByText(/^Match \d+ of/)).toBeNull();
  expect(screen.getByRole('button', { name: 'Next ticker match' }).hasAttribute('disabled')).toBe(true);
});

// The badge must read the match's own competition from the league catalog. The
// old "anything that is not the Champions League is the Premier League" test put
// a PL badge on every added domestic league, La Liga included.
it.each([
  ['premierLeague', 'Premier League', 'PL'],
  ['championsLeague', 'Champions League', 'UCL'],
  ['laLiga', 'La Liga', 'ESP'],
  ['bundesliga', 'Bundesliga', 'GER'],
  ['serieA', 'Serie A', 'ITA'],
  ['ligue1', 'Ligue 1', 'FRA'],
] as const)('badges a %s fixture as %s beside the freshness readout', (league, competition, code) => {
  const { container } = render(
    <TickerView
      match={{ ...live, league, competition }}
      onExpand={vi.fn()}
      navigation={{ canCycle: true, index: 0, total: 2, onPrevious: vi.fn(), onNext: vi.fn() }}
      freshness={{ label: 'Updated', time: 'just now', state: 'fresh', at: new Date().toISOString() }}
    />,
  );
  const badge = container.querySelector('.ticker-competition');
  expect(badge?.textContent).toBe(code);
  // Only the Premier League may wear PL; a known league is never folded into it.
  if (league !== 'premierLeague') expect(badge?.textContent).not.toBe('PL');
});

it('shows the freshness readout even without navigation controls', () => {
  const { container } = render(
    <TickerView
      match={live}
      onExpand={vi.fn()}
      freshness={{ label: 'Saved', time: '12m ago', state: 'saved', at: new Date().toISOString() }}
    />,
  );
  expect(container.querySelector('.ticker-freshness')?.textContent).toContain('Saved');
  expect(screen.queryByRole('button', { name: 'Next ticker match' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Refresh scores' })).toBeNull();
});

it('gives every freshness state its own hook, including helper tones', () => {
  const states = [
    'fresh',
    'live',
    'checking',
    'loading',
    'refreshing',
    'saved',
    'stale',
    'offline',
    'paused',
    'unavailable',
    'error',
  ] as const;
  const hooks = new Set<string>();
  for (const state of states) {
    const { container, unmount } = render(
      <TickerView match={live} onExpand={vi.fn()} navigation={nav} freshness={{ label: state, state }} />,
    );
    const readout = container.querySelector('.ticker-freshness')!;
    expect(readout.classList.contains(`is-${state}`), `missing is-${state}`).toBe(true);
    hooks.add([...readout.classList].filter((name) => name.startsWith('is-')).join(' '));
    unmount();
  }
  expect(hooks.size).toBe(states.length);
});

it('transitions freshness in place when connectivity is lost and regained', () => {
  const at = new Date(Date.now() - 4 * 60_000).toISOString();
  const { container, rerender } = render(
    <TickerView
      match={live}
      onExpand={vi.fn()}
      navigation={nav}
      freshness={{ label: 'Updated', time: 'just now', state: 'fresh', at, title: 'Live scores updated' }}
    />,
  );
  const readout = () => container.querySelector('.ticker-freshness')!;
  expect(readout().classList.contains('is-fresh')).toBe(true);

  rerender(
    <TickerView
      match={{ ...live, scoreStale: true }}
      onExpand={vi.fn()}
      navigation={nav}
      freshness={{ label: 'Saved', time: '4m ago', state: 'offline', at, title: 'Live scores saved · Saved data' }}
    />,
  );
  expect(readout().classList.contains('is-offline')).toBe(true);
  expect(readout().querySelector('.ticker-freshness-label')?.textContent).toBe('Saved');
  expect(container.querySelector('.dot')).toBeNull();

  rerender(
    <TickerView
      match={live}
      onExpand={vi.fn()}
      navigation={nav}
      freshness={{ label: 'Updated', time: 'just now', state: 'live', at, title: 'Live scores updated' }}
    />,
  );
  expect(readout().classList.contains('is-live')).toBe(true);
  expect(container.querySelector('.ticker-freshness time')?.getAttribute('datetime')).toBe(at);
});

it('names the refresh button for refreshing and cooling-down states without renaming it', () => {
  const onRefresh = vi.fn();
  const { rerender } = render(
    <TickerView
      match={live}
      onExpand={vi.fn()}
      navigation={nav}
      freshness={{ label: 'Paused', state: 'paused', refreshing: false, refreshDisabled: true, onRefresh }}
    />,
  );
  const refresh = screen.getByRole('button', { name: 'Refresh scores' });
  expect(refresh.hasAttribute('disabled')).toBe(true);
  expect(refresh.getAttribute('title')).toBe('Refresh unavailable right now');

  rerender(
    <TickerView
      match={live}
      onExpand={vi.fn()}
      navigation={nav}
      freshness={{ label: 'Checking…', state: 'refreshing', refreshing: true, refreshDisabled: true, onRefresh }}
    />,
  );
  const busy = screen.getByRole('button', { name: 'Refresh scores' });
  expect(busy.getAttribute('aria-busy')).toBe('true');
  expect(busy.getAttribute('title')).toBe('Updating scores…');
  expect(busy.querySelector('.spin')).toBeTruthy();
});

it('marks the empty strip busy while checking, without turning it into an alert', () => {
  const { container } = render(<TickerView match={null} checking onExpand={vi.fn()} />);
  expect(container.querySelector('section')?.getAttribute('aria-busy')).toBe('true');
  expect(screen.getByRole('status').textContent).toContain('Checking matches…');
  expect(screen.queryByRole('alert')).toBeNull();
});

it('never labels a La Liga fixture with the Premier League badge', () => {
  const { container } = render(
    <TickerView
      match={{ ...live, league: 'laLiga', competition: 'La Liga' }}
      onExpand={vi.fn()}
      navigation={{ canCycle: true, index: 0, total: 2, onPrevious: vi.fn(), onNext: vi.fn() }}
      freshness={{ label: 'Saved', time: '26m ago', state: 'saved', at: new Date().toISOString() }}
    />,
  );
  expect(container.querySelector('.ticker-competition')?.textContent).toBe('ESP');
});

const goalTransition = (overrides: Partial<LiveTransition> = {}): LiveTransition => ({
  id: 'goal-1',
  seq: 1,
  matchId: live.id,
  kind: 'goal',
  side: 'home',
  player: 'Saka',
  minute: "67'",
  label: 'Goal — Saka',
  at: Date.now(),
  source: 'scoreboard',
  ...overrides,
});

it('normalizes stoppage time and gates the live dot on a playing clock', () => {
  const { container } = render(<TickerView match={{ ...live, detail: "45'+2'" }} onExpand={vi.fn()} />);
  expect(screen.getByText("45+2'")).toBeTruthy();
  expect(container.querySelector('.ticker-meta .dot')).toBeTruthy();
});

it('shows ET HT without a playing dot', () => {
  const { container } = render(
    <TickerView match={{ ...live, status: 'halftime', detail: 'ET HT' }} onExpand={vi.fn()} />,
  );
  expect(screen.getByText('ET HT')).toBeTruthy();
  expect(container.querySelector('.dot')).toBeNull();
});

it('shows HT without a playing dot', () => {
  const { container } = render(
    <TickerView match={{ ...live, status: 'halftime', detail: 'Half-time' }} onExpand={vi.fn()} />,
  );
  expect(screen.getByText('HT')).toBeTruthy();
  expect(container.querySelector('.dot')).toBeNull();
});

it('shows ABD for an abandoned match', () => {
  render(<TickerView match={{ ...live, status: 'cancelled', detail: 'Abandoned' }} onExpand={vi.fn()} />);
  expect(screen.getByText('ABD')).toBeTruthy();
});

it('shows Delayed for an explicitly delayed scheduled match', () => {
  render(<TickerView match={{ ...scheduled, detail: 'Delayed' }} onExpand={vi.fn()} />);
  expect(screen.getByText('Delayed')).toBeTruthy();
});

it('puts the saved-clock tooltip on the meta line', () => {
  const { container } = render(<TickerView match={{ ...live, scoreStale: true }} onExpand={vi.fn()} />);
  expect(container.querySelector('.ticker-meta')?.getAttribute('title')).toMatch(/Saved score/);
});

it('puts the estimated-clock tooltip on the meta line', () => {
  const updatedAgo = new Date(Date.now() - 90_000).toISOString();
  const { container } = render(<TickerView match={{ ...live, scoreUpdatedAt: updatedAgo }} onExpand={vi.fn()} />);
  expect(screen.getByText("68'")).toBeTruthy();
  expect(container.querySelector('.ticker-meta')?.getAttribute('title')).toMatch(/Estimated clock/);
});

it('uses the clock aria label in the screen-reader summary', () => {
  const { container } = render(<TickerView match={live} onExpand={vi.fn()} />);
  expect([...container.querySelectorAll('.sr-only')].at(-1)?.textContent).toContain('67 minutes');
  expect(container.textContent).not.toMatch(/undefined|NaN/);
});

it('does not pulse on initial mount for a historical goal transition', () => {
  const { container } = render(<TickerView match={live} onExpand={vi.fn()} goalTransition={goalTransition()} />);
  expect(container.querySelector('.is-score-pulse')).toBeNull();
  expect(container.querySelector('.ticker-live-cue')?.textContent).toContain('GOAL');
});

it('pulses and highlights the scoring team when a new goal arrives', () => {
  const { container, rerender } = render(<TickerView match={live} onExpand={vi.fn()} />);
  rerender(<TickerView match={live} onExpand={vi.fn()} goalTransition={goalTransition()} />);
  expect(container.querySelector('.ticker-cue-text')?.textContent).toBe("GOAL · Saka 67'");
  expect(container.querySelector('.ticker-score')?.classList.contains('is-score-pulse')).toBe(true);
  expect(container.querySelector('.ticker-team.home')?.classList.contains('is-scoring-team')).toBe(true);
  expect(container.querySelector('.ticker-team.away')?.classList.contains('is-scoring-team')).toBe(false);
});

it('shows a recent-activity goal cue without a mount pulse', () => {
  const recent: RecentActivity = {
    id: 'recent-1',
    kind: 'goal',
    side: 'away',
    player: 'Palmer',
    minute: '67',
    label: 'Goal — Palmer',
    at: Date.now(),
    isRecentTransition: true,
    tone: 'goal',
  };
  const { container } = render(<TickerView match={live} onExpand={vi.fn()} recentActivity={recent} />);
  expect(container.querySelector('.ticker-cue-text')?.textContent).toBe("GOAL · Palmer 67'");
  expect(container.querySelector('.ticker-team.away')?.classList.contains('is-scoring-team')).toBe(true);
  expect(container.querySelector('.is-score-pulse')).toBeNull();
});

it('shows NO GOAL and the corrected team for a disallowed goal', () => {
  const { container, rerender } = render(<TickerView match={live} onExpand={vi.fn()} />);
  rerender(
    <TickerView
      match={live}
      onExpand={vi.fn()}
      goalTransition={goalTransition({ kind: 'goal-disallowed', player: 'Saka', id: 'no-goal' })}
    />,
  );
  expect(container.querySelector('.ticker-cue-text')?.textContent).toBe("NO GOAL · Saka 67'");
  expect(container.querySelector('.ticker-team.home')?.classList.contains('is-score-corrected')).toBe(true);
  expect(container.querySelector('.ticker-score')?.classList.contains('is-score-pulse')).toBe(true);
});

it('shows a compact red-card cue with a pip for a dismissal', () => {
  const { container, rerender } = render(<TickerView match={live} onExpand={vi.fn()} />);
  rerender(
    <TickerView
      match={live}
      onExpand={vi.fn()}
      goalTransition={goalTransition({
        kind: 'red-card',
        player: 'Saliba',
        minute: "52'",
        side: 'home',
        id: 'red-1',
        seq: 2,
      })}
    />,
  );
  expect(container.querySelector('.ticker-cue-text')?.textContent).toBe("RED · Saliba 52'");
  expect(container.querySelector('.ticker-red-pip')).toBeTruthy();
  expect(container.querySelector('.ticker-live-cue')?.classList.contains('is-red-card')).toBe(true);
});

it('shows no live cue or pulse when live highlights are disabled', () => {
  const { container, rerender } = render(<TickerView match={live} onExpand={vi.fn()} liveHighlightEnabled={false} />);
  rerender(
    <TickerView match={live} onExpand={vi.fn()} liveHighlightEnabled={false} goalTransition={goalTransition()} />,
  );
  expect(screen.queryByText(/GOAL/)).toBeNull();
  expect(container.querySelector('.is-score-pulse')).toBeNull();
  expect(container.querySelector('.is-scoring-team')).toBeNull();
  expect(screen.getByText("67'")).toBeTruthy();
});

it('does not pulse or enter-animate under reduced motion', () => {
  const other = { ...live, id: 'other-match' };
  const { container, rerender } = render(<TickerView match={live} onExpand={vi.fn()} reducedMotion />);
  rerender(<TickerView match={live} onExpand={vi.fn()} reducedMotion goalTransition={goalTransition()} />);
  expect(container.querySelector('.is-score-pulse')).toBeNull();
  expect(container.querySelector('section')?.classList.contains('is-reduced-motion')).toBe(true);
  rerender(<TickerView match={other} onExpand={vi.fn()} reducedMotion />);
  expect(container.querySelector('.ticker-card')?.classList.contains('is-entering')).toBe(false);
});

it('marks a genuine match switch as entering', () => {
  const { container, rerender } = render(<TickerView match={live} onExpand={vi.fn()} />);
  rerender(<TickerView match={{ ...live, id: 'switched' }} onExpand={vi.fn()} />);
  expect(container.querySelector('.ticker-card')?.classList.contains('is-entering')).toBe(true);
});

it('preserves drag, navigation, pin and refresh controls beside a live cue', () => {
  const onPrevious = vi.fn();
  const onNext = vi.fn();
  const onTogglePin = vi.fn();
  const onRefresh = vi.fn();
  const { container, rerender } = render(
    <TickerView
      match={live}
      onExpand={vi.fn()}
      navigation={{ canCycle: true, index: 0, total: 2, pinned: false, onTogglePin, onPrevious, onNext }}
      freshness={{ label: 'Updated', state: 'live', onRefresh }}
    />,
  );
  rerender(
    <TickerView
      match={live}
      onExpand={vi.fn()}
      goalTransition={goalTransition()}
      navigation={{ canCycle: true, index: 0, total: 2, pinned: false, onTogglePin, onPrevious, onNext }}
      freshness={{ label: 'Updated', state: 'live', onRefresh }}
    />,
  );
  expect(container.querySelector('section')?.hasAttribute('data-tauri-drag-region')).toBe(true);
  fireEvent.click(screen.getByRole('button', { name: 'Next ticker match' }));
  fireEvent.click(screen.getByRole('button', { name: 'Previous ticker match' }));
  fireEvent.click(screen.getByRole('button', { name: 'Pin this match on screen' }));
  fireEvent.click(screen.getByRole('button', { name: 'Refresh scores' }));
  expect(onNext).toHaveBeenCalledTimes(1);
  expect(onPrevious).toHaveBeenCalledTimes(1);
  expect(onTogglePin).toHaveBeenCalledTimes(1);
  expect(onRefresh).toHaveBeenCalledTimes(1);
});

it('prefers a newer red-card activity over an older NO GOAL transition', () => {
  const now = Date.now();
  const olderDisallowed = goalTransition({
    kind: 'goal-disallowed',
    player: 'Saka',
    at: now - 120_000,
    id: 'old-no-goal',
  });
  const newerRed: RecentActivity = {
    id: 'new-red',
    kind: 'red-card',
    side: 'home',
    player: 'Saliba',
    minute: "52'",
    label: 'Red card — Saliba',
    at: now,
    isRecentTransition: true,
    tone: 'card',
  };
  const { container, rerender } = render(
    <TickerView match={live} onExpand={vi.fn()} goalTransition={olderDisallowed} recentActivity={newerRed} />,
  );
  expect(container.querySelector('.ticker-cue-text')?.textContent).toBe("RED · Saliba 52'");
  expect(container.textContent).not.toContain('NO GOAL');
  expect(container.querySelector('.ticker-red-pip')).toBeTruthy();
  expect(container.querySelector('.ticker-team.home')?.classList.contains('is-score-corrected')).toBe(false);

  rerender(
    <TickerView
      match={live}
      onExpand={vi.fn()}
      goalTransition={{ ...olderDisallowed, at: now }}
      recentActivity={{ ...newerRed, at: now - 120_000 }}
    />,
  );
  expect(container.querySelector('.ticker-cue-text')?.textContent).toBe("NO GOAL · Saka 67'");
  expect(container.querySelector('.ticker-team.home')?.classList.contains('is-score-corrected')).toBe(true);
});

it('shows the full scorer cue with ellipsis container, title, and summary', () => {
  const { container } = render(
    <TickerView
      match={live}
      onExpand={vi.fn()}
      goalTransition={goalTransition({ player: 'Mohamed Salah Longname', minute: "59'", id: 'long-goal' })}
    />,
  );
  expect(container.querySelector('.ticker-cue-text')?.textContent).toBe("GOAL · Mohamed Salah Longname 59'");
  expect(container.querySelector('.ticker-live-cue')?.getAttribute('title')).toContain(
    "GOAL · Mohamed Salah Longname 59'",
  );
  const summary = [...container.querySelectorAll('.sr-only')].find((el) => el.textContent?.includes('versus'));
  expect(summary?.textContent).toContain("GOAL · Mohamed Salah Longname 59'");
});

it('marks an estimated ticker clock visually and in the screen-reader summary', () => {
  const updatedAgo = new Date(Date.now() - 90_000).toISOString();
  const { container } = render(<TickerView match={{ ...live, scoreUpdatedAt: updatedAgo }} onExpand={vi.fn()} />);
  const meta = container.querySelector('.ticker-meta.is-estimated');
  expect(meta?.textContent).toContain("68'");
  expect(meta?.getAttribute('title')).toMatch(/Estimated clock/);
  expect(container.textContent).toContain('estimated from');
});
