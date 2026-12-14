import { confirmedAt } from './freshness';
import { resolveMatchClock } from './matchClock';
import type { Match } from './types';
import type { MatchSummary } from './useMatchSummary';

export const RECENT_ACTIVITY_MS = 3 * 60_000;
const RECONNECT_WINDOW_MS = 5 * 60_000;
const MAX_TRANSITIONS = 500;

export type LiveEventKind =
  | 'goal'
  | 'own-goal'
  | 'penalty-scored'
  | 'goal-disallowed'
  | 'score-correction'
  | 'red-card'
  | 'second-yellow-card'
  | 'bench-dismissal'
  | 'penalty-event'
  | 'var-decision'
  | 'kickoff'
  | 'halftime'
  | 'second-half'
  | 'extra-time'
  | 'shootout'
  | 'fulltime'
  | 'suspended'
  | 'abandoned';

export interface LiveTransition {
  id: string;
  seq: number;
  matchId: string;
  kind: LiveEventKind;
  side?: 'home' | 'away';
  teamId?: string;
  player?: string;
  minute?: string;
  label: string;
  detail?: string;
  score?: { home: number; away: number };
  homeDelta?: number;
  awayDelta?: number;
  at: number;
  source: 'scoreboard' | 'summary';
}

export interface RecentActivity {
  id: string;
  kind: LiveEventKind;
  side?: 'home' | 'away';
  player?: string;
  minute?: string;
  label: string;
  at: number;
  isRecentTransition: boolean;
  tone: 'goal' | 'correction' | 'card' | 'var' | 'phase';
}

interface LiveMatchBaseline {
  homeScore: number | null | undefined;
  awayScore: number | null | undefined;
  status: string;
  detail: string;
  period: number | null | undefined;
  redHome: number | null | undefined;
  redAway: number | null | undefined;
  scoreboardEventIds: string[];
  summaryEventIds: string[];
  scorerKeys: string[];
  summaryPrimed: boolean;
  seenCardKeys: string[];
  wasStale: boolean;
  lastFreshAt: number | undefined;
  scoreUpdatedAt?: number | null;
  updatedAt: number;
  primed?: boolean;
}

export interface LiveEventTrackingState {
  hydrated: boolean;
  nextSeq: number;
  baselines: Record<string, LiveMatchBaseline>;
  transitions: LiveTransition[];
}

export interface AdvanceLiveEventsOptions {
  summaries?: Record<string, MatchSummary | null | undefined> | ReadonlyMap<string, MatchSummary | null | undefined>;
  summary?: MatchSummary | null;
}

export interface ProjectedScoreChange {
  at: number;
  home: boolean;
  away: boolean;
  seq: number;
  homeDelta: number;
  awayDelta: number;
}

type SummaryEvent = MatchSummary['events'][number];
type Draft = Omit<LiveTransition, 'seq'>;

const GOAL_KINDS: ReadonlySet<string> = new Set(['goal', 'own-goal', 'penalty-scored']);
const fold = (value: string) => value.trim().toLowerCase().replace(/\s+/g, ' ');
const arraysEqual = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((value, index) => value === b[index]);
const union = (a: readonly string[], b: readonly string[]) => [...new Set([...a, ...b])];
const sideOf = (match: Match, teamId?: string | null): 'home' | 'away' | undefined =>
  teamId === match.home.id ? 'home' : teamId === match.away.id ? 'away' : undefined;
const teamOf = (match: Match, side: 'home' | 'away') => (side === 'home' ? match.home : match.away);
const scoreOf = (match: Match) =>
  match.homeScore != null && match.awayScore != null ? { home: match.homeScore, away: match.awayScore } : undefined;

const isGoalKind = (kind: string) =>
  /^(goal(?:---.+)?|own-goal|penalty-scored|penalty---scored)$/i.test(kind) &&
  !/disallowed|cancelled|overturned/i.test(kind);
const DISALLOWED_TEXT =
  /disallowed|no goal|chalked off|ruled out|goal (?:was |has been |is )?(?:cancelled|canceled|overturned)/i;
const isDisallowedSummary = (event: SummaryEvent) =>
  event.kind === 'goal-disallowed' ||
  (isGoalKind(event.kind) && DISALLOWED_TEXT.test(event.text ?? '')) ||
  (/^var(?:-|$)/i.test(event.kind) && /no goal|disallowed/i.test(event.text ?? ''));
const isVarEvent = (event: SummaryEvent) => /^var(?:-|$)/i.test(event.kind) || /^var\b/i.test(event.text ?? '');
const isPenaltyEvent = (event: SummaryEvent) =>
  !/scored/i.test(event.kind) &&
  (/^penalty(?:---|-)(?:missed|saved|awarded)/i.test(event.kind) ||
    /penalty (?:missed|saved|awarded)/i.test(event.text ?? '') ||
    /(?:missed|saved) penalty/i.test(event.text ?? ''));
const OVERTURNED_TEXT = /(?:overturned|rescinded|cancell?ed)/i;
const mentionsSecondYellow = (event: SummaryEvent) =>
  /second\s+yellow/i.test(event.text ?? '') || /^second-yellow/i.test(event.kind);
const isSecondYellowSummary = (event: SummaryEvent) =>
  !OVERTURNED_TEXT.test(event.text ?? '') &&
  (/^second-yellow(?:-card)?$|^secondyellow(?:-card)?$/i.test(event.kind) ||
    (/^(?:yellow-card|red-card)$/i.test(event.kind) && /second\s+yellow/i.test(event.text ?? '')));
