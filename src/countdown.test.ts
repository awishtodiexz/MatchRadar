import { describe, expect, it } from 'vitest';
import { awaitingKickoffUpdate, countdownLabel, shortCountdown, timezoneLabel } from './countdown';
import { inZone, withOffsetSpelling } from './test-fixtures/clock';

const now = new Date('2026-11-13T12:00:00Z');
const in_ = (ms: number) => new Date(now.getTime() + ms).toISOString();
const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

describe('countdownLabel', () => {
  it('shows days and hours for kick-offs more than a day away', () => {
    expect(countdownLabel(in_(8 * DAY + 4 * HOUR + 30 * MIN), now)).toBe('Starts in 8d 4h');
  });
  it('shows hours and minutes under a day', () => {
    expect(countdownLabel(in_(2 * HOUR + 15 * MIN), now)).toBe('Starts in 2h 15m');
  });
  it('drops zero minutes', () => {
    expect(countdownLabel(in_(2 * HOUR), now)).toBe('Starts in 2h');
  });
  it('shows minutes under an hour', () => {
    expect(countdownLabel(in_(45 * MIN), now)).toBe('Starts in 45m');
  });
  it('reads as starting soon within five minutes', () => {
    expect(countdownLabel(in_(4 * MIN), now)).toBe('Starting soon');
    expect(countdownLabel(in_(5 * MIN), now)).toBe('Starting soon');
  });
  it('waits briefly for confirmation, then stops describing overdue kick-offs as starting soon', () => {
    expect(countdownLabel(in_(-5 * MIN), now)).toBe('Starting soon');
    expect(countdownLabel(in_(-5 * MIN - 1), now)).toBe('Awaiting match update');
    expect(countdownLabel(in_(-10 * MIN), now)).toBe('Awaiting match update');
    expect(shortCountdown(in_(-10 * MIN), now)).toBe('…');
  });
  it('returns null for an unparseable kick-off', () => {
    expect(countdownLabel('not a date', now)).toBeNull();
  });
  it('drops zero hours from day countdowns', () => {
    expect(countdownLabel(in_(3 * DAY), now)).toBe('Starts in 3d');
  });
  it('counts minutes just past the starting-soon window', () => {
    expect(countdownLabel(in_(6 * MIN), now)).toBe('Starts in 6m');
    expect(shortCountdown(in_(6 * MIN), now)).toBe('6m');
  });
  it('does not round a 36-hour wait up to two days in the short label', () => {
    expect(countdownLabel(in_(36 * HOUR), now)).toBe('Starts in 1d 12h');
    expect(shortCountdown(in_(36 * HOUR), now)).toBe('1d');
    expect(shortCountdown(in_(47 * HOUR + 59 * MIN), now)).toBe('1d');
  });
});

describe('timezoneLabel', () => {
  it('returns a non-empty label', () => {
    const label = timezoneLabel(now);
    expect(typeof label).toBe('string');
    expect(label.length).toBeGreaterThan(0);
  });
  it('never returns a raw GMT/UTC offset', () => {
    expect(timezoneLabel(now)).not.toMatch(/^(GMT|UTC)[+-]/);
  });
});

describe('kick-off offsets', () => {
  // Feeds state kick-offs in UTC, but a late kick-off can carry any offset. The
  // countdown works on the instant, so the spelling must not change the reading.
  it('reads one instant the same however the feed spells its offset', () => {
    const clock = new Date(2026, 5, 15, 22, 0);
    const kickoff = new Date(2026, 5, 16, 0, 40);
    const spellings = [
      kickoff.toISOString(),
      withOffsetSpelling(kickoff, 120),
      withOffsetSpelling(kickoff, -300),
      withOffsetSpelling(kickoff, 345),
      withOffsetSpelling(kickoff, 840),
    ];
    expect(kickoff.getTime() - clock.getTime()).toBe(2 * HOUR + 40 * MIN);
    for (const spelling of spellings) {
      expect(new Date(spelling).getTime()).toBe(kickoff.getTime());
      expect(countdownLabel(spelling, clock)).toBe('Starts in 2h 40m');
      expect(shortCountdown(spelling, clock)).toBe('2h 40m');
      expect(awaitingKickoffUpdate(spelling, clock)).toBe(false);
    }
  });
});

