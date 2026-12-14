// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { formatStatisticValue, MatchStats } from './MatchStats';
import { mockSnapshot } from '../test-fixtures/fixtures';
import type { MatchSummary } from '../useMatchSummary';

type Statistic = MatchSummary['statistics'][number];
const match = mockSnapshot.matches[0];
const stat = (teamId: string, name: string, value: string, label = name): Statistic => ({
  teamId,
  name,
  label,
  value,
});
const pair = (name: string, home: string, away: string, label = name): Statistic[] => [
  stat(match.home.id, name, home, label),
  stat(match.away.id, name, away, label),
];
const renderStats = (statistics: Statistic[]) => render(<MatchStats match={match} statistics={statistics} />);

afterEach(cleanup);

it.each([
  ['passPct', '0.815', '81.5%'],
  ['passPct', '81.5%', '81.5%'],
  ['passPct', '81.5', '81.5%'],
  ['passPct', '1', '100%'],
  ['passPct', '0', '0%'],
  ['possessionPct', '58.2', '58.2%'],
  ['possessionPct', '1', '1%'],
  ['possessionPct', '0.5', '0.5%'],
])('formats %s value %s with the right percentage scale', (name, value, expected) => {
  expect(formatStatisticValue(name, stat(match.home.id, name, value))).toBe(expected);
});

it('matches fractional percentage precision across both sides of a row', () => {
  expect(
    formatStatisticValue('passPct', stat(match.home.id, 'passPct', '80'), stat(match.away.id, 'passPct', '82.9')),
  ).toBe('80.0%');
});

it('keeps non-percentage units and missing values distinct', () => {
  expect(formatStatisticValue('ppda', stat(match.home.id, 'ppda', '7.2'))).toBe('7.2');
  expect(formatStatisticValue('ppda', stat(match.home.id, 'ppda', '7'))).toBe('7.0');
  expect(formatStatisticValue('expectedGoals', stat(match.home.id, 'expectedGoals', '2.20'))).toBe('2.20');
  expect(formatStatisticValue('expectedGoals', undefined)).toBe('—');
});

it('formats expected-goals metrics to two decimals and counts without a stray .0', () => {
  expect(formatStatisticValue('expectedGoals', stat(match.home.id, 'expectedGoals', '2.2'))).toBe('2.20');
  expect(formatStatisticValue('expectedGoals', stat(match.home.id, 'expectedGoals', '2'))).toBe('2.00');
  expect(formatStatisticValue('expectedGoals', stat(match.home.id, 'expectedGoals', '0'))).toBe('0.00');
  expect(formatStatisticValue('expectedGoalsNonPenalty', stat(match.home.id, 'expectedGoalsNonPenalty', '1.4'))).toBe(
    '1.40',
  );
  expect(formatStatisticValue('expectedGoalsOnTarget', stat(match.home.id, 'expectedGoalsOnTarget', '2.72'))).toBe(
    '2.72',
  );
  expect(formatStatisticValue('expectedAssists', stat(match.home.id, 'expectedAssists', '0.8'))).toBe('0.80');
  expect(formatStatisticValue('totalShots', stat(match.home.id, 'totalShots', '5.0'))).toBe('5');
  expect(formatStatisticValue('totalShots', stat(match.home.id, 'totalShots', '0'))).toBe('0');
  expect(formatStatisticValue('wonCorners', stat(match.home.id, 'wonCorners', '7.00'))).toBe('7');
});

it('shows unavailable placeholders as a dash instead of echoing them or inventing zero', () => {
  for (const bad of ['', ' ', 'N/A', '-', '–', '—', 'null', 'NaN', '--']) {
    expect(formatStatisticValue('totalShots', stat(match.home.id, 'totalShots', bad)), JSON.stringify(bad)).toBe('—');
  }
  expect(formatStatisticValue('passPct', stat(match.home.id, 'passPct', 'N/A%'))).toBe('—');
  expect(formatStatisticValue('expectedGoals', stat(match.home.id, 'expectedGoals', ''))).toBe('—');
  // Genuine zeros stay honest zeros.
  expect(formatStatisticValue('totalShots', stat(match.home.id, 'totalShots', '0'))).toBe('0');
  expect(formatStatisticValue('passPct', stat(match.home.id, 'passPct', '0%'))).toBe('0%');
});

