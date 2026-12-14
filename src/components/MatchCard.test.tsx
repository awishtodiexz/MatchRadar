// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { Profiler, useCallback, useMemo, useRef, useState } from 'react';
import { MatchAlertsButton, MatchCard, matchAlertView } from './MatchCard';
import { MatchDetails } from './MatchDetails';
import { defaults, mockMatches } from '../test-fixtures/fixtures';
import { openRowAlerts } from '../test-fixtures/rowAlerts';
import type { Settings } from '../types';
import { useApp } from '../store';
import type { LiveTransition, RecentActivity } from '../liveEvents';

vi.mock('../useMatchSummary', () => ({
  useMatchSummary: () => ({ data: null, loading: false, error: null, retry: vi.fn() }),
}));
const originalSave = useApp.getState().save;
afterEach(() => {
  cleanup();
  useApp.setState({ save: originalSave });
});

it('does not promise an imminent kick-off after a confirmed delay', () => {
  const now = new Date('2026-11-14T12:00:00Z');
  const match = { ...mockMatches[2], kickoff: '2026-11-14T12:02:00Z', detail: 'Delayed' };
  render(<MatchCard match={match} settings={defaults} onOpen={() => {}} now={now} />);
  expect(screen.queryByText('Soon')).toBeNull();
  expect(screen.getByText('Delayed')).toBeTruthy();
  expect(screen.getByRole('button', { name: /Match details:/ }).getAttribute('aria-describedby')).toBeTruthy();
});

it('shows an awaiting-update note instead of Soon when a scheduled kickoff is overdue', () => {
  const now = new Date('2026-11-14T12:00:00Z');
  render(
    <MatchCard
      match={{ ...mockMatches[2], kickoff: '2026-11-14T11:50:00Z' }}
      settings={defaults}
      onOpen={() => {}}
      now={now}
    />,
  );
  expect(screen.getByText('Awaiting update')).toBeTruthy();
  expect(screen.queryByText('Soon')).toBeNull();
  const button = screen.getByRole('button', { name: /Match details:/ });
  expect(document.getElementById(button.getAttribute('aria-describedby') ?? '')?.textContent).toContain(
    'awaiting match update',
  );
});

it('offers the same explicit alert choices from the list and details', () => {
  const save = vi.fn().mockResolvedValue(undefined);
  useApp.setState({ save });
  const match = mockMatches[2];
  const { unmount } = render(<MatchCard match={match} settings={defaults} onOpen={() => {}} />);
  openRowAlerts(/More actions:/);
  const menu = screen.getByRole('dialog');
  expect(within(menu).getByRole('button', { name: 'Club default' }).getAttribute('aria-pressed')).toBe('true');
  fireEvent.click(within(menu).getByRole('button', { name: 'On' }));
  expect(save).toHaveBeenCalledWith({
    matchAlerts: { ...defaults.matchAlerts, [match.id]: expect.objectContaining({ enabled: true }) },
  });
  unmount();
  render(
    <MatchDetails
      match={match}
      settings={{ ...defaults, matchAlerts: { [match.id]: { enabled: false, expiresAt: match.kickoff } } }}
      back={() => {}}
    />,
  );
  fireEvent.click(screen.getByRole('button', { name: /Match alerts:/ }));
  expect(screen.getByRole('button', { name: 'Muted' }).getAttribute('aria-pressed')).toBe('true');
  fireEvent.click(screen.getByRole('button', { name: 'Club default' }));
  expect(save).toHaveBeenLastCalledWith({ matchAlerts: {} });
});

it('lets Tab leave the context menu in the pressed direction', () => {
  const next = mockMatches.find((match) => match.id !== mockMatches[2].id) ?? mockMatches[0];
  render(
    <>
      <MatchCard match={mockMatches[2]} settings={defaults} onOpen={() => {}} />
      <MatchCard match={next} settings={defaults} onOpen={() => {}} />
    </>,
  );
  const open = () => {
    fireEvent.contextMenu(screen.getAllByRole('button', { name: /Match details:/ })[0]);
    const menu = screen.getByRole('menu');
    within(menu).getAllByRole('menuitem')[0].focus();
    return menu;
  };
  // Forward Tab dismisses and lands on the first control after the menu: the
  // next card's open button, not document.body and not the card just passed.
  fireEvent.keyDown(within(open()).getAllByRole('menuitem')[0], { key: 'Tab' });
  expect(screen.queryByRole('menu')).toBeNull();
  expect((document.activeElement as HTMLElement | null)?.id).toBe(`match-open-${next.id}`);
  // Shift+Tab dismisses back onto the card control just before the menu.
  fireEvent.keyDown(within(open()).getAllByRole('menuitem')[0], { key: 'Tab', shiftKey: true });
  expect(screen.queryByRole('menu')).toBeNull();
  expect((document.activeElement as HTMLElement | null)?.className).toContain('card-more');
});

it('hides alert controls for completed and cancelled matches', () => {
  const match = mockMatches[2];
  const { rerender } = render(<MatchAlertsButton match={{ ...match, status: 'fulltime' }} settings={defaults} />);
  expect(screen.queryByRole('button', { name: /Match alerts:/ })).toBeNull();
  rerender(<MatchCard match={{ ...match, status: 'cancelled' }} settings={defaults} onOpen={() => {}} />);
  fireEvent.click(screen.getByRole('button', { name: /More actions:/ }));
  expect(screen.getByRole('menuitem', { name: 'Open match details' })).toBeTruthy();
  expect(screen.queryByRole('menuitem', { name: 'Match alerts' })).toBeNull();
});

