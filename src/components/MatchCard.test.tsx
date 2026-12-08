// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { MatchAlertsButton, MatchCard } from './MatchCard';
import { MatchDetails } from './MatchDetails';
import { defaults, mockMatches } from '../test-fixtures/fixtures';
import { openRowAlerts } from '../test-fixtures/rowAlerts';
import type { Settings } from '../types';
import { useApp } from '../store';

vi.mock('../useMatchSummary', () => ({
  useMatchSummary: () => ({ data: null, loading: false, error: null, retry: vi.fn() }),
}));
const originalSave = useApp.getState().save;
afterEach(() => {
  cleanup();
  useApp.setState({ save: originalSave });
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

it('changes the followed team list from match details', () => {
  const save = vi.fn().mockResolvedValue(undefined);
  useApp.setState({ save });
  const match = mockMatches[2];
  const settings = { ...defaults, favorites: [match.home.id] };
  render(<MatchDetails match={match} settings={settings} back={() => {}} />);
  fireEvent.click(screen.getByRole('button', { name: `Unfollow ${match.home.name}` }));
  expect(save).toHaveBeenLastCalledWith(expect.objectContaining({ favorites: [] }));
  fireEvent.click(screen.getByRole('button', { name: `Follow ${match.away.name}` }));
  expect(save).toHaveBeenLastCalledWith(expect.objectContaining({ favorites: [match.home.id, match.away.id] }));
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
    act(() => vi.advanceTimersByTime(620));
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
