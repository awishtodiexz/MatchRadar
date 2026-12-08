export const MATCH_SECTIONS = ['Overview', 'Stats', 'Lineups', 'Commentary'] as const;
export type MatchSection = (typeof MATCH_SECTIONS)[number];
export type CommentaryType = 'all' | 'key' | 'goals' | 'cards' | 'substitutions' | 'shots' | 'stoppages';

interface MatchViewState {
  section: MatchSection;
  eventType: CommentaryType | null;
  lineupTeamId: string | null;
  inspectedPlayer: { teamId: string; name: string } | null;
  statisticGroup: string;
}
export interface MatchMemory {
  view: MatchViewState;
  scroll: Partial<Record<MatchSection, number>>;
}
export const MAX_MATCH_SESSIONS = 48;

export const createMatchMemory = (): MatchMemory => ({
  view: {
    section: 'Overview',
    eventType: null,
    lineupTeamId: null,
    inspectedPlayer: null,
    statisticGroup: 'Key',
  },
  scroll: {},
});

export function rememberMatchSession(sessions: Map<string, MatchMemory>, id: string, memory: MatchMemory): void {
  if (!sessions.has(id)) {
    while (sessions.size >= MAX_MATCH_SESSIONS) {
      const oldest = sessions.keys().next().value;
      if (oldest === undefined) break;
      sessions.delete(oldest);
    }
  }
  sessions.set(id, memory);
}