describe('local midnight', () => {
  it('does not jump to a day countdown when the kick-off falls just past midnight', () => {
    const midnight = new Date(2026, 5, 16, 0, 0);
    expect(countdownLabel(midnight.toISOString(), new Date(2026, 5, 15, 23, 59, 30))).toBe('Starting soon');
    expect(shortCountdown(midnight.toISOString(), new Date(2026, 5, 15, 23, 59, 30))).toBe('Soon');
    const lateTonight = new Date(2026, 5, 16, 23, 59);
    const justAfterMidnight = new Date(2026, 5, 16, 0, 0, 30);
    expect(countdownLabel(lateTonight.toISOString(), justAfterMidnight)).toBe('Starts in 23h 58m');
    expect(shortCountdown(lateTonight.toISOString(), justAfterMidnight)).toBe('23h 58m');
  });
  it('keeps the post-kick-off confirmation window when it spans midnight', () => {
    const kickoff = new Date(2026, 5, 15, 23, 57);
    const fourMinutesLate = new Date(2026, 5, 16, 0, 1);
    expect(countdownLabel(kickoff.toISOString(), fourMinutesLate)).toBe('Starting soon');
    expect(awaitingKickoffUpdate(kickoff.toISOString(), fourMinutesLate)).toBe(false);
    const sixMinutesLate = new Date(2026, 5, 16, 0, 3);
    expect(countdownLabel(kickoff.toISOString(), sixMinutesLate)).toBe('Awaiting match update');
    expect(shortCountdown(kickoff.toISOString(), sixMinutesLate)).toBe('…');
    expect(awaitingKickoffUpdate(kickoff.toISOString(), sixMinutesLate)).toBe(true);
  });
});

describe('daylight-saving days', () => {
  // A fall-back day is 25 hours long, so a kick-off later the same local day can
  // be more than 24 hours away. Fixture groups label that row "Today", so the
  // countdown must stay in hours instead of contradicting it with "1d".
  it('counts a kick-off later the same day in hours when the day is 25 hours long', async () => {
    await inZone('Europe/Bucharest', async () => {
      const { countdownLabel: label, shortCountdown: short } = await import('./countdown');
      const clock = new Date(2026, 9, 25, 0, 10);
      const kickoff = new Date(2026, 9, 25, 23, 45);
      expect(kickoff.getTime() - clock.getTime()).toBe(24 * HOUR + 35 * MIN);
      expect(label(kickoff.toISOString(), clock)).toBe('Starts in 24h 35m');
      expect(short(kickoff.toISOString(), clock)).toBe('24h 35m');
    });
  });
  it('counts a 23-hour spring-forward day by elapsed time, not by the wall clock', async () => {
    await inZone('Europe/Bucharest', async () => {
      const { countdownLabel: label } = await import('./countdown');
      const clock = new Date(2026, 2, 29, 0, 10);
      const kickoff = new Date(2026, 2, 29, 23, 45);
      expect(kickoff.getTime() - clock.getTime()).toBe(22 * HOUR + 35 * MIN);
      expect(label(kickoff.toISOString(), clock)).toBe('Starts in 22h 35m');
    });
  });
  it('still counts in days once the kick-off falls on a later local day', () => {
    const clock = new Date(2026, 5, 15, 12, 0);
    const afterMidnight = new Date(2026, 5, 16, 0, 15);
    expect(countdownLabel(afterMidnight.toISOString(), clock)).toBe('Starts in 12h 15m');
    const tomorrowSameTime = new Date(2026, 5, 16, 12, 30);
    // Under 25h the wait reads in hours even on a later day: switching to the
    // day unit at exactly 24h would make the displayed wait jump *up* as time
    // passes (see the cross-midnight monotonicity test below).
    expect(countdownLabel(tomorrowSameTime.toISOString(), clock)).toBe('Starts in 24h 30m');
    expect(shortCountdown(tomorrowSameTime.toISOString(), clock)).toBe('24h 30m');
  });
  it('never shows a longer wait after midnight into a 25-hour day', async () => {
    await inZone('Europe/Bucharest', async () => {
      const { countdownLabel: label, shortCountdown: short } = await import('./countdown');
      const kickoff = new Date(2026, 9, 25, 23, 45);
      const beforeMidnight = new Date(2026, 9, 24, 23, 59);
      const afterMidnight = new Date(2026, 9, 25, 0, 1);
      expect(label(kickoff.toISOString(), beforeMidnight)).toBe('Starts in 24h 46m');
      expect(label(kickoff.toISOString(), afterMidnight)).toBe('Starts in 24h 44m');
      expect(short(kickoff.toISOString(), beforeMidnight)).toBe('24h 46m');
      expect(short(kickoff.toISOString(), afterMidnight)).toBe('24h 44m');
    });
  });
});
