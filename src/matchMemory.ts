export const MATCH_SECTIONS = ['Overview', 'Stats', 'Lineups', 'Commentary'] as const;
export type MatchSection = (typeof MATCH_SECTIONS)[number];
export const COMMENTARY_TYPES = ['all', 'key', 'goals', 'cards', 'substitutions', 'shots', 'stoppages'] as const;
export type CommentaryType = (typeof COMMENTARY_TYPES)[number];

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
