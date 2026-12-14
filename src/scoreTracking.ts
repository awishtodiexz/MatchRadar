// The production score-change path is liveEvents.ts
// (advanceLiveEvents + projectScoreChanges). The former duplicate tracker
// that lived here had no production callers and was deleted; only the
// shared highlight lifetime App still imports remains.
export const SCORE_CHANGE_MS = 3 * 60_000;
