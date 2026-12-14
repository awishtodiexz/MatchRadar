import type { Match } from '../types';
import type { MatchSummary } from '../useMatchSummary';
import { formatMinute } from '../presentation';
import { eventIconKey, isMatchGoal, isSecondYellowEvent } from './matchEventKinds';
import {
  buildMomentum,
  eventAbsoluteMinute,
  isOnFieldDismissal,
  isShot,
  momentumSegment,
  recentMomentumWindow,
  type MomentumPeriod,
  type MomentumSide,
} from './momentumModel';

type InsightProvenance = 'measured' | 'derived';

export interface LiveInsight {
  id: string;
  category: 'pressure' | 'momentum-shift' | 'recent-shots' | 'xg' | 'possession' | 'post-red-card';
  text: string;
  provenance: InsightProvenance;
  provenanceLabel: string;
  side?: 'home' | 'away';
  priority: number;
}

const MEASURED_LABEL = 'Match stats';
const TIMED_LABEL = 'From timed events';
const TIMED_TERRITORY_LABEL = 'From recent events & territory';

const plural = (count: number, one: string, many: string) => (count === 1 ? `${count} ${one}` : `${count} ${many}`);

function numericStatistic(data: MatchSummary, name: string, teamId: string): number | null {
  const stat = data.statistics.find((entry) => entry.name === name && entry.teamId === teamId);
  if (!stat) return null;
  const cleaned = stat.value.trim().replace(/[,\s%]/g, '');
  if (!/^-?\d*\.?\d+$/.test(cleaned)) return null;
  const value = Number.parseFloat(cleaned);
  if (!Number.isFinite(value)) return null;
  // ESPN sometimes reports a proportion (0-1) instead of a percentage.
  if (name !== 'possessionPct' && name.endsWith('Pct') && !stat.value.includes('%') && value > 0 && value <= 1) {
    return value * 100;
  }
  return value;
}

function sideOf(match: Match, teamId: string | null): MomentumSide | null {
  return teamId === match.home.id ? 'home' : teamId === match.away.id ? 'away' : null;
}

function teamName(match: Match, side: MomentumSide) {
  return side === 'home' ? match.home.name : match.away.name;
}

function otherSide(side: MomentumSide): MomentumSide {
  return side === 'home' ? 'away' : 'home';
}

/** Absolute minute of the latest played minute across the modelled periods. */
function latestPlayedAbsolute(periods: MomentumPeriod[] | null): number {
  if (!periods?.length) return 0;
  const latest = periods.reduce((found, period) => (period.played ? period : found), periods[0]);
  return latest.start + latest.played;
}

function timedShotCounts(match: Match, data: MatchSummary, sinceAbsolute: number) {
  const counts: Record<MomentumSide, { shots: number; corners: number }> = {
    home: { shots: 0, corners: 0 },
    away: { shots: 0, corners: 0 },
  };
  for (const event of data.events) {
    const side = sideOf(match, event.teamId);
    if (!side) continue;
    const at = eventAbsoluteMinute(event);
    if (at < sinceAbsolute) continue;
    const icon = eventIconKey(event.kind);
    if (event.period < 1 || event.period > 4 || (icon === 'goal' && !isMatchGoal(event))) continue;
    if (isShot(icon, event.kind === 'own-goal')) counts[side].shots += 1;
    else if (icon === 'corner') counts[side].corners += 1;
  }
  return counts;
}

function derivedLabel(hasTerritory: boolean) {
  return hasTerritory ? TIMED_TERRITORY_LABEL : TIMED_LABEL;
}

