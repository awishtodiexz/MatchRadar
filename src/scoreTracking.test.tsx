// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import App from './App';
import { advanceLiveEvents, createLiveEventTracking, projectScoreChanges } from './liveEvents';
import { mockSnapshot } from './test-fixtures/fixtures';
import { useApp } from './store';
import type { Match } from './types';

vi.mock('@tauri-apps/api/core', () => ({ isTauri: () => false, invoke: vi.fn() }));
vi.mock('@tauri-apps/api/event', () => ({ listen: vi.fn().mockResolvedValue(() => {}) }));
vi.mock('@tauri-apps/api/window', () => ({ getCurrentWindow: vi.fn() }));
vi.mock('@tauri-apps/plugin-autostart', () => ({ isEnabled: vi.fn(), disable: vi.fn() }));

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const lifetime = 3 * 60_000;
const match = (id: string, homeScore = 0, awayScore = 0): Match => ({
  ...mockSnapshot.matches[0],
  id,
  homeScore,
  awayScore,
});

describe('score tracking', () => {
  it('projects live-event scoring transitions into the score-change shape', () => {
    const primed = advanceLiveEvents([match('live-events')], createLiveEventTracking(), 0);
    const scored = advanceLiveEvents([match('live-events', 2, 1)], primed, 1000);
    expect(projectScoreChanges(scored, 1000)).toEqual({
      'live-events': { at: 1000, home: true, away: true, seq: 3, homeDelta: 2, awayDelta: 1 },
    });
    expect(projectScoreChanges(scored, 1000 + lifetime)).toEqual({});
  });

  it('preserves scores through a missing snapshot and flags changes after recovery', async () => {
    const snapshot = structuredClone(mockSnapshot);
    useApp.setState({ snapshot, loading: false, error: null });
    await useApp.getState().load();
    vi.useFakeTimers();
    const { container } = render(<App />);
    expect(container.querySelector('.score-changed')).toBeNull();
    act(() => useApp.setState({ snapshot: null, loading: true }));
    act(() => vi.advanceTimersByTime(30_000));
    const recovered = structuredClone(snapshot);
    const live = recovered.matches.find((item) => item.status === 'live' && item.homeScore != null)!;
    live.homeScore! += 1;
    act(() => useApp.setState({ snapshot: recovered, loading: false }));
    const card = container.querySelector(`[data-match-id="${live.id}"]`)!;
    expect(card.classList.contains('score-changed')).toBe(true);
    expect(card.querySelectorAll('.just-changed')).toHaveLength(1);
  });

  it('shows real score changes in App and expires them without another feed update', async () => {
    const snapshot = structuredClone(mockSnapshot);
    useApp.setState({ snapshot, loading: false, error: null });
    await useApp.getState().load();
    vi.useFakeTimers();
    const { container } = render(<App />);
    expect(container.querySelector('.score-changed')).toBeNull();
    const next = structuredClone(snapshot);
    const live = next.matches.find((item) => item.status === 'live' && item.homeScore != null)!;
    live.homeScore! += 1;
    act(() => useApp.setState({ snapshot: next }));
    const card = () => container.querySelector(`[data-match-id="${live.id}"]`)!;
    expect(card().classList.contains('score-changed')).toBe(true);
    expect(card().querySelectorAll('.just-changed')).toHaveLength(1);
    act(() => vi.advanceTimersByTime(lifetime));
    expect(card().classList.contains('score-changed')).toBe(false);
    expect(card().querySelector('.just-changed')).toBeNull();
    act(() => useApp.setState({ snapshot: { ...next, matches: [] } }));
    expect(container.querySelector('.match-card')).toBeNull();
  });
});
