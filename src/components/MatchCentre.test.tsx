// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { MatchCentreView } from './MatchCentre';
import { positionGroup } from './MatchLineups';
import { formatStatisticValue, MatchStats } from './MatchStats';
import { mockSnapshot } from '../test-fixtures/fixtures';
import type { MatchSummary } from '../useMatchSummary';
import { createMatchMemory } from '../matchMemory';
const state = vi.hoisted(() => ({
  id: 'demo-1',
  data: {
    matchId: '1',
    updatedAt: '2026-10-29T12:00:00Z',
    error: null,
    stale: false,
    venue: null as string | null,
    events: [
      {
        id: 'e',
        minute: "45+2'",
        period: 1,
        seconds: 2820,
        kind: 'goal',
        text: 'Verified provider goal',
        teamId: '359',
      },
    ],
    statistics: [{ teamId: '359', name: 'redCards', label: 'Red cards', value: '0' }],
    players: [{ teamId: '359', name: 'A long player name', position: 'G', starter: true }],
  } as MatchSummary,
  loading: false,
  error: null,
  retry: vi.fn(),
  refresh: vi.fn(),
  refreshing: false,
}));
const initial = structuredClone(state.data);

it.each([
  ['bigChanceCreated', '0', '0', '0%', '0%'],
  ['bigChanceCreated', '0', '1', '0%', '100%'],
  ['bigChanceCreated', '1', '0', '100%', '0%'],
  ['shotsOnTarget', '5', '5', '50%', '50%'],
  ['offsides', '3', '0', '100%', '0%'],
  ['yellowCards', '0', '2', '0%', '100%'],
  ['passPct', '81.5%', '89.6%', '47.63%', '52.37%'],
  ['passPct', '0%', '10%', '0%', '100%'],
  ['passPct', '0.815', '0.896', '47.63%', '52.37%'],
  ['foulsCommitted', '2', '4', '33.33%', '66.67%'],
  ['yellowCards', '4', '4', '50%', '50%'],
  ['errorsLeadingToGoal', '2', '1', '66.67%', '33.33%'],
])('compares %s (%s vs %s)', (name, home, away, homeWidth, awayWidth) => {
  const match = mockSnapshot.matches[0];
  const { container } = render(
    <MatchStats
      match={match}
      statistics={[
        { teamId: match.home.id, name, label: name, value: home },
        { teamId: match.away.id, name, label: name, value: away },
      ]}
    />,
  );
  expect(container.querySelector<HTMLElement>('.bar-home')?.style.width).toBe(homeWidth);
  expect(container.querySelector<HTMLElement>('.bar-away')?.style.width).toBe(awayWidth);
  const neutral = ['errorsLeadingToGoal', 'foulsCommitted', 'offsides', 'yellowCards'].includes(name);
  const h = Number.parseFloat(home);
  const a = Number.parseFloat(away);
  expect(container.querySelector('.stat-row')?.className).toBe(
    h === a || neutral ? 'stat-row' : h > a ? 'stat-row home-higher' : 'stat-row away-higher',
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  state.data = structuredClone(initial);
  state.loading = false;
  state.error = null;
  state.refreshing = false;
});
it('offers available sections and displays explicit zero stats and player names', () => {
  render(<MatchCentreView match={mockSnapshot.matches[0]} summary={state} />);
  fireEvent.click(screen.getByRole('tab', { name: 'Commentary' }));
  expect(screen.getByText("45+2'")).toBeTruthy();
  expect(screen.getByText('Verified provider goal')).toBeTruthy();
  fireEvent.click(screen.getByRole('tab', { name: 'Stats' }));
  expect(screen.getByText('0')).toBeTruthy();
  fireEvent.click(screen.getByRole('tab', { name: 'Lineups' }));
  expect(screen.getByText('A long player name')).toBeTruthy();
});
it('omits the freshness banner when details are fresh and shows retry only for saved details', () => {
  const { unmount } = render(<MatchCentreView match={mockSnapshot.matches[0]} summary={state} />);
  for (const name of ['Overview', 'Stats', 'Lineups', 'Commentary']) {
    fireEvent.click(screen.getByRole('tab', { name }));
    expect(screen.queryByText(/Saved details|Match details updated/)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Retry: refresh match details' })).toBeNull();
  }
  unmount();
  state.data = { ...state.data, stale: true };
  render(<MatchCentreView match={mockSnapshot.matches[0]} summary={state} />);
  for (const name of ['Overview', 'Stats', 'Lineups', 'Commentary']) {
    fireEvent.click(screen.getByRole('tab', { name }));
    fireEvent.click(screen.getByRole('button', { name: 'Retry: refresh match details' }));
    expect(state.refresh).toHaveBeenCalled();
  }
});
it('uses the existing tabs to access Stats and Commentary without repeated Overview links', () => {
  render(<MatchCentreView match={mockSnapshot.matches[0]} summary={state} />);
  expect(screen.queryByRole('button', { name: /Match commentary|Full statistics/ })).toBeNull();
  fireEvent.click(screen.getByRole('tab', { name: 'Stats' }));
  expect(screen.getByRole('table', { name: 'Team statistics' })).toBeTruthy();
  fireEvent.click(screen.getByRole('tab', { name: 'Commentary' }));
  expect(screen.getByText('Verified provider goal')).toBeTruthy();
});
it('disables sections a finished match never published and explains why once', () => {
  const old = state.data;
  state.data = { ...old, events: [], statistics: [], players: [] };
  render(<MatchCentreView match={{ ...mockSnapshot.matches[0], status: 'fulltime' }} summary={state} />);
  for (const name of ['Stats', 'Lineups', 'Commentary']) {
    const tab = screen.getByRole('tab', { name });
    expect(tab.hasAttribute('disabled')).toBe(true);
    expect(tab.getAttribute('aria-description')).toBe('Not available for this match');
  }
  expect(screen.getByRole('region', { name: 'Match information' })).toBeTruthy();
  expect(screen.getByText('No statistics, lineups and commentary were published for this match.')).toBeTruthy();
  expect(screen.queryByRole('group', { name: 'Commentary event type' })).toBeNull();
  state.data = old;
});
it('retains visible detail content without inserting a skeleton during a refresh', () => {
  state.loading = true;
  render(<MatchCentreView match={mockSnapshot.matches[0]} summary={state} />);
  expect(screen.queryByLabelText('Loading match details')).toBeNull();
  expect(screen.getByRole('tab', { name: 'Commentary' })).toBeTruthy();
  expect(screen.getByRole('region', { name: 'Match centre' }).getAttribute('aria-busy')).toBe('true');
  state.loading = false;
});
it('shows a supplied venue and clear pre-match copy without empty tabs', () => {
  const old = state.data;
  state.data = { ...old, venue: 'Villa Park', events: [], statistics: [], players: [] };
  render(<MatchCentreView match={{ ...mockSnapshot.matches[0], status: 'scheduled' }} summary={state} />);
  expect(screen.getByText('Villa Park')).toBeTruthy();
  expect(screen.getByText(/Lineups usually appear about an hour before kick-off\./)).toBeTruthy();
  const commentary = screen.getByRole('tab', { name: /Commentary/ });
  expect(commentary.hasAttribute('disabled')).toBe(true);
  state.data = old;
});

it('compares each statistic once and distinguishes a missing value from zero', () => {
  render(<MatchCentreView match={mockSnapshot.matches[0]} summary={state} />);
  fireEvent.click(screen.getByRole('tab', { name: 'Stats' }));
  const row = screen.getByRole('row', { name: /Red cards/ });
  expect(row.textContent).toBe('0Red cards— not available');
});
it('shows both sides of possession, shots and fouls with neutral comparisons', () => {
  const old = state.data;
  state.data = {
    ...old,
    statistics: [
      { teamId: '359', name: 'possessionPct', label: 'Possession', value: '58.2' },
      { teamId: '363', name: 'possessionPct', label: 'Possession', value: '41.8' },
      { teamId: '359', name: 'totalShots', label: 'Shots', value: '13' },
      { teamId: '363', name: 'totalShots', label: 'Shots', value: '11' },
      { teamId: '359', name: 'foulsCommitted', label: 'Fouls', value: '12' },
      { teamId: '363', name: 'foulsCommitted', label: 'Fouls', value: '20' },
      { teamId: '359', name: 'passPct', label: 'Pass Completion %', value: '0.8' },
      { teamId: '363', name: 'passPct', label: 'Pass Completion %', value: '0.7' },
    ],
  };
  render(<MatchCentreView match={mockSnapshot.matches[0]} summary={state} />);
  fireEvent.click(screen.getByRole('tab', { name: 'Stats' }));
  expect(screen.getByRole('columnheader', { name: 'Passing' })).toBeTruthy();
  expect(screen.getByRole('row', { name: /Possession/ }).textContent).toBe('58.2%Possession41.8%');
  expect(screen.getByRole('row', { name: /Shots/ }).textContent).toBe('13Shots11');
  expect(screen.getByRole('row', { name: /Fouls/ }).textContent).toBe('12Fouls20');
  expect(screen.getByRole('row', { name: /Pass completion/ }).textContent).toBe('80%Pass completion70%');
  state.data = old;
});
it('groups known positions without inventing a position for unknown players', () => {
  const old = state.data;
  state.data = {
    ...old,
    players: [...old.players, { teamId: '359', name: 'Unknown Player', position: '', starter: true }],
  };
  render(<MatchCentreView match={mockSnapshot.matches[0]} summary={state} />);
  fireEvent.click(screen.getByRole('tab', { name: 'Lineups' }));
  expect(screen.getByText('Goalkeepers')).toBeTruthy();
  expect(screen.getByText('Other positions')).toBeTruthy();
  expect(screen.getByText('Unknown Player')).toBeTruthy();
  state.data = old;
});

it('explains when one team has no lineup rather than showing an empty starting XI', () => {
  render(<MatchCentreView match={mockSnapshot.matches[0]} summary={state} />);
  fireEvent.click(screen.getByRole('tab', { name: 'Lineups' }));
  expect(screen.getByText('Starting XI')).toBeTruthy();
  fireEvent.click(screen.getByRole('tab', { name: /Chelsea/ }));
  expect(screen.getByText('Lineup unavailable')).toBeTruthy();
});

it('shows scorers, formation, jersey numbers and substitutes without inventing data', () => {
  const old = state.data;
  state.data = {
    ...old,
    events: [],
    scorers: [
      { teamId: '359', teamName: 'Arsenal', name: 'Bukayo Saka', minute: "23'", ownGoal: false, penalty: false },
    ],
    substitutions: [{ teamId: '359', playerIn: 'Leandro Trossard', playerOut: 'Bukayo Saka', minute: "60'" }],
    formations: { '359': '4-3-3' },
    players: [
      { teamId: '359', name: 'David Raya', position: 'G', starter: true, jersey: '22', formationPlace: 1 },
      { teamId: '359', name: 'Bukayo Saka', position: 'RW', starter: true, jersey: '7', formationPlace: 5 },
      { teamId: '359', name: 'Leandro Trossard', position: 'SUB', starter: false, jersey: '19', subbedIn: true },
    ],
  };
  render(<MatchCentreView match={mockSnapshot.matches[0]} summary={state} />);
  expect(screen.getByLabelText('Goalscorers')).toBeTruthy();
  expect(screen.getByText('Bukayo Saka')).toBeTruthy();
  fireEvent.click(screen.getByRole('tab', { name: 'Lineups' }));
  expect(screen.getAllByText('4-3-3').length).toBeGreaterThan(0);
  expect(screen.getByText('22', { selector: '.jersey' })).toBeTruthy();
  expect(screen.getByText('Substitutes')).toBeTruthy();
  expect(screen.getByText('19', { selector: '.jersey' })).toBeTruthy();
  expect(screen.getAllByText(/Trossard/).length).toBeGreaterThan(0);
  expect(screen.getByTitle("Substituted off at 60'").textContent.trim()).toBe("60'");
  expect(screen.getByTitle("Substituted on at 60'").textContent.trim()).toBe("60'");
  expect(screen.queryByText('Substitutions')).toBeNull();
  expect(screen.getByText(/for Bukayo Saka/)).toBeTruthy();
  state.data = old;
});

it('shows real venue, attendance, form and team leaders on Overview', () => {
  const old = state.data;
  state.data = {
    ...old,
    venue: 'Elland Road',
    attendance: 36924,
    form: {
      '359': [{ opponent: 'Chelsea', opponentId: '363', result: 'W', score: '2-1', atHome: true }],
      '363': [{ opponent: 'Leeds United', opponentId: '357', result: 'L', score: '1-2', atHome: false }],
    },
    leaders: [{ teamId: '359', category: 'Shots', name: 'Bukayo Saka', jersey: '7', position: 'RW', value: '3' }],
  };
  render(<MatchCentreView match={mockSnapshot.matches[0]} summary={state} />);
  expect(screen.getByText('Elland Road')).toBeTruthy();
  expect(screen.getByText('36,924')).toBeTruthy();
  expect(screen.getByRole('heading', { name: /Pre-match form/ })).toBeTruthy();
  expect(screen.getByLabelText(/Win against Chelsea/)).toBeTruthy();
  expect(screen.getByText('Team leaders')).toBeTruthy();
  expect(screen.getByText('B. Saka').getAttribute('title')).toBe('Bukayo Saka');
  state.data = old;
});

it('filters the timeline to key events without losing the full list', () => {
  const old = state.data;
  state.data = {
    ...old,
    events: [
      ...old.events,
      {
        id: 'foul-1',
        minute: "15'",
        period: 1,
        seconds: 900,
        kind: 'foul',
        text: 'Foul by a defender.',
        teamId: '359',
      },
    ],
  };
  render(<MatchCentreView match={mockSnapshot.matches[0]} summary={state} />);
  fireEvent.click(screen.getByRole('tab', { name: 'Commentary' }));
  expect(screen.getByText('Foul by a defender.')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'All (2)' }).getAttribute('aria-pressed')).toBe('true');
  fireEvent.click(screen.getByRole('button', { name: /^Key moments/ }));
  expect(screen.getByText('1 of 2 events')).toBeTruthy();
  expect(screen.queryByText('Foul by a defender.')).toBeNull();
  expect(screen.getByText('Verified provider goal')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'All (2)' }));
  expect(screen.getByText('Foul by a defender.')).toBeTruthy();
  state.data = old;
});

