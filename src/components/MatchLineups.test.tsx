// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import raw from '../../tests/fixtures/summary-live-compact.json';
import { MatchLineups } from './MatchLineups';
import { mockSnapshot } from '../test-fixtures/fixtures';
import type { MatchSummary } from '../useMatchSummary';

const match = {
  ...mockSnapshot.matches[0],
  home: { id: '331', name: 'Brighton & Hove Albion', short: 'BHA' },
  away: { id: '337', name: 'Brentford', short: 'BRE' },
};
const players = raw.rosters.flatMap((team) =>
  team.roster.map((player) => ({
    teamId: team.team.id,
    name: player.athlete.displayName,
    position: player.position.abbreviation,
    jersey: player.jersey,
    starter: player.starter,
    formationPlace: Number(player.formationPlace) || undefined,
  })),
);
const formations = Object.fromEntries(raw.rosters.map((team) => [team.team.id, team.formation]));
const renderLineups = (extra: Partial<Parameters<typeof MatchLineups>[0]> = {}) =>
  render(<MatchLineups match={match} players={players} formations={formations} {...extra} />);
afterEach(cleanup);

it.each([
  ['Alexis Mac Allister', 'A. Mac Allister', undefined],
  ['Virgil van Dijk', 'V. van Dijk', undefined],
  ['Kevin De Bruyne', 'K. De Bruyne', undefined],
  ['Diogo Jota', 'D. Jota', undefined],
  ['Sávio', 'Sávio', undefined],
  ['John St. Clair', 'J. St. Clair', undefined],
  ['Patrick O’ Brien', 'P. O’ Brien', undefined],
  ['Lee Kang-In', 'Lee Kang-In', undefined],
  ['Lee Kang-In', 'Lee Kang-In', 'L. Kang-In'],
  ['Dejan Kulusevski', 'Deki', 'Deki'],
])('labels %s as %s on the pitch', (name, label, shortName) => {
  const starter = players.find((player) => player.teamId === match.home.id && player.starter);
  renderLineups({ players: players.map((player) => (player === starter ? { ...player, name, shortName } : player)) });
  expect(screen.getByText(label, { selector: '.pitch-name' })).toBeTruthy();
});

it('keeps full-backs outside centre-backs and preserves the supplied midfield lines', () => {
  const { container } = renderLineups();
  const rows = [...container.querySelectorAll('.pitch-row')];
  const names = (row: Element) =>
    [...row.querySelectorAll('button')].map((button) => button.getAttribute('aria-label'));
  expect(names(rows[3])).toEqual([
    expect.stringContaining('Olivier Boscagli'),
    expect.stringContaining('Lewis Dunk'),
    expect.stringContaining('Luka Vuskovic'),
    expect.stringContaining('Costinha'),
  ]);
  expect(names(rows[1])).toEqual([
    expect.stringContaining('Maxim De Cuyper'),
    expect.stringContaining('Yasin Ayari'),
    expect.stringContaining('Diego Gómez'),
  ]);
  expect(names(rows[2])).toEqual([expect.stringContaining('Chema Andrés'), expect.stringContaining('Pascal Gross')]);
});

it('orders a five-player defence and falls back to formation slots for ambiguous positions', () => {
  const positions = ['G', 'RB', 'CD-R', 'LB', 'CD-L', 'CD', 'CM', 'CM', 'CM', 'CF', 'CF'];
  const squad = positions.map((position, index) => ({
    teamId: match.home.id,
    name: `Player ${index + 1}`,
    position,
    starter: true,
    jersey: String(index + 1),
    formationPlace: index + 1,
  }));
  const { container, rerender } = renderLineups({ players: squad, formations: { [match.home.id]: '5-3-2' } });
  const defenderNumbers = () =>
    [...container.querySelectorAll('.pitch-row')[2].querySelectorAll('.pitch-shirt')].map((shirt) => shirt.textContent);
  expect(defenderNumbers()).toEqual(['4', '5', '6', '3', '2']);
  rerender(
    <MatchLineups
      match={match}
      players={squad.map((player) =>
        player.position === 'G' ? player : { ...player, position: player.formationPlace <= 6 ? 'CD' : player.position },
      )}
      formations={{ [match.home.id]: '5-3-2' }}
    />,
  );
  expect(defenderNumbers()).toEqual(['2', '3', '4', '5', '6']);
});

