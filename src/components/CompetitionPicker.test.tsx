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

describe('competition picker filtered state and reset', () => {
  it('marks a subset selection as filtered and All competitions as unfiltered', () => {
    const single = setup('premierLeague');
    expect(single.classList.contains('is-filtered')).toBe(true);
    expect(single.getAttribute('data-filtered')).toBe('true');

    cleanup();
    const legacyBoth = setup('both');
    expect(legacyBoth.classList.contains('is-filtered')).toBe(true);
    expect(legacyBoth.querySelector('.competition-trigger-label')?.textContent).toBe('2 leagues');

    cleanup();
    const all = setup('all');
    expect(all.classList.contains('is-filtered')).toBe(false);
    expect(all.getAttribute('data-filtered')).toBeNull();
    expect(all.querySelector('.competition-trigger-label')?.textContent).toBe('All leagues');
  });

  it('resets a subset to All competitions in one click from the menu', () => {
    const onChange = vi.fn();
    const trigger = setup(['premierLeague', 'laLiga'], onChange);
    fireEvent.click(trigger);
    expect(trigger.classList.contains('is-filtered')).toBe(true);

    fireEvent.click(screen.getByRole('option', { name: 'All competitions' }));
    expect(onChange).toHaveBeenLastCalledWith('all');
    expect(trigger.querySelector('.competition-trigger-label')?.textContent).toBe('All leagues');
    expect(trigger.classList.contains('is-filtered')).toBe(false);
    expect(screen.getByRole('option', { name: 'All competitions' }).getAttribute('aria-selected')).toBe('true');
  });

  it('marks All competitions aria-disabled while it is already selected', () => {
    const onChange = vi.fn();
    const trigger = setup('all', onChange);
    fireEvent.click(trigger);
    const all = screen.getByRole('option', { name: 'All competitions' });
    expect(all.getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(all);
    expect(onChange).not.toHaveBeenCalled();
  });

  it('does not open when disabled', () => {
    const onChange = vi.fn();
    const trigger = setup('premierLeague', onChange, { disabled: true });
    expect((trigger as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(trigger);
    fireEvent.keyDown(trigger, { key: 'ArrowDown' });
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(onChange).not.toHaveBeenCalled();
  });
});

describe('competition picker keyboard edges', () => {
  it('opens with ArrowUp focused on the last option and wraps around at both ends', () => {
    const trigger = setup('premierLeague');
    fireEvent.keyDown(trigger, { key: 'ArrowUp' });
    const last = screen.getByRole('option', { name: 'Ligue 1' });
    const first = screen.getByRole('option', { name: 'All competitions' });
    expect(document.activeElement).toBe(last);

    fireEvent.keyDown(last, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(first);
    fireEvent.keyDown(first, { key: 'ArrowUp' });
    expect(document.activeElement).toBe(last);
  });

  it('activates the focused option with Enter and Space while staying open', () => {
    const onChange = vi.fn();
    const trigger = setup('premierLeague', onChange);
    fireEvent.keyDown(trigger, { key: 'ArrowDown' });

    fireEvent.keyDown(screen.getByRole('option', { name: 'Champions League' }), { key: 'Enter' });
    expect(onChange).toHaveBeenLastCalledWith(['premierLeague', 'championsLeague']);
    expect(screen.getByRole('listbox', { name: 'Competition' })).toBeTruthy();

    fireEvent.keyDown(screen.getByRole('option', { name: 'La Liga' }), { key: ' ' });
    expect(onChange).toHaveBeenLastCalledWith(['premierLeague', 'championsLeague', 'laLiga']);
    expect(screen.getByRole('listbox', { name: 'Competition' })).toBeTruthy();
  });

  it('closes on Tab and returns focus to the trigger instead of losing it with the menu', () => {
    const trigger = setup('premierLeague');
    fireEvent.keyDown(trigger, { key: 'ArrowDown' });
    const pl = screen.getByRole('option', { name: 'Premier League' });
    expect(document.activeElement).toBe(pl);

    fireEvent.keyDown(pl, { key: 'Tab' });
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(document.activeElement).toBe(trigger);

    fireEvent.keyDown(trigger, { key: 'ArrowDown' });
    fireEvent.keyDown(screen.getByRole('option', { name: 'Premier League' }), { key: 'Tab', shiftKey: true });
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it('closes on a document-level Escape even when focus has left the options', () => {
    const trigger = setup('premierLeague');
    fireEvent.click(trigger);
    expect(screen.getByRole('listbox', { name: 'Competition' })).toBeTruthy();

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it('clamps the menu inside a 320px viewport', () => {
    const originalWidth = window.innerWidth;
    const originalHeight = window.innerHeight;
    const rect = (overrides: Partial<DOMRect>) =>
      ({
        x: 0,
        y: 0,
        width: 0,
        height: 0,
        top: 0,
        left: 0,
        bottom: 0,
        right: 0,
        toJSON: () => ({}),
        ...overrides,
      }) as DOMRect;
    const spy = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      if (this.classList.contains('competition-trigger'))
        return rect({ top: 40, bottom: 68, left: 250, right: 390, width: 140, height: 28 });
      if (this.classList.contains('competition-menu'))
        return rect({ top: 0, left: 0, right: 228, bottom: 280, width: 228, height: 280 });
      return rect({});
    });
    Object.defineProperty(window, 'innerWidth', { value: 320, configurable: true });
    Object.defineProperty(window, 'innerHeight', { value: 460, configurable: true });
    try {
      const trigger = setup('premierLeague');
      fireEvent.click(trigger);
      const listbox = screen.getByRole('listbox', { name: 'Competition' }) as HTMLElement;
      // Anchor right edge is past the viewport; the menu must shift left to 320 - 228 - 12.
      expect(listbox.style.left).toBe('80px');
      expect(listbox.style.top).toBe('74px');
      expect(Number.parseFloat(listbox.style.left) + 228).toBeLessThanOrEqual(320 - 12);
    } finally {
      spy.mockRestore();
      Object.defineProperty(window, 'innerWidth', { value: originalWidth, configurable: true });
      Object.defineProperty(window, 'innerHeight', { value: originalHeight, configurable: true });
    }
  });
});

describe('single competition picker keyboard edges', () => {
  const renderSingle = (onChange = vi.fn()) => {
    render(<SingleCompetitionPicker value="premierLeague" onChange={onChange} ariaLabel="Table competition" />);
    return {
      onChange,
      trigger: screen.getByRole('button', { name: 'Table competition: Premier League' }),
    };
  };

  it('opens with ArrowUp on the last league and wraps with ArrowDown', () => {
    const { trigger } = renderSingle();
    fireEvent.keyDown(trigger, { key: 'ArrowUp' });
    const last = screen.getByRole('option', { name: 'Ligue 1' });
    expect(document.activeElement).toBe(last);
    fireEvent.keyDown(last, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(screen.getByRole('option', { name: 'Premier League' }));
  });

  it('selects with Enter and Space, closes, and returns focus to the trigger', () => {
    const { onChange, trigger } = renderSingle();
    fireEvent.keyDown(trigger, { key: 'ArrowDown' });
    fireEvent.keyDown(screen.getByRole('option', { name: 'Champions League' }), { key: 'Enter' });
    expect(onChange).toHaveBeenCalledWith('championsLeague');
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(document.activeElement).toBe(trigger);

    fireEvent.keyDown(trigger, { key: 'ArrowDown' });
    const ligue1 = screen.getByRole('option', { name: 'Ligue 1' });
    fireEvent.keyDown(ligue1, { key: 'End' });
    expect(document.activeElement).toBe(ligue1);
    fireEvent.keyDown(ligue1, { key: ' ' });
    expect(onChange).toHaveBeenLastCalledWith('ligue1');
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it('closes on Tab and Escape returning focus to the trigger', () => {
    const { trigger } = renderSingle();
    fireEvent.keyDown(trigger, { key: 'ArrowDown' });
    fireEvent.keyDown(screen.getByRole('option', { name: 'Premier League' }), { key: 'Tab' });
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(document.activeElement).toBe(trigger);

    fireEvent.keyDown(trigger, { key: 'ArrowDown' });
    fireEvent.keyDown(screen.getByRole('option', { name: 'Premier League' }), { key: 'Escape' });
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });
});