it('draws the selected team formation and changes the pitch with its tab', () => {
  const old = state.data;
  const squad = (teamId: string) =>
    Array.from({ length: 11 }, (_, i) => ({
      teamId,
      name: `${teamId} Player ${i + 1}`,
      position: i === 0 ? 'G' : i < 5 ? 'CD' : i < 8 ? 'CM' : 'CF',
      starter: true,
      jersey: String(i + 1),
      formationPlace: i + 1,
    }));
  state.data = { ...old, formations: { '359': '4-3-3', '363': '4-3-3' }, players: [...squad('359'), ...squad('363')] };
  render(<MatchCentreView match={mockSnapshot.matches[0]} summary={state} />);
  fireEvent.click(screen.getByRole('tab', { name: 'Lineups' }));
  const pitch = document.querySelector('.lineup-pitch');
  expect(pitch).toBeTruthy();
  expect(pitch?.getAttribute('aria-label')).toBe('Arsenal starting XI at kick-off');
  expect(pitch?.querySelectorAll('.pitch-shirt')).toHaveLength(11);
  expect(pitch?.textContent).toContain('1');
  fireEvent.click(screen.getByRole('tab', { name: /Chelsea/ }));
  expect(document.querySelector('.pitch-player')?.getAttribute('title')).toContain('Chelsea');
  expect(document.querySelectorAll('.pitch-shirt')).toHaveLength(11);
  expect(screen.getAllByText('4-3-3').length).toBeGreaterThan(0);
  state.data = old;
});

