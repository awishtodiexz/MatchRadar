// @vitest-environment jsdom
import { cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { Badge, clearImageFailureCache } from './WidgetUi';
import { useApp } from '../store';
import { crestCandidates } from '../teams';
import { mockSnapshot } from '../test-fixtures/fixtures';

afterEach(() => {
  cleanup();
  clearImageFailureCache();
  vi.unstubAllGlobals();
});

function settingsTheme(theme: 'dark' | 'light' | 'system') {
  useApp.setState({
    snapshot: {
      ...structuredClone(mockSnapshot),
      settings: { ...mockSnapshot.settings, theme },
    },
  });
}

function stubSystemDarkScheme() {
  const listeners = new Set<(event: unknown) => void>();
  const query = {
    matches: false,
    addEventListener: vi.fn((_: string, listener: (event: unknown) => void) => listeners.add(listener)),
    removeEventListener: vi.fn((_: string, listener: (event: unknown) => void) => listeners.delete(listener)),
  };
  const matchMedia = vi.fn(() => query);
  vi.stubGlobal('matchMedia', matchMedia);
  return { matchMedia, query };
}

it('does not query or watch the system color scheme when the user chose a fixed theme', () => {
  settingsTheme('dark');
  const { matchMedia } = stubSystemDarkScheme();
  render(<Badge team={mockSnapshot.matches[0].home} />);
  expect(matchMedia).not.toHaveBeenCalled();
  expect(document.querySelector('.badge img')).toBeTruthy();
});

it('shares one system color scheme listener across repeated crests', () => {
  settingsTheme('system');
  const { matchMedia, query } = stubSystemDarkScheme();
  render(
    <>
      <Badge team={mockSnapshot.matches[0].home} />
      <Badge team={mockSnapshot.matches[0].away} />
      <Badge team={mockSnapshot.matches[1].home} />
    </>,
  );
  expect(matchMedia).toHaveBeenCalledTimes(1);
  expect(query.addEventListener).toHaveBeenCalledTimes(1);
});

it('does not retry a crest URL that already failed in this session', () => {
  settingsTheme('dark');
  const team = mockSnapshot.matches[0].home;
  const first = render(<Badge team={team} />);
  const image = document.querySelector<HTMLImageElement>('.badge img');
  expect(image).toBeTruthy();
  const failedSrc = image!.getAttribute('src');
  expect(failedSrc).toBe(crestCandidates(team, 'dark')[0]);
  fireEvent.error(image!);
  first.unmount();

  render(<Badge team={team} />);
  const retry = document.querySelector<HTMLImageElement>('.badge img');
  expect(retry?.getAttribute('src')).toBe(crestCandidates(team, 'dark')[1]);
  expect(retry?.getAttribute('src')).not.toBe(failedSrc);
});
