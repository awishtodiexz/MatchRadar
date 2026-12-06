// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useState } from 'react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { StandingsTable } from './StandingsTable';
import type { LeagueTable, StandingsRow } from '../types';

afterEach(cleanup);

const row = (id: string, name: string, rank: number, zone: StandingsRow['zone'] = null): StandingsRow => ({
  team: { id, name, short: name.slice(0, 3).toUpperCase() },
  rank,
  played: 12,
  wins: 9,
  draws: 2,
  losses: 1,
  goalsFor: 28,
  goalsAgainst: 9,
  goalDifference: 19,
  points: 29,
  note: zone ? 'Qualification' : null,
  zone,
});
const table = (over: Partial<LeagueTable> = {}): LeagueTable => ({
  league: 'premierLeague',
  name: 'English Premier League',
  season: '2026-27',
  updatedAt: new Date().toISOString(),
  stale: false,
  error: null,
  rows: [row('359', 'Arsenal', 1, 'ucl'), row('379', 'Burnley', 18, 'relegation')],
  ...over,
});
function TableView(over: Partial<Parameters<typeof StandingsTable>[0]>) {
  const [expandedId, setExpandedId] = useState<string | null>(null);
  return (
    <StandingsTable
      tableLeague="premierLeague"
      onSelectLeague={() => {}}
      table={table()}
      loading={false}
      error={null}
      onRetry={() => {}}
      settings={{ favorites: ['359'] } as Parameters<typeof StandingsTable>[0]['settings']}
      onToggleFollow={() => {}}
      expandedId={expandedId}
      onToggleExpanded={(id) => setExpandedId((previous) => (previous === id ? null : id))}
      {...over}
    />
  );
}
const view = (over: Partial<Parameters<typeof StandingsTable>[0]> = {}) => render(<TableView {...over} />);