it('does not invent a half-time event for commentary that only covers the second half', () => {
  state.data.events = [{ ...initial.events[0], period: 2, minute: "67'", seconds: 4020 }];
  render(<MatchCentreView match={mockSnapshot.matches[0]} summary={state} />);
  fireEvent.click(screen.getByRole('tab', { name: 'Commentary' }));
  expect(screen.getByText('Second half')).toBeTruthy();
  expect(screen.queryByText('First half')).toBeNull();
  expect(document.querySelectorAll('.commentary .event')).toHaveLength(1);
});

it('labels timeline periods and event types', () => {
  render(<MatchCentreView match={mockSnapshot.matches[0]} summary={state} />);
  fireEvent.click(screen.getByRole('tab', { name: 'Commentary' }));
  expect(screen.getByText('First half')).toBeTruthy();
  expect(screen.getByText('Goal', { selector: '.event-kind' })).toBeTruthy();
});

it('exposes selected panels and supports arrow, Home and End keyboard navigation', () => {
  render(<MatchCentreView match={mockSnapshot.matches[0]} summary={state} />);
  const overview = screen.getByRole('tab', { name: 'Overview' });
  overview.focus();
  fireEvent.keyDown(overview, { key: 'End' });
  const timeline = screen.getByRole('tab', { name: 'Commentary' });
  expect(document.activeElement).toBe(timeline);
  expect(timeline.getAttribute('aria-selected')).toBe('true');
  expect(screen.getByRole('tabpanel', { name: 'Commentary' })).toBeTruthy();
  fireEvent.keyDown(timeline, { key: 'ArrowLeft' });
  expect(document.activeElement).toBe(screen.getByRole('tab', { name: 'Lineups' }));
  fireEvent.keyDown(document.activeElement!, { key: 'Home' });
  expect(document.activeElement).toBe(overview);
});

it('includes all compact goals and substitutions in Overview but excludes routine goal kicks', () => {
  const old = state.data;
  state.data = {
    ...old,
    statistics: [{ teamId: '359', name: 'totalShots', label: 'Shots', value: '9' }],
    events: [
      {
        id: 'goal-kick',
        minute: '75',
        period: 2,
        seconds: 4500,
        kind: 'goal-kick',
        text: 'Routine goal kick',
        teamId: '359',
      },
      ...Array.from({ length: 15 }, (_, i) => ({
        id: 'sub-' + i,
        minute: '73',
        period: 2,
        seconds: 4380 + i,
        kind: 'substitution',
        text: 'Routine substitution ' + i,
        teamId: '359',
        participants: ['Player on ' + i, 'Player off ' + i],
      })),
      ...Array.from({ length: 7 }, (_, i) => ({
        id: 'goal-' + i,
        minute: String(50 + i),
        period: 2,
        seconds: 3000 + i,
        kind: 'goal',
        text: 'Goal ' + i,
        teamId: '359',
        participants: ['Scorer ' + i],
      })),
    ],
  };
  const { container } = render(<MatchCentreView match={mockSnapshot.matches[0]} summary={state} />);
  expect(container.querySelectorAll('.match-events .event')).toHaveLength(22);
  expect(container.querySelectorAll('.overview-scorers li')).toHaveLength(0);
  expect(container.querySelector('.ov-timeline-phase')?.textContent).toBe('HT');
  expect(screen.getByText('Player on 0')).toBeTruthy();
  expect(screen.getByRole('region', { name: 'Match information' })).toBeTruthy();
  expect(screen.queryByText('Routine goal kick')).toBeNull();
  expect(screen.queryByText('Shots')).toBeNull();
  fireEvent.click(screen.getByRole('tab', { name: 'Stats' }));
  expect(screen.getByText('Shots')).toBeTruthy();
  fireEvent.click(screen.getByRole('tab', { name: 'Commentary' }));
  expect(screen.getByRole('tab', { name: 'Commentary' }).getAttribute('aria-selected')).toBe('true');
  expect(screen.getByText('Routine substitution 0')).toBeTruthy();
  state.data = old;
});