type SummaryCardKind = 'red-card' | 'second-yellow-card' | 'bench-dismissal';
const summaryCardKind = (event: SummaryEvent): SummaryCardKind | undefined => {
  if (mentionsSecondYellow(event) && OVERTURNED_TEXT.test(event.text ?? '')) return undefined;
  if (event.benchDismissal) return 'bench-dismissal';
  if (isSecondYellowSummary(event)) return 'second-yellow-card';
  if (/^red-card$/i.test(event.kind)) return 'red-card';
  return undefined;
};
const scorerKey = (scorer: NonNullable<MatchSummary['scorers']>[number]) =>
  `${scorer.teamId}:${fold(scorer.name)}:${scorer.minute}:${scorer.ownGoal}:${scorer.penalty}`;
const cardKeysFor = (side: 'home' | 'away', player?: string | null, minute?: string) => {
  const keys: string[] = [];
  if (player) keys.push(`${side}:p:${fold(player)}`);
  if (minute) keys.push(`${side}:m:${fold(minute)}`);
  if (!keys.length) keys.push(`${side}:unknown`);
  return keys;
};

const rebasedLastFreshAt = (prev: LiveMatchBaseline, now: number): number | undefined =>
  prev.lastFreshAt != null && prev.lastFreshAt > now ? now : prev.lastFreshAt;

function baselineContentEqual(a: LiveMatchBaseline, b: LiveMatchBaseline) {
  return (
    a.homeScore === b.homeScore &&
    a.awayScore === b.awayScore &&
    a.status === b.status &&
    a.detail === b.detail &&
    a.period === b.period &&
    a.redHome === b.redHome &&
    a.redAway === b.redAway &&
    a.wasStale === b.wasStale &&
    a.summaryPrimed === b.summaryPrimed &&
    (a.scoreUpdatedAt ?? null) === (b.scoreUpdatedAt ?? null) &&
    arraysEqual(a.scoreboardEventIds, b.scoreboardEventIds) &&
    arraysEqual(a.summaryEventIds, b.summaryEventIds) &&
    arraysEqual(a.scorerKeys, b.scorerKeys) &&
    arraysEqual(a.seenCardKeys, b.seenCardKeys)
  );
}

const currentCardKeysFor = (match: Match, summary: MatchSummary | null | undefined): string[] => {
  const keys: string[] = [];
  for (const event of match.scoreboardEvents ?? []) {
    if (event.kind === 'red-card' || event.kind === 'second-yellow-card') {
      const side = sideOf(match, event.teamId);
      if (side) keys.push(...cardKeysFor(side, event.player, event.minute));
    }
  }
  if (summary) {
    for (const event of summary.events) {
      if (summaryCardKind(event)) {
        const side = sideOf(match, event.teamId);
        if (side) keys.push(...cardKeysFor(side, event.participants?.[0], event.minute));
      }
    }
  }
  return keys;
};

const prunedPrevCardKeys = (
  match: Match,
  summary: MatchSummary | null | undefined,
  prev: LiveMatchBaseline,
): string[] => {
  const currentKeySet = new Set(currentCardKeysFor(match, summary));
  const currentIds = new Set((match.scoreboardEvents ?? []).map((event) => event.id));
  const disappeared = prev.scoreboardEventIds.some((id) => !currentIds.has(id));
  const droppedSides = new Set<'home' | 'away'>();
  const counts: Array<['home' | 'away', number | null | undefined, number | null | undefined]> = [
    ['home', prev.redHome, match.redCards?.home],
    ['away', prev.redAway, match.redCards?.away],
  ];
  for (const [side, prevCount, curCount] of counts) {
    if (prevCount != null && curCount != null && curCount < prevCount) droppedSides.add(side);
  }
  return prev.seenCardKeys.filter((key) => {
    if (currentKeySet.has(key)) return true;
    const side = key.startsWith('home:') ? 'home' : key.startsWith('away:') ? 'away' : undefined;
    if (side && droppedSides.has(side)) return false;
    if (disappeared) return false;
    return true;
  });
};

function makeBaseline(
  match: Match,
  now: number,
  summary: MatchSummary | null | undefined,
  prev?: LiveMatchBaseline,
): LiveMatchBaseline {
  const events = match.scoreboardEvents ?? [];
  const seenCardKeys = currentCardKeysFor(match, summary);
  const baseline: LiveMatchBaseline = {
    homeScore: match.homeScore,
    awayScore: match.awayScore,
    status: match.status,
    detail: match.detail,
    period: match.period,
    redHome: match.redCards?.home,
    redAway: match.redCards?.away,
    scoreboardEventIds: events.map((event) => event.id),
    summaryEventIds: summary ? summary.events.map((event) => event.id) : (prev?.summaryEventIds ?? []),
    scorerKeys: summary ? (summary.scorers ?? []).map(scorerKey) : (prev?.scorerKeys ?? []),
    summaryPrimed: prev?.summaryPrimed || !!summary,
    seenCardKeys: prev ? union(prunedPrevCardKeys(match, summary, prev), seenCardKeys) : [...new Set(seenCardKeys)],
    wasStale: match.scoreStale === true,
    lastFreshAt: match.scoreStale === true ? undefined : now,
    scoreUpdatedAt: confirmedAt(match.scoreUpdatedAt, now),
    updatedAt: now,
  };
  if (prev && summary) baseline.scorerKeys = union(prev.scorerKeys, baseline.scorerKeys);
  if (prev && baselineContentEqual(prev, baseline)) {
    baseline.lastFreshAt = rebasedLastFreshAt(prev, now);
    baseline.updatedAt = prev.updatedAt;
  }
  return baseline;
}

