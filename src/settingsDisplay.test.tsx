// @vitest-environment jsdom
import { useEffect, useRef, useState } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SettingsPanel } from './components/SettingsPanel';
import { defaults, mockMatches } from './test-fixtures/fixtures';
import type { Settings } from './types';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const section = (name: string) => screen.getByRole('tab', { name });
const group = (name: string) => screen.getByRole('group', { name });
const pressedIn = (name: string) =>
  within(group(name))
    .getAllByRole('button')
    .filter((button) => button.getAttribute('aria-pressed') === 'true')
    .map((button) => button.textContent);

/**
 * The shell owns the preferences, the Escape handler and the focus target that
 * has to survive the panel, so this fixture mirrors that split. Importing App
 * would drag in the feed, the detail view and the native bridge; the display
 * controls only need the settings, a save and a place to send focus afterwards.
 */
function Shell({ initial = defaults, onSave }: { initial?: Settings; onSave?: (patch: Partial<Settings>) => void }) {
  const [settings, setSettings] = useState(initial);
  const [open, setOpen] = useState(false);
  const opener = useRef<HTMLButtonElement>(null);
  const returning = useRef(false);
  const close = () => {
    returning.current = true;
    setOpen(false);
  };
  // Restores the opener once the panel is gone, the way the shell does after Escape.
  useEffect(() => {
    if (open || !returning.current) return;
    opener.current?.focus();
  }, [open]);
  if (!open)
    return (
      <button
        ref={opener}
        onClick={() => {
          returning.current = false;
          setOpen(true);
        }}
      >
        Settings
      </button>
    );
  return (
    <div
      onKeyDown={(event) => {
        // The shell closes on Escape only when the panel leaves it alone.
        if (event.key === 'Escape' && !event.defaultPrevented) close();
      }}
    >
      <SettingsPanel
        settings={settings}
        save={async (patch) => {
          onSave?.(patch);
          setSettings((current) => ({ ...current, ...patch }));
        }}
        back={close}
        matches={mockMatches}
      />
    </div>
  );
}

// jsdom does not synthesise a click from Enter or Space on a focused button, so
// keyboard activation is modelled as focus followed by the click it produces.
const openFromKeyboard = () => {
  const opener = screen.getByRole('button', { name: 'Settings' });
  opener.focus();
  fireEvent.click(opener);
};
const appearanceFromKeyboard = () => {
  const teams = section('Teams');
  teams.focus();
  fireEvent.keyDown(teams, { key: 'ArrowRight' });
};

describe('settings display controls', () => {
  it('opens from the keyboard and reaches the display controls through the tab strip', () => {
    render(<Shell />);
    const opener = screen.getByRole('button', { name: 'Settings' });
    opener.focus();
    expect(document.activeElement).toBe(opener);
    fireEvent.click(opener);
    expect(screen.queryByRole('button', { name: 'Settings' })).toBeNull();
    expect(section('Teams').getAttribute('aria-selected')).toBe('true');

    appearanceFromKeyboard();
    const appearance = section('Appearance');
    expect(document.activeElement).toBe(appearance);
    expect(appearance.getAttribute('aria-selected')).toBe('true');
    expect(section('Teams').tabIndex).toBe(-1);

    const panel = screen.getByRole('tabpanel', { name: 'Appearance' });
    expect(panel.contains(appearance)).toBe(false);
    // The display options, not the panel chrome, are what a keyboard lands on next.
    expect([...panel.querySelectorAll('button')][0]).toBe(within(group('Theme')).getByRole('button', { name: 'Dark' }));
  });

  it('changes a display option from the keyboard, keeps focus on it and shows the new state', async () => {
    const saved = vi.fn();
    render(<Shell onSave={saved} />);
    openFromKeyboard();
    appearanceFromKeyboard();

    const light = within(group('Theme')).getByRole('button', { name: 'Light' });
    light.focus();
    fireEvent.click(light);

    expect(saved).toHaveBeenCalledWith({ theme: 'light' });
    expect(document.activeElement).toBe(light);
    await waitFor(() => expect(light.getAttribute('aria-pressed')).toBe('true'));
    expect(pressedIn('Theme')).toEqual(['Light']);
    expect(document.activeElement).toBe(light);
  });

  it('reports one pressed option per display group for synthetic settings', () => {
    render(
      <Shell
        initial={{ ...defaults, theme: 'system', textSize: 125, timeFormat: '24h', temperatureUnit: 'fahrenheit' }}
      />,
    );
    openFromKeyboard();
    appearanceFromKeyboard();

    expect(pressedIn('Theme')).toEqual(['System']);
    expect(pressedIn('Text size')).toEqual(['125%']);
    expect(pressedIn('Clock format')).toEqual(['24h']);
    expect(pressedIn('Temperature unit')).toEqual(['°F']);
    const opacity = screen.getByRole('slider', { name: 'Panel opacity' });
    expect(opacity.getAttribute('aria-valuetext')).toBe('96 percent background opacity');
  });

  it('collapses a keyboard burst on the opacity slider into one save', () => {
    vi.useFakeTimers();
    const saved = vi.fn();
    render(<Shell onSave={saved} />);
    openFromKeyboard();
    appearanceFromKeyboard();

    const slider = screen.getByRole('slider', { name: 'Panel opacity' }) as HTMLInputElement;
    expect(slider.value).toBe('96');
    slider.focus();
    for (const value of [95, 94, 93, 92]) fireEvent.change(slider, { target: { value } });

    expect(saved).not.toHaveBeenCalled();
    expect(slider.value).toBe('92');
    expect(slider.getAttribute('aria-valuetext')).toBe('92 percent background opacity');

    act(() => {
      vi.advanceTimersByTime(400);
    });
    expect(saved).toHaveBeenCalledTimes(1);
    expect(saved).toHaveBeenCalledWith({ opacity: 92 });
  });

  it('keeps the keyboard opacity change and a sensible focus target when Escape closes the panel', () => {
    vi.useFakeTimers();
    const saved = vi.fn();
    render(<Shell onSave={saved} />);
    openFromKeyboard();
    appearanceFromKeyboard();

    const slider = screen.getByRole('slider', { name: 'Panel opacity' }) as HTMLInputElement;
    slider.focus();
    fireEvent.change(slider, { target: { value: '88' } });
    fireEvent.keyDown(slider, { key: 'Escape' });

    expect(screen.queryByRole('tabpanel')).toBeNull();
    // The shell owns the focus target after the close, and the panel must not take it back.
    const opener = screen.getByRole('button', { name: 'Settings' });
    expect(document.activeElement).toBe(opener);

    act(() => {
      vi.advanceTimersByTime(400);
    });
    expect(saved).toHaveBeenCalledTimes(1);
    expect(saved).toHaveBeenCalledWith({ opacity: 88 });
    expect(document.activeElement).toBe(opener);
  });
});