it.each([
  ['totalShots', '0', '0', '0%', '0%'],
  ['totalShots', '0', '4', '0%', '100%'],
  ['totalShots', '21', '13', '61.76%', '38.24%'],
  ['totalShots', '1', '999', '0.1%', '99.9%'],
  ['yellowCards', '1', '3', '25%', '75%'],
  ['redCards', '0', '1', '0%', '100%'],
  ['redCards', '1', '1', '50%', '50%'],
  ['wonCorners', '5', '5', '50%', '50%'],
  ['expectedGoals', '2.2', '0.8', '73.33%', '26.67%'],
  ['expectedGoals', '0', '0', '0%', '0%'],
  ['passPct', '84.8%', '83.4%', '50.42%', '49.58%'],
  ['passPct', '0%', '10%', '0%', '100%'],
  ['possessionPct', '48.4%', '51.6%', '48.4%', '51.6%'],
])('normalizes %s comparison bars for %s against %s', (name, home, away, homeWidth, awayWidth) => {
  const { container } = renderStats(pair(name, home, away));
  expect(container.querySelector<HTMLElement>('.bar-home')?.style.width).toBe(homeWidth);
  expect(container.querySelector<HTMLElement>('.bar-away')?.style.width).toBe(awayWidth);
});

it('shows red cards in Key when a card was issued and keeps 0-0 in Discipline', () => {
  renderStats([...pair('yellowCards', '2', '1'), ...pair('redCards', '0', '0'), ...pair('totalShots', '9', '6')]);
  expect(screen.getByRole('row', { name: /Yellow cards/ })).toBeTruthy();
  expect(screen.queryByRole('row', { name: /Red cards/ })).toBeNull();
  fireEvent.change(screen.getByRole('combobox', { name: 'Statistic category' }), { target: { value: 'Discipline' } });
  const redRow = screen.getByRole('row', { name: /Red cards/ });
  expect(redRow.querySelector('.comparison-bar')).toBeTruthy();
});

it('does not invent a comparison when either side is missing or negative', () => {
  const missing = renderStats([stat(match.home.id, 'expectedGoals', '2.03')]);
  expect(missing.container.querySelector('.stat-bar')).toBeNull();
  const missingRow = screen.getByRole('row', { name: /Expected goals/ });
  expect(missingRow.textContent).toBe('2.03Expected goals (xG)— not available');
  expect(missingRow.querySelector('.stat-value-away')?.querySelector('.sr-only')?.textContent).toBe(' not available');
  cleanup();
  const negative = renderStats(pair('goalsPrevented', '-0.4', '0.7'));
  expect(negative.container.querySelector('.stat-bar')).toBeNull();
});

it('renders invalid live values as unavailable with no bar, while genuine zeros stay visible', () => {
  const invalid = renderStats(pair('expectedGoals', 'N/A', '1.2'));
  expect(invalid.container.querySelector('.stat-bar')).toBeNull();
  const invalidRow = screen.getByRole('row', { name: /Expected goals/ });
  expect(invalidRow.querySelector('.stat-value-home')?.textContent).toBe('— not available');
  expect(invalidRow.querySelector('.stat-value-away')?.textContent).toBe('1.20');
  expect(invalidRow.querySelector('.stat-value-home')?.className).toContain('is-missing');
  cleanup();

  renderStats(pair('totalShots', '0', '0'));
  const zeroRow = screen.getByRole('row', { name: /Shots/ });
  expect(zeroRow.textContent).toBe('0Shots0');
  expect(zeroRow.querySelector('.stat-bar')).toBeTruthy();
  expect(zeroRow.querySelectorAll('i')).toHaveLength(2);
});