it('keeps low possession percentages as percentage points and scales ratio metrics', () => {
  const stat = (name: string, value: string) => ({ teamId: '359', name, label: name, value });
  for (const value of ['0', '0.5', '1', '99'])
    expect(formatStatisticValue('possessionPct', stat('possessionPct', value))).toBe(value + '%');
  expect(formatStatisticValue('passPct', stat('passPct', '0.8'))).toBe('80%');
  expect(formatStatisticValue('passPct', stat('passPct', '0.5%'))).toBe('0.5%');
  state.data = {
    ...state.data,
    statistics: [stat('possessionPct', '1'), { ...stat('possessionPct', '99'), teamId: '363' }],
  };
  render(<MatchCentreView match={mockSnapshot.matches[0]} summary={state} />);
  fireEvent.click(screen.getByRole('tab', { name: 'Stats' }));
  const row = screen.getByRole('row', { name: /Possession/ });
  expect(row.textContent).toBe('1%Possession99%');
  expect(row.querySelector<HTMLElement>('.bar-away')?.style.width).toBe('99%');
});
it('groups defensive midfielders separately from central defenders', () => {
  for (const code of ['DM', 'CDM', 'DM-L', 'CDM-R', 'CM-L']) expect(positionGroup(code)).toBe('Midfielders');
  for (const code of ['D', 'DF', 'CD', 'CD-L', 'CD-R', 'RB', 'LWB']) expect(positionGroup(code)).toBe('Defenders');
  expect(positionGroup('UNKNOWN')).toBe('Other positions');
});
it('shows both on and off times for a substitute who later leaves the pitch', () => {
  state.data = {
    ...state.data,
    players: [
      { teamId: '359', name: 'Starter', position: 'CF', starter: true },
      { teamId: '359', name: 'Bench Player', position: 'DM', starter: false, subbedIn: true, subbedOut: true },
      { teamId: '359', name: 'Replacement', position: 'DM', starter: false, subbedIn: true },
    ],
    substitutions: [
      { teamId: '359', playerIn: 'Bench Player', playerOut: 'Starter', minute: "60'" },
      { teamId: '359', playerIn: 'Replacement', playerOut: 'Bench Player', minute: "80'" },
    ],
  };
  render(<MatchCentreView match={mockSnapshot.matches[0]} summary={state} />);
  fireEvent.click(screen.getByRole('tab', { name: 'Lineups' }));
  const row = screen
    .getAllByText('Bench Player')
    .find((node) => node.closest('.lineup-list'))
    ?.closest('li');
  expect(row?.querySelector('.sub-marker.on')?.getAttribute('title')).toBe("Substituted on at 60'");
  expect(row?.querySelector('.sub-marker.off')?.getAttribute('title')).toBe("Substituted off at 80'");
});
it('labels both statistic columns and drops category chips that would only repeat All', () => {
  render(<MatchCentreView match={mockSnapshot.matches[0]} summary={state} />);
  fireEvent.click(screen.getByRole('tab', { name: 'Stats' }));
  expect(screen.queryByRole('group', { name: 'Statistic category' })).toBeNull();
  expect(screen.getByRole('columnheader', { name: 'All statistics' })).toBeTruthy();
  expect(screen.getByRole('columnheader', { name: 'Arsenal' })).toBeTruthy();
  expect(screen.getByRole('columnheader', { name: 'Chelsea' })).toBeTruthy();
});
it('omits empty commentary filters and keeps the full list visible', () => {
  const old = state.data;
  state.data = {
    ...old,
    events: [
      ...old.events,
      {
        id: 'foul-1',
        minute: "15'",
        period: 1,
        seconds: 900,
        kind: 'foul',
        text: 'Foul by a defender.',
        teamId: '359',
      },
    ],
  };
  render(<MatchCentreView match={mockSnapshot.matches[0]} summary={state} />);
  fireEvent.click(screen.getByRole('tab', { name: 'Commentary' }));
  expect(screen.queryByRole('option', { name: 'Cards' })).toBeNull();
  expect(screen.getByText('Verified provider goal')).toBeTruthy();
  expect(screen.getByText('Foul by a defender.')).toBeTruthy();
  state.data = old;
});
it('shows VAR reviews and match milestones in the commentary key-event filter', () => {
  const old = state.data;
  state.data = {
    ...old,
    events: [
      ...old.events,
      { id: 'ht', minute: "45'+2'", period: 1, seconds: 2820, kind: 'halftime', text: 'Half-time.', teamId: null },
      {
        id: 'var',
        minute: "23'",
        period: 1,
        seconds: 1380,
        kind: 'var---referee-decision-cancelled',
        text: 'VAR review.',
        teamId: '363',
        participants: ['Igor Thiago'],
      },
      {
        id: 'ft',
        minute: "90'+6'",
        period: 2,
        seconds: 5400,
        kind: 'end-regular-time',
        text: 'Second half ends.',
        teamId: null,
      },
    ],
  };
  const { container } = render(<MatchCentreView match={mockSnapshot.matches[0]} summary={state} />);
  fireEvent.click(screen.getByRole('tab', { name: 'Commentary' }));
  fireEvent.click(screen.getByRole('button', { name: /^Key moments/ }));
  expect(screen.getByText('Half-time')).toBeTruthy();
  expect([...container.querySelectorAll('.event-kind')].map((element) => element.textContent)).toContain(
    'VAR review Igor Thiago',
  );
  expect(screen.getByText('End of regular time')).toBeTruthy();
  expect(screen.queryByText('Half-time.')).toBeNull();
  expect(screen.queryByText('VAR review.')).toBeNull();
  state.data = old;
});
it('supports Home and End on the lineup team tabs', () => {
  render(<MatchCentreView match={mockSnapshot.matches[0]} summary={state} />);
  fireEvent.click(screen.getByRole('tab', { name: 'Lineups' }));
  const arsenal = screen.getByRole('tab', { name: /Arsenal/ });
  const chelsea = screen.getByRole('tab', { name: /Chelsea/ });
  arsenal.focus();
  fireEvent.keyDown(arsenal, { key: 'End' });
  expect(document.activeElement).toBe(chelsea);
  expect(chelsea.getAttribute('aria-selected')).toBe('true');
  fireEvent.keyDown(chelsea, { key: 'Home' });
  expect(document.activeElement).toBe(arsenal);
  expect(arsenal.getAttribute('aria-selected')).toBe('true');
});
it('explains why a complete starting XI has no formation pitch', () => {
  const old = state.data;
  state.data = {
    ...old,
    formations: {},
    players: Array.from({ length: 11 }, (_, i) => ({
      teamId: '359',
      name: `Player ${i + 1}`,
      position: i === 0 ? 'G' : 'CD',
      starter: true,
    })),
  };
  render(<MatchCentreView match={mockSnapshot.matches[0]} summary={state} />);
  fireEvent.click(screen.getByRole('tab', { name: 'Lineups' }));
  expect(screen.getByText('Formation pitch unavailable for this lineup.')).toBeTruthy();
  state.data = old;
});
it('does not describe announced pre-match lineups as unavailable until kick-off', () => {
  render(<MatchCentreView match={{ ...mockSnapshot.matches[0], status: 'scheduled' }} summary={state} />);
  const lineups = screen.getByRole('tab', { name: 'Lineups' });
  expect(lineups.getAttribute('aria-description')).toBeNull();
  expect(lineups.getAttribute('title')).toBeNull();
});

