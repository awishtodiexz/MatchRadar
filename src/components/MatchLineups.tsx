import { Fragment, useId, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import ArrowDown from 'lucide-react/icons/arrow-down';
import ChevronRight from 'lucide-react/icons/chevron-right';
import Info from 'lucide-react/icons/info';
import X from 'lucide-react/icons/x';
import type { Match } from '../types';
import type { MatchSummary } from '../useMatchSummary';
import { formatMinute, shortPlayerName } from '../presentation';
import { FootballIcon } from './MatchEvents';
import { goalAssist, isCard, isMatchGoal } from './matchEventKinds';
import { Badge } from './WidgetUi';
import './MatchLineups.css';

const groups = ['Goalkeepers', 'Defenders', 'Midfielders', 'Forwards', 'Other positions'] as const;
type Group = (typeof groups)[number];

export function positionGroup(position: string): Group {
  const code = position.trim().toUpperCase().replace(/\s+/g, '').split('-')[0];
  if (['G', 'GK', 'GOALKEEPER'].includes(code)) return 'Goalkeepers';
  if (/^(D|DF|DEF|CB|CD|LB|RB|LWB|RWB|SW)$/.test(code)) return 'Defenders';
  if (/^(M|MF|MID|CM|DM|AM|LM|RM|CDM|CAM|AML|AMR)$/.test(code)) return 'Midfielders';
  if (/^(F|FW|ST|CF|SS|LW|RW)$/.test(code)) return 'Forwards';
  return 'Other positions';
}
const POSITION_NAMES: Record<string, string> = {
  G: 'Goalkeeper',
  GK: 'Goalkeeper',
  D: 'Defender',
  DF: 'Defender',
  CB: 'Centre-back',
  CD: 'Centre-back',
  LB: 'Left-back',
  RB: 'Right-back',
  LWB: 'Left wing-back',
  RWB: 'Right wing-back',
  SW: 'Sweeper',
  M: 'Midfielder',
  MF: 'Midfielder',
  CM: 'Central midfielder',
  DM: 'Defensive midfielder',
  CDM: 'Defensive midfielder',
  AM: 'Attacking midfielder',
  CAM: 'Attacking midfielder',
  LM: 'Left midfielder',
  RM: 'Right midfielder',
  AML: 'Left attacking midfielder',
  AMR: 'Right attacking midfielder',
  F: 'Forward',
  FW: 'Forward',
  ST: 'Striker',
  CF: 'Centre-forward',
  SS: 'Second striker',
  LW: 'Left winger',
  RW: 'Right winger',
};
/** "CD-R" → "Centre-back (right)"; unknown codes have no expansion. */
export function positionName(position: string): string | undefined {
  const [code, side] = position.trim().toUpperCase().replace(/\s+/g, '').split('-');
  const name = POSITION_NAMES[code];
  if (!name) return undefined;
  return side === 'L' ? `${name} (left)` : side === 'R' ? `${name} (right)` : side === 'C' ? `${name} (centre)` : name;
}
function Position({ position }: { position: string }) {
  const name = positionName(position);
  return name && name.toUpperCase() !== position.trim().toUpperCase() ? (
    <abbr title={name}>{position}</abbr>
  ) : (
    <>{position}</>
  );
}
const byPlace = (a: MatchSummary['players'][number], b: MatchSummary['players'][number]) =>
  (a.formationPlace ?? 99) - (b.formationPlace ?? 99) || a.name.localeCompare(b.name);
type PitchData = { lines: MatchSummary['players'][]; keeper: MatchSummary['players'][number] };
const positionCode = (position: string) => position.trim().toUpperCase().replace(/\s+/g, '');
const lateralOrder = (position: string) => {
  const code = positionCode(position);
  if (/^(LB|LWB|LM|LW|AML)$/.test(code)) return 0;
  if (/^(RB|RWB|RM|RW|AMR)$/.test(code)) return 4;
  if (/-L$/.test(code)) return 1;
  if (/-R$/.test(code)) return 3;
  return 2;
};

function pitchLabel({ name, shortName }: Player): string {
  if (shortName?.trim()) return shortName.trim();
  return shortPlayerName(name);
}

function buildPitch(players: MatchSummary['players'], formation?: string): PitchData | null {
  const xi = players.filter((player) => player.starter).sort(byPlace);
  const shape = (formation ?? '').split('-').map(Number);
  if (
    xi.length !== 11 ||
    xi.some(
      (player) =>
        !Number.isInteger(player.formationPlace) ||
        !player.formationPlace ||
        player.formationPlace < 1 ||
        player.formationPlace > 11,
    ) ||
    new Set(xi.map((player) => player.formationPlace)).size !== 11 ||
    !formation ||
    shape.length < 2 ||
    shape.some((n) => !Number.isInteger(n) || n < 1) ||
    shape.reduce((sum, n) => sum + n, 0) !== 10
  )
    return null;
  const keeper = xi.find((player) => positionGroup(player.position) === 'Goalkeepers');
  if (!keeper) return null;
  // ESPN's formationPlace is a slot identifier, not back-to-front order.
  // Use the supplied position to group lines before applying the formation.
  const band = (position: string) => {
    const code = positionCode(position);
    if (positionGroup(code) === 'Defenders') return 1;
    if (/^(DM|CDM)/.test(code)) return 2;
    if (/^(AM|CAM|AML|AMR|LW|RW)/.test(code)) return 4;
    if (/^(F|FW|CF|ST|SS)-(L|R)$/.test(code)) return 4.5;
    return positionGroup(code) === 'Forwards' ? 5 : 3;
  };
  const outfield = xi
    .filter((player) => player !== keeper)
    .sort((a, b) => band(a.position) - band(b.position) || byPlace(a, b));
  let cursor = 0;
  const lines = shape.map((count) => {
    const line = outfield.slice(cursor, cursor + count);
    cursor += count;
    return line.sort((a, b) => lateralOrder(a.position) - lateralOrder(b.position) || byPlace(a, b));
  });
  return { lines, keeper };
}

type Player = MatchSummary['players'][number];
type Sub = NonNullable<MatchSummary['substitutions']>[number];
interface PlayerMarks {
  goals: number;
  goalMinutes: string[];
  assists: number;
  assistMinutes: string[];
  ownGoals: number;
  ownGoalMinutes: string[];
  yellow: number;
  yellowMinutes: string[];
  red: boolean;
  redMinute?: string;
  off?: string;
  replacedBy?: string;
  notes: string[];
}

/** Goals, cards and the substitution that took a player off, from the event feed. */
function playerMarks(name: string, teamId: string, events: MatchSummary['events'], subs: Sub[]): PlayerMarks {
  const marks: PlayerMarks = {
    goals: 0,
    goalMinutes: [],
    assists: 0,
    assistMinutes: [],
    ownGoals: 0,
    ownGoalMinutes: [],
    yellow: 0,
    yellowMinutes: [],
    red: false,
    notes: [],
  };
  for (const event of events) {
    if (event.kind !== 'own-goal' && event.teamId && event.teamId !== teamId) continue;
    const minute = formatMinute(event.minute);
    if (goalAssist(event) === name) {
      marks.assists++;
      marks.assistMinutes.push(minute);
      marks.notes.push(`Assist ${minute}`);
    }
    if (event.participants?.[0] !== name) continue;
    if (event.kind === 'own-goal') {
      marks.ownGoals++;
      marks.ownGoalMinutes.push(minute);
      marks.notes.push(`Own goal ${minute}`);
    } else if (isMatchGoal(event)) {
      marks.goals++;
      marks.goalMinutes.push(minute);
      marks.notes.push(`${/^penalty/i.test(event.kind) ? 'Penalty' : 'Goal'} ${minute}`);
    } else if (isCard(event.kind)) {
      if (/red|second-yellow/i.test(event.kind)) {
        marks.red = true;
        marks.redMinute = minute;
        marks.notes.push(`${event.kind.startsWith('second-yellow') ? 'Second yellow card' : 'Red card'} ${minute}`);
      } else {
        marks.yellow++;
        marks.yellowMinutes.push(minute);
        marks.notes.push(`Yellow card ${minute}`);
      }
    }
  }
  const off = subs.find((sub) => sub.playerOut === name);
  if (off) {
    marks.off = off.minute;
    marks.replacedBy = off.playerIn;
    marks.notes.push(
      off.playerIn
        ? `Replaced by ${off.playerIn} (${formatMinute(off.minute)})`
        : `Subbed off ${formatMinute(off.minute)}`,
    );
  }
  return marks;
}

function LineupPitch({
  team,
  pitch,
  marksFor,
  inspected,
  onInspect,
}: {
  team: Match['home'];
  pitch: PitchData;
  marksFor: (name: string) => PlayerMarks;
  inspected?: string | null;
  onInspect?: (name: string | null) => void;
}) {
  const [local, setLocal] = useState<string | null>(null);
  const inspectionId = useId();
  const inspectedName = inspected === undefined ? local : inspected;
  const inspect = (name: string | null) => {
    if (onInspect) onInspect(name);
    else setLocal(name);
  };
  const inspectedPlayer = inspectedName
    ? ([...pitch.lines.flat(), pitch.keeper].find((player) => player.name === inspectedName) ?? null)
    : null;
  const lines = [...pitch.lines].reverse().concat([[pitch.keeper]]);
  return (
    <>
      <div
        className={'lineup-pitch' + (lines.length >= 5 ? ' is-tall' : '')}
        role="group"
        aria-label={`${team.name} starting XI at kickoff`}
        onKeyDown={(event) => {
          // Only swallow Escape when it dismisses an inspected player; otherwise it
          // must bubble so "Esc = back" still works from inside the pitch.
          if (event.key === 'Escape' && inspectedName) {
            inspect(null);
            event.stopPropagation();
          }
        }}
      >
        <span className="pitch-halfway" aria-hidden="true" />
        <span className="pitch-circle" aria-hidden="true" />
        <span className="pitch-spot" aria-hidden="true" />
        <span className="pitch-box pitch-box-top" aria-hidden="true" />
        <span className="pitch-goal-box pitch-goal-box-top" aria-hidden="true" />
        <span className="pitch-box pitch-box-bottom" aria-hidden="true" />
        <span className="pitch-goal-box pitch-goal-box-bottom" aria-hidden="true" />
        {lines.map((line, index) => {
          const top = lines.length === 1 ? 50 : 11 + (index * 76) / (lines.length - 1);
          const maxNameWidth =
            line.length <= 1
              ? 'clamp(180px, 56cqw, 250px)'
              : line.length === 2
                ? 'clamp(140px, 43cqw, 190px)'
                : line.length === 3
                  ? 'clamp(112px, 30cqw, 130px)'
                  : line.length === 4
                    ? 'clamp(88px, 22cqw, 96px)'
                    : 'clamp(74px, 18cqw, 78px)';
          return (
            <div
              className="pitch-row"
              key={index}
              style={{ top: `${top}%`, '--pitch-player-max': maxNameWidth } as CSSProperties}
            >
              {line.map((player) => {
                const marks = marksFor(player.name);
                const position = positionName(player.position) ?? (player.position || 'Position unavailable');
                const badges = [
                  marks.ownGoals ? `OG${marks.ownGoals > 1 ? marks.ownGoals : ''}` : '',
                  marks.goals > 1 ? String(marks.goals) : '',
                  marks.assists ? `A${marks.assists > 1 ? marks.assists : ''}` : '',
                ]
                  .filter(Boolean)
                  .join(' ');
                const shirt = [player.jersey || '–', badges, pitchLabel(player)].filter(Boolean).join(' ');
                const label = `${shirt}${marks.off ? ` ${formatMinute(marks.off)}` : ''} · ${player.name} · ${team.name} · ${position}${marks.notes.length ? ` · ${marks.notes.join(', ')}` : ''}`;
                const cardTitle = [
                  marks.yellow > 0 ? `Yellow card ${marks.yellowMinutes.join(', ')}` : '',
                  marks.red ? `Red card ${marks.redMinute}` : '',
                ]
                  .filter(Boolean)
                  .join(', ');
                return (
                  <button
                    type="button"
                    className={'pitch-player' + (inspectedName === player.name ? ' is-inspected' : '')}
                    key={player.formationPlace}
                    title={label}
                    aria-label={label}
                    aria-pressed={inspectedName === player.name}
                    aria-describedby={inspectedName === player.name ? inspectionId : undefined}
                    onClick={() => inspect(inspectedName === player.name ? null : player.name)}
                  >
                    <span className="pitch-shirt-wrap" aria-hidden="true">
                      <span className={'pitch-shirt ' + (player === pitch.keeper ? 'is-keeper' : '')}>
                        {player.jersey || '–'}
                      </span>
                      {(marks.yellow > 0 || marks.red) && (
                        <span className="pitch-event-cluster pitch-events-left">
                          <span className="pitch-badge badge-cards" title={cardTitle}>
                            {marks.yellow > 0 && <i className="match-card-icon card-yellow" />}
                            {marks.red && <i className="match-card-icon card-red" />}
                          </span>
                        </span>
                      )}
                      {marks.ownGoals > 0 && (
                        <span className="pitch-badge badge-og" title={`Own goal ${marks.ownGoalMinutes.join(', ')}`}>
                          OG
                          {marks.ownGoals > 1 && <b>{marks.ownGoals}</b>}
                        </span>
                      )}
                      {(marks.goals > 0 || marks.assists > 0) && (
                        <span className="pitch-event-cluster pitch-events-right">
                          {marks.goals > 0 && (
                            <span
                              className={'pitch-badge badge-goal' + (marks.goals > 1 ? ' has-count' : '')}
                              title={`${marks.goals === 1 ? 'Goal' : 'Goals'} ${marks.goalMinutes.join(', ')}`}
                            >
                              <FootballIcon size={10} />
                              {marks.goals > 1 && <b>{marks.goals}</b>}
                            </span>
                          )}
                          {marks.assists > 0 && (
                            <span
                              className="pitch-badge badge-assist"
                              title={`${marks.assists === 1 ? 'Assist' : 'Assists'} ${marks.assistMinutes.join(', ')}`}
                            >
                              A{marks.assists > 1 && <b>{marks.assists}</b>}
                            </span>
                          )}
                        </span>
                      )}
                    </span>
                    <span className="pitch-name-row" aria-hidden="true">
                      <span className="pitch-name">{pitchLabel(player)}</span>
                      {marks.off && (
                        <span
                          className="pitch-sub-off badge-off"
                          title={
                            marks.replacedBy
                              ? `Subbed off ${formatMinute(marks.off)} · replaced by ${marks.replacedBy}`
                              : `Subbed off ${formatMinute(marks.off)}`
                          }
                        >
                          <ArrowDown size={9} strokeWidth={2.6} aria-hidden="true" />
                          {formatMinute(marks.off)}
                        </span>
                      )}
                    </span>
                  </button>
                );
              })}
            </div>
          );
        })}
      </div>
      {inspectedPlayer && (
        <div className="pitch-inspection" id={inspectionId}>
          <span
            className={'inspection-jersey' + (inspectedPlayer === pitch.keeper ? ' is-keeper' : '')}
            aria-hidden="true"
          >
            {inspectedPlayer.jersey || '–'}
          </span>
          <div className="inspection-copy">
            <strong>{inspectedPlayer.name}</strong>
            <span>
              #{inspectedPlayer.jersey || '–'} ·{' '}
              {positionName(inspectedPlayer.position) ?? (inspectedPlayer.position || 'Position unavailable')}
              {marksFor(inspectedPlayer.name)
                .notes.map((note) => ` · ${note}`)
                .join('')}
            </span>
          </div>
          <button
            type="button"
            className="icon-button inspection-close"
            aria-label="Close player details"
            onClick={() => inspect(null)}
          >
            <X size={13} />
          </button>
        </div>
      )}
    </>
  );
}

/** Order of introduction: "90'+7'" sorts after "90'". */
const minuteOrder = (minute: string) => {
  const match = /(\d+)(?:\D+(\d+))?/.exec(minute);
  return match ? Number(match[1]) * 100 + Number(match[2] ?? 0) : Infinity;
};
const jerseyOrder = (player: { jersey?: string | null }) => {
  const n = Number.parseInt(player.jersey ?? '', 10);
  return Number.isFinite(n) ? n : Infinity;
};
interface BenchRow {
  key: string;
  name: string;
  jersey?: string | null;
  position: string;
  on?: Sub;
  off?: Sub;
  used: boolean;
}

/** Used substitutes first in the order they came on, then the unused ones by shirt number. */
function benchRows(substitutes: Player[], subs: Sub[], squad: Player[] = substitutes): BenchRow[] {
  const rows: BenchRow[] = substitutes.map((player, index) => {
    const on = subs.find((sub) => sub.playerIn === player.name);
    return {
      key: `${player.name}-${index}`,
      name: player.name,
      jersey: player.jersey,
      position: /^sub$/i.test(player.position.trim()) ? '' : player.position,
      on,
      off: subs.find((sub) => sub.playerOut === player.name),
      used: !!on || !!player.subbedIn,
    };
  });
  // A substitution whose player is missing from the squad list must not vanish with the old Substitutions section.
  for (const sub of subs)
    if (!squad.some((player) => player.name === sub.playerIn))
      rows.push({
        key: `sub-${sub.minute}-${sub.playerIn}`,
        name: sub.playerIn,
        position: '',
        on: sub,
        off: subs.find((other) => other.playerOut === sub.playerIn),
        used: true,
      });
  const rank = (row: BenchRow) => (row.on ? 0 : row.used ? 1 : 2);
  return rows.sort(
    (a, b) =>
      rank(a) - rank(b) ||
      (rank(a) === 0 ? minuteOrder(a.on!.minute) - minuteOrder(b.on!.minute) : 0) ||
      (rank(a) === 2 ? jerseyOrder(a) - jerseyOrder(b) : 0) ||
      a.name.localeCompare(b.name),
  );
}

function PlayerEventNotes({ marks }: { marks: PlayerMarks }) {
  const notes = marks.notes.filter((note) => !note.startsWith('Subbed off') && !note.startsWith('Replaced by'));
  return notes.length ? (
    <span className="player-event-notes">
      {notes.map((note, index) => (
        <Fragment key={index}>
          {index > 0 && ' · '}
          <span>
            {note.startsWith('Yellow card') && <i className="match-card-icon card-yellow" aria-hidden="true" />}
            {/^(?:Red card|Second yellow card)/.test(note) && (
              <i className="match-card-icon card-red" aria-hidden="true" />
            )}
            {note}
          </span>
        </Fragment>
      ))}
    </span>
  ) : null;
}

function PlayerList({
  players,
  substitutions,
  marksFor,
  compactPitchDetails = false,
}: {
  players: MatchSummary['players'];
  substitutions: NonNullable<MatchSummary['substitutions']>;
  marksFor: (name: string) => PlayerMarks;
  compactPitchDetails?: boolean;
}) {
  const GroupHeading = compactPitchDetails ? 'h5' : 'h4';
  return (
    <>
      {groups.map((group) => {
        const list = players.filter((player) => positionGroup(player.position) === group).sort(byPlace);
        return list.length ? (
          <div className="lineup-group" key={group}>
            <GroupHeading className="roster-group-title">{group}</GroupHeading>
            <ul className="lineup-list">
              {list.map((player, index) => {
                const on = substitutions.find((sub) => sub.playerIn === player.name);
                const off = substitutions.find((sub) => sub.playerOut === player.name);
                return (
                  <li key={`${player.name}-${index}`}>
                    {player.jersey && <span className="jersey">#{player.jersey}</span>}
                    <span>
                      {player.name}
                      {off?.playerIn && <small className="sub-for">replaced by {off.playerIn}</small>}
                      {!compactPitchDetails && <PlayerEventNotes marks={marksFor(player.name)} />}
                    </span>
                    <small>
                      <Position position={player.position} />
                      {off && (
                        <span className="sub-marker off" title={`Substituted off at ${formatMinute(off.minute)}`}>
                          {' '}
                          ↓ {formatMinute(off.minute)}
                        </span>
                      )}
                      {on && (
                        <span className="sub-marker on" title={`Substituted on at ${formatMinute(on.minute)}`}>
                          {' '}
                          ↑ {formatMinute(on.minute)}
                        </span>
                      )}
                      {!on && !off && player.subbedOut ? ' · off' : !on && !off && player.subbedIn ? ' · on' : ''}
                    </small>
                  </li>
                );
              })}
            </ul>
          </div>
        ) : null;
      })}
    </>
  );
}

function BenchList({ rows, marksFor }: { rows: BenchRow[]; marksFor: (name: string) => PlayerMarks }) {
  return (
    <ul className="lineup-list bench-list">
      {rows.map((row) => (
        <li key={row.key} className={row.used ? undefined : 'is-unused'}>
          {row.jersey && <span className="jersey">#{row.jersey}</span>}
          <span className="bench-name">
            {row.name}
            {row.on && <small className="sub-for">for {row.on.playerOut}</small>}
            <PlayerEventNotes marks={marksFor(row.name)} />
          </span>
          <small>
            <Position position={row.position} />
            {row.on && (
              <span className="sub-marker on" title={`Substituted on at ${formatMinute(row.on.minute)}`}>
                ↑ {formatMinute(row.on.minute)}
              </span>
            )}
            {!row.on && row.used && <span className="bench-status-used">Used</span>}
            {row.off && (
              <span className="sub-marker off" title={`Substituted off at ${formatMinute(row.off.minute)}`}>
                ↓ {formatMinute(row.off.minute)}
              </span>
            )}
          </small>
        </li>
      ))}
    </ul>
  );
}

export function MatchLineups({
  match,
  players,
  substitutions = [],
  formations = {},
  coaches = [],
  events = [],
  selection,
}: {
  match: Match;
  players: MatchSummary['players'];
  substitutions?: MatchSummary['substitutions'];
  formations?: Record<string, string>;
  coaches?: MatchSummary['coaches'];
  events?: MatchSummary['events'];
  selection?: {
    teamId: string | null;
    inspectedPlayer: { teamId: string; name: string } | null;
    onChange: (teamId: string) => void;
    onInspect: (player: { teamId: string; name: string } | null) => void;
  };
}) {
  const sectionId = useId();
  const [showHelp, setShowHelp] = useState(false);
  const teams = [match.home, match.away];
  const [teamId, setTeamId] = useState<string | null>(null);
  const totals = Object.fromEntries(
    teams.map((team) => [team.id, players.filter((player) => player.teamId === team.id).length]),
  );
  const activeId =
    (selection ? selection.teamId : teamId) ??
    (totals[match.home.id] ? match.home.id : totals[match.away.id] ? match.away.id : match.home.id);
  const active = teams.find((team) => team.id === activeId) ?? match.home;
  const selected = players.filter((player) => player.teamId === active.id);
  const starters = selected.filter((player) => player.starter);
  const substitutes = selected.filter((player) => !player.starter);
  const formation = formations[active.id];
  const pitch = buildPitch(selected, formation);
  const rememberedPlayer = selection?.inspectedPlayer ?? null;
  const inspectedName = rememberedPlayer && rememberedPlayer.teamId === active.id ? rememberedPlayer.name : null;
  const playerTeam = (name: string) => players.find((player) => player.name === name)?.teamId;
  // ESPN sometimes omits the team on a substitution; infer it from the players
  // instead of showing the same substitution under both teams.
  const teamSubs = substitutions.filter(
    (sub) => (sub.teamId || playerTeam(sub.playerIn) || playerTeam(sub.playerOut)) === active.id,
  );
  const coachNames = coaches
    .filter((coach) => coach.teamId === active.id && coach.name.trim())
    .map((coach) => coach.name);
  const lineupCount = (id: string) =>
    totals[id] ? `${totals[id]} ${totals[id] === 1 ? 'player' : 'players'}` : 'No lineup';
  const missingLineupNote =
    match.status === 'scheduled'
      ? 'Lineups usually appear about an hour before kick-off.'
      : 'No lineup was published for this match.';
  // Without any starter flag the squad list above already covers every player, so only
  // substitutes the roster does not name can form a bench.
  const bench = benchRows(starters.length ? substitutes : [], teamSubs, selected);
  const usedBench = bench.filter((row) => row.used);
  const unusedBench = bench.filter((row) => !row.used);
  const marksFor = (name: string) => playerMarks(name, active.id, events, teamSubs);
  const lineupRef = useRef<HTMLDivElement>(null);
  const selectTeam = (id: string) => {
    if (id === active.id) return;
    setShowHelp(false);
    if (selection) selection.onChange(id);
    else setTeamId(id);
    requestAnimationFrame(() => {
      const body = lineupRef.current?.closest<HTMLElement>('.detail-body');
      const centre = lineupRef.current?.closest<HTMLElement>('.match-centre');
      if (body && centre)
        body.scrollTo({ top: body.scrollTop + centre.getBoundingClientRect().top - body.getBoundingClientRect().top });
    });
  };
  return (
    <div className="lineups" ref={lineupRef}>
      <div className="lineup-tabs" role="tablist" aria-label="Lineups by team">
        {teams.map((team) => (
          <button
            key={team.id}
            role="tab"
            id={sectionId + '-tab-' + team.id}
            aria-selected={active.id === team.id}
            aria-controls={sectionId + '-panel'}
            tabIndex={active.id === team.id ? 0 : -1}
            className={'lineup-tab ' + (team.id === match.home.id ? 'is-home' : 'is-away')}
            title={`${team.name} · ${lineupCount(team.id)}`}
            onClick={() => selectTeam(team.id)}
            onKeyDown={(event) => {
              if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
              event.preventDefault();
              const current = Math.max(
                0,
                teams.findIndex((team) => team.id === active.id),
              );
              const nextIndex =
                event.key === 'Home'
                  ? 0
                  : event.key === 'End'
                    ? teams.length - 1
                    : event.key === 'ArrowRight'
                      ? (current + 1) % teams.length
                      : (current + teams.length - 1) % teams.length;
              const next = teams[nextIndex];
              selectTeam(next.id);
              document.getElementById(sectionId + '-tab-' + next.id)?.focus();
            }}
          >
            <Badge team={team} />
            <span className="lineup-tab-copy">
              <span className="lineup-team-name">{team.name}</span>
              {formations[team.id] && (
                <>
                  {' '}
                  <span className="lineup-tab-formation">{formations[team.id]}</span>
                </>
              )}
            </span>
            <small className={totals[team.id] ? 'sr-only' : undefined}> {lineupCount(team.id)}</small>
          </button>
        ))}
      </div>
      <div role="tabpanel" id={sectionId + '-panel'} aria-labelledby={sectionId + '-tab-' + active.id} tabIndex={0}>
        {/* Without a pitch the selected team tab already names the side; the list has its own Starting XI heading. */}
        {pitch && (
          <div className="lineup-heading">
            <h3>Starting XI</h3>
            <small className="kickoff-note">Formation at kickoff</small>
            <button
              type="button"
              className="icon-button lineup-help-toggle"
              aria-label="About this lineup"
              aria-expanded={showHelp}
              aria-controls={showHelp ? sectionId + '-help' : undefined}
              title="About this lineup"
              onClick={() => setShowHelp((open) => !open)}
            >
              <Info size={14} aria-hidden="true" />
            </button>
          </div>
        )}
        {coachNames.length > 0 && (
          <div className="coach-row">
            <span>{coachNames.length === 1 ? 'Coach' : 'Coaches'}</span>
            <strong>{coachNames.join(', ')}</strong>
          </div>
        )}
        {pitch && (
          <>
            {showHelp && (
              <div className="lineup-help" id={sectionId + '-help'}>
                <p>Starting positions at kickoff; icons show subsequent match events. Select a player for details.</p>
              </div>
            )}
            <LineupPitch
              key={active.id}
              team={active}
              pitch={pitch}
              marksFor={marksFor}
              inspected={selection ? inspectedName : undefined}
              onInspect={
                selection ? (name) => selection.onInspect(name ? { teamId: active.id, name } : null) : undefined
              }
            />
            <p className="lineup-legend" aria-label="Lineup symbols">
              <span>
                <span className="legend-goal" aria-hidden="true">
                  <FootballIcon size={10} />
                </span>{' '}
                Goal
              </span>
              <span>
                <b className="legend-og">OG</b> Own goal
              </span>
              <span>
                <b className="legend-assist">A</b> Assist
              </span>
              <span>
                <span className="legend-cards" aria-hidden="true">
                  <i className="match-card-icon card-yellow" />
                  <i className="match-card-icon card-red" />
                </span>
                Card
              </span>
              <span>
                <span className="legend-sub-pill" aria-hidden="true">
                  <ArrowDown size={10} strokeWidth={2.6} className="legend-sub-off" />
                </span>{' '}
                Subbed off
              </span>
              <span>
                <i className="legend-keeper-swatch" aria-hidden="true" /> GK
              </span>
            </p>
          </>
        )}
        {!pitch && starters.length === 11 && (
          <p className="field-note">
            <strong>Formation pitch unavailable for this lineup.</strong> The provider has not published this team's
            shape; every starter is listed below.
          </p>
        )}
        {!selected.length && (
          <p className="field-note">
            <strong>Lineup unavailable</strong> {missingLineupNote}
          </p>
        )}
        {starters.length > 0 &&
          (pitch ? (
            <details className="lineup-roster" key={active.id}>
              <summary>
                <ChevronRight size={14} className="disclosure-chevron" aria-hidden="true" />
                <span>Starting XI details</span>
              </summary>
              <h4 className="sr-only">Starting XI players by position</h4>
              <PlayerList players={starters} substitutions={teamSubs} marksFor={marksFor} compactPitchDetails />
            </details>
          ) : (
            <>
              <h3 className="lineup-section-title">
                Starting XI <small className="kickoff-note">at kickoff</small>
              </h3>
              <PlayerList players={starters} substitutions={teamSubs} marksFor={marksFor} />
            </>
          ))}
        {starters.length === 0 && selected.length > 0 && (
          <>
            <h3 className="lineup-section-title">Squad</h3>
            <PlayerList players={selected} substitutions={teamSubs} marksFor={marksFor} />
          </>
        )}
        {bench.length > 0 && (
          <>
            <h3 className="lineup-section-title">Substitutes</h3>
            {usedBench.length > 0 && (
              <>
                <h4 className="roster-group-title">Used substitutes · {usedBench.length}</h4>
                <BenchList rows={usedBench} marksFor={marksFor} />
              </>
            )}
            {unusedBench.length > 0 && (
              <>
                <h4 className="roster-group-title">Unused substitutes · {unusedBench.length}</h4>
                <BenchList rows={unusedBench} marksFor={marksFor} />
              </>
            )}
          </>
        )}
      </div>
    </div>
  );
}
