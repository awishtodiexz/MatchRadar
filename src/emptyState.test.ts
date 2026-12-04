import { expect, it } from 'vitest';
import { liveEmptyState } from './emptyState';

const base = { scoreError: false, savedLive: false, live: 0, followedOnly: false, view: 'Live' as const };
it('distinguishes confirmed quiet, filtered, unavailable and unconfirmed live states', () => {
  expect(liveEmptyState(base)?.title).toBe('No Premier League matches are live right now');
  expect(liveEmptyState({ ...base, live: 1, followedOnly: true })).toMatchObject({
    title: 'No followed clubs are live',
    canShowAll: true,
  });
  expect(liveEmptyState({ ...base, scoreError: true })?.title).toBe('Live status unavailable');
  expect(liveEmptyState({ ...base, scoreError: true, followedOnly: true, live: 1 })?.title).toBe(
    'Live status unavailable',
  );
  expect(liveEmptyState({ ...base, scoreError: true, savedLive: true })?.title).toBe(
    'Live scores awaiting confirmation',
  );
  expect(liveEmptyState({ ...base, checking: true })?.title).toBe('Checking Premier League live scores');
  expect(liveEmptyState({ ...base, checking: true, both: true, competition: 'live' })?.title).toBe(
    'Checking live scores',
  );
  expect(liveEmptyState({ ...base, view: 'All' })).toBeNull();
});
it('points a quiet live view at the next eligible fixture it already knows', () => {
  expect(liveEmptyState(base)?.message).toBe('');
  expect(liveEmptyState({ ...base, next: 'Arsenal v Chelsea · Today, 15:00 · starts in 2h 15m' })?.message).toBe(
    'Next: Arsenal v Chelsea · Today, 15:00 · starts in 2h 15m',
  );
  expect(liveEmptyState({ ...base, checking: true, next: 'ignored' })?.message).not.toContain('Next:');
});