function getSummary(match: Match, options?: AdvanceLiveEventsOptions): MatchSummary | null | undefined {
  if (options?.summary && options.summary.matchId === match.id) return options.summary;
  const summaries = options?.summaries;
  if (!summaries) return undefined;
  return summaries instanceof Map
    ? summaries.get(match.id)
    : (summaries as Record<string, MatchSummary | null | undefined>)[match.id];
}

export function createLiveEventTracking(): LiveEventTrackingState {
  return { hydrated: false, nextSeq: 1, baselines: {}, transitions: [] };
}

const goalLabel = (
  match: Match,
  kind: LiveEventKind,
  side: 'home' | 'away' | undefined,
  player?: string,
  minute?: string,
) => {
  const who = player ?? (side ? teamOf(match, side).name : undefined);
  const text = kind === 'own-goal' ? 'Own goal' : kind === 'penalty-scored' ? 'Penalty scored' : 'Goal';
  return [who ? `${text} — ${who}` : text, minute].filter(Boolean).join(' ');
};

function reconcileScorer(
  transition: LiveTransition,
  match: Match | undefined,
  now: number,
  previous?: number | null,
): LiveTransition {
  if (!match || match.scoreStale || transition.source !== 'scoreboard' || !GOAL_KINDS.has(transition.kind))
    return transition;
  const at = confirmedAt(match.scoreUpdatedAt, now);
  if (match.scoreUpdatedAt && (at === null || (previous != null && at < previous))) return transition;
  const event = match.scoreboardEvents?.find(
    (item) =>
      !item.shootout &&
      item.kind === transition.kind &&
      item.teamId === transition.teamId &&
      `${match.id}:${item.id}` === transition.id,
  );
  if (!event?.player || event.player === transition.player) return transition;
  return {
    ...transition,
    player: event.player,
    label: goalLabel(match, transition.kind, transition.side, event.player, transition.minute),
  };
}

