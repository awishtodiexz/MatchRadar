import type { Match } from './types';

export const SCORE_CHANGE_MS = 3 * 60_000;
type Scores = [Match['homeScore'], Match['awayScore']];
export type ScoreChange = {
  at: number;
  home: boolean;
  away: boolean;
  seq: number;
  homeDelta: number;
  awayDelta: number;
};
export type ScoreTracking = {
  previousScores: Map<string, Scores>;
  scoreChanges: Record<string, ScoreChange>;
  nextSeq?: number;
};

export function trackScores(matches: Match[], current: ScoreTracking, now: number): ScoreTracking {
  const previousScores: ScoreTracking['previousScores'] = new Map();
  const scoreChanges: ScoreTracking['scoreChanges'] = {};
  let nextSeq = current.nextSeq ?? 1;
  let changed = matches.length !== current.previousScores.size;
  for (const match of matches) {
    const previous = current.previousScores.get(match.id);
    const change = current.scoreChanges[match.id];
    if (!previous || previous[0] !== match.homeScore || previous[1] !== match.awayScore) changed = true;
    if (change && now - change.at < SCORE_CHANGE_MS) scoreChanges[match.id] = change;
    if (
      previous &&
      previous[0] != null &&
      previous[1] != null &&
      match.homeScore != null &&
      match.awayScore != null &&
      (previous[0] !== match.homeScore || previous[1] !== match.awayScore)
    ) {
      scoreChanges[match.id] = {
        at: now,
        home: previous[0] !== match.homeScore,
        away: previous[1] !== match.awayScore,
        seq: nextSeq++,
        homeDelta: match.homeScore - previous[0],
        awayDelta: match.awayScore - previous[1],
      };
      changed = true;
    }
    previousScores.set(match.id, [match.homeScore, match.awayScore]);
  }
  for (const id of Object.keys(current.scoreChanges)) {
    if (scoreChanges[id] !== current.scoreChanges[id]) {
      changed = true;
      break;
    }
  }
  return changed ? { previousScores, scoreChanges, nextSeq } : current;
}