it('says unannounced pre-match lineups appear before kick-off, not only after kick-off', () => {
  const old = state.data;
  state.data = { ...old, players: [] };
  render(<MatchCentreView match={{ ...mockSnapshot.matches[0], status: 'scheduled' }} summary={state} />);
  const lineups = screen.getByRole('tab', { name: /Lineups/ });
  expect(lineups.hasAttribute('disabled')).toBe(true);
  expect(lineups.getAttribute('aria-description')).toBe('Lineups usually appear about an hour before kick-off.');
  expect(lineups.getAttribute('title')).toBe('Lineups usually appear about an hour before kick-off.');
  state.data = old;
});

it('marks unavailable pre-match sections instead of opening empty rooms', () => {
  const old = state.data;
  state.data = { ...old, events: [], statistics: [], players: [] };
  render(<MatchCentreView match={{ ...mockSnapshot.matches[0], status: 'scheduled' }} summary={state} />);
  for (const name of ['Stats', 'Lineups', 'Commentary']) {
    const tab = screen.getByRole('tab', { name: new RegExp(name) });
    expect(tab.hasAttribute('disabled')).toBe(true);
  }
  expect(screen.getByRole('tab', { name: 'Overview' }).getAttribute('aria-selected')).toBe('true');
  state.data = old;
});
it('spells out which sections are still locked before kick-off and links the note to the tab bar', () => {
  const old = state.data;
  state.data = { ...old, events: [], statistics: [], players: [] };
  render(<MatchCentreView match={{ ...mockSnapshot.matches[0], status: 'scheduled' }} summary={state} />);
  const note = screen.getByText(
    'Lineups usually appear about an hour before kick-off. Not available before kick-off: statistics and commentary.',
  );
  const noteContainer = note.closest('.prekickoff-note') as HTMLElement;
  expect(noteContainer.id).toBeTruthy();
  expect(screen.getByRole('tablist', { name: 'Match centre sections' }).getAttribute('aria-describedby')).toBe(
    noteContainer.id,
  );
  expect(screen.getAllByText(/hour before kick-off/)).toHaveLength(1);
  state.data = old;
});
it('mentions only what is still missing when lineups are announced before kick-off', () => {
  const old = state.data;
  state.data = {
    ...old,
    events: [],
    statistics: [],
    players: [{ teamId: '359', name: 'Declan Rice', position: 'CM', starter: true }],
  };
  render(<MatchCentreView match={{ ...mockSnapshot.matches[0], status: 'scheduled' }} summary={state} />);
  expect(screen.getByText('Not available before kick-off: statistics and commentary.')).toBeTruthy();
  fireEvent.click(screen.getByRole('tab', { name: 'Lineups' }));
  expect(screen.getByText('Declan Rice')).toBeTruthy();
  state.data = old;
});
it('keeps every section open with no note while an empty match is under way', () => {
  const old = state.data;
  state.data = { ...old, events: [], statistics: [], players: [] };
  for (const status of ['live', 'halftime', 'suspended'] as const) {
    render(<MatchCentreView match={{ ...mockSnapshot.matches[0], status }} summary={state} />);
    expect(screen.queryByText(/Not available before kick-off/)).toBeNull();
    expect(screen.queryByText(/were published for this match/)).toBeNull();
    const tablist = screen.getByRole('tablist', { name: 'Match centre sections' });
    expect(tablist.hasAttribute('aria-describedby')).toBe(false);
    for (const name of ['Stats', 'Lineups', 'Commentary'])
      expect(screen.getByRole('tab', { name }).hasAttribute('disabled')).toBe(false);
    cleanup();
  }
  state.data = old;
});
it('links the published note to the tabs once an empty match has finished', () => {
  const old = state.data;
  state.data = { ...old, events: [], statistics: [], players: [] };
  render(<MatchCentreView match={{ ...mockSnapshot.matches[0], status: 'fulltime' }} summary={state} />);
  const note = screen.getByText('No statistics, lineups and commentary were published for this match.');
  const tablist = screen.getByRole('tablist', { name: 'Match centre sections' });
  expect(tablist.getAttribute('aria-describedby')).toBe(note.closest('.prekickoff-note')?.id);
  state.data = old;
});
it('disables the saved-details retry while a refresh is running', () => {
  state.data = { ...state.data, stale: true };
  state.refreshing = true;
  render(<MatchCentreView match={mockSnapshot.matches[0]} summary={state} />);
  expect(screen.getByRole('button', { name: 'Retry: refresh match details' }).hasAttribute('disabled')).toBe(true);
  state.refreshing = false;
});

