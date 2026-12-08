// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { useState } from 'react';
import { CompetitionPicker, SingleCompetitionPicker } from './CompetitionPicker';
import { LEAGUES } from '../leagues';
import type { Competition, CompetitionSelection, CompetitionView } from '../types';

afterEach(cleanup);

function ControlledPicker({
  initial,
  onChange,
  disabled = false,
  compact = false,
}: {
  initial: CompetitionView;
  onChange?: (next: CompetitionSelection) => void;
  disabled?: boolean;
  compact?: boolean;
}) {
  const [value, setValue] = useState<CompetitionView>(initial);
  return (
    <CompetitionPicker
      value={value}
      onChange={(next) => {
        setValue(next);
        onChange?.(next);
      }}
      disabled={disabled}
      compact={compact}
    />
  );
}

const setup = (value: CompetitionView, onChange = vi.fn(), { disabled = false, compact = false } = {}) => {
  render(<ControlledPicker initial={value} onChange={onChange} disabled={disabled} compact={compact} />);
  return screen.getByRole('button', { name: /^Competition:/ });
};

describe('competition picker (multi-select)', () => {
  it('lists All competitions at the top followed by every registry league, without the legacy combined option', () => {
    const trigger = setup('premierLeague');
    expect(trigger.getAttribute('aria-haspopup')).toBe('listbox');
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
    expect(trigger.textContent).toContain('Premier League');

    fireEvent.click(trigger);
    expect(trigger.getAttribute('aria-expanded')).toBe('true');
    const listbox = screen.getByRole('listbox', { name: 'Competition' });
    expect(listbox.getAttribute('aria-multiselectable')).toBe('true');
    expect(
      within(listbox)
        .getAllByRole('option')
        .map((option) => option.getAttribute('aria-label')),
    ).toEqual(['All competitions', ...LEAGUES.map((league) => league.name)]);
    expect(within(listbox).queryByRole('option', { name: 'Premier League + Champions League' })).toBeNull();
    expect(within(listbox).getByRole('option', { name: 'Premier League' }).getAttribute('aria-selected')).toBe('true');
    expect(within(listbox).getByRole('option', { name: 'All competitions' }).getAttribute('aria-selected')).toBe(
      'false',
    );
  });

  it('keeps the dropdown open while toggling individual competitions and closes when clicking outside', () => {
    const onChange = vi.fn();
    const trigger = setup('premierLeague', onChange);
    fireEvent.click(trigger);

    // Add Champions League -> 2 leagues, dropdown stays open
    fireEvent.click(screen.getByRole('option', { name: 'Champions League' }));
    expect(onChange).toHaveBeenLastCalledWith(['premierLeague', 'championsLeague']);
    expect(screen.getByRole('listbox', { name: 'Competition' })).toBeTruthy();
    expect(trigger.querySelector('.competition-trigger-label')?.textContent).toBe('2 leagues');

    // Add La Liga -> 3 leagues, dropdown stays open
    fireEvent.click(screen.getByRole('option', { name: 'La Liga' }));
    expect(onChange).toHaveBeenLastCalledWith(['premierLeague', 'championsLeague', 'laLiga']);
    expect(trigger.querySelector('.competition-trigger-label')?.textContent).toBe('3 leagues');

    // Select All competitions -> 'all', trigger displays 'All leagues'
    fireEvent.click(screen.getByRole('option', { name: 'All competitions' }));
    expect(onChange).toHaveBeenLastCalledWith('all');
    expect(trigger.querySelector('.competition-trigger-label')?.textContent).toBe('All leagues');

    // Clicking outside closes the dropdown
    fireEvent.mouseDown(document.body);
    expect(screen.queryByRole('listbox')).toBeNull();
  });

  it('prevents an accidental empty selection when only one competition is selected', () => {
    const onChange = vi.fn();
    const trigger = setup('premierLeague', onChange);
    fireEvent.click(trigger);

    const pl = screen.getByRole('option', { name: 'Premier League' });
    expect(pl.getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(pl);
    expect(onChange).not.toHaveBeenCalled();
    expect(pl.getAttribute('aria-selected')).toBe('true');
  });

  it('migrates legacy combined selection ("both") to Premier League + Champions League', () => {
    const trigger = setup('both', vi.fn(), { compact: true });
    expect(trigger.querySelector('.competition-trigger-label')?.textContent).toBe('2 leagues');
    fireEvent.click(trigger);
    expect(screen.getByRole('option', { name: 'Premier League' }).getAttribute('aria-selected')).toBe('true');
    expect(screen.getByRole('option', { name: 'Champions League' }).getAttribute('aria-selected')).toBe('true');
    expect(screen.getByRole('option', { name: 'La Liga' }).getAttribute('aria-selected')).toBe('false');
  });

  it('supports keyboard navigation through options and Escape to dismiss', () => {
    const onChange = vi.fn();
    const trigger = setup('premierLeague', onChange);
    fireEvent.keyDown(trigger, { key: 'ArrowDown' });
    const listbox = screen.getByRole('listbox', { name: 'Competition' });
    const all = within(listbox).getByRole('option', { name: 'All competitions' });
    const pl = within(listbox).getByRole('option', { name: 'Premier League' });
    const ucl = within(listbox).getByRole('option', { name: 'Champions League' });
    const last = within(listbox).getByRole('option', { name: LEAGUES[LEAGUES.length - 1].name });
    expect(document.activeElement).toBe(pl);

    fireEvent.keyDown(pl, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(ucl);
    fireEvent.keyDown(ucl, { key: 'End' });
    expect(document.activeElement).toBe(last);
    fireEvent.keyDown(last, { key: 'Home' });
    expect(document.activeElement).toBe(all);
    fireEvent.keyDown(all, { key: 'Escape' });
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it('shows compact labels for single, multi, and all selections and suppresses tooltip while open', () => {
    for (const [league, label] of [
      ['laLiga', 'La Liga'],
      ['bundesliga', 'Bundesliga'],
      ['serieA', 'Serie A'],
      ['ligue1', 'Ligue 1'],
    ] as const) {
      const trigger = setup(league, vi.fn(), { compact: true });
      expect(trigger.querySelector('.competition-trigger-label')?.textContent).toBe(label);
      expect(trigger.getAttribute('title')).toBe(`${label} · filter competitions`);
      fireEvent.click(trigger);
      expect(trigger.getAttribute('title')).toBeNull();
      fireEvent.mouseDown(document.body);
      expect(trigger.getAttribute('title')).toBe(`${label} · filter competitions`);
      cleanup();
    }
  });
});

describe('single competition picker (Table tab)', () => {
  it('lists every registry league without checkboxes or All competitions and closes on select', () => {
    const onChange = vi.fn();
    render(<SingleCompetitionPicker value="premierLeague" onChange={onChange} ariaLabel="Table competition" />);
    const trigger = screen.getByRole('button', { name: 'Table competition: Premier League' });
    fireEvent.click(trigger);

    const listbox = screen.getByRole('listbox', { name: 'Table competition' });
    expect(listbox.getAttribute('aria-multiselectable')).toBeNull();
    expect(within(listbox).queryByRole('option', { name: 'All competitions' })).toBeNull();
    expect(
      within(listbox)
        .getAllByRole('option')
        .map((o) => o.getAttribute('aria-label')),
    ).toEqual(LEAGUES.map((league) => league.name));
    expect(listbox.querySelector('.competition-checkbox')).toBeNull();

    fireEvent.click(within(listbox).getByRole('option', { name: 'Serie A' }));
    expect(onChange).toHaveBeenCalledWith('serieA' satisfies Competition);
    expect(screen.queryByRole('listbox')).toBeNull();
  });
});
