// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { TickerView } from './TickerView';
import { mockSnapshot } from '../test-fixtures/fixtures';
import { relativeDay, timeLabel } from '../presentation';
import type { Match } from '../types';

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
  expect(screen.getByText('67′')).toBeTruthy();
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
  expect(screen.getByText('SUSPENDED')).toBeTruthy();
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