const stat = (teamId: string, name: string, value: string) => ({ teamId, name, label: name, value });
const pair = (name: string, home: string, away: string) => [stat('359', name, home), stat('363', name, away)];
const openTab = (name: string) => fireEvent.click(screen.getByRole('tab', { name }));
it('splits every bar by the two values and leaves a double zero empty', () => {
  state.data = {
    ...state.data,
    statistics: [
      ...pair('possessionPct', '58.7', '41.3'),
      ...pair('passPct', '84.8', '83.4'),
      ...pair('totalShots', '0', '0'),
      ...pair('foulsCommitted', '12', '20'),
      ...pair('wonCorners', '0', '4'),
    ],
  };
  render(<MatchCentreView match={mockSnapshot.matches[0]} summary={state} />);
  openTab('Stats');
  const bar = (label: RegExp) => screen.getByRole('row', { name: label }).querySelector('.stat-bar') as HTMLElement;
  const possession = bar(/Possession/);
  expect(possession.querySelectorAll('i')).toHaveLength(2);
  expect(possession.querySelector<HTMLElement>('.bar-home')?.style.width).toBe('58.7%');
  expect(possession.querySelector<HTMLElement>('.bar-away')?.style.width).toBe('41.3%');
  expect(possession.querySelector('.winning')).toBeNull();
  const empty = bar(/Shots/);
  expect([...empty.querySelectorAll('i')].map((fill) => fill.style.width)).toEqual(['0%', '0%']);
  expect(empty.querySelector('.winning')).toBeNull();
  const completion = bar(/Pass completion/);
  expect(completion.querySelector<HTMLElement>('.bar-home')?.style.width).toBe('50.42%');
  expect(completion.querySelector<HTMLElement>('.bar-away')?.style.width).toBe('49.58%');
  expect(completion.classList.contains('stat-bar')).toBe(true);
  const fouls = bar(/Fouls/);
  expect(fouls.querySelector<HTMLElement>('.bar-home')?.style.width).toBe('37.5%');
  expect(fouls.querySelector<HTMLElement>('.bar-away')?.style.width).toBe('62.5%');
  expect(fouls.dataset.winner).toBe('none');
  expect(fouls.classList.contains('stat-bar')).toBe(true);
  const shutout = bar(/Corners/);
  expect(shutout.querySelector<HTMLElement>('.bar-home')?.style.width).toBe('0%');
  expect(shutout.querySelector<HTMLElement>('.bar-away')?.style.width).toBe('100%');
});
it('opens on key statistics with a compact category picker', () => {
  const extra = [
    'expectedGoalsNonPenalty',
    'shotsOffTarget',
    'blockedShots',
    'touches',
    'shotAssists',
    'totalCrosses',
    'duels',
    'interceptions',
  ];
  state.data = {
    ...state.data,
    statistics: [
      ...pair('possessionPct', '60', '40'),
      ...pair('totalShots', '10', '5'),
      ...pair('passPct', '0.8', '0.7'),
      ...extra.flatMap((name) => pair(name, '3', '4')),
    ],
  };
  render(<MatchCentreView match={mockSnapshot.matches[0]} summary={state} />);
  openTab('Stats');
  expect(screen.getByRole('button', { name: 'Key' }).getAttribute('aria-pressed')).toBe('true');
  expect(screen.getAllByRole('row').filter((row) => row.classList.contains('stat-row'))).toHaveLength(3);
  expect(screen.queryByRole('row', { name: /Interceptions/ })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: /^All/ }));
  expect(screen.getByRole('row', { name: /Interceptions/ })).toBeTruthy();
  fireEvent.change(screen.getByRole('combobox', { name: 'Statistic category' }), { target: { value: 'Passing' } });
  expect(screen.getByRole('row', { name: /Crosses/ })).toBeTruthy();
});
it('hides the Coach row when no coach is supplied and shows it when there is one', () => {
  render(<MatchCentreView match={mockSnapshot.matches[0]} summary={state} />);
  openTab('Lineups');
  expect(screen.queryByText('Coach')).toBeNull();
  expect(screen.queryByText(/Not provided by ESPN/)).toBeNull();
  cleanup();
  state.data = { ...state.data, coaches: [{ teamId: '359', name: 'Mikel Arteta' }] };
  render(<MatchCentreView match={mockSnapshot.matches[0]} summary={state} />);
  openTab('Lineups');
  expect(screen.getByText('Coach').closest('.coach-row')?.textContent).toContain('Mikel Arteta');
  cleanup();
  state.data = {
    ...state.data,
    coaches: [
      { teamId: '359', name: 'Mikel Arteta' },
      { teamId: '359', name: 'Albert Stuivenberg' },
    ],
  };
  render(<MatchCentreView match={mockSnapshot.matches[0]} summary={state} />);
  openTab('Lineups');
  expect(screen.getByText('Coaches').closest('.coach-row')?.textContent).toContain('Mikel Arteta, Albert Stuivenberg');
});
it('merges substitutions into the bench: used subs first by minute with who they replaced, unused dimmed by number, no SUB label', () => {
  const sub = (name: string, jersey: string, extra = {}) => ({
    teamId: '359',
    name,
    position: 'SUB',
    starter: false,
    jersey,
    ...extra,
  });
  state.data = {
    ...state.data,
    players: [
      { teamId: '359', name: 'Starter One', position: 'CF', starter: true, jersey: '9' },
      { teamId: '359', name: 'Starter Two', position: 'CM', starter: true, jersey: '8' },
      sub('Unused Twenty', '20'),
      sub('Late Sub', '14', { subbedIn: true }),
      sub('Unused Three', '3'),
      sub('Early Sub', '11', { subbedIn: true }),
    ],
    substitutions: [
      { teamId: '359', playerIn: 'Late Sub', playerOut: 'Starter Two', minute: "90'+2'" },
      { teamId: '359', playerIn: 'Early Sub', playerOut: 'Starter One', minute: "58'" },
    ],
  };
  const { container } = render(<MatchCentreView match={mockSnapshot.matches[0]} summary={state} />);
  openTab('Lineups');
  const rows = [...container.querySelectorAll('.bench-list li')];
  expect(rows.map((row) => row.querySelector('.bench-name')?.firstChild?.textContent)).toEqual([
    'Early Sub',
    'Late Sub',
    'Unused Three',
    'Unused Twenty',
  ]);
  expect(rows.map((row) => row.classList.contains('is-unused'))).toEqual([false, false, true, true]);
  expect(rows[0].querySelector('.sub-for')?.textContent).toBe('for Starter One');
  expect(rows[1].querySelector('.sub-marker.on')?.textContent.trim()).toBe("90+2'");
  expect(rows[0].querySelector('.sub-marker.on')?.textContent.trim()).toBe("58'");
  expect(rows[2].querySelector('.sub-for')).toBeNull();
  expect(screen.queryByText('SUB')).toBeNull();
  expect(screen.queryByRole('heading', { name: 'Substitutions' })).toBeNull();
});
it('badges pitch players with goals, cards and the minute they were subbed off', () => {
  const squad = Array.from({ length: 11 }, (_, i) => ({
    teamId: '359',
    name: `Player ${i + 1}`,
    position: i === 0 ? 'G' : i < 5 ? 'CD' : i < 8 ? 'CM' : 'CF',
    starter: true,
    jersey: String(i + 1),
    formationPlace: i + 1,
  }));
  const ev = (id: string, kind: string, name: string, minute: string) => ({
    id,
    minute,
    period: 2,
    seconds: 3000,
    kind,
    text: kind,
    teamId: '359',
    participants: [name],
  });
  state.data = {
    ...state.data,
    formations: { '359': '4-3-3' },
    players: squad,
    events: [
      ev('g1', 'goal', 'Player 11', "23'"),
      ev('g2', 'goal', 'Player 11', "70'"),
      ev('y', 'yellow-card', 'Player 3', "30'"),
      ev('r', 'red-card', 'Player 4', "88'"),
      { ...ev('og', 'own-goal', 'Player 5', "10'"), teamId: '363' },
    ],
    substitutions: [{ teamId: '359', playerIn: 'Bench', playerOut: 'Player 9', minute: "74'" }],
  };
  const { container } = render(<MatchCentreView match={mockSnapshot.matches[0]} summary={state} />);
  openTab('Lineups');
  const player = (n: number) =>
    [...container.querySelectorAll('.pitch-player')].find(
      (el) => el.querySelector('.pitch-shirt')?.textContent === String(n),
    )!;
  expect(player(11).querySelector('.badge-goal')?.textContent).toBe('2');
  expect(player(11).getAttribute('title')).toContain("Goal 23'");
  expect(player(3).querySelector('.card-yellow')).toBeTruthy();
  expect(player(3).querySelector('.card-red')).toBeNull();
  expect(player(4).querySelector('.card-red')).toBeTruthy();
  expect(player(9).querySelector('.pitch-off')?.getAttribute('title')).toContain("74'");
  expect(player(9).getAttribute('aria-label')).toContain("Replaced by Bench (74')");
  expect(player(5).querySelector('.badge-og .football-icon')).toBeTruthy();
  expect(player(5).querySelector('.badge-og')?.textContent.trim()).toBe('');
  expect(player(1).querySelector('.pitch-badge')).toBeNull();
});
it('offers single-row commentary filters with an overflow menu and integrated sort toggle', () => {
  render(<MatchCentreView match={mockSnapshot.matches[0]} summary={state} />);
  openTab('Commentary');
  expect(screen.getByRole('group', { name: 'Commentary event type' }).textContent).toBe('All (1)Key moments (1)More');
  fireEvent.click(screen.getByRole('button', { name: 'More' }));
  fireEvent.click(screen.getByRole('menuitemradio', { name: /Goals/ }));
  expect(screen.getByRole('button', { name: 'Goals (1)' })).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Newest first' })).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Newest first' }));
  expect(screen.getByRole('button', { name: 'Oldest first' })).toBeTruthy();
});
it('defaults to newest first on a completed match and restores the sort on another match', () => {
  const stored = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => stored.set(key, value),
  });
  const finished = { ...mockSnapshot.matches[0], status: 'fulltime' as const, detail: 'Full-time' };
  const { unmount } = render(<MatchCentreView match={finished} summary={state} />);
  openTab('Commentary');
  fireEvent.click(screen.getByRole('button', { name: 'Newest first' }));
  unmount();

  render(<MatchCentreView match={mockSnapshot.matches[1]} summary={state} />);
  openTab('Commentary');
  expect(screen.getByRole('button', { name: 'Oldest first' })).toBeTruthy();
});
it("writes added time as 90+11' in commentary and uses compact text team identifiers", () => {
  state.data = {
    ...state.data,
    events: [
      {
        id: 'late',
        minute: "90'+11'",
        period: 2,
        seconds: 6000,
        kind: 'corner',
        text: 'Corner, Arsenal.',
        teamId: '359',
      },
      {
        id: 'ok',
        minute: "34'",
        period: 1,
        seconds: 2040,
        kind: 'foul',
        text: 'Foul by Trevoh Chalobah (Chelsea).',
        teamId: '363',
      },
    ],
  };
  const { container } = render(<MatchCentreView match={mockSnapshot.matches[0]} summary={state} />);
  openTab('Commentary');
  expect(screen.getByText("90+11'")).toBeTruthy();
  expect(screen.queryByText("90'+11'")).toBeNull();
  expect(container.querySelectorAll('.event-team[role="img"]')).toHaveLength(2);
  expect(screen.getByRole('img', { name: 'Arsenal' })).toBeTruthy();
  expect(screen.getByRole('img', { name: 'Chelsea' })).toBeTruthy();
  expect(container.querySelectorAll('.event-team')[0].textContent).toBe('ARS');
  expect(container.querySelectorAll('.event-team')[1].textContent).toBe('CHE');
  expect(container.querySelector('.commentary .event-team .badge')).toBeNull();
});
it('words the saved-details freshness line relatively with the absolute time as a tooltip', () => {
  const now = new Date(Date.now() - 9 * 60 * 1000).toISOString();
  state.data = { ...state.data, updatedAt: now };
  const { unmount } = render(<MatchCentreView match={mockSnapshot.matches[0]} summary={state} />);
  expect(screen.queryByText(/Match details updated/)).toBeNull();
  unmount();
  state.data = { ...state.data, stale: true };
  render(<MatchCentreView match={mockSnapshot.matches[0]} summary={state} />);
  const line = screen.getByText('Saved details · updated 9m ago');
  expect(line.getAttribute('title')).toBeTruthy();
  expect(line.getAttribute('title')).not.toMatch(/9m ago/);
});
it('does not highlight higher big chances missed or second yellow cards as leading', () => {
  const old = state.data;
  state.data = {
    ...old,
    statistics: [
      { teamId: '359', name: 'bigChanceMissed', label: 'Big chances missed', value: '4' },
      { teamId: '363', name: 'bigChanceMissed', label: 'Big chances missed', value: '1' },
      { teamId: '359', name: 'secondYellow', label: 'Second yellow cards', value: '1' },
      { teamId: '363', name: 'secondYellow', label: 'Second yellow cards', value: '0' },
    ],
  };
  const { container } = render(<MatchCentreView match={mockSnapshot.matches[0]} summary={state} />);
  openTab('Stats');
  expect(container.querySelector('.winning, .stat-leading')).toBeNull();
  expect(screen.getByRole('row', { name: /Big chances missed/ }).textContent).toBe('4Big chances missed1');
  expect(screen.getByRole('row', { name: /Second yellow cards/ }).textContent).toBe('1Second yellow cards0');
  state.data = old;
});
it('keeps Stats and Commentary locked before kick-off even if season totals arrive in statistics', () => {
  const old = state.data;
  state.data = {
    ...old,
    players: [],
    statistics: [{ teamId: '359', name: 'totalGoals', label: 'Total Goals', value: '9' }],
    events: [
      {
        id: 'pre-1',
        minute: '0',
        period: 0,
        seconds: 0,
        kind: 'commentary',
        text: 'Lineups soon.',
        teamId: null,
      },
    ],
  };
  const soonKickoff = new Date(Date.now() + 17 * 60_000).toISOString();
  render(
    <MatchCentreView
      match={{ ...mockSnapshot.matches[0], status: 'scheduled', kickoff: soonKickoff }}
      summary={state}
    />,
  );
  expect(screen.getByRole('tab', { name: /Stats/ }).hasAttribute('disabled')).toBe(true);
  expect(screen.getByRole('tab', { name: /Commentary/ }).hasAttribute('disabled')).toBe(true);
  expect(
    screen.getByText('Lineups have not been published yet. Not available before kick-off: statistics and commentary.'),
  ).toBeTruthy();
  state.data = old;
});
it('shows three skeleton rows while details are loading with no data yet', () => {
  const old = state.data;
  state.data = null as unknown as MatchSummary;
  state.loading = true;
  try {
    const { container } = render(<MatchCentreView match={mockSnapshot.matches[0]} summary={state} />);
    const skeleton = screen.getByLabelText('Loading match details');
    expect(skeleton.getAttribute('role')).toBe('status');
    expect(container.querySelectorAll('.skeleton-row')).toHaveLength(3);
    expect(screen.getByRole('tab', { name: 'Overview' }).getAttribute('aria-selected')).toBe('true');
  } finally {
    state.data = old;
    state.loading = false;
  }
});
it('writes the section into memory synchronously before notifying the parent', () => {
  const memory = createMatchMemory();
  const seenAtCallback: string[] = [];
  const onSectionChange = vi.fn(() => {
    seenAtCallback.push(memory.view.section);
  });
  render(
    <MatchCentreView
      match={mockSnapshot.matches[0]}
      summary={state}
      memory={memory}
      onSectionChange={onSectionChange}
    />,
  );
  const stats = screen.getByRole('tab', { name: 'Stats' });
  fireEvent.click(stats);
  expect(onSectionChange).toHaveBeenCalledWith('Stats');
  expect(seenAtCallback).toEqual(['Stats']);
  expect(memory.view.section).toBe('Stats');
  expect(stats.getAttribute('aria-selected')).toBe('true');
  expect(stats.tabIndex).toBe(0);
  expect(screen.getByRole('tab', { name: 'Overview' }).tabIndex).toBe(-1);
  stats.focus();
  fireEvent.keyDown(stats, { key: 'ArrowRight' });
  expect(memory.view.section).toBe('Lineups');
  expect(seenAtCallback).toEqual(['Stats', 'Lineups']);
});