it('returns keyboard focus to the match details button after using the card menu', () => {
  const match = mockMatches[2];
  render(<MatchCard match={match} settings={defaults} onOpen={vi.fn()} />);
  const details = screen.getByRole('button', { name: /^Match details:/ });
  details.focus();
  fireEvent.contextMenu(details, { clientX: 0, clientY: 0 });
  const menu = screen.getByRole('menu');
  const open = within(menu).getByRole('menuitem', { name: 'Open match details' });
  expect(document.activeElement).toBe(open);
  fireEvent.keyDown(open, { key: 'End' });
  const copy = within(menu).getByRole('menuitem', { name: 'Copy fixture' });
  expect(document.activeElement).toBe(copy);
  fireEvent.keyDown(copy, { key: 'Escape' });
  expect(screen.queryByRole('menu')).toBeNull();
  expect(document.activeElement).toBe(details);
});

it('explains what team defaults mean for this fixture', () => {
  const match = mockMatches[2];
  const { rerender } = render(<MatchAlertsButton match={match} settings={{ ...defaults, favorites: [] }} />);
  fireEvent.click(screen.getByRole('button', { name: /Match alerts:/ }));
  expect(screen.getByText(/No club is followed, so club-default alerts are off\./)).toBeTruthy();
  rerender(
    <MatchAlertsButton
      match={match}
      settings={{
        ...defaults,
        favorites: [match.home.id],
        reminders: false,
        starts: false,
        goals: false,
        halfTime: false,
      }}
    />,
  );
  expect(screen.getByText(/Club alerts are off in Settings/)).toBeTruthy();
  rerender(
    <MatchAlertsButton
      match={match}
      settings={{
        ...defaults,
        favorites: [match.home.id],
        reminders: false,
        starts: false,
        goals: true,
        halfTime: false,
      }}
    />,
  );
  expect(screen.getByText(`Club alerts for ${match.home.name}: goals.`)).toBeTruthy();
});

it('marks all four bell states so silence is never ambiguous', () => {
  const match = mockMatches[2];
  const state = () => screen.getByRole('button', { name: /Match alerts:/ }).getAttribute('data-alert-state');
  const { rerender } = render(<MatchAlertsButton match={match} settings={{ ...defaults, favorites: [] }} />);
  expect(state()).toBe('off');
  rerender(<MatchAlertsButton match={match} settings={{ ...defaults, favorites: [match.home.id], goals: true }} />);
  expect(state()).toBe('team-active');
  const on = { ...defaults, matchAlerts: { [match.id]: { enabled: true, expiresAt: '2099-01-01T00:00:00Z' } } };
  rerender(<MatchAlertsButton match={match} settings={on} />);
  expect(state()).toBe('on');
  const muted = { ...on, matchAlerts: { [match.id]: { enabled: false, expiresAt: '2099-01-01T00:00:00Z' } } };
  rerender(<MatchAlertsButton match={match} settings={muted} />);
  expect(state()).toBe('muted');
});

it('closes the card menu when the match list scrolls or the window resizes', () => {
  const { container } = render(
    <div className="match-list">
      <MatchCard match={mockMatches[2]} settings={defaults} onOpen={() => {}} />
    </div>,
  );
  const open = () => {
    fireEvent.contextMenu(screen.getByRole('button', { name: /Match details:/ }));
    return screen.getByRole('menu');
  };
  const list = container.querySelector('.match-list');
  if (!list) throw new Error('match list missing');

  expect(open()).toBeTruthy();
  fireEvent.scroll(list);
  expect(screen.queryByRole('menu')).toBeNull();

  expect(open()).toBeTruthy();
  fireEvent(window, new Event('resize'));
  expect(screen.queryByRole('menu')).toBeNull();
});

it('does not apply is-long styling to short FT or HT labels when match detail is verbose', () => {
  const { container, rerender } = render(
    <MatchCard
      match={{ ...mockMatches[0], status: 'fulltime', detail: 'Full Time', homeScore: 2, awayScore: 1 }}
      settings={defaults}
      onOpen={() => {}}
    />,
  );
  expect(container.querySelector('.fixture-time')?.classList.contains('is-long')).toBe(false);
  rerender(
    <MatchCard
      match={{ ...mockMatches[0], status: 'halftime', detail: 'Half Time', homeScore: 1, awayScore: 0 }}
      settings={defaults}
      onOpen={() => {}}
    />,
  );
  expect(container.querySelector('.fixture-time')?.classList.contains('is-long')).toBe(false);
});

it('auto-closes the alert menu after saving and announces status', async () => {
  const save = vi.fn().mockResolvedValue(true);
  useApp.setState({ save });
  const match = mockMatches[2];
  render(<MatchAlertsButton match={match} settings={defaults} />);
  const trigger = screen.getByRole('button', { name: /Match alerts:/ });
  fireEvent.click(trigger);
  fireEvent.click(screen.getByRole('button', { name: /^On$/ }));
  expect(await screen.findByText('Match alerts: On.')).toBeTruthy();
  expect(screen.queryByRole('dialog')).toBeNull();
});