export function buildLiveInsights(
  match: Match,
  data: MatchSummary | null,
  periods?: MomentumPeriod[] | null,
): LiveInsight[] {
  if (!data) return [];
  if (['scheduled', 'postponed', 'cancelled', 'unknown'].includes(match.status)) return [];

  const isFullTime = match.status === 'fulltime';
  const model = periods === undefined ? buildMomentum(match, data.events, data.territory?.minutes) : periods;
  const insights: LiveInsight[] = [];

  const homeTeamId = match.home.id;
  const awayTeamId = match.away.id;

  // --- (a) Post-red-card pressure (derived, timed events only) ---
  {
    const dismissed = data.events.filter((event) => isOnFieldDismissal(event) && sideOf(match, event.teamId) !== null);
    // Deduplicate same-team dismissals within a minute (a second-yellow row and
    // its straight-red companion describe one dismissal), keeping the second-yellow spelling first.
    const unique: typeof dismissed = [];
    for (const event of [...dismissed].sort((a, b) => {
      const aSecond = isSecondYellowEvent(a) ? 0 : 1;
      const bSecond = isSecondYellowEvent(b) ? 0 : 1;
      return aSecond - bSecond || eventAbsoluteMinute(a) - eventAbsoluteMinute(b);
    })) {
      const dup = unique.some(
        (kept) => kept.teamId === event.teamId && Math.abs(eventAbsoluteMinute(kept) - eventAbsoluteMinute(event)) < 1,
      );
      if (!dup) unique.push(event);
    }
    const latestAbsolute = latestPlayedAbsolute(model) || Math.max(0, ...data.events.map(eventAbsoluteMinute));
    const candidates = unique
      .map((event) => ({ event, at: eventAbsoluteMinute(event) }))
      .filter(({ at }) => latestAbsolute - at >= 5)
      .sort((a, b) => b.at - a.at);
    const latest = candidates[0];
    if (latest) {
      const dismissedSide = sideOf(match, latest.event.teamId)!;
      const opponent = otherSide(dismissedSide);
      const counts = timedShotCounts(match, data, latest.at);
      const minute = formatMinute(latest.event.minute);
      if (counts.home.shots !== counts.away.shots) {
        const leader: MomentumSide = counts.home.shots > counts.away.shots ? 'home' : 'away';
        const leaderShots = counts[leader].shots;
        const otherShots = counts[opponent === leader ? dismissedSide : opponent].shots;
        if (leaderShots >= 2 && leaderShots > otherShots && leaderShots + otherShots >= 3) {
          insights.push({
            id: `post-red-card-${leader}`,
            category: 'post-red-card',
            text: `${teamName(match, leader)} have recorded ${leaderShots} shots to ${otherShots} since the ${minute} red card.`,
            provenance: 'derived',
            provenanceLabel: TIMED_LABEL,
            side: leader,
            priority: 90,
          });
        }
      } else if (counts.home.corners !== counts.away.corners) {
        const leader: MomentumSide = counts.home.corners > counts.away.corners ? 'home' : 'away';
        const leaderCorners = counts[leader].corners;
        const otherCorners = counts[otherSide(leader)].corners;
        if (leaderCorners >= 2 && leaderCorners - otherCorners >= 2) {
          insights.push({
            id: `post-red-card-${leader}`,
            category: 'post-red-card',
            text: `${teamName(match, leader)} have won ${leaderCorners} corners to ${otherCorners} since the ${minute} red card.`,
            provenance: 'derived',
            provenanceLabel: TIMED_LABEL,
            side: leader,
            priority: 90,
          });
        }
      }
    }
  }

  // --- (b) Recent pressure spell (derived, last 10 played minutes) ---
  let pressureSide: MomentumSide | null = null;
  if (model) {
    const recent = recentMomentumWindow(model, 10);
    const side = recent.dominantSide;
    if (side && Math.abs(recent.average) >= 0.35 && recent.positiveShare >= 0.6) {
      const counts = recent.actionCounts[side];
      const touches = recent.territoryTouches[side];
      if (recent.minutes >= 5 && (counts.total >= 2 || touches >= 4)) {
        pressureSide = side;
        const parts: string[] = [];
        if (counts.shots > 0) parts.push(plural(counts.shots, 'shot', 'shots'));
        if (counts.goals > 0) parts.push(plural(counts.goals, 'goal', 'goals'));
        if (counts.corners > 0) parts.push(plural(counts.corners, 'corner', 'corners'));
        if (!parts.length && touches > 0) parts.push(plural(touches, 'final-third touch', 'final-third touches'));
        else if (counts.total < 2 && touches >= 4)
          parts.push(plural(touches, 'final-third touch', 'final-third touches'));
        insights.push({
          id: `recent-pressure-${side}`,
          category: 'pressure',
          text: `${teamName(match, side)} ${isFullTime ? 'were' : 'is'} on top over the last ${recent.minutes}'${
            parts.length ? ` (${parts.join(', ')})` : ''
          }.`,
          provenance: 'derived',
          provenanceLabel: derivedLabel(recent.territoryTouches[side] > 0 || counts.total < 2),
          side,
          priority: 80,
        });
      }
    }

    // --- (c) Momentum shift (derived, latest 10 vs preceding 15) ---
    const totalPlayed = recent.playedMinutes;
    if (totalPlayed >= 25) {
      const prior15 = momentumSegment(model, 10, 15);
      const recent10 = momentumSegment(model, 0, 10);
      const priorSide: MomentumSide | null = prior15.average > 0 ? 'home' : prior15.average < 0 ? 'away' : null;
      const recentSide = recent.dominantSide;
      if (priorSide && recentSide && priorSide !== recentSide && prior15.minutes >= 10 && recent10.minutes >= 10) {
        const swing = recentSide === 'home' ? recent10.average - prior15.average : prior15.average - recent10.average;
        const actionsBoth =
          recent10.actionCounts.home.total + recent10.actionCounts.away.total > 0 &&
          prior15.actionCounts.home.total + prior15.actionCounts.away.total > 0;
        if (swing >= 0.55 && Math.abs(prior15.average) >= 0.15 && actionsBoth) {
          insights.push({
            id: `momentum-shift-${recentSide}`,
            category: 'momentum-shift',
            text: isFullTime
              ? `Momentum shifted toward ${teamName(match, recentSide)} over the final 10'.`
              : `Momentum shifted toward ${teamName(match, recentSide)} over the last 10'.`,
            provenance: 'derived',
            provenanceLabel: derivedLabel(
              recent10.territoryTouches.home + recent10.territoryTouches.away > 0 ||
                prior15.territoryTouches.home + prior15.territoryTouches.away > 0,
            ),
            side: recentSide,
            priority: 70,
          });
        }
      }
    }
  }

  // --- (d) Recent shot dominance (derived, timed shots in the last 15 minutes) ---
  if (model) {
    const { minutes, actionCounts: counts } = momentumSegment(model, 0, 15);
    if (minutes === 15) {
      const leader: MomentumSide | null =
        counts.home.shots === counts.away.shots ? null : counts.home.shots > counts.away.shots ? 'home' : 'away';
      if (leader && pressureSide !== leader) {
        const leaderShots = counts[leader].shots;
        const otherShots = counts[otherSide(leader)].shots;
        if (leaderShots >= 3 && leaderShots - otherShots >= 2) {
          insights.push({
            id: `recent-shots-${leader}`,
            category: 'recent-shots',
            text: `${teamName(match, leader)} have recorded ${leaderShots} shots to ${otherShots} in the last 15 minutes.`,
            provenance: 'derived',
            provenanceLabel: TIMED_LABEL,
            side: leader,
            priority: 60,
          });
        }
      }
    }
  }

  // --- (e) xG / chance creation (measured, cumulative statistics) ---
  {
    const homeXg = numericStatistic(data, 'expectedGoals', homeTeamId);
    const awayXg = numericStatistic(data, 'expectedGoals', awayTeamId);
    if (homeXg !== null && awayXg !== null && homeXg + awayXg >= 0.5) {
      const gap = Math.abs(homeXg - awayXg);
      const leader: MomentumSide | null = gap >= 0.3 ? (homeXg > awayXg ? 'home' : 'away') : null;
      const scoresKnown = match.homeScore != null && match.awayScore != null;
      const homeScore = match.homeScore ?? 0;
      const awayScore = match.awayScore ?? 0;
      const finishing = (side: MomentumSide) => {
        const goals = side === 'home' ? homeScore : awayScore;
        const xg = side === 'home' ? homeXg : awayXg;
        return { goals, xg, delta: goals - xg };
      };
      const homeFin = finishing('home');
      const awayFin = finishing('away');
      const standOut: MomentumSide = Math.abs(homeFin.delta) >= Math.abs(awayFin.delta) ? 'home' : 'away';
      const standOutFin = standOut === 'home' ? homeFin : awayFin;
      const notableFinishing =
        scoresKnown && Math.abs(standOutFin.delta) >= 0.5 && (standOutFin.delta < 0 || standOutFin.goals >= 2);

      if (leader) {
        const leaderXg = leader === 'home' ? homeXg : awayXg;
        const otherXg = leader === 'home' ? awayXg : homeXg;
        const leaderGoals = leader === 'home' ? homeScore : awayScore;
        const otherGoals = leader === 'home' ? awayScore : homeScore;
        const trailing = scoresKnown && leaderGoals < otherGoals;
        const margin = Math.abs(leaderGoals - otherGoals);
        const verb = isFullTime ? 'created' : 'has created';
        const suffix = isFullTime ? '' : ' so far';
        let text = `${teamName(match, leader)} ${verb} the better chances${suffix} (${leaderXg.toFixed(2)} to ${otherXg.toFixed(2)} xG)`;
        if (trailing) text += ` but trail${isFullTime ? 'ed' : ''} by ${margin} ${margin === 1 ? 'goal' : 'goals'}`;
        text += '.';
        insights.push({
          id: `xg-${leader}`,
          category: 'xg',
          text,
          provenance: 'measured',
          provenanceLabel: MEASURED_LABEL,
          side: leader,
          priority: trailing ? 55 : 50,
        });
      } else if (notableFinishing) {
        const { goals, xg } = standOutFin;
        const text =
          goals === 0
            ? isFullTime
              ? `${teamName(match, standOut)} failed to convert ${xg.toFixed(2)} xG.`
              : `${teamName(match, standOut)} have not scored from ${xg.toFixed(2)} xG so far.`
            : isFullTime
              ? `${teamName(match, standOut)} scored ${goals} ${goals === 1 ? 'goal' : 'goals'} from ${xg.toFixed(2)} xG.`
              : `${teamName(match, standOut)} have scored ${goals} ${goals === 1 ? 'goal' : 'goals'} from ${xg.toFixed(2)} xG so far.`;
        insights.push({
          id: `xg-${standOut}`,
          category: 'xg',
          text,
          provenance: 'measured',
          provenanceLabel: MEASURED_LABEL,
          side: standOut,
          priority: 50,
        });
      }
    }
  }

  // --- (f) Possession contrast (measured, cumulative statistics) ---
  {
    const homePossession = numericStatistic(data, 'possessionPct', homeTeamId);
    const awayPossession = numericStatistic(data, 'possessionPct', awayTeamId);
    const homeShots = numericStatistic(data, 'totalShots', homeTeamId);
    const awayShots = numericStatistic(data, 'totalShots', awayTeamId);
    if (homePossession !== null && awayPossession !== null && homeShots !== null && awayShots !== null) {
      const side: MomentumSide | null =
        homePossession >= 62 && homePossession > awayPossession
          ? 'home'
          : awayPossession >= 62 && awayPossession > homePossession
            ? 'away'
            : null;
      if (side) {
        const possession = side === 'home' ? homePossession : awayPossession;
        const shots = side === 'home' ? homeShots : awayShots;
        const otherShots = side === 'home' ? awayShots : homeShots;
        const scoresKnown = match.homeScore != null && match.awayScore != null;
        const goalsFor = side === 'home' ? (match.homeScore ?? 0) : (match.awayScore ?? 0);
        const goalsAgainst = side === 'home' ? (match.awayScore ?? 0) : (match.homeScore ?? 0);
        const trailing = scoresKnown && goalsFor < goalsAgainst;
        const fewerShots = shots < otherShots;
        if (trailing || fewerShots) {
          const suffix = isFullTime ? '' : ' so far';
          let text = `${teamName(match, side)} have held ${Math.round(possession)}% possession${suffix}`;
          if (trailing) {
            const margin = goalsAgainst - goalsFor;
            text += ` while trailing by ${margin} ${margin === 1 ? 'goal' : 'goals'}`;
          }
          if (fewerShots) text += `${trailing ? ',' : ''} with fewer shots (${shots} to ${otherShots})`;
          text += '.';
          insights.push({
            id: `possession-${side}`,
            category: 'possession',
            text,
            provenance: 'measured',
            provenanceLabel: MEASURED_LABEL,
            side,
            priority: 40,
          });
        }
      }
    }
  }

  insights.sort((a, b) => b.priority - a.priority);
  const seen = new Set<string>();
  const result: LiveInsight[] = [];
  for (const insight of insights) {
    const key = `${insight.category}:${insight.side ?? ''}`;
    if (seen.has(key)) continue;
    // A recent-shots claim for the same side is already covered by the pressure spell.
    if (
      insight.category === 'recent-shots' &&
      result.some((kept) => kept.category === 'pressure' && kept.side === insight.side)
    ) {
      continue;
    }
    seen.add(key);
    result.push(insight);
    if (result.length === 3) break;
  }
  return result;
}