const liveEvent = (id: string, minute: string, seconds: number) => ({
  id,
  minute,
  period: 2,
  seconds,
  kind: 'goal',
  text: `Live event ${id}`,
  teamId: '359',
});

it('primes silently on first load and shows a discreet tab dot only for later live events, clearing on tab visit', () => {
  const { rerender } = render(<MatchCentreView match={mockSnapshot.matches[0]} summary={state} />);
  expect(document.querySelector('.tab-update-dot')).toBeNull();
  state.data = { ...state.data, events: [...state.data.events, liveEvent('new-1', "70'", 4200)] };
  rerender(<MatchCentreView match={mockSnapshot.matches[0]} summary={state} />);
  const commentaryTab = screen.getByRole('tab', { name: /Commentary/ });
  expect(commentaryTab.querySelector('.tab-update-dot')).toBeTruthy();
  expect(commentaryTab.getAttribute('aria-description')).toBe('New updates available');
  fireEvent.click(commentaryTab);
  expect(screen.getByRole('tab', { name: /Commentary/ }).querySelector('.tab-update-dot')).toBeNull();
});

it('shows an Overview and Stats dot when statistics change while viewing Lineups, clearing on visit', () => {
  const { rerender } = render(<MatchCentreView match={mockSnapshot.matches[0]} summary={state} />);
  fireEvent.click(screen.getByRole('tab', { name: 'Lineups' }));
  state.data = {
    ...state.data,
    statistics: [{ teamId: '359', name: 'redCards', label: 'Red cards', value: '1' }],
  };
  rerender(<MatchCentreView match={mockSnapshot.matches[0]} summary={state} />);
  expect(screen.getByRole('tab', { name: /Stats/ }).querySelector('.tab-update-dot')).toBeTruthy();
  expect(screen.getByRole('tab', { name: /Overview/ }).querySelector('.tab-update-dot')).toBeTruthy();
  fireEvent.click(screen.getByRole('tab', { name: /Stats/ }));
  expect(screen.getByRole('tab', { name: /Stats/ }).querySelector('.tab-update-dot')).toBeNull();
});