it('preserves compound surnames and persists player inspection until toggled or dismissed', () => {
  const { container } = renderLineups();
  const player = screen.getByRole('button', { name: /Maxim De Cuyper/ });
  expect(within(player).getByText('M. De Cuyper')).toBeTruthy();
  expect(screen.getByRole('button', { name: /Chema Andrés/ }).textContent).toContain('C. Andrés');
  fireEvent.click(player);
  expect(container.querySelector('.pitch-inspection')?.textContent).toContain('Maxim De Cuyper');
  expect(container.querySelector('.pitch-inspection')?.textContent).toContain('#29 · Attacking midfielder (left)');
  expect(player.getAttribute('aria-describedby')).toBe(container.querySelector('.pitch-inspection')?.id);
  // Stays open across blur so the user can read or scroll without losing details.
  fireEvent.blur(player);
  expect(container.querySelector('.pitch-inspection')).toBeTruthy();
  fireEvent.keyDown(player, { key: 'Escape' });
  expect(container.querySelector('.pitch-inspection')).toBeNull();
  fireEvent.click(player);
  expect(container.querySelector('.pitch-inspection')).toBeTruthy();
  fireEvent.click(player);
  expect(container.querySelector('.pitch-inspection')).toBeNull();
});

it('labels kickoff positions, shows dual formations, collapses the full roster and resets inspection when switching teams', () => {
  const { container } = renderLineups();
  expect(screen.getByRole('group', { name: 'Brighton & Hove Albion starting XI at kick-off' })).toBeTruthy();
  expect(screen.getAllByText('4-2-3-1')).toHaveLength(1);
  fireEvent.click(screen.getByRole('button', { name: 'About this lineup' }));
  expect(screen.getByText(/Starting positions at kick-off/)).toBeTruthy();
  expect(screen.getByRole('tab', { name: /Brighton & Hove Albion.*4-2-3-1.*20 players/ })).toBeTruthy();
  expect(screen.getByRole('tab', { name: /Brentford.*4-4-2.*20 players/ })).toBeTruthy();
  const roster = container.querySelector('details');
  expect(roster?.open).toBe(false);
  fireEvent.click(screen.getByRole('button', { name: /Maxim De Cuyper/ }));
  fireEvent.keyDown(screen.getByRole('tab', { name: /Brighton/ }), { key: 'ArrowRight' });
  expect(screen.getByRole('tab', { name: /Brentford/ }).getAttribute('aria-selected')).toBe('true');
  expect(container.querySelector('.pitch-inspection')).toBeNull();
  expect(screen.getByRole('group', { name: 'Brentford starting XI at kick-off' })).toBeTruthy();
});

it('shows a contextual legend without GK and keeps clear roster labels across both teams', () => {
  const { container, unmount } = renderLineups();
  expect(container.querySelector('.lineup-legend')).toBeNull();
  expect(screen.getByRole('button', { name: /Bart Verbruggen.*Goalkeeper/ })).toBeTruthy();
  expect(screen.getByText('Starting XI details')).toBeTruthy();
  expect(container.querySelector('.bench-list li.is-unused')?.textContent).not.toContain('Unused');
  expect(container.querySelector('.lineup-tab.is-home')).toBeTruthy();
  expect(container.querySelector('.lineup-tab.is-away')).toBeTruthy();
  fireEvent.click(screen.getByRole('tab', { name: /Brentford/ }));
  expect(container.querySelector('.lineup-legend')).toBeNull();
  expect(screen.getByRole('button', { name: /Caoimhín Kelleher.*Goalkeeper/ })).toBeTruthy();
  unmount();

  const { container: withEvents } = renderLineups({
    events: [
      {
        id: 'goal',
        minute: "23'",
        period: 1,
        seconds: 1380,
        kind: 'goal',
        text: 'Goal',
        teamId: match.home.id,
        participants: ['Charalambos Kostoulas', 'Lewis Dunk'],
      },
      {
        id: 'card',
        minute: "40'",
        period: 1,
        seconds: 2400,
        kind: 'yellow-card',
        text: 'Yellow card',
        teamId: match.home.id,
        participants: ['Lewis Dunk'],
      },
    ],
    substitutions: [{ teamId: match.home.id, playerIn: 'Mats Wieffer', playerOut: 'Chema Andrés', minute: "60'" }],
  });
  const legendText = withEvents.querySelector('.lineup-legend')?.textContent ?? '';
  expect(legendText).toContain('Goal');
  expect(legendText).toContain('Assist');
  expect(legendText).toContain('Card');
  expect(legendText).toContain('Subbed off');
  expect(legendText).not.toContain('Own goal');
  expect(legendText).not.toContain('GK');
  expect(withEvents.querySelector('.lineup-legend .legend-sub-off')).toBeTruthy();
});