it('defaults to Key and keeps uncatalogued source metrics in All', () => {
  renderStats([
    ...pair('expectedGoals', '2.03', '1.08'),
    ...pair('providerOnlyMetric', '8', '5', 'Provider-only metric'),
  ]);
  expect(screen.getByRole('button', { name: 'Key' }).getAttribute('aria-pressed')).toBe('true');
  expect(screen.queryByRole('row', { name: /Provider-only metric/ })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'All (2)' }));
  expect(screen.getByRole('row', { name: /Provider-only metric/ })).toBeTruthy();
});

it('keeps the total count accessible but visually de-emphasized', () => {
  renderStats([...pair('expectedGoals', '2.03', '1.08'), ...pair('providerOnlyMetric', '8', '5')]);
  const all = screen.getByRole('button', { name: 'All (2)' });
  expect(all.textContent).toBe('All (2)');
  expect(all.querySelector('.stats-count')).toBeTruthy();
});

it('uses an explicit accessible explanation instead of a dotted abbreviation', () => {
  const { container } = renderStats(pair('expectedGoals', '2.03', '1.08'));
  expect(container.querySelector('abbr')).toBeNull();
  const explain = screen.getByRole('button', { name: 'Explain Expected goals (xG)' });
  expect(explain.getAttribute('aria-expanded')).toBe('false');
  fireEvent.click(explain);
  expect(explain.getAttribute('aria-expanded')).toBe('true');
  expect(screen.getByText(/quality of shots a team takes/)).toBeTruthy();
  fireEvent.keyDown(explain, { key: 'Escape' });
  expect(explain.getAttribute('aria-expanded')).toBe('false');
  expect(screen.queryByText(/quality of shots a team takes/)).toBeNull();
});

it('does not highlight either side for equal corners or higher fouls and cards', () => {
  const { container } = renderStats([
    ...pair('wonCorners', '5', '5'),
    ...pair('foulsCommitted', '9', '4'),
    ...pair('redCards', '2', '1'),
  ]);
  expect(container.querySelectorAll('.stat-value.is-leading')).toHaveLength(0);
  expect(container.querySelectorAll('.bar-home.is-leading, .bar-away.is-leading')).toHaveLength(0);
  const corners = screen.getByRole('row', { name: /Corners/ });
  expect(corners.querySelector<HTMLElement>('.comparison-bar')?.dataset.scale).toBe('share');
  expect(corners.querySelector<HTMLElement>('.bar-home')?.style.width).toBe('50%');
  expect(corners.querySelector<HTMLElement>('.bar-away')?.style.width).toBe('50%');
  const fouls = screen.getByRole('row', { name: /Fouls/ });
  expect(fouls.querySelector<HTMLElement>('.bar-home')?.style.width).toBe('69.23%');
  expect(fouls.querySelector<HTMLElement>('.bar-away')?.style.width).toBe('30.77%');
});

it('preserves home and away column order regardless of source order', () => {
  renderStats([stat(match.away.id, 'totalShots', '13', 'Shots'), stat(match.home.id, 'totalShots', '21', 'Shots')]);
  expect(screen.getByRole('row', { name: /Shots/ }).textContent).toBe('21Shots13');
});

it('draws possession and pass completion as one split bar meeting at the pair share', () => {
  const { container } = renderStats([...pair('possessionPct', '63%', '37%'), ...pair('passPct', '86.2%', '74.5%')]);
  const [possessionBar, passBar] = container.querySelectorAll<HTMLElement>('.comparison-bar');
  expect(possessionBar.classList.contains('is-split')).toBe(true);
  expect(possessionBar.dataset.scale).toBe('share');
  expect(possessionBar.dataset.winner).toBe('none');
  expect(possessionBar.querySelector<HTMLElement>('.bar-home')?.style.width).toBe('63%');
  expect(possessionBar.querySelector<HTMLElement>('.bar-away')?.style.width).toBe('37%');
  expect(passBar.className).toBe(possessionBar.className);
  expect(passBar.dataset.winner).toBe('home');
  expect(passBar.querySelector<HTMLElement>('.bar-home')?.style.width).toBe('53.64%');
  expect(passBar.querySelector<HTMLElement>('.bar-away')?.style.width).toBe('46.36%');
});