it('reads the row from its own visible text so the name cannot drift from the label', () => {
  const { container } = render(<MatchCard match={mockMatches[0]} settings={defaults} onOpen={() => {}} />);
  expect(
    screen.getByRole('button', { name: /^Match details:\s*67′\s*(?:ARS\s*)?Arsenal\s*(?:CHE\s*)?Chelsea\s*2\s*1$/ }),
  ).toBeTruthy();
  const hiddenText = [...container.querySelectorAll('.match-open [aria-hidden="true"]')]
    .map((element) => element.textContent?.trim())
    .filter(Boolean);
  expect(hiddenText).toEqual([]);
  cleanup();
  render(<MatchCard match={mockMatches[2]} settings={defaults} onOpen={() => {}} />);
  expect(
    screen.getByRole('button', { name: /^Match details: .*Manchester City\s*(?:MUN\s*)?Manchester United$/ }),
  ).toBeTruthy();
});

it('spells out an unavailable fixture while the clock column stays compact', () => {
  const postponed = mockMatches[5];
  const { container } = render(<MatchCard match={postponed} settings={defaults} onOpen={() => {}} />);
  const button = screen.getByRole('button', { name: /^Match details: PPD / });
  expect(container.querySelector('.fixture-time')?.textContent).toContain('PPD');
  expect(container.querySelector('.fixture-time span')?.getAttribute('title')).toBe('Postponed');
  expect(document.getElementById(button.getAttribute('aria-describedby') ?? '')?.textContent).toContain('Postponed');
});

it('cues each goal once and never replays one on arrival', () => {
  vi.useFakeTimers();
  try {
    const match = mockMatches[0];
    const change = (seq: number, homeDelta = 1) => ({
      home: homeDelta !== 0,
      away: false,
      seq,
      homeDelta,
      awayDelta: 0,
    });
    const card = (seq: number, homeDelta = 1) => (
      <MatchCard match={match} settings={defaults} onOpen={() => {}} scoreChange={change(seq, homeDelta)} />
    );
    const { container, rerender, unmount } = render(card(1));
    const cues = () => container.querySelectorAll('.scores strong.score-cue');
    expect(cues()).toHaveLength(0);
    expect(container.querySelectorAll('.score-mark')).toHaveLength(1);
    expect(container.querySelectorAll('.just-changed')).toHaveLength(1);
    rerender(card(2));
    expect(cues()).toHaveLength(1);
    expect(cues()[0].getAttribute('data-score-cue')).toBe('2');
    act(() => vi.advanceTimersByTime(240));
    expect(cues()).toHaveLength(0);
    expect(container.querySelectorAll('.just-changed')).toHaveLength(1);
    rerender(card(3));
    expect(cues()).toHaveLength(1);
    expect(cues()[0].getAttribute('data-score-cue')).toBe('3');
    rerender(card(4, -1));
    expect(cues()).toHaveLength(0);
    expect(container.querySelector('.score-mark')?.classList.contains('is-down')).toBe(true);
    expect(container.querySelector('.match-open')?.getAttribute('title')).toMatch(/just corrected/);
    unmount();
    const again = render(card(4, -1));
    expect(again.container.querySelectorAll('.score-cue')).toHaveLength(0);
    expect(again.container.querySelectorAll('.just-changed')).toHaveLength(1);
    expect(again.container.querySelector('.score-mark')?.classList.contains('is-down')).toBe(true);
  } finally {
    vi.useRealTimers();
  }
});

it('keeps a static, non-colour marker instead of a cue under reduced motion', () => {
  const settings = { ...defaults, reducedMotion: true };
  const change = (seq: number) => ({ home: false, away: true, seq, homeDelta: 0, awayDelta: 1 });
  const card = (seq: number) => (
    <MatchCard match={mockMatches[0]} settings={settings} onOpen={() => {}} scoreChange={change(seq)} />
  );
  const { container, rerender } = render(card(1));
  rerender(card(2));
  expect(container.querySelectorAll('.score-cue')).toHaveLength(0);
  const mark = container.querySelector('.scores strong.just-changed .score-mark');
  expect(mark).toBeTruthy();
  expect(mark?.getAttribute('aria-hidden')).toBe('true');
  expect(mark?.querySelector('svg')).toBeTruthy();
});

it('does not paint a just-changed marker on a finished match', () => {
  const ft = { ...mockMatches[0], status: 'fulltime' as const, detail: 'FT' };
  const rising = { home: false, away: true, seq: 5, homeDelta: 0, awayDelta: 1 };
  const { container } = render(<MatchCard match={ft} settings={defaults} onOpen={() => {}} scoreChange={rising} />);
  expect(container.querySelector('.score-changed')).toBeNull();
  expect(container.querySelector('.score-mark')).toBeNull();
  expect(container.querySelector('.match-open')?.getAttribute('title')).toBe('View match details');
});

it('still marks a genuine score correction on a finished match', () => {
  const ft = { ...mockMatches[0], status: 'fulltime' as const, detail: 'FT' };
  const corrected = { home: true, away: false, seq: 6, homeDelta: -1, awayDelta: 0 };
  const { container } = render(<MatchCard match={ft} settings={defaults} onOpen={() => {}} scoreChange={corrected} />);
  expect(container.querySelector('.score-mark')?.classList.contains('is-down')).toBe(true);
  expect(container.querySelector('.match-open')?.getAttribute('title')).toMatch(/just corrected/);
});