describe('league table', () => {
  it('renders every row with its zone class and a legend that names each zone and its ranks', () => {
    const { container } = view();
    expect(container.querySelectorAll('.league-table-row')).toHaveLength(2);
    expect(container.querySelector('.league-table-row.zone-ucl')).toBeTruthy();
    expect(container.querySelector('.league-table-row.zone-relegation')).toBeTruthy();
    const legend = within(screen.getByRole('group', { name: 'Table zones' }));
    expect(legend.getByText('Champions League').textContent).toMatch(/Champions League\s+1$/);
    expect(legend.getByText('Relegation').textContent).toMatch(/Relegation\s+18$/);
  });

  it('names the same zone differently for a Champions League table', () => {
    view({
      tableLeague: 'championsLeague',
      table: table({
        league: 'championsLeague',
        name: 'UEFA Champions League',
        rows: [row('86', 'Real Madrid', 1, 'ucl')],
      }),
    });
    const legend = within(screen.getByRole('group', { name: 'Table zones' }));
    expect(legend.getByText(/Round of 16/)).toBeTruthy();
    expect(legend.queryByText(/^Champions League/)).toBeNull();
  });

  it('gives every column a name a screen reader can read, not a hover-only title', () => {
    const { container } = view();
    const headers = [...container.querySelectorAll('.league-table-head [role="columnheader"]')];
    expect(headers.map((header) => header.textContent)).toHaveLength(6);
    expect(screen.getByRole('columnheader', { name: 'Position' })).toBeTruthy();
    expect(screen.getByRole('columnheader', { name: 'Played' })).toBeTruthy();
    expect(screen.getByRole('columnheader', { name: 'Goal difference' })).toBeTruthy();
    expect(screen.getByRole('columnheader', { name: 'Form, oldest to newest, latest last' })).toBeTruthy();
    expect(screen.getByRole('columnheader', { name: 'Points' })).toBeTruthy();
    expect(container.querySelector('.league-table-head [title]')).toBeNull();
  });

  it('keeps a crest, a full label and a code in every row so the narrow table can trade space', () => {
    const { container } = view();
    const club = container.querySelector('.league-table-row .lt-club') as HTMLElement;
    expect(club.querySelector('.badge')).toBeTruthy();
    expect(club.querySelector('.lt-full')?.textContent).toBe('Arsenal');
    expect(club.querySelector('.lt-short')?.textContent).toBe('ARS');
    const toggle = within(club).getByRole('button', { name: /Arsenal.*breakdown/ });
    expect(toggle.getAttribute('title')).toBe('Arsenal');
  });

  it('says the zone in words beside the colour and states which end of the form is latest', () => {
    const t = table();
    t.rows[0] = { ...t.rows[0], form: ['W', 'D', 'L', 'W', 'W'] };
    const { container } = view({ table: t, matches: [] });
    expect(screen.getByRole('cell', { name: '1 Champions League' })).toBeTruthy();
    const form = screen.getByRole('cell', { name: 'Form W D L W W · oldest first, latest last' });
    expect(form).toBeTruthy();
    expect(container.querySelectorAll('.lt-form .is-latest')).toHaveLength(1);
    expect(container.querySelector('.lt-form .is-latest')?.textContent).toBe('W');
  });

  it('prints a dash and the column words instead of NaN when a provider row is sparse', () => {
    const sparse = {
      ...row('999', 'Sparse FC', 20, null),
      played: undefined,
      goalDifference: undefined,
      points: undefined,
    };
    view({ table: table({ rows: [sparse as unknown as StandingsRow] }) });
    expect(screen.getByRole('cell', { name: 'Played not available' })).toBeTruthy();
    expect(screen.getByRole('cell', { name: 'Goal difference not available' })).toBeTruthy();
    expect(screen.getByRole('cell', { name: 'Points not available' })).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/NaN|undefined/);
  });

  it('always offers the league switch as the single table competition selector', () => {
    const onSelectLeague = vi.fn();
    view({ onSelectLeague });
    const group = within(screen.getByRole('group', { name: 'Table competition' }));
    fireEvent.click(group.getByRole('button', { name: 'Champions League' }));
    expect(onSelectLeague).toHaveBeenCalledWith('championsLeague');
    expect(group.getByRole('button', { name: 'Premier League' }).getAttribute('aria-pressed')).toBe('true');
  });

  it('follows and unfollows a club from its row', () => {
    const onToggleFollow = vi.fn();
    view({ onToggleFollow });
    const followed = screen.getByRole('button', { name: 'Unfollow Arsenal' });
    expect(followed.getAttribute('aria-pressed')).toBe('true');
    expect(followed.getAttribute('data-follow')).toBe('on');
    fireEvent.click(followed);
    expect(onToggleFollow).toHaveBeenCalledWith(expect.objectContaining({ id: '359' }));
  });

  it('shows skeletons while loading, then an honest failure with its reason', () => {
    const { rerender } = view({ table: null, loading: true });
    expect(screen.getByLabelText('Loading table')).toBeTruthy();
    rerender(
      <TableView
        tableLeague="premierLeague"
        onSelectLeague={() => {}}
        table={null}
        loading={false}
        error="HTTP 503"
        onRetry={() => {}}
        settings={undefined}
        onToggleFollow={() => {}}
      />,
    );
    const failure = screen.getByRole('alert');
    expect(within(failure).getByRole('heading', { name: 'Table unavailable' })).toBeTruthy();
    expect(screen.getByText('HTTP 503')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Retry' })).toBeTruthy();
  });

  it('separates an empty table that loaded from a table that failed to load', () => {
    view({ table: table({ rows: [] }) });
    expect(screen.queryByRole('alert')).toBeNull();
    const status = screen.getByRole('status');
    expect(within(status).getByRole('heading', { name: 'No table yet' })).toBeTruthy();
    expect(status.textContent).toContain('English Premier League table appears once');
    expect(status.textContent).toMatch(/Last checked/);
    expect(within(status).getByRole('button', { name: 'Check again' })).toBeTruthy();
    expect(status.className).toContain('is-table-empty');
    expect(status.className).not.toContain('is-warning');
  });

  it('keeps the saved table visible and says why it could not refresh', () => {
    view({ table: table({ stale: true, error: 'Offline' }) });
    expect(screen.getByText(/Saved table/)).toBeTruthy();
    expect(screen.getByText(/Offline/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Retry' })).toBeTruthy();
    expect(within(screen.getByRole('table')).getAllByRole('row')).toHaveLength(3);
  });

  it('prefers full 5-match standings form and marks the rightmost pill as latest', () => {
    const t = table();
    t.rows[0] = { ...t.rows[0], form: ['W', 'D', 'L', 'W', 'W'] };
    const { container } = view({ table: t, matches: [] });
    const pills = [...container.querySelectorAll('.league-table-row:nth-of-type(2) .lt-form i')];
    expect(pills.map((el) => el.textContent)).toEqual(['W', 'D', 'L', 'W', 'W']);
    expect(pills[4].classList.contains('is-latest')).toBe(true);
    expect(pills[0].classList.contains('is-latest')).toBe(false);
  });

  it('fallback form uses the latest five results oldest first', () => {
    const t = table();
    t.rows[0] = { ...t.rows[0], form: [] };
    const matches = [1, 2, 3, 4, 5, 6].map((day) => ({
      id: `m${day}`,
      league: 'premierLeague' as const,
      competition: 'Premier League',
      home: { id: '359', name: 'Arsenal', short: 'ARS' },
      away: { id: '363', name: 'Chelsea', short: 'CHE' },
      homeScore: day % 2,
      awayScore: (day + 1) % 2,
      kickoff: `2026-11-0${day}T15:00:00Z`,
      status: 'fulltime' as const,
      detail: 'FT',
    }));
    const { container } = view({ table: t, matches });
    expect(
      [...container.querySelectorAll('.league-table-row:nth-of-type(2) .lt-form i')].map((el) => el.textContent),
    ).toEqual(['L', 'W', 'L', 'W', 'L']);
  });

  it('expands a club row to show W/D/L, goals in words and a match shortcut without touching follow', () => {
    const onOpenMatch = vi.fn();
    const clubMatch = {
      id: 'm-ars',
      league: 'premierLeague' as const,
      competition: 'Premier League',
      home: { id: '359', name: 'Arsenal', short: 'ARS' },
      away: { id: '363', name: 'Chelsea', short: 'CHE' },
      homeScore: 2,
      awayScore: 1,
      kickoff: '2026-11-30T15:00:00Z',
      status: 'live' as const,
      detail: "64'",
    };
    view({ matches: [clubMatch], onOpenMatch });
    expect(screen.queryByRole('cell', { name: 'Arsenal table breakdown' })).toBeNull();
    const toggle = screen.getByRole('button', { name: /Arsenal.*breakdown/ });
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    const detail = screen.getByRole('cell', { name: 'Arsenal table breakdown' });
    expect(detail.textContent).toContain('9 W');
    expect(detail.textContent).toContain('2 D');
    expect(detail.textContent).toContain('1 L');
    expect(detail.textContent).toContain('28 scored · 9 conceded');
    fireEvent.click(within(detail).getByRole('button', { name: /Live.*Chelsea/ }));
    expect(onOpenMatch).toHaveBeenCalledWith(clubMatch, 'standings-match-359');
  });
});
