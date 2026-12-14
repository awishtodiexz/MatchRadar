import { describe, expect, it } from 'vitest';
import casesJson from '../verification/fixtures/live-events/cases.json';
import { advanceLiveEvents, createLiveEventTracking, type LiveEventTrackingState } from './liveEvents';
import type { Match } from './types';
import type { MatchSummary } from './useMatchSummary';

interface TsExpectation {
  kind: string;
  side?: 'home' | 'away';
  player?: string;
  idContains?: string;
}

interface FixtureStep {
  atMinutes: number;
  match: Match;
  summary?: MatchSummary | null;
  tsFreshMount?: boolean;
  expectTs: TsExpectation[];
}

interface FixtureCase {
  id: string;
  title: string;
  policies: string[];
  steps: FixtureStep[];
}

interface FixtureFile {
  version: number;
  cases: FixtureCase[];
}

const fixture = casesJson as unknown as FixtureFile;
const BASE_MS = Date.parse('2026-10-28T12:00:00Z');
const VALID_POLICIES = new Set(['P1', 'P2', 'P3', 'P3a', 'P3b', 'P3c', 'P4', 'P5', 'P6', 'P7', 'P8']);
const REQUIRED_COVERAGE = [
  '01-normal-goal',
  '02-own-goal',
  '03-penalty-goal',
  '04-',
  '05-side-flip',
  '06-disallowed',
  '07-second-yellow',
  '08-straight-red',
  '09',
  '10-overturned',
  '11-same-count',
  '12',
  '13-goal-and-fulltime',
  '14',
  '15-cold-start',
  '16-restart',
];

describe('live-event contract fixture (verification/fixtures/live-events/cases.json)', () => {
  it('covers every required sequence and only tags documented policies', () => {
    expect(fixture.version).toBe(1);
    expect(fixture.cases.length).toBeGreaterThanOrEqual(16);
    const ids = fixture.cases.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const token of REQUIRED_COVERAGE) {
      expect(
        ids.some((id) => id.includes(token)),
        `missing coverage token ${token}`,
      ).toBe(true);
    }
    for (const c of fixture.cases) {
      expect(c.steps.length).toBeGreaterThan(0);
      for (const policy of c.policies) {
        expect(VALID_POLICIES.has(policy), `${c.id} uses undocumented policy ${policy}`).toBe(true);
      }
    }
  });

  for (const fixtureCase of fixture.cases) {
    it(fixtureCase.id, () => {
      let state: LiveEventTrackingState = createLiveEventTracking();
      fixtureCase.steps.forEach((step, index) => {
        const where = `${fixtureCase.id} step ${index} (t+${step.atMinutes}m)`;
        if (step.tsFreshMount) state = createLiveEventTracking();
        const beforeIds = new Set(state.transitions.map((t) => t.id));
        const options = step.summary ? { summaries: { [step.match.id]: step.summary } } : undefined;
        state = advanceLiveEvents([step.match], state, BASE_MS + step.atMinutes * 60_000, options);
        const fresh = state.transitions.filter((t) => !beforeIds.has(t.id));
        expect(
          fresh.map((t) => t.kind),
          `${where}: TS kinds`,
        ).toEqual(step.expectTs.map((e) => e.kind));
        step.expectTs.forEach((expected, i) => {
          if (expected.side) expect(fresh[i].side, `${where} [${i}] side`).toBe(expected.side);
          if (expected.player) expect(fresh[i].player, `${where} [${i}] player`).toBe(expected.player);
          if (expected.idContains) expect(fresh[i].id, `${where} [${i}] id`).toContain(expected.idContains);
        });
      });
    });
  }
});