it('confirms a copied score inside the row after the menu that asked for it closes', async () => {
  const writeText = vi.fn().mockResolvedValue(undefined);
  const original = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
  try {
    const { container } = render(<MatchCard match={mockMatches[0]} settings={defaults} onOpen={() => {}} />);
    fireEvent.contextMenu(screen.getByRole('button', { name: /Match details:/ }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Copy score' }));
    expect(screen.queryByRole('menu')).toBeNull();
    const note = container.querySelector('.match-note');
    expect(note?.getAttribute('role')).toBe('status');
    expect(note?.getAttribute('aria-live')).toBe('polite');
    await waitFor(() => expect(note?.textContent).toBe('Score copied.'));
    expect(writeText).toHaveBeenCalledWith(expect.stringContaining('Arsenal 2–1 Chelsea'));
  } finally {
    if (original) Object.defineProperty(navigator, 'clipboard', original);
    else Reflect.deleteProperty(navigator, 'clipboard');
  }
});

it('names a missing clipboard and leaves focus on the control that can retry', async () => {
  const original = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
  Reflect.deleteProperty(navigator, 'clipboard');
  try {
    const { container } = render(<MatchCard match={mockMatches[0]} settings={defaults} onOpen={() => {}} />);
    const more = screen.getByRole('button', { name: /More actions:/ });
    fireEvent.click(more);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Copy score' }));
    expect(screen.queryByRole('menu')).toBeNull();
    const note = container.querySelector('.match-note');
    await waitFor(() => expect(note?.textContent).toMatch(/clipboard unavailable/));
    expect(note?.getAttribute('data-tone')).toBe('error');
    expect(document.activeElement).toBe(more);
  } finally {
    if (original) Object.defineProperty(navigator, 'clipboard', original);
  }
});

it('describes the per-match override the way the native delivery works', () => {
  const match = mockMatches[2];
  const { rerender } = render(<MatchAlertsButton match={match} settings={{ ...defaults, fullTime: false }} />);
  fireEvent.click(screen.getByRole('button', { name: /Match alerts:/ }));
  expect(screen.getByText(/Always alert for this match/)).toBeTruthy();
  expect(screen.getByText(/Full-time needs the Full-time result setting/)).toBeTruthy();
  rerender(<MatchAlertsButton match={match} settings={{ ...defaults, fullTime: true }} />);
  expect(screen.getByText(/including full-time/)).toBeTruthy();
  expect(screen.queryByText(/Full-time needs the Full-time result setting/)).toBeNull();
  expect(screen.getByText('No alerts, even for a followed club.')).toBeTruthy();
});

it('says alerts pause while the score is unconfirmed', () => {
  const match = { ...mockMatches[0], scoreStale: true };
  render(<MatchAlertsButton match={match} settings={defaults} />);
  fireEvent.click(screen.getByRole('button', { name: /Match alerts:/ }));
  expect(screen.getByText(/Alerts pause while the score is unconfirmed/)).toBeTruthy();
});

const alertAnswer = () => {
  const dialog = screen.getByRole('dialog');
  return document.getElementById(dialog.getAttribute('aria-describedby') ?? '')?.textContent ?? '';
};

const alertSilent = () => screen.queryByText(/^Silent here:/)?.textContent ?? null;

it('answers whether this match will notify, one event at a time', () => {
  const match = mockMatches[2];
  const opened = (settings: Settings) => {
    cleanup();
    render(<MatchAlertsButton match={match} settings={settings} />);
    const bell = screen.getByRole('button', { name: /^Match alerts:/ });
    const state = bell.getAttribute('data-alert-state');
    fireEvent.click(bell);
    return { state, answer: alertAnswer(), silent: alertSilent() };
  };

  // Club default: a followed club only sends the events whose switch is on.
  expect(
    opened({
      ...defaults,
      favorites: [match.home.id],
      reminders: true,
      starts: false,
      goals: false,
      halfTime: false,
      fullTime: false,
      redCards: false,
    }),
  ).toEqual({
    state: 'team-active',
    answer: 'Will notify you about: Kick-off reminder (15 min before).',
    silent:
      'Silent here: Kick-off, Goals, Half-time score, Full-time result, Red cards — those switches are off in Settings.',
  });

  // Override On: it replaces the club default for reminder, kick-off, goals and half-time, so no
  // club has to be followed, while full-time and red cards still need their own switches.
  expect(
    opened({
      ...defaults,
      favorites: [],
      reminders: false,
      starts: false,
      goals: false,
      halfTime: false,
      fullTime: false,
      redCards: false,
      matchAlerts: { [match.id]: { enabled: true, expiresAt: '2099-01-01T00:00:00Z' } },
    }),
  ).toEqual({
    state: 'on',
    answer: 'Will notify you about: Kick-off reminder (15 min before), Kick-off, Goals, Half-time score.',
    silent: 'Silent here: Full-time result, Red cards — those switches are off in Settings.',
  });

  // Override Muted: nothing survives, whatever the global switches say, so the verdict
  // is the whole answer and no event list is needed.
  expect(
    opened({
      ...defaults,
      favorites: [match.home.id],
      reminders: true,
      starts: true,
      goals: true,
      halfTime: true,
      fullTime: true,
      redCards: true,
      matchAlerts: { [match.id]: { enabled: false, expiresAt: '2099-01-01T00:00:00Z' } },
    }),
  ).toEqual({ state: 'muted', answer: 'Muted for this match: nothing will notify you.', silent: null });

  // A followed club with every switch off, and an unfollowed fixture with no override.
  expect(
    opened({
      ...defaults,
      favorites: [match.home.id],
      reminders: false,
      starts: false,
      goals: false,
      halfTime: false,
      fullTime: false,
      redCards: false,
    }),
  ).toEqual({
    state: 'off',
    answer: 'Every alert switch is off in Settings: nothing will notify you.',
    silent: null,
  });
  expect(
    opened({
      ...defaults,
      favorites: [],
      reminders: true,
      starts: true,
      goals: true,
      halfTime: true,
      fullTime: true,
      redCards: true,
    }),
  ).toEqual({
    state: 'off',
    answer: 'No club is followed and no override is set: nothing will notify you.',
    silent: null,
  });

  // Everything switched on and followed: one sentence, no silent list.
  expect(
    opened({
      ...defaults,
      favorites: [match.home.id],
      reminders: true,
      starts: true,
      goals: true,
      halfTime: true,
      fullTime: true,
      redCards: true,
    }),
  ).toEqual({
    state: 'team-active',
    answer:
      'Will notify you about: Kick-off reminder (15 min before), Kick-off, Goals, Half-time score, Full-time result, Red cards.',
    silent: null,
  });
});

it('describes the alert popover with the resolved answer', () => {
  const match = mockMatches[2];
  render(
    <MatchAlertsButton
      match={match}
      settings={{ ...defaults, favorites: [match.home.id], fullTime: true, redCards: true }}
    />,
  );
  fireEvent.click(screen.getByRole('button', { name: /^Match alerts:/ }));
  expect(alertAnswer()).toBe(
    'Will notify you about: Kick-off reminder (15 min before), Kick-off, Half-time score, Full-time result, Red cards.',
  );
});

it('gives drawn matches equal emphasis while marking winners and beaten clubs on decisive results', () => {
  const draw = mockMatches[4];
  const { container, rerender } = render(<MatchCard match={draw} settings={defaults} onOpen={() => {}} />);
  expect(container.querySelectorAll('.team-line.is-winner')).toHaveLength(0);
  expect(container.querySelectorAll('.team-line.is-beaten')).toHaveLength(0);
  expect(container.querySelectorAll('.scores strong.is-beaten')).toHaveLength(0);

  const decisive = { ...draw, homeScore: 2, awayScore: 0 };
  rerender(<MatchCard match={decisive} settings={defaults} onOpen={() => {}} />);
  const lines = container.querySelectorAll('.team-line');
  expect(lines[0].classList.contains('is-winner')).toBe(true);
  expect(lines[1].classList.contains('is-beaten')).toBe(true);
  const scores = container.querySelectorAll('.scores strong');
  expect(scores[0].classList.contains('is-beaten')).toBe(false);
  expect(scores[1].classList.contains('is-beaten')).toBe(true);
});

it('shows the relative day inside the card when showDate is enabled for a future fixture', () => {
  const now = new Date('2026-11-14T12:00:00Z');
  const { container } = render(
    <MatchCard
      match={{ ...mockMatches[2], kickoff: '2026-11-15T19:45:00Z' }}
      settings={defaults}
      onOpen={() => {}}
      now={now}
      showDate
    />,
  );
  expect(container.querySelector('.fixture-time .kickoff-date')?.textContent).toBe('Tomorrow');
});

it('omits routine FT labels when hideRoutineFt is set while keeping special statuses such as AET', () => {
  const ft = { ...mockMatches[0], status: 'fulltime' as const, detail: 'Full-time', homeScore: 2, awayScore: 1 };
  const { container, rerender } = render(
    <MatchCard match={ft} settings={defaults} onOpen={() => {}} showCompetition hideRoutineFt />,
  );
  expect(container.querySelector('.fixture-time')?.textContent).not.toContain('FT');

  const aet = { ...ft, detail: 'After Extra Time' };
  rerender(<MatchCard match={aet} settings={defaults} onOpen={() => {}} showCompetition hideRoutineFt />);
  expect(container.querySelector('.fixture-time')?.textContent).toContain('AET');
});

// Regression guard for the list-path prop contract: cards receive primitive
// view props (never the whole settings object, never a parent `now`), so an
// unrelated save / Following toggle memo-skips every surviving card, and a
// 30s tick re-renders only the kick-off-time leaf that subscribes to the
// shared clock. Profiler actualDuration is the tell: a memo bailout reports
// ~0ms, a real card render reports measurably more.
type ProfilerLog = Map<string, number[]>;
const recordProfiler =
  (log: ProfilerLog) => (id: string) => (_profilerId: string, phase: string, actualDuration: number) => {
    if (phase === 'mount') return;
    const rows = log.get(id) ?? [];
    rows.push(actualDuration);
    log.set(id, rows);
  };

const noopOpen = () => {};

function CardHarness({
  matches,
  log,
  initialSettings,
}: {
  matches: { key: string; match: (typeof mockMatches)[number] }[];
  log: ProfilerLog;
  initialSettings: Settings;
}) {
  const [settings, setSettings] = useState(initialSettings);
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const getSettings = useCallback(() => settingsRef.current, []);
  const favoriteSet = useMemo(() => new Set(settings.favorites), [settings.favorites]);
  const alertViews = useMemo(() => {
    const views = new Map<string, ReturnType<typeof matchAlertView>>();
    for (const { match } of matches) views.set(match.id, matchAlertView(settings, match));
    return views;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings]);
  const onRender = recordProfiler(log);
  return (
    <>
      <button onClick={() => setSettings({ ...settings, opacity: 42 })}>save-unrelated</button>
      <button onClick={() => setSettings({ ...settings, followedOnly: !settings.followedOnly })}>
        toggle-following
      </button>
      {matches.map(({ key, match }) => {
        const view = alertViews.get(match.id);
        return (
          <Profiler key={key} id={key} onRender={onRender(key)}>
            <MatchCard
              match={match}
              getSettings={getSettings}
              homeFavorite={favoriteSet.has(match.home.id)}
              awayFavorite={favoriteSet.has(match.away.id)}
              timeFormat={settings.timeFormat}
              reducedMotion={settings.reducedMotion}
              alertVisualState={view?.visualState ?? null}
              alertLabel={view?.label ?? null}
              onOpen={noopOpen}
            />
          </Profiler>
        );
      })}
    </>
  );
}

it('keeps completed and live cards out of 30s clock ticks while scheduled countdowns still update', () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-11-14T12:00:00Z'));
  try {
    const completed = mockMatches.find((match) => match.status === 'fulltime')!;
    const live = mockMatches.find((match) => match.status === 'live')!;
    const soon = { ...mockMatches.find((match) => match.status === 'scheduled')!, kickoff: '2026-11-14T12:06:00Z' };
    const log: ProfilerLog = new Map();
    render(
      <CardHarness
        matches={[
          { key: 'done', match: completed },
          { key: 'live', match: live },
          { key: 'soon', match: soon },
        ]}
        log={log}
        initialSettings={defaults}
      />,
    );
    expect(screen.getByText('in 6m')).toBeTruthy();
    log.clear();
    act(() => vi.advanceTimersByTime(30_000));
    expect(screen.getByText('in 5m')).toBeTruthy();
    act(() => vi.advanceTimersByTime(31_000));
    expect(screen.getByText('Soon')).toBeTruthy();
    act(() => vi.advanceTimersByTime(11 * 60_000));
    expect(screen.getByText('Awaiting update')).toBeTruthy();
    // Completed/live cards have no subscribing leaf: zero update commits.
    expect(log.get('done') ?? []).toEqual([]);
    expect(log.get('live') ?? []).toEqual([]);
  } finally {
    vi.useRealTimers();
  }
});

it('does not re-render surviving cards on unrelated settings changes or the Following toggle', () => {
  const completed = mockMatches.find((match) => match.status === 'fulltime')!;
  const live = mockMatches.find((match) => match.status === 'live')!;
  const soon = { ...mockMatches.find((match) => match.status === 'scheduled')!, kickoff: '2999-01-01T00:00:00Z' };
  const matches = [
    ...Array.from({ length: 10 }, (_, index) => ({ key: `done-${index}`, match: completed })),
    ...Array.from({ length: 10 }, (_, index) => ({ key: `live-${index}`, match: live })),
    { key: 'soon', match: soon },
  ];
  const log: ProfilerLog = new Map();
  const settings: Settings = { ...defaults, favorites: [completed.home.id] };
  const { container } = render(<CardHarness matches={matches} log={log} initialSettings={settings} />);
  expect(container.querySelectorAll('.team-line.is-followed').length).toBeGreaterThan(0);

  const totalUpdateMs = () => [...log.values()].flat().reduce((sum, ms) => sum + ms, 0);
  // Warm up once per action so first-commit profiler/JIT overhead is not
  // mistaken for card renders; a bailout commit reports ~0ms actual duration.
  act(() => fireEvent.click(screen.getByText('save-unrelated')));
  log.clear();
  act(() => fireEvent.click(screen.getByText('save-unrelated')));
  expect(totalUpdateMs()).toBeLessThan(2);
  act(() => fireEvent.click(screen.getByText('toggle-following')));
  log.clear();
  act(() => fireEvent.click(screen.getByText('toggle-following')));
  expect(totalUpdateMs()).toBeLessThan(2);
  expect(container.querySelectorAll('.team-line.is-followed').length).toBeGreaterThan(0);
});

const liveClockMatch = mockMatches[0];
const goalActivity: RecentActivity = {
  id: 'activity-goal',
  kind: 'goal',
  side: 'home',
  player: 'Bukayo Saka',
  minute: "67'",
  label: "Goal — Bukayo Saka 67'",
  at: Date.now(),
  isRecentTransition: true,
  tone: 'goal',
};
const goalTransition: LiveTransition = {
  id: 'transition-goal',
  seq: 7,
  matchId: liveClockMatch.id,
  kind: 'goal',
  side: 'home',
  player: 'Bukayo Saka',
  minute: "67'",
  label: "Goal — Bukayo Saka 67'",
  at: Date.now(),
  source: 'scoreboard',
};

const clockTextOf = (container: HTMLElement) => container.querySelector('.fixture-time')?.textContent ?? '';
const cardSummary = () => {
  const button = screen.getByRole('button', { name: /Match details:/ });
  return document.getElementById(button.getAttribute('aria-describedby') ?? '')?.textContent ?? '';
};

it('renders live clocks through matchClock for stoppage, ET HT, PEN, and suspended states', () => {
  const cases: { match: (typeof mockMatches)[number]; expected: string; summary?: string }[] = [
    { match: { ...liveClockMatch, detail: "45'+2'" }, expected: "45+2'" },
    { match: { ...liveClockMatch, detail: "90+4''" }, expected: "90+4'" },
    {
      match: { ...liveClockMatch, status: 'halftime', detail: 'Half-time', period: 3 },
      expected: 'ET HT',
      summary: 'Half-time in extra time',
    },
    { match: { ...liveClockMatch, status: 'halftime', detail: 'Half-time' }, expected: 'HT', summary: 'Half-time' },
    { match: { ...liveClockMatch, detail: 'PEN', period: 5 }, expected: 'PEN' },
    { match: { ...liveClockMatch, status: 'suspended', detail: 'Suspended' }, expected: 'SUSP' },
    { match: { ...liveClockMatch, status: 'postponed', detail: 'Postponed' }, expected: 'PPD' },
    { match: { ...liveClockMatch, status: 'cancelled', detail: 'ABD' }, expected: 'ABD' },
    { match: { ...liveClockMatch, status: 'cancelled', detail: 'Abandoned' }, expected: 'Abandoned' },
  ];
  for (const { match, expected, summary } of cases) {
    const { container } = render(<MatchCard match={match} settings={defaults} onOpen={() => {}} />);
    expect(clockTextOf(container)).toContain(expected);
    if (summary) expect(cardSummary()).toContain(summary);
    cleanup();
  }
  const { container } = render(
    <MatchCard match={{ ...liveClockMatch, detail: "45'+2'" }} settings={defaults} onOpen={() => {}} />,
  );
  expect(container.querySelector('.match-clock')?.textContent).toBe("45+2'");
  expect(cardSummary()).toContain('45 minutes plus 2 minutes of stoppage time');
});

it('marks an estimated minute as estimated and keeps a stale saved score honest', () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-11-14T12:00:00Z'));
  try {
    const estimated = {
      ...liveClockMatch,
      detail: "44'",
      period: 1,
      scoreUpdatedAt: '2026-11-14T11:58:30Z',
    };
    const { container } = render(<MatchCard match={estimated} settings={defaults} onOpen={() => {}} />);
    const clockEl = container.querySelector('.match-clock');
    expect(clockEl?.textContent).toBe("45'");
    expect(clockEl?.classList.contains('is-estimated')).toBe(true);
    expect(container.querySelector('.fixture-time')?.classList.contains('is-estimated')).toBe(true);
    expect(clockEl?.getAttribute('title')).toContain('Estimated clock');
    expect(clockEl?.getAttribute('title')).toContain("44'");
    expect(cardSummary()).toContain('45 minutes, estimated from 44 minutes');
    cleanup();

    const stale = { ...liveClockMatch, scoreStale: true };
    const staleRender = render(<MatchCard match={stale} settings={defaults} onOpen={() => {}} />);
    expect(staleRender.container.querySelector('.saved-tag')?.textContent).toBe('Saved');
    expect(staleRender.container.querySelector('.match-clock')?.getAttribute('title')).toContain('Saved score');
    expect(staleRender.container.querySelector('.fixture-time')?.classList.contains('is-live')).toBe(false);
    expect(cardSummary()).toContain('Saved score');
  } finally {
    vi.useRealTimers();
  }
});

