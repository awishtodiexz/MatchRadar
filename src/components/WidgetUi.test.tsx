// @vitest-environment jsdom
import { cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import {
  Badge,
  CompetitionMark,
  EmptyState,
  EventRow,
  RedCardMark,
  SegmentedControl,
  SkeletonRows,
  clearImageFailureCache,
} from './WidgetUi';
import { OverviewCard } from './OverviewCard';
import { ScoreLine } from './ScoreLine';
import { useApp } from '../store';
import { competitionLogoCandidates, crestCandidates } from '../teams';
import type { Match } from '../types';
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

it('scales three-letter fallback initials down so they stay inside the badge', () => {
  settingsTheme('dark');
  render(<Badge team={{ id: 'custom', name: 'Longname United', short: 'ABCD' }} />);
  const initials = document.querySelector<HTMLElement>('.badge-initials');
  expect(initials?.textContent).toBe('ABC');
  expect(initials?.dataset.chars).toBe('3');
  expect(initials?.style.transform).toContain('0.72');
  expect(initials?.style.maxWidth).toBe('100%');
});

it('condenses two-letter codes less than three-letter codes', () => {
  settingsTheme('dark');
  render(<Badge team={{ id: 'custom', name: 'Two Letter', short: 'AB' }} />);
  expect(document.querySelector<HTMLElement>('.badge-initials')?.style.transform).toContain('0.88');
});

it('leaves a non-decorative badge exposed so callers can read its code in context', () => {
  settingsTheme('dark');
  render(<Badge team={{ id: 'custom', name: 'Longname United', short: 'LON' }} decorative={false} />);
  const badge = document.querySelector('.badge')!;
  expect(badge.hasAttribute('aria-hidden')).toBe(false);
  expect(badge.textContent).toBe('LON');
});

it('drops the loaded crest state when the theme (and candidate) changes', () => {
  settingsTheme('dark');
  const team = mockSnapshot.matches[0].home;
  const { rerender } = render(<Badge team={team} />);
  const image = document.querySelector<HTMLImageElement>('.badge img')!;
  fireEvent.load(image);
  expect(image.classList.contains('is-loaded')).toBe(true);
  settingsTheme('light');
  rerender(<Badge team={team} />);
  const next = document.querySelector<HTMLImageElement>('.badge img')!;
  expect(next.getAttribute('src')).toBe(crestCandidates(team, 'light')[0]);
  expect(next.classList.contains('is-loaded')).toBe(false);
});

it('inverts the dark-ink UCL starball when only the light variant remains on a dark theme', () => {
  settingsTheme('dark');
  const { container } = render(<CompetitionMark league="championsLeague" />);
  const mark = container.querySelector<HTMLElement>('.league-mark');
  expect(mark?.classList.contains('on-dark')).toBe(true);
  expect(mark?.dataset.crestTheme).toBe('dark');
  const image = container.querySelector<HTMLImageElement>('.league-mark img')!;
  expect(image.getAttribute('src')).toBe(competitionLogoCandidates('championsLeague', 'dark')[0]);
  expect(image.dataset.variant).toBe('dark');
  expect(image.style.filter).toBe('');
  fireEvent.error(image);
  const fallback = container.querySelector<HTMLImageElement>('.league-mark img')!;
  expect(fallback.getAttribute('src')).toBe(competitionLogoCandidates('championsLeague', 'dark')[1]);
  expect(fallback.dataset.variant).toBe('light');
  expect(fallback.style.filter).toContain('invert(1)');
});

it('darkens the white-silhouette competition mark when only the dark variant remains on a light theme', () => {
  settingsTheme('light');
  const { container } = render(<CompetitionMark league="championsLeague" />);
  const image = container.querySelector<HTMLImageElement>('.league-mark img')!;
  expect(image.getAttribute('src')).toBe(competitionLogoCandidates('championsLeague', 'light')[0]);
  fireEvent.error(image);
  const fallback = container.querySelector<HTMLImageElement>('.league-mark img')!;
  expect(fallback.dataset.variant).toBe('dark');
  expect(fallback.style.filter).toContain('brightness(0.35)');
});

it('lifts (without inverting) other light competition marks that fall back on a dark theme', () => {
  settingsTheme('dark');
  const { container } = render(<CompetitionMark league="premierLeague" />);
  fireEvent.error(container.querySelector('.league-mark img')!);
  const fallback = container.querySelector<HTMLImageElement>('.league-mark img')!;
  expect(fallback.style.filter).toContain('brightness(1.55)');
  expect(fallback.style.filter).not.toContain('invert');
});

it('renders the all-competitions glyph without an image', () => {
  settingsTheme('dark');
  const { container } = render(<CompetitionMark league="all" />);
  expect(container.querySelector('.league-mark')?.getAttribute('aria-label')).toBe('All competitions');
  expect(container.querySelector('.league-mark img')).toBeNull();
});

function matchWithCards(redCards: Match['redCards']): Match {
  const base = mockSnapshot.matches[0];
  return {
    ...structuredClone(base),
    home: { id: '1', name: 'Home FC', short: 'HOM' },
    away: { id: '2', name: 'Away FC', short: 'AWY' },
    redCards,
  };
}

it('shows a single red card as a clean unnumbered mark', () => {
  const { container } = render(<RedCardMark match={matchWithCards({ home: 1, away: 0 })} side="home" />);
  const mark = container.querySelector<HTMLElement>('.red-card-mark')!;
  expect(mark.textContent).toBe('');
  expect(mark.dataset.count).toBe('1');
  expect(mark.getAttribute('aria-hidden')).toBe('true');
  expect(mark.getAttribute('title')).toBe('Home FC: 1 red card');
});

it('shows the count for multiple red cards and can announce them on request', () => {
  const match = matchWithCards({ home: 0, away: 2 });
  const { container, rerender } = render(<RedCardMark match={match} side="away" />);
  expect(container.querySelector('.red-card-mark')?.textContent).toBe('2');
  rerender(<RedCardMark match={match} side="away" announce />);
  const announced = container.querySelector<HTMLElement>('.red-card-mark')!;
  expect(announced.getAttribute('role')).toBe('img');
  expect(announced.getAttribute('aria-label')).toBe('Away FC: 2 red cards');
  expect(announced.hasAttribute('aria-hidden')).toBe(false);
});

it('renders nothing without red cards and ignores invalid counts', () => {
  const { container, rerender } = render(<RedCardMark match={matchWithCards(null)} side="home" />);
  expect(container.querySelector('.red-card-mark')).toBeNull();
  rerender(<RedCardMark match={matchWithCards({ home: -2, away: 0 })} side="home" />);
  expect(container.querySelector('.red-card-mark')).toBeNull();
});

it('renders clamped skeleton rows inside a polite loading status', () => {
  const { container, rerender } = render(<SkeletonRows rows={2} label="Loading table" />);
  expect(container.querySelectorAll('.skeleton-row')).toHaveLength(2);
  expect(container.querySelector('.skeletons')?.getAttribute('aria-label')).toBe('Loading table');
  rerender(<SkeletonRows rows={99} />);
  expect(container.querySelectorAll('.skeleton-row')).toHaveLength(12);
});

it('renders neutral and warning empty states with their actions', () => {
  const { container, rerender } = render(
    <EmptyState title="No matches" description="Nothing scheduled." action={<button type="button">Retry</button>} />,
  );
  expect(container.querySelector('.empty-state')?.getAttribute('role')).toBe('status');
  expect(container.querySelector('h2')?.textContent).toBe('No matches');
  expect(container.querySelector('.empty-actions button')?.textContent).toBe('Retry');
  rerender(<EmptyState title="Table unavailable" tone="warning" />);
  expect(container.querySelector('.empty-state')?.getAttribute('role')).toBe('alert');
  expect(container.querySelector('.empty-state')?.classList.contains('is-warning')).toBe(true);
});

it('renders a segmented control with pressed state, change and disabled options', () => {
  const onChange = vi.fn();
  const { container } = render(
    <SegmentedControl
      label="Theme"
      value="dark"
      onChange={onChange}
      options={[
        { value: 'dark', label: 'Dark' },
        { value: 'light', label: 'Light', disabled: true },
      ]}
    />,
  );
  const buttons = container.querySelectorAll<HTMLButtonElement>('.segmented-control button');
  expect(buttons[0].getAttribute('aria-pressed')).toBe('true');
  expect(buttons[1].disabled).toBe(true);
  fireEvent.click(buttons[0]);
  expect(onChange).toHaveBeenCalledWith('dark');
});

it('keeps an explicit overview card label verbatim and renders note, count and info slots', () => {
  const { container } = render(
    <OverviewCard title="Key moments" label="Key moments" note="Full time" count={9} info={<span>i</span>}>
      Body
    </OverviewCard>,
  );
  const section = container.querySelector('section')!;
  expect(section.getAttribute('aria-label')).toBe('Key moments');
  expect(container.querySelector('.ov-card-count')?.textContent).toBe('9');
  expect(container.querySelector('.ov-card-head-main')?.textContent).toContain('i');
  expect(container.querySelector('.ov-card-note')?.textContent).toBe('Full time');
});

it('keeps a distinct overview card label, honours heading level and renders actions', () => {
  const { container } = render(
    <OverviewCard title="Standings" label="Relevant standings" headingLevel={2} actions={<span>Act</span>}>
      Body
    </OverviewCard>,
  );
  const section = container.querySelector('section')!;
  expect(section.getAttribute('aria-label')).toBe('Relevant standings');
  expect(container.querySelector('h2')).toBeTruthy();
  expect(container.querySelector('.ov-card-actions')?.textContent).toBe('Act');
});

it('reads a score line as “home to away” while keeping its visible text unchanged', () => {
  const { container } = render(<ScoreLine home={2} away={1} />);
  const line = container.querySelector<HTMLElement>('.score-line')!;
  expect(line.getAttribute('role')).toBe('img');
  expect(line.getAttribute('aria-label')).toBe('2 to 1');
  expect(line.dataset.hasScore).toBe('true');
  expect(line.style.fontVariantNumeric).toBe('tabular-nums');
  expect(line.textContent).toBe('2 – 1');
});

it('announces missing scores in words instead of bare dashes', () => {
  const { container, rerender } = render(<ScoreLine home={null} away={null} />);
  expect(container.querySelector('.score-line')?.getAttribute('aria-label')).toBe('No score yet');
  expect(container.querySelectorAll('.score-number')[0].textContent).toBe('–');
  expect(container.querySelector('.score-line')?.getAttribute('data-has-score')).toBe('false');
  rerender(<ScoreLine home={undefined} away={1} />);
  expect(container.querySelector('.score-line')?.getAttribute('aria-label')).toBe('not available to 1');
});

it('renders an event row with explicit side and density', () => {
  const { container } = render(
    <ul>
      <EventRow density="summary" side="away" className="goal" title="Goal" aria-label="55 minute goal">
        <time className="event-row__minute">55'</time>
      </EventRow>
    </ul>,
  );
  const row = container.querySelector<HTMLElement>('.event-row')!;
  expect(row.tagName).toBe('LI');
  expect(row.classList.contains('event')).toBe(true);
  expect(row.classList.contains('goal')).toBe(true);
  expect(row.dataset.eventSide).toBe('away');
  expect(row.dataset.eventDensity).toBe('summary');
  expect(row.title).toBe('Goal');
  expect(row.getAttribute('aria-label')).toBe('55 minute goal');
  expect(row.querySelector('time')?.textContent).toBe("55'");
});

it('shows and announces a shootout tally when one is supplied', () => {
  const { container } = render(<ScoreLine home={1} away={1} shootout={{ home: 4, away: 3 }} />);
  expect(container.querySelector('.score-shootout')?.textContent).toBe('(4–3 pens)');
  expect(container.querySelector('.score-line')?.getAttribute('aria-label')).toBe('1 to 1, 4 to 3 on penalties');
});
