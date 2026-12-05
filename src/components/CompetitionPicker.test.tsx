// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { CompetitionPicker } from './CompetitionPicker';
import type { CompetitionView } from '../types';

afterEach(cleanup);

const setup = (value: CompetitionView, onChange = vi.fn(), { disabled = false, compact = false } = {}) => {
  render(<CompetitionPicker value={value} onChange={onChange} disabled={disabled} compact={compact} />);
  return screen.getByRole('button', { name: /^Competition:/ });
};

describe('competition picker', () => {
  it('opens a scalable listbox popover with the active competition selected', () => {
    const trigger = setup('premierLeague');
    expect(trigger.getAttribute('aria-haspopup')).toBe('listbox');
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
    expect(trigger.textContent).toContain('Premier League');

    fireEvent.click(trigger);
    expect(trigger.getAttribute('aria-expanded')).toBe('true');
    const listbox = screen.getByRole('listbox', { name: 'Competition' });
    expect(
      within(listbox)
        .getByRole('option', { name: /Premier League/ })
        .getAttribute('aria-selected'),
    ).toBe('true');
    expect(
      within(listbox)
        .getByRole('option', { name: /Champions League/ })
        .getAttribute('aria-selected'),
    ).toBe('false');
    expect(
      within(listbox)
        .getByRole('option', { name: /Both competitions/ })
        .getAttribute('aria-selected'),
    ).toBe('false');
  });

  it('reports the chosen competition and closes the popover', () => {
    const onChange = vi.fn();
    const trigger = setup('premierLeague', onChange);
    fireEvent.click(trigger);
    fireEvent.click(screen.getByRole('option', { name: /Champions League/ }));
    expect(onChange).toHaveBeenCalledWith('championsLeague');
    expect(screen.queryByRole('listbox')).toBeNull();

    fireEvent.click(trigger);
    fireEvent.click(screen.getByRole('option', { name: /Both competitions/ }));
    expect(onChange).toHaveBeenCalledWith('both');
  });

  it('supports keyboard navigation through options and Escape to dismiss', () => {
    const onChange = vi.fn();
    const trigger = setup('premierLeague', onChange);
    fireEvent.keyDown(trigger, { key: 'ArrowDown' });
    const listbox = screen.getByRole('listbox', { name: 'Competition' });
    const pl = within(listbox).getByRole('option', { name: /Premier League/ });
    const ucl = within(listbox).getByRole('option', { name: /Champions League/ });
    const all = within(listbox).getByRole('option', { name: /Both competitions/ });
    expect(document.activeElement).toBe(pl);

    fireEvent.keyDown(pl, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(ucl);
    fireEvent.keyDown(ucl, { key: 'End' });
    expect(document.activeElement).toBe(all);
    fireEvent.keyDown(all, { key: 'Home' });
    expect(document.activeElement).toBe(pl);
    fireEvent.keyDown(pl, { key: 'Escape' });
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it('shows compact short labels while preserving full accessible name and one combined-competitions mark', () => {
    const trigger = setup('both', vi.fn(), { compact: true });
    expect(screen.getByRole('button', { name: 'Competition: Both competitions (PL+UCL)' })).toBe(trigger);
    expect(trigger.querySelector('.competition-trigger-label')?.textContent).toBe('PL+UCL');
    expect(trigger.querySelectorAll('.competition-trigger-mark svg')).toHaveLength(1);
    expect(trigger.querySelector('.mark-pair')).toBeNull();
  });
});