it('keeps new incidents accessible without adding a third line or replaying match history', () => {
  const { container, rerender } = render(
    <MatchCard match={liveClockMatch} settings={defaults} onOpen={() => {}} recentActivity={goalActivity} />,
  );
  expect(cardSummary()).toContain(goalActivity.label);
  expect(container.querySelector('.teams')?.children).toHaveLength(2);
  rerender(
    <MatchCard
      match={liveClockMatch}
      settings={defaults}
      onOpen={() => {}}
      recentActivity={{ ...goalActivity, isRecentTransition: false }}
    />,
  );
  expect(cardSummary()).not.toContain(goalActivity.label);
  expect(container.querySelector('.teams')?.children).toHaveLength(2);
});

it('emphasizes the scoring team for an active goal but suppresses emphasis when highlighting is off', () => {
  const { container, rerender } = render(
    <MatchCard
      match={liveClockMatch}
      settings={defaults}
      onOpen={() => {}}
      recentActivity={goalActivity}
      goalTransition={goalTransition}
    />,
  );
  const article = container.querySelector('.match-card');
  expect(article?.classList.contains('is-goal-active')).toBe(true);
  const lines = container.querySelectorAll('.team-line');
  expect(lines[0].classList.contains('is-scoring-team')).toBe(true);
  expect(lines[1].classList.contains('is-scoring-team')).toBe(false);
  // Mounting with an existing transition must never replay the score cue.
  expect(container.querySelectorAll('.score-cue')).toHaveLength(0);

  rerender(
    <MatchCard
      match={liveClockMatch}
      settings={defaults}
      onOpen={() => {}}
      recentActivity={goalActivity}
      goalTransition={goalTransition}
      liveHighlightEnabled={false}
    />,
  );
  expect(article?.classList.contains('is-goal-active')).toBe(false);
  expect(container.querySelectorAll('.team-line.is-scoring-team')).toHaveLength(0);
  expect(cardSummary()).toContain('Bukayo Saka');
  expect(container.querySelectorAll('.scores strong')[0].textContent).toContain('2');
  expect(container.querySelectorAll('.scores strong')[1].textContent).toContain('1');
});