export function advanceLiveEvents(
  matches: Match[],
  current: LiveEventTrackingState,
  now: number,
  options?: AdvanceLiveEventsOptions,
): LiveEventTrackingState {
  // One position per match per call: a feed that repeats an id in a single
  // snapshot must not manufacture extra goals by comparing the second copy
  // against the pre-call baseline again. First copy wins.
  const uniqueMatches = new Map<string, Match>();
  for (const match of matches) if (!uniqueMatches.has(match.id)) uniqueMatches.set(match.id, match);
  const primingAll = !current.hydrated;
  let nextSeq = current.nextSeq ?? 1;
  const kept = current.transitions
    .filter((transition) => transition.at <= now && now - transition.at < RECENT_ACTIVITY_MS)
    .map((transition) =>
      reconcileScorer(
        transition,
        uniqueMatches.get(transition.matchId),
        now,
        current.baselines[transition.matchId]?.scoreUpdatedAt,
      ),
    );
  const transitionsChanged =
    kept.length !== current.transitions.length || kept.some((event, i) => event !== current.transitions[i]);
  const emitted: LiveTransition[] = [];
  const baselines: LiveEventTrackingState['baselines'] = {};
  let baselinesChanged = Object.keys(current.baselines).length !== uniqueMatches.size;
  const push = (draft: Draft) => {
    if (
      kept.some((transition) => transition.id === draft.id) ||
      emitted.some((transition) => transition.id === draft.id)
    ) {
      return;
    }
    emitted.push({ ...draft, seq: nextSeq++ });
  };

  for (const match of uniqueMatches.values()) {
    const summary = getSummary(match, options);
    const prev = current.baselines[match.id];
    const currUpdatedAt = confirmedAt(match.scoreUpdatedAt, now);
    if (match.scoreUpdatedAt && currUpdatedAt === null) {
      if (prev && !primingAll) baselines[match.id] = prev;
      else {
        baselines[match.id] = makeBaseline({ ...match, scoreStale: true }, now, summary);
        baselinesChanged = true;
      }
      continue;
    }
    const stale = match.scoreStale === true;
    if (!prev || primingAll) {
      const baseline = makeBaseline(match, now, summary);
      baseline.primed = true;
      baselines[match.id] = baseline;
      if (!prev || !baselineContentEqual(prev, baseline) || primingAll) baselinesChanged = true;
      continue;
    }
    const prevUpdatedAt = prev.scoreUpdatedAt != null && prev.scoreUpdatedAt <= now ? prev.scoreUpdatedAt : null;
    // Out-of-order poll: this snapshot's score data is older than what the
    // baseline already absorbed. Ignore the match entirely this round —
    // accepting it would manufacture a correction cue for a step backwards.
    if (currUpdatedAt != null && prevUpdatedAt != null && currUpdatedAt < prevUpdatedAt) {
      baselines[match.id] = prev;
      continue;
    }
    const effectiveLastFreshAt = rebasedLastFreshAt(prev, now);
    const confirmationGap =
      currUpdatedAt != null && prevUpdatedAt != null && currUpdatedAt - prevUpdatedAt > RECONNECT_WINDOW_MS;
    const wallGap =
      effectiveLastFreshAt != null && effectiveLastFreshAt <= now && now - effectiveLastFreshAt > RECONNECT_WINDOW_MS;
    const neverFreshAfterStale = prev.wasStale && effectiveLastFreshAt == null;
    const staleLong = prev.wasStale && effectiveLastFreshAt != null && now - effectiveLastFreshAt > RECONNECT_WINDOW_MS;
    const longGap = !stale && (neverFreshAfterStale || staleLong || confirmationGap || wallGap);
    const shortStaleRecovery = !stale && prev.wasStale && !longGap;
    const scheduledNullScores =
      prev.status === 'scheduled' &&
      prev.homeScore == null &&
      prev.awayScore == null &&
      match.homeScore != null &&
      match.awayScore != null &&
      (match.status === 'live' || match.status === 'halftime');
    const effectivePrevHome = scheduledNullScores ? 0 : prev.homeScore;
    const effectivePrevAway = scheduledNullScores ? 0 : prev.awayScore;
    const effectiveHasScores =
      effectivePrevHome != null && effectivePrevAway != null && match.homeScore != null && match.awayScore != null;
    const effectiveDeltas: Record<'home' | 'away', number> = {
      home: effectiveHasScores ? (match.homeScore as number) - (effectivePrevHome as number) : 0,
      away: effectiveHasScores ? (match.awayScore as number) - (effectivePrevAway as number) : 0,
    };
    const clockSeconds = match.clockSeconds ?? null;
    const isFreshGoalEvent = (seconds: number | undefined | null) =>
      clockSeconds != null &&
      seconds != null &&
      Number.isFinite(seconds) &&
      clockSeconds >= seconds &&
      clockSeconds - seconds <= 150;
    const isHistoricalGoalEvent = (seconds: number | undefined | null) =>
      clockSeconds != null && seconds != null && Number.isFinite(seconds) && clockSeconds - seconds > 240;
    const newScoreboard = (match.scoreboardEvents ?? []).filter((event) => !prev.scoreboardEventIds.includes(event.id));
    const hasFreshGoal =
      longGap &&
      newScoreboard.some((event) => {
        if (!GOAL_KINDS.has(event.kind) || event.shootout || !isFreshGoalEvent(event.seconds)) return false;
        const side = sideOf(match, event.teamId);
        if (!side) return false;
        return side === 'home' ? effectiveDeltas.home > 0 : effectiveDeltas.away > 0;
      });
    const freshOnlyMode = longGap && hasFreshGoal;
    let suppress = stale;
    if (!stale && longGap && !hasFreshGoal) suppress = true;
    if (suppress) {
      const baseline = makeBaseline(match, now, summary, prev);
      if (stale) baseline.lastFreshAt = rebasedLastFreshAt(prev, now);
      if (!baselineContentEqual(prev, baseline) || baseline.lastFreshAt !== prev.lastFreshAt) baselinesChanged = true;
      baselines[match.id] = baseline;
      continue;
    }

    const newSummaryEvents =
      summary && prev.summaryPrimed ? summary.events.filter((event) => !prev.summaryEventIds.includes(event.id)) : [];
    const draft = (kind: LiveEventKind, extra: Partial<LiveTransition>): Draft => ({
      id:
        extra.id ??
        `${match.id}:${kind}:${extra.side ?? ''}:${extra.player ?? ''}:${extra.minute ?? ''}:${extra.score ? `${extra.score.home}-${extra.score.away}` : ''}`,
      matchId: match.id,
      kind,
      at: now,
      source: 'scoreboard',
      label: extra.label ?? kind,
      ...(extra.side ? { side: extra.side } : {}),
      ...(extra.teamId ? { teamId: extra.teamId } : {}),
      ...(extra.player ? { player: extra.player } : {}),
      ...(extra.minute ? { minute: extra.minute } : {}),
      ...(extra.detail ? { detail: extra.detail } : {}),
      ...(extra.score ? { score: extra.score } : {}),
      ...(extra.homeDelta !== undefined ? { homeDelta: extra.homeDelta } : {}),
      ...(extra.awayDelta !== undefined ? { awayDelta: extra.awayDelta } : {}),
      ...(extra.source ? { source: extra.source } : {}),
    });

    const startPhases: Draft[] = [];
    const endPhases: Draft[] = [];
    const prevPeriod = prev.period ?? undefined;
    const curPeriod = match.period ?? undefined;
    if (prev.status === 'scheduled' && match.status === 'live') {
      startPhases.push(draft('kickoff', { id: `${match.id}:kickoff`, label: 'Kick-off' }));
    } else if (prev.status === 'scheduled' && match.status === 'halftime') {
      endPhases.push(draft('halftime', { id: `${match.id}:halftime`, label: 'Half-time' }));
    }
    const isPens = match.detail === 'PEN' || /shootout/i.test(match.detail);
    const wasPens = prev.detail === 'PEN' || /shootout/i.test(prev.detail);
    if (
      curPeriod !== undefined &&
      prevPeriod !== undefined &&
      prevPeriod < 3 &&
      curPeriod >= 3 &&
      curPeriod < 5 &&
      !isPens &&
      prev.status !== 'scheduled' &&
      match.status !== 'fulltime'
    ) {
      startPhases.push(
        draft('extra-time', { id: `${match.id}:extra-time:${prevPeriod}->${curPeriod}`, label: 'Extra time' }),
      );
    } else if (prev.status === 'halftime' && match.status === 'live' && curPeriod !== 5 && !isPens) {
      const extra = prevPeriod === 3 || resolveMatchClock(match, now).phase === 'extra-time-2';
      startPhases.push(
        draft('second-half', {
          id: `${match.id}:${extra ? 'et-' : ''}second-half`,
          label: extra ? 'Second half of extra time' : 'Second half',
        }),
      );
    }
    if (prev.status === 'live' && match.status === 'halftime') {
      const extra = resolveMatchClock(match, now).phase === 'extra-time-ht';
      endPhases.push(
        draft('halftime', {
          id: `${match.id}:${extra ? 'et-' : ''}halftime`,
          label: extra ? 'Extra-time interval' : 'Half-time',
        }),
      );
    }
    if (
      (curPeriod === 5 && (prevPeriod === undefined || prevPeriod < 5)) ||
      (isPens && !wasPens && match.status !== 'scheduled')
    ) {
      endPhases.push(draft('shootout', { id: `${match.id}:shootout`, label: 'Penalty shootout' }));
    }
    if (match.status === 'suspended' && prev.status !== 'suspended') {
      endPhases.push(draft('suspended', { id: `${match.id}:suspended`, label: 'Suspended' }));
    }
    if (match.status === 'cancelled' && prev.status !== 'cancelled' && /abandon/i.test(match.detail)) {
      endPhases.push(draft('abandoned', { id: `${match.id}:abandoned`, label: 'Abandoned' }));
    }
    if (match.status === 'fulltime' && prev.status !== 'fulltime' && match.detail !== 'Forfeit') {
      endPhases.push(draft('fulltime', { id: `${match.id}:fulltime`, label: 'Full-time' }));
    }

    const score = scoreOf(match);
    type ScoreDraftEntry = { draft: Draft; seconds?: number; isGoal: boolean; side: 'home' | 'away' };
    const scoreDraftEntries: ScoreDraftEntry[] = [];
    const decreasedSides = new Set<'home' | 'away'>();
    const hasScores = effectiveHasScores;
    const resultArrival =
      match.status === 'fulltime' &&
      prev.status !== 'fulltime' &&
      (prev.status === 'scheduled' || prev.primed === true);
    const newSummaryGoals = newSummaryEvents.filter(
      (event) => isGoalKind(event.kind) && !isDisallowedSummary(event) && event.period < 5,
    );
    const newScorers = summary?.scorers?.filter((scorer) => !prev.scorerKeys.includes(scorerKey(scorer))) ?? [];
    if (hasScores && !resultArrival && match.detail !== 'Forfeit') {
      const observation = currUpdatedAt == null ? '' : `:${currUpdatedAt}`;
      const deltas = effectiveDeltas;
      const isSideFlip = (side: 'home' | 'away') =>
        side === 'home' ? deltas.home < 0 && deltas.away > 0 : deltas.away < 0 && deltas.home > 0;
      for (const side of ['home', 'away'] as const) {
        const delta = deltas[side];
        const team = teamOf(match, side);
        if (delta > 0) {
          // Simultaneous rise here + fall there is a swapped-score correction,
          // not a goal for this side: an evidence-free increase during a flip
          // is announced as a correction. An increase backed by a real goal
          // event (scoreboard/summary/scorer) stays a goal — the flip is then
          // two genuine events, which the contract fixture pins.
          const flip = side === 'home' ? deltas.away < 0 : deltas.home < 0;
          const sbGoals = newScoreboard
            .filter((event) => GOAL_KINDS.has(event.kind) && !event.shootout && sideOf(match, event.teamId) === side)
            .sort((a, b) => a.seconds - b.seconds || a.id.localeCompare(b.id));
          const chosen = sbGoals.length > delta ? sbGoals.slice(sbGoals.length - delta) : sbGoals;
          const descriptors: {
            kind: LiveEventKind;
            player?: string;
            minute?: string;
            id: string;
            source: 'scoreboard' | 'summary';
            seconds?: number;
            evidenced: boolean;
          }[] = chosen.map((event) => ({
            kind: (event.kind === 'own-goal' || event.kind === 'penalty-scored' ? event.kind : 'goal') as LiveEventKind,
            player: event.player ?? undefined,
            minute: event.minute,
            id: `${match.id}:${event.id}`,
            source: 'scoreboard',
            seconds: event.seconds,
            evidenced: true,
          }));
          let remaining = delta - descriptors.length;
          if (remaining > 0) {
            const summaryGoals = newSummaryGoals.filter((event) => event.teamId === team.id);
            for (const event of summaryGoals.slice(0, remaining)) {
              descriptors.push({
                kind: /^own-goal/i.test(event.kind)
                  ? 'own-goal'
                  : /^penalty/i.test(event.kind)
                    ? 'penalty-scored'
                    : 'goal',
                player: event.participants?.[0],
                minute: event.minute,
                id: `${match.id}:summary:${event.id}`,
                source: 'summary',
                seconds: event.seconds,
                evidenced: true,
              });
            }
          }
          remaining = delta - descriptors.length;
          const scorersForSide = newScorers.filter((scorer) => scorer.teamId === team.id);
          for (let index = 0; index < remaining; index++) {
            const scorer = scorersForSide[scorersForSide.length - remaining + index];
            descriptors.push({
              kind: scorer?.ownGoal ? 'own-goal' : scorer?.penalty ? 'penalty-scored' : 'goal',
              player: scorer?.name,
              minute: scorer?.minute,
              id: `${match.id}:goal:${side}:${effectivePrevHome}-${effectivePrevAway}->${match.homeScore}-${match.awayScore}:${index}${observation}`,
              source: scorer ? 'summary' : 'scoreboard',
              evidenced: !!scorer,
            });
          }
          for (const descriptor of descriptors) {
            if (freshOnlyMode) {
              if (descriptor.source !== 'scoreboard' || !isFreshGoalEvent(descriptor.seconds)) continue;
            } else if (shortStaleRecovery && isHistoricalGoalEvent(descriptor.seconds)) {
              continue;
            }
            const correction = flip && !descriptor.evidenced;
            scoreDraftEntries.push({
              draft: draft(correction ? 'score-correction' : descriptor.kind, {
                id: descriptor.id,
                side,
                teamId: team.id,
                player: descriptor.player,
                minute: descriptor.minute,
                label: correction
                  ? `Score correction — ${team.name}${score ? ` ${score.home}-${score.away}` : ''}`
                  : goalLabel(match, descriptor.kind, side, descriptor.player, descriptor.minute),
                source: descriptor.source,
                score,
                homeDelta: side === 'home' ? 1 : 0,
                awayDelta: side === 'away' ? 1 : 0,
              }),
              seconds: descriptor.seconds,
              isGoal: !correction,
              side,
            });
          }
        } else if (delta < 0) {
          decreasedSides.add(side);
          const count = -delta;
          const evidence = newSummaryEvents.find(
            (event) => isDisallowedSummary(event) && (event.teamId == null || event.teamId === team.id),
          );
          const kind: LiveEventKind =
            !isSideFlip(side) && count === 1 && match.status !== 'fulltime' && evidence
              ? 'goal-disallowed'
              : 'score-correction';
          for (let index = 0; index < count; index++) {
            const player = index === 0 && kind === 'goal-disallowed' ? evidence?.participants?.[0] : undefined;
            const minute = index === 0 && kind === 'goal-disallowed' ? evidence?.minute : undefined;
            scoreDraftEntries.push({
              draft: draft(kind, {
                id: `${match.id}:${kind}:${side}:${effectivePrevHome}-${effectivePrevAway}->${match.homeScore}-${match.awayScore}:${index}${observation}`,
                side,
                teamId: team.id,
                player,
                minute,
                label: `${kind === 'goal-disallowed' ? 'Goal disallowed' : 'Score correction'} — ${team.name}${score ? ` ${score.home}-${score.away}` : ''}`,
                score,
                homeDelta: side === 'home' ? -1 : 0,
                awayDelta: side === 'away' ? -1 : 0,
              }),
              isGoal: false,
              side,
            });
          }
        }
      }
    }
    const sortedGoalEntries = scoreDraftEntries
      .filter((entry) => entry.isGoal)
      .map((entry, index) => ({ entry, index }))
      .sort((a, b) => {
        const aSeconds = a.entry.seconds ?? Number.POSITIVE_INFINITY;
        const bSeconds = b.entry.seconds ?? Number.POSITIVE_INFINITY;
        if (aSeconds !== bSeconds) return aSeconds - bSeconds;
        if (a.entry.side !== b.entry.side) return a.entry.side === 'home' ? -1 : 1;
        return a.index - b.index;
      })
      .map(({ entry }) => entry);
    let goalSlot = 0;
    const scoreDrafts: Draft[] = scoreDraftEntries.map((entry) =>
      entry.isGoal ? sortedGoalEntries[goalSlot++].draft : entry.draft,
    );

    const cardDrafts: Draft[] = [];
    const emittedCardKeys = new Set(prunedPrevCardKeys(match, summary, prev));
    const sbCardCount: Record<'home' | 'away', number> = { home: 0, away: 0 };
    const addCardKeys = (side: 'home' | 'away', player?: string | null, minute?: string) => {
      for (const key of cardKeysFor(side, player, minute)) emittedCardKeys.add(key);
    };
    const cardKeySeen = (side: 'home' | 'away', player?: string | null, minute?: string) => {
      const keys = cardKeysFor(side, player, minute);
      return keys.some((key) => emittedCardKeys.has(key));
    };
    const currentSbIds = new Set((match.scoreboardEvents ?? []).map((event) => event.id));
    const sbCards = newScoreboard
      .filter((event) => event.kind === 'red-card' || event.kind === 'second-yellow-card')
      .sort((a, b) => a.seconds - b.seconds || a.id.localeCompare(b.id));
    for (const event of sbCards) {
      const side = sideOf(match, event.teamId);
      if (!side) continue;
      if (event.player && emittedCardKeys.has(`${side}:p:${fold(event.player)}`)) continue;
      const prevRedCount = side === 'home' ? prev.redHome : prev.redAway;
      const curRedCount = side === 'home' ? match.redCards?.home : match.redCards?.away;
      const redCountDidNotIncrease = prevRedCount != null && curRedCount != null && curRedCount <= prevRedCount;
      const replacedPriorRed =
        curRedCount != null &&
        curRedCount > 0 &&
        prev.scoreboardEventIds.some(
          (id) =>
            /^(?:red-card|second-yellow-card):/.test(id) &&
            sideOf(match, id.split(':')[1]) === side &&
            !currentSbIds.has(id),
        );
      const matchesBenchSummary =
        !!event.player &&
        newSummaryEvents.some(
          (summaryEvent) =>
            summaryEvent.benchDismissal &&
            sideOf(match, summaryEvent.teamId) === side &&
            !!summaryEvent.participants?.[0] &&
            fold(summaryEvent.participants[0]) === fold(event.player as string),
        );
      const isBenchDismissal =
        !event.player ||
        (event.kind === 'red-card' && ((redCountDidNotIncrease && !replacedPriorRed) || matchesBenchSummary));
      const kind: LiveEventKind = isBenchDismissal
        ? 'bench-dismissal'
        : event.kind === 'second-yellow-card'
          ? 'second-yellow-card'
          : 'red-card';
      sbCardCount[side]++;
      addCardKeys(side, event.player, event.minute);
      const team = teamOf(match, side);
      cardDrafts.push(
        draft(kind, {
          id: `${match.id}:${event.id}`,
          side,
          teamId: team.id,
          player: event.player ?? undefined,
          minute: event.minute,
          label: `${kind === 'bench-dismissal' ? 'Bench dismissal' : kind === 'second-yellow-card' ? 'Second yellow card' : 'Red card'} — ${event.player ?? team.name}`,
        }),
      );
    }
    const usedSummaryCards = new Set<string>();
    for (const side of ['home', 'away'] as const) {
      const prevCount = side === 'home' ? prev.redHome : prev.redAway;
      const curCount = side === 'home' ? match.redCards?.home : match.redCards?.away;
      if (prevCount == null || curCount == null || curCount <= prevCount) continue;
      const team = teamOf(match, side);
      for (let index = 0; index < curCount - prevCount; index++) {
        if (index < sbCardCount[side]) continue;
        const summaryEvent = newSummaryEvents.find(
          (event) => !usedSummaryCards.has(event.id) && summaryCardKind(event) && sideOf(match, event.teamId) === side,
        );
        if (summaryEvent) {
          usedSummaryCards.add(summaryEvent.id);
          const kind = summaryCardKind(summaryEvent) as LiveEventKind;
          const player = summaryEvent.participants?.[0];
          if (player && cardKeySeen(side, player, summaryEvent.minute)) continue;
          addCardKeys(side, player, summaryEvent.minute);
          cardDrafts.push(
            draft(kind, {
              id: `${match.id}:summary:${summaryEvent.id}`,
              side,
              teamId: team.id,
              player,
              minute: summaryEvent.minute,
              label: `${kind === 'bench-dismissal' ? 'Bench dismissal' : kind === 'second-yellow-card' ? 'Second yellow card' : 'Red card'} — ${player ?? team.name}`,
              source: 'summary',
            }),
          );
        } else {
          cardDrafts.push(
            draft('red-card', {
              id: `${match.id}:red-card:${side}:${prevCount}->${curCount}:${index}`,
              side,
              teamId: team.id,
              label: `Red card — ${team.name}`,
            }),
          );
        }
      }
    }
    for (const event of newSummaryEvents) {
      if (usedSummaryCards.has(event.id)) continue;
      const kind = summaryCardKind(event);
      if (!kind) continue;
      const side = sideOf(match, event.teamId);
      if (!side) continue;
      const player = event.participants?.[0];
      if (player && cardKeySeen(side, player, event.minute)) continue;
      const team = teamOf(match, side);
      addCardKeys(side, player, event.minute);
      cardDrafts.push(
        draft(kind, {
          id: `${match.id}:summary:${event.id}`,
          side,
          teamId: team.id,
          player,
          minute: event.minute,
          label: `${kind === 'bench-dismissal' ? 'Bench dismissal' : kind === 'second-yellow-card' ? 'Second yellow card' : 'Red card'} — ${player ?? team.name}`,
          source: 'summary',
        }),
      );
    }

    const summaryDrafts: Draft[] = [];
    for (const event of newSummaryEvents) {
      const side = sideOf(match, event.teamId);
      const player = event.participants?.[0];
      if (isPenaltyEvent(event)) {
        summaryDrafts.push(
          draft('penalty-event', {
            id: `${match.id}:summary:${event.id}`,
            side,
            teamId: event.teamId ?? undefined,
            player,
            minute: event.minute,
            label: /saved/i.test(`${event.kind} ${event.text}`)
              ? 'Penalty saved'
              : /missed/i.test(`${event.kind} ${event.text}`)
                ? 'Penalty missed'
                : 'Penalty awarded',
            detail: event.text,
            source: 'summary',
          }),
        );
      } else if (isVarEvent(event)) {
        const explainsDrop =
          decreasedSides.size > 0 &&
          /no goal|disallowed|cancell/i.test(`${event.kind} ${event.text}`) &&
          (event.teamId == null || decreasedSides.has(side as 'home' | 'away'));
        if (explainsDrop) continue;
        summaryDrafts.push(
          draft('var-decision', {
            id: `${match.id}:summary:${event.id}`,
            side,
            teamId: event.teamId ?? undefined,
            player,
            minute: event.minute,
            label: 'VAR decision',
            detail: event.text,
            source: 'summary',
          }),
        );
      }
    }

    if (freshOnlyMode) {
      for (const item of scoreDrafts.filter((item) => GOAL_KINDS.has(item.kind))) push(item);
    } else {
      for (const item of [...startPhases, ...scoreDrafts, ...cardDrafts, ...summaryDrafts, ...endPhases]) push(item);
    }

    const baseline = makeBaseline(match, now, summary, prev);
    baseline.seenCardKeys = [...emittedCardKeys];
    if (prev && baselineContentEqual(prev, baseline)) {
      baseline.lastFreshAt = rebasedLastFreshAt(prev, now);
      baseline.updatedAt = prev.updatedAt;
    }
    if (!prev || !baselineContentEqual(prev, baseline) || baseline.lastFreshAt !== prev.lastFreshAt)
      baselinesChanged = true;
    baselines[match.id] = baseline;
  }

  const currentHasPrimed = Object.values(current.baselines).some((baseline) => baseline.primed === true);
  if (!emitted.length && !baselinesChanged && !transitionsChanged && !currentHasPrimed && current.hydrated)
    return current;
  const transitions = [...kept, ...emitted].slice(-MAX_TRANSITIONS);
  return { hydrated: true, nextSeq, baselines, transitions };
}

