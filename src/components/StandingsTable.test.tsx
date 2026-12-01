// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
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
const view = (over: Partial<Parameters<typeof StandingsTable>[0]> = {}) =>
  render(
    <StandingsTable
      tableLeague="premierLeague"
      onSelectLeague={() => {}}
      table={table()}
      loading={false}
      error={null}
      onRetry={() => {}}
      settings={{ favorites: ['359'] } as Parameters<typeof StandingsTable>[0]['settings']}
      onToggleFollow={() => {}}
      {...over}
    />,
  );

describe('league table', () => {
  it('renders every row with its zone class and a legend for the zones present', () => {
    const { container } = view();
    expect(container.querySelectorAll('.league-table-row')).toHaveLength(2);
    expect(container.querySelector('.league-table-row.zone-ucl')).toBeTruthy();
    expect(container.querySelector('.league-table-row.zone-relegation')).toBeTruthy();
    const legend = within(screen.getByLabelText('Table zones'));
    expect(legend.getByText('Champions League')).toBeTruthy();
    expect(legend.getByText('Relegation')).toBeTruthy();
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
    const legend = within(screen.getByLabelText('Table zones'));
    expect(legend.getByText('Round of 16')).toBeTruthy();
    expect(legend.queryByText('Champions League')).toBeNull();
  });

  it('always offers the league switch as the single table competition selector', () => {
    const onSelectLeague = vi.fn();
    view({ onSelectLeague });
    const group = within(screen.getByRole('group', { name: 'Standings competition' }));
    fireEvent.click(group.getByRole('button', { name: 'Champions League' }));
    expect(onSelectLeague).toHaveBeenCalledWith('championsLeague');
    expect(group.getByRole('button', { name: 'Premier League' }).getAttribute('aria-pressed')).toBe('true');
  });

  it('follows and unfollows a club from its row', () => {
    const onToggleFollow = vi.fn();
    const { container } = view({ onToggleFollow });
    const followed = container.querySelector('.league-table-row.zone-ucl button') as HTMLButtonElement;
    expect(followed.getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(followed);
    expect(onToggleFollow).toHaveBeenCalledWith(expect.objectContaining({ id: '359' }));
  });

  it('shows skeletons while loading, then an honest failure with its reason', () => {
    const { rerender } = view({ table: null, loading: true });
    expect(screen.getByLabelText('Loading standings')).toBeTruthy();
    rerender(
      <StandingsTable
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
    expect(screen.getByRole('alert')).toBeTruthy();
    expect(screen.getByText('HTTP 503')).toBeTruthy();
  });

  it('keeps the saved table visible and says why it could not refresh', () => {
    view({ table: table({ stale: true, error: 'Offline' }) });
    expect(screen.getByText(/Saved table/)).toBeTruthy();
    expect(screen.getByText(/Offline/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Retry' })).toBeTruthy();
    expect(within(screen.getByRole('table')).getAllByRole('row')).toHaveLength(3);
  });
});