it('marks the corrected team and card for a disallowed goal transition', () => {
  const disallowed: LiveTransition = {
    ...goalTransition,
    kind: 'goal-disallowed',
    side: 'home',
    label: 'Goal disallowed — Arsenal',
  };
  const { container } = render(
    <MatchCard match={liveClockMatch} settings={defaults} onOpen={() => {}} goalTransition={disallowed} />,
  );
  expect(container.querySelector('.match-card')?.classList.contains('is-correction-active')).toBe(true);
  expect(container.querySelectorAll('.team-line')[0].classList.contains('is-score-corrected')).toBe(true);
  expect(cardSummary()).toContain('Goal disallowed');
});

it('never renders live activity clutter on scheduled, postponed, cancelled, or completed cards', () => {
  const scheduled = mockMatches.find((match) => match.status === 'scheduled')!;
  const completed = mockMatches.find((match) => match.status === 'fulltime')!;
  const postponed = mockMatches.find((match) => match.status === 'postponed')!;
  const cancelled = mockMatches.find((match) => match.status === 'cancelled')!;
  for (const match of [scheduled, completed, postponed, cancelled]) {
    const { container } = render(
      <MatchCard
        match={match}
        settings={defaults}
        onOpen={() => {}}
        recentActivity={goalActivity}
        goalTransition={{ ...goalTransition, matchId: match.id }}
      />,
    );
    expect(container.querySelector('.match-open')?.textContent).not.toContain('Bukayo Saka');
    expect(container.querySelector('.match-card')?.classList.contains('is-goal-active')).toBe(false);
    expect(container.querySelector('.match-card')?.classList.contains('is-correction-active')).toBe(false);
    cleanup();
  }
});