it('preserves reading position with a new-events pill when scrolled down in newest-first commentary', () => {
  const scrollEl = document.createElement('div');
  Object.defineProperty(scrollEl, 'scrollHeight', { value: 800, writable: true, configurable: true });
  Object.defineProperty(scrollEl, 'scrollTop', { value: 200, writable: true, configurable: true });
  scrollEl.scrollTo = vi.fn();
  const scrollContainerRef = { current: scrollEl };
  const { rerender } = render(
    <MatchCentreView match={mockSnapshot.matches[0]} summary={state} scrollContainerRef={scrollContainerRef} />,
  );
  fireEvent.click(screen.getByRole('tab', { name: 'Commentary' }));
  expect(screen.queryByText(/new event/)).toBeNull();
  Object.defineProperty(scrollEl, 'scrollHeight', { value: 900, writable: true, configurable: true });
  state.data = { ...state.data, events: [...state.data.events, liveEvent('new-2', "71'", 4260)] };
  rerender(<MatchCentreView match={mockSnapshot.matches[0]} summary={state} scrollContainerRef={scrollContainerRef} />);
  expect(scrollEl.scrollTop).toBe(300);
  const pill = screen.getByRole('button', { name: /1 new event/ });
  expect(pill).toBeTruthy();
  expect(screen.getByText('Live event new-2')).toBeTruthy();
  fireEvent.click(pill);
  expect(scrollEl.scrollTo).toHaveBeenCalledWith({ top: 0, behavior: 'smooth' });
  expect(screen.queryByText(/new event/)).toBeNull();
});

it('clears the new-events pill when scrolling back near the top', () => {
  const scrollEl = document.createElement('div');
  Object.defineProperty(scrollEl, 'scrollHeight', { value: 800, writable: true, configurable: true });
  Object.defineProperty(scrollEl, 'scrollTop', { value: 200, writable: true, configurable: true });
  scrollEl.scrollTo = vi.fn();
  const scrollContainerRef = { current: scrollEl };
  const { rerender } = render(
    <MatchCentreView match={mockSnapshot.matches[0]} summary={state} scrollContainerRef={scrollContainerRef} />,
  );
  fireEvent.click(screen.getByRole('tab', { name: 'Commentary' }));
  Object.defineProperty(scrollEl, 'scrollHeight', { value: 900, writable: true, configurable: true });
  state.data = { ...state.data, events: [...state.data.events, liveEvent('new-3', "72'", 4320)] };
  rerender(<MatchCentreView match={mockSnapshot.matches[0]} summary={state} scrollContainerRef={scrollContainerRef} />);
  expect(screen.getByRole('button', { name: /1 new event/ })).toBeTruthy();
  Object.defineProperty(scrollEl, 'scrollTop', { value: 10, writable: true, configurable: true });
  fireEvent.scroll(scrollEl);
  expect(screen.queryByText(/new event/)).toBeNull();
});

it('highlights newly arrived commentary rows without a pill when already at the top', () => {
  const scrollEl = document.createElement('div');
  Object.defineProperty(scrollEl, 'scrollHeight', { value: 800, writable: true, configurable: true });
  Object.defineProperty(scrollEl, 'scrollTop', { value: 0, writable: true, configurable: true });
  scrollEl.scrollTo = vi.fn();
  const scrollContainerRef = { current: scrollEl };
  const { container, rerender } = render(
    <MatchCentreView match={mockSnapshot.matches[0]} summary={state} scrollContainerRef={scrollContainerRef} />,
  );
  fireEvent.click(screen.getByRole('tab', { name: 'Commentary' }));
  expect(container.querySelectorAll('.is-new-event')).toHaveLength(0);
  state.data = {
    ...state.data,
    events: [...state.data.events, liveEvent('new-4', "73'", 4380), liveEvent('new-5', "74'", 4440)],
  };
  rerender(<MatchCentreView match={mockSnapshot.matches[0]} summary={state} scrollContainerRef={scrollContainerRef} />);
  expect(screen.queryByText(/new events/)).toBeNull();
  expect(container.querySelectorAll('.is-new-event')).toHaveLength(2);
});