const toneFor = (kind: LiveEventKind): RecentActivity['tone'] => {
  if (kind === 'goal' || kind === 'own-goal' || kind === 'penalty-scored') return 'goal';
  if (kind === 'goal-disallowed' || kind === 'score-correction') return 'correction';
  if (kind === 'red-card' || kind === 'second-yellow-card' || kind === 'bench-dismissal') return 'card';
  if (kind === 'var-decision' || kind === 'penalty-event') return 'var';
  return 'phase';
};

function summaryLiveKind(event: SummaryEvent): LiveEventKind | undefined {
  if (isDisallowedSummary(event)) return 'goal-disallowed';
  if (isVarEvent(event)) return 'var-decision';
  if (isPenaltyEvent(event)) return 'penalty-event';
  const card = summaryCardKind(event);
  if (card) return card;
  if (isGoalKind(event.kind) && event.period < 5)
    return /^own-goal/i.test(event.kind) ? 'own-goal' : /^penalty/i.test(event.kind) ? 'penalty-scored' : 'goal';
  if (/^kickoff/i.test(event.kind)) return 'kickoff';
  if (/^half-?time$|^halftime/i.test(event.kind)) return 'halftime';
  if (/^start-2nd-half/i.test(event.kind)) return 'second-half';
  if (/^start-extra/i.test(event.kind)) return 'extra-time';
  if (/^(?:full-?time|end-regular-time|end-extra-time|end-match)/i.test(event.kind)) return 'fulltime';
  return undefined;
}