it('keeps a live card with stable activity props out of unrelated commits', () => {
  const log: ProfilerLog = new Map();
  const onRender = recordProfiler(log);
  function ActivityHarness() {
    const [, setTick] = useState(0);
    const getSettings = useCallback(() => defaults, []);
    return (
      <>
        <button onClick={() => setTick((value) => value + 1)}>unrelated-live-save</button>
        <Profiler id="live-activity" onRender={onRender}>
          <MatchCard
            match={liveClockMatch}
            getSettings={getSettings}
            homeFavorite={false}
            awayFavorite={false}
            timeFormat={defaults.timeFormat}
            reducedMotion={defaults.reducedMotion}
            alertVisualState={null}
            alertLabel={null}
            onOpen={noopOpen}
            recentActivity={goalActivity}
            goalTransition={goalTransition}
            liveHighlightEnabled
          />
        </Profiler>
      </>
    );
  }
  render(<ActivityHarness />);
  act(() => fireEvent.click(screen.getByText('unrelated-live-save')));
  log.clear();
  act(() => fireEvent.click(screen.getByText('unrelated-live-save')));
  expect(log.get('live-activity') ?? []).toEqual([]);
});

it('prefers a newer red-card activity over an older NO GOAL transition', () => {
  const now = Date.now();
  const olderDisallowed: LiveTransition = {
    ...goalTransition,
    kind: 'goal-disallowed',
    side: 'home',
    at: now - 120_000,
    label: 'Goal disallowed — Arsenal',
  };
  const newerRed: RecentActivity = {
    id: 'red-after-no-goal',
    kind: 'red-card',
    side: 'away',
    player: 'William Saliba',
    minute: "80'",
    label: 'Red card — William Saliba',
    at: now,
    isRecentTransition: false,
    tone: 'card',
  };
  const { container, rerender } = render(
    <MatchCard
      match={liveClockMatch}
      settings={defaults}
      onOpen={() => {}}
      recentActivity={newerRed}
      goalTransition={olderDisallowed}
    />,
  );
  expect(cardSummary()).not.toContain('Goal disallowed');
  expect(container.querySelector('.match-card')?.classList.contains('is-correction-active')).toBe(false);
  expect(container.querySelectorAll('.team-line')[0].classList.contains('is-score-corrected')).toBe(false);

  // The reverse ordering keeps the newer transition: a fresh NO GOAL beats an older red card.
  rerender(
    <MatchCard
      match={liveClockMatch}
      settings={defaults}
      onOpen={() => {}}
      recentActivity={{ ...newerRed, at: now - 120_000 }}
      goalTransition={{ ...olderDisallowed, at: now }}
    />,
  );
  expect(cardSummary()).toContain('Goal disallowed');
  expect(container.querySelector('.match-card')?.classList.contains('is-correction-active')).toBe(true);
});

it('qualifies an estimated minute in the copied score', async () => {
  const writeText = vi.fn().mockResolvedValue(undefined);
  const original = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
  try {
    const estimated = { ...liveClockMatch, scoreUpdatedAt: new Date(Date.now() - 90_000).toISOString() };
    const { container } = render(<MatchCard match={estimated} settings={defaults} onOpen={() => {}} />);
    fireEvent.contextMenu(screen.getByRole('button', { name: /Match details:/ }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Copy score' }));
    await waitFor(() => expect(container.querySelector('.match-note')?.textContent).toBe('Score copied.'));
    expect(writeText).toHaveBeenCalledWith(expect.stringContaining('Arsenal 2–1 Chelsea'));
    expect(writeText).toHaveBeenCalledWith(expect.stringContaining("68' (est.)"));
  } finally {
    if (original) Object.defineProperty(navigator, 'clipboard', original);
    else Reflect.deleteProperty(navigator, 'clipboard');
  }
});