it('keeps the used-substitute count consistent with actual substitution events', () => {
  const withStaleFlag = players.map((player) =>
    player.teamId === match.home.id && !player.starter && player.name === 'Georginio Rutter'
      ? { ...player, subbedIn: true }
      : player,
  );
  renderLineups({
    players: withStaleFlag,
    substitutions: [{ teamId: match.home.id, playerIn: 'Mats Wieffer', playerOut: 'Chema Andrés', minute: "60'" }],
  });
  expect(screen.getByRole('heading', { name: 'Used substitutes · 1' })).toBeTruthy();
  expect(screen.getByRole('heading', { name: 'On the bench · 8' })).toBeTruthy();
});

it('mirrors goals and cards in the full roster and separates used from unused substitutes', () => {
  const events: MatchSummary['events'] = [
    {
      id: 'goal',
      minute: "23'",
      period: 1,
      seconds: 1380,
      kind: 'goal',
      text: 'Goal',
      teamId: match.home.id,
      participants: ['Charalambos Kostoulas', 'Lewis Dunk'],
    },
    {
      id: 'card',
      minute: "45+2'",
      period: 1,
      seconds: 2820,
      kind: 'yellow-card',
      text: 'Yellow card',
      teamId: match.home.id,
      participants: ['Lewis Dunk'],
    },
  ];
  const { container } = renderLineups({
    events,
    substitutions: [{ teamId: match.home.id, playerIn: 'Mats Wieffer', playerOut: 'Chema Andrés', minute: "60'" }],
  });
  expect(screen.getByRole('button', { name: /Kostoulas.*Goal 23'/ })).toBeTruthy();
  expect(screen.getByRole('button', { name: /Lewis Dunk.*Yellow card 45\+2'/ })).toBeTruthy();
  expect(screen.getByRole('heading', { name: 'Used substitutes · 1' })).toBeTruthy();
  expect(screen.getByRole('heading', { name: 'On the bench · 8' })).toBeTruthy();
  expect(container.querySelector('.bench-list li')?.textContent).toContain('for Chema Andrés');
  expect(container.querySelector('.bench-list li .sub-marker.on')?.textContent).toBe("↑ 60'");
  expect(screen.getByRole('button', { name: /Lewis Dunk.*Assist 23'/ }).querySelector('.badge-assist')).toBeTruthy();
});

it.each(['formation', 'slots', 'partial'] as const)(
  'keeps a readable list when %s data cannot support a pitch',
  (reason) => {
    const squad =
      reason === 'partial'
        ? players.filter((player) => player.name !== 'Lewis Dunk')
        : reason === 'slots'
          ? players.map((player) => ({ ...player, formationPlace: undefined }))
          : players;
    const { container } = renderLineups({ players: squad, formations: reason === 'formation' ? {} : formations });
    expect(container.querySelector('.lineup-pitch')).toBeNull();
    expect(container.querySelector('details')).toBeNull();
    expect(screen.getByRole('heading', { name: 'Goalkeepers' })).toBeTruthy();
    expect(screen.getByText('Maxim De Cuyper')).toBeTruthy();
  },
);

it('uses a singular player count on a team tab', () => {
  renderLineups({
    players: [{ teamId: match.home.id, name: 'Solo Player', position: 'GK', starter: true }],
    formations: {},
  });
  expect(screen.getByRole('tab', { name: /Brighton & Hove Albion 1 player$/ })).toBeTruthy();
});

it('explains an unavailable squad without inventing players or a formation', () => {
  const { container } = renderLineups({ players: [], formations: {} });
  expect(screen.getByText('Lineup unavailable').closest('p')?.textContent).toContain(
    'No lineup was published for this match.',
  );
  expect(screen.getAllByRole('tab').every((tab) => tab.textContent?.includes('No lineup'))).toBe(true);
  expect(container.querySelector('.pitch-player')).toBeNull();
});

it('lists a lineup without starter, shirt or formation metadata once and invents no bench', () => {
  // A provider payload with names and positions only: no starter flag, shirt number or slot.
  const squad = ['G', 'CB', 'CB', 'CB', 'CM', 'CM', 'DM', 'CF', 'CF', 'RW', 'LW'].map((position, index) => ({
    teamId: match.home.id,
    name: `Sparse Player ${index + 1}`,
    position,
  })) as unknown as MatchSummary['players'];
  const { container } = renderLineups({ players: squad, formations: {} });
  expect(container.querySelector('.lineup-pitch')).toBeNull();
  expect(container.querySelector('.bench-list')).toBeNull();
  expect(screen.queryByText('Substitutes')).toBeNull();
  expect(screen.queryByText('Unused substitutes · 11')).toBeNull();
  expect(container.querySelector('.jersey')).toBeNull();
  expect(container.textContent).not.toContain('–');
  for (const { name } of squad) expect(screen.getAllByText(name)).toHaveLength(1);
  expect(screen.getByRole('heading', { name: 'Squad' })).toBeTruthy();
});

it('separates a flagless squad from a flagged bench and its introduced substitute', () => {
  // Home: eleven names plus one bench name, with no starter, shirt or slot metadata at all.
  const sparse = [
    ...['G', 'CB', 'CB', 'CB', 'CM', 'CM', 'DM', 'CF', 'CF', 'RW', 'LW'].map((position, index) => ({
      teamId: match.home.id,
      name: `Sparse Player ${index + 1}`,
      position,
    })),
    { teamId: match.home.id, name: 'Sparse Bench', position: 'CM' },
  ];
  // Away: real starter and substitute flags, one unused substitute, one brought on at 64'.
  const flagged = Array.from({ length: 11 }, (_, index) => ({
    teamId: match.away.id,
    name: `Flagged Starter ${index + 1}`,
    position: index === 0 ? 'G' : index < 5 ? 'CB' : index < 9 ? 'CM' : 'CF',
    starter: true,
    jersey: String(index + 1),
    formationPlace: index + 1,
  }));
  const players = [
    ...sparse,
    ...flagged,
    { teamId: match.away.id, name: 'Flagged Unused', position: 'CM', starter: false, jersey: '21' },
    { teamId: match.away.id, name: 'Flagged Introduced', position: 'CM', starter: false, subbedIn: true, jersey: '18' },
  ] as unknown as MatchSummary['players'];
  const { container } = renderLineups({
    players,
    formations: { [match.away.id]: '4-3-3' },
    substitutions: [
      { teamId: match.away.id, playerIn: 'Flagged Introduced', playerOut: 'Flagged Starter 9', minute: "64'" },
    ],
  });

  // The flagless squad is listed once, with no invented bench beside it.
  expect(screen.getByRole('heading', { name: 'Squad' })).toBeTruthy();
  expect(screen.getByRole('tab', { name: /Brighton & Hove Albion 12 players/ })).toBeTruthy();
  expect(container.querySelector('.bench-list')).toBeNull();
  expect(container.querySelector('.lineup-pitch')).toBeNull();
  for (const player of sparse) expect(screen.getAllByText(player.name)).toHaveLength(1);

  fireEvent.click(screen.getByRole('tab', { name: /Brentford/ }));
  expect(screen.getByRole('heading', { name: 'Used substitutes · 1' })).toBeTruthy();
  expect(screen.getByRole('heading', { name: 'On the bench · 1' })).toBeTruthy();
  const bench = [...container.querySelectorAll('.bench-list li')];
  expect(bench.map((row) => row.querySelector('.bench-name')?.firstChild?.textContent)).toEqual([
    'Flagged Introduced',
    'Flagged Unused',
  ]);
  expect(bench[0].querySelector('.sub-for')?.textContent).toBe('for Flagged Starter 9');
  expect(bench[0].querySelector('.sub-marker.on')?.textContent).toBe("↑ 64'");
  expect(bench[1].classList.contains('is-unused')).toBe(true);
  for (const name of ['Flagged Introduced', 'Flagged Unused']) expect(screen.getAllByText(name)).toHaveLength(1);
  expect(screen.getByRole('group', { name: 'Brentford starting XI at kick-off' })).toBeTruthy();
});

it('keeps mirrored side forwards together behind a central striker in a 3-4-2-1', () => {
  const positions = ['G', 'CB', 'CB', 'CB', 'CM', 'CM', 'CM', 'CM', 'F', 'CF-R', 'CF-L'];
  const squad = positions.map((position, index) => ({
    teamId: match.home.id,
    name: `Player ${index + 1}`,
    position,
    starter: true,
    jersey: String(index + 1),
    formationPlace: index + 1,
  }));
  const { container } = renderLineups({ players: squad, formations: { [match.home.id]: '3-4-2-1' } });
  const rows = [...container.querySelectorAll('.pitch-row')];
  const names = (row: Element) =>
    [...row.querySelectorAll('button')].map((button) => button.getAttribute('aria-label'));
  expect(names(rows[0])).toEqual([expect.stringContaining('Player 9')]);
  expect(names(rows[1])).toEqual([expect.stringContaining('Player 11'), expect.stringContaining('Player 10')]);
});

it('does not mark penalty shootout kicks, own goals, or disallowed goals as match goals', () => {
  const events: MatchSummary['events'] = [
    {
      id: 'shootout',
      minute: "120'",
      period: 5,
      seconds: 7200,
      kind: 'penalty---scored',
      text: 'Converts the penalty.',
      teamId: match.home.id,
      participants: ['Charalambos Kostoulas'],
    },
    {
      id: 'og',
      minute: "30'",
      period: 1,
      seconds: 1800,
      kind: 'own-goal',
      text: 'Own Goal by Lewis Dunk.',
      teamId: match.home.id,
      participants: ['Lewis Dunk'],
    },
    {
      id: 'var-disallowed',
      minute: "55'",
      period: 2,
      seconds: 3300,
      kind: 'goal',
      text: 'Goal! Maxim De Cuyper scores. The goal is disallowed after a VAR review.',
      teamId: match.home.id,
      participants: ['Maxim De Cuyper'],
    },
  ];
  const { container } = renderLineups({ events });
  expect(container.querySelector('.badge-goal')).toBeNull();
  expect(screen.queryByText(/Goal 120'|Goal 30'|Goal 55'/)).toBeNull();
});

it('keeps the inspected player when the store owns the selection', () => {
  const onInspect = vi.fn();
  const onChange = vi.fn();
  const selection = {
    teamId: match.home.id,
    inspectedPlayer: { teamId: match.home.id, name: 'Maxim De Cuyper' },
    onChange,
    onInspect,
  };
  const { container, rerender } = render(
    <MatchLineups match={match} players={players} formations={formations} selection={selection} />,
  );
  // The remembered player is reopened instead of resetting on remount.
  expect(container.querySelector('.pitch-inspection')?.textContent).toContain('Maxim De Cuyper');
  const inspected = container.querySelector('.pitch-player.is-inspected');
  expect(inspected?.getAttribute('aria-pressed')).toBe('true');

  fireEvent.click(screen.getByRole('tab', { name: /Brentford/ }));
  expect(onChange).toHaveBeenCalledWith(match.away.id);

  rerender(<MatchLineups match={match} players={players} formations={formations} selection={selection} />);
  expect(container.querySelector('.pitch-inspection')?.textContent).toContain('Maxim De Cuyper');

  // Selecting someone else replaces the remembered player, and clicking the
  // inspected one again dismisses it.
  fireEvent.click(screen.getByRole('button', { name: /Lewis Dunk/ }));
  expect(onInspect).toHaveBeenLastCalledWith({ teamId: match.home.id, name: 'Lewis Dunk' });
  fireEvent.click(inspected!);
  expect(onInspect).toHaveBeenLastCalledWith(null);
  fireEvent.click(screen.getByRole('button', { name: 'Close player details' }));
  expect(onInspect).toHaveBeenLastCalledWith(null);
});

it('calls the bench unused only once the match is over', () => {
  renderLineups({ match: { ...match, status: 'fulltime' } });
  expect(screen.getByRole('heading', { name: /^Unused substitutes/ })).toBeTruthy();
  expect(screen.queryByRole('heading', { name: /^On the bench/ })).toBeNull();
});

it('renders scored penalties and assists with clear icons and (pen) notation under substitutes', () => {
  const { container } = renderLineups({
    events: [
      {
        id: 'sub-pen',
        minute: "81'",
        period: 2,
        seconds: 4860,
        kind: 'penalty---scored',
        text: 'Goal! Converts penalty.',
        teamId: match.home.id,
        participants: ['Mats Wieffer'],
      },
      {
        id: 'sub-assist',
        minute: "67'",
        period: 2,
        seconds: 4020,
        kind: 'goal',
        text: 'Goal! Assisted by Georginio Rutter.',
        teamId: match.home.id,
        participants: ['Charalambos Kostoulas', 'Georginio Rutter'],
      },
    ],
    substitutions: [
      { teamId: match.home.id, playerIn: 'Georginio Rutter', playerOut: 'Chema Andrés', minute: "56'" },
      { teamId: match.home.id, playerIn: 'Mats Wieffer', playerOut: 'Lewis Dunk', minute: "73'" },
    ],
  });
  const benchRows = [...container.querySelectorAll('.bench-list li')];
  const rutterRow = benchRows.find((row) => row.textContent?.includes('Georginio Rutter'));
  const wiefferRow = benchRows.find((row) => row.textContent?.includes('Mats Wieffer'));
  expect(rutterRow?.querySelector('.note-assist-icon')?.textContent).toBe('A');
  expect(rutterRow?.textContent).toContain("Assist 67'");
  expect(wiefferRow?.querySelector('.football-icon')).toBeTruthy();
  expect(wiefferRow?.textContent).toContain("Goal 81' (pen)");
  expect(wiefferRow?.textContent).not.toContain("Penalty 81'");
});