export function recentMatchActivity(
  match: Match,
  tracking: LiveEventTrackingState,
  now: number,
  summary?: MatchSummary | null,
): RecentActivity | undefined {
  let recent: LiveTransition | undefined;
  for (let i = tracking.transitions.length - 1; i >= 0; i--) {
    const event = tracking.transitions[i];
    if (event.matchId === match.id && now - event.at < RECENT_ACTIVITY_MS) {
      recent = event;
      break;
    }
  }
  if (recent) {
    let player = recent.player;
    let minute = recent.minute;
    let label = recent.label;
    if (!player && (recent.kind === 'goal' || recent.kind === 'own-goal' || recent.kind === 'penalty-scored')) {
      const goals = (match.scoreboardEvents ?? []).filter(
        (event) => !event.shootout && GOAL_KINDS.has(event.kind) && sideOf(match, event.teamId) === recent.side,
      );
      const latestGoal =
        recent.side && goals.length === scoreOf(match)?.[recent.side]
          ? goals.sort((a, b) => b.seconds - a.seconds || b.id.localeCompare(a.id))[0]
          : undefined;
      if (latestGoal?.player) {
        player = latestGoal.player;
        minute = latestGoal.minute ?? minute;
        label = goalLabel(match, recent.kind, recent.side, player, minute);
      }
    }
    return {
      id: recent.id,
      kind: recent.kind,
      ...(recent.side ? { side: recent.side } : {}),
      ...(player ? { player } : {}),
      ...(minute ? { minute } : {}),
      label,
      at: recent.at,
      isRecentTransition: true,
      tone: toneFor(recent.kind),
    };
  }
  const events = (match.scoreboardEvents ?? [])
    .filter((event) => !event.shootout)
    .sort((a, b) => b.seconds - a.seconds || b.id.localeCompare(a.id));
  const latest = events.find(
    (event) =>
      event.kind === 'goal' ||
      event.kind === 'own-goal' ||
      event.kind === 'penalty-scored' ||
      event.kind === 'red-card' ||
      event.kind === 'second-yellow-card',
  );
  if (latest) {
    const side = sideOf(match, latest.teamId);
    const kind = (
      !latest.player && (latest.kind === 'red-card' || latest.kind === 'second-yellow-card')
        ? 'bench-dismissal'
        : latest.kind
    ) as LiveEventKind;
    const teamName = side ? teamOf(match, side).name : undefined;
    const label =
      kind === 'goal' || kind === 'own-goal' || kind === 'penalty-scored'
        ? goalLabel(match, kind, side, latest.player ?? undefined, latest.minute)
        : `${kind === 'bench-dismissal' ? 'Bench dismissal' : kind === 'second-yellow-card' ? 'Second yellow card' : 'Red card'} — ${latest.player ?? teamName ?? ''} ${latest.minute}`.trim();
    return {
      id: latest.id,
      kind,
      ...(side ? { side } : {}),
      ...(latest.player ? { player: latest.player } : {}),
      minute: latest.minute,
      label,
      at: now,
      isRecentTransition: false,
      tone: toneFor(kind),
    };
  }
  if (summary) {
    for (const event of [...summary.events].reverse()) {
      const kind = summaryLiveKind(event);
      if (!kind) continue;
      const side = sideOf(match, event.teamId);
      return {
        id: event.id,
        kind,
        ...(side ? { side } : {}),
        ...(event.participants?.[0] ? { player: event.participants[0] } : {}),
        minute: event.minute,
        label: (event.text ?? kind).slice(0, 120),
        at: now,
        isRecentTransition: false,
        tone: toneFor(kind),
      };
    }
  }
  return undefined;
}

export function projectScoreChanges(
  tracking: LiveEventTrackingState,
  now: number,
): Record<string, ProjectedScoreChange> {
  const changes: Record<string, ProjectedScoreChange> = {};
  for (const transition of tracking.transitions) {
    if (now - transition.at >= RECENT_ACTIVITY_MS) continue;
    const homeDelta = transition.homeDelta ?? 0;
    const awayDelta = transition.awayDelta ?? 0;
    if (!homeDelta && !awayDelta) continue;
    const existing = changes[transition.matchId];
    changes[transition.matchId] = {
      at: transition.at,
      home: (existing?.home ?? false) || homeDelta !== 0,
      away: (existing?.away ?? false) || awayDelta !== 0,
      seq: transition.seq,
      homeDelta: (existing?.homeDelta ?? 0) + homeDelta,
      awayDelta: (existing?.awayDelta ?? 0) + awayDelta,
    };
  }
  // A goal and its correction inside the window net to nothing: drop the
  // entry rather than letting flag-only consumers classify it as a goal,
  // and derive the side flags from the net deltas that remain.
  for (const [matchId, change] of Object.entries(changes)) {
    if (change.homeDelta === 0 && change.awayDelta === 0) {
      delete changes[matchId];
    } else {
      change.home = change.homeDelta !== 0;
      change.away = change.awayDelta !== 0;
    }
  }
  return changes;
}
