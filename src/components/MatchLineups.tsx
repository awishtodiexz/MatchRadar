import { useId, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import ArrowDown from 'lucide-react/icons/arrow-down';
import ChevronRight from 'lucide-react/icons/chevron-right';
import Info from 'lucide-react/icons/info';
import X from 'lucide-react/icons/x';
import type { Match } from '../types';
import { clubKit } from '../clubColors';
import type { MatchSummary } from '../useMatchSummary';
import { formatMinute, isEastAsianSurnameFirst, shortPlayerName, unannouncedLineupNote } from '../presentation';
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
  const trimmedShort = shortName?.trim();
  if (trimmedShort) {
    const surnameInitial = name.trim().charAt(0);
    if (
      isEastAsianSurnameFirst(name) &&
      surnameInitial &&
      trimmedShort.toLowerCase().startsWith(`${surnameInitial.toLowerCase()}.`)
    ) {
      return shortPlayerName(name);
    }
    return trimmedShort;
  }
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
      marks.notes.push(`Goal ${minute}${/^penalty/i.test(event.kind) ? ' (pen)' : ''}`);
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
  const pitchSizeClass = lines.length >= 6 ? ' is-tall' : lines.length === 5 ? ' is-five' : '';
  const startTop = lines.length >= 6 ? 3.5 : lines.length === 5 ? 3.8 : 4.5;
  const verticalSpan = lines.length >= 6 ? 82 : lines.length === 5 ? 79 : 76;
  return (
    <>
      <div
        className={'lineup-pitch' + pitchSizeClass}
        role="group"
        aria-label={`${team.name} starting XI at kick-off`}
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
          const top = startTop + (index * verticalSpan) / (lines.length - 1);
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
                  marks.goals > 1 ? String(marks.goals) : '',
                  marks.assists ? `A${marks.assists > 1 ? marks.assists : ''}` : '',
                  marks.ownGoals ? `OG${marks.ownGoals > 1 ? marks.ownGoals : ''}` : '',
                ]
                  .filter(Boolean)
                  .join(' ');
                const off = marks.off ? formatMinute(marks.off) : '';
                const shirt = [player.jersey || '–', badges, pitchLabel(player), off].filter(Boolean).join(' ');
                const label = `${shirt} · ${player.name} · ${team.name} · ${position}${marks.notes.length ? ` · ${marks.notes.join(', ')}` : ''}`;
                const tooltip = `${player.name}${player.jersey ? ` (#${player.jersey})` : ''} · ${team.name} · ${position}${marks.notes.length ? ` — ${marks.notes.join(' · ')}` : ''}`;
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
                    title={tooltip}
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
                        <span className="pitch-corner pitch-corner-tl">
                          <span className="pitch-badge badge-cards" title={cardTitle}>
                            {marks.yellow > 0 && <i className="match-card-icon card-yellow" />}
                            {marks.red && <i className="match-card-icon card-red" />}
                          </span>
                        </span>
                      )}
                      {marks.goals > 0 && (
                        <span className="pitch-corner pitch-corner-tr">
                          <span
                            className={'pitch-badge badge-goal' + (marks.goals > 1 ? ' has-count' : '')}
                            title={`${marks.goals === 1 ? 'Goal' : 'Goals'} ${marks.goalMinutes.join(', ')}`}
                          >
                            <FootballIcon size={11} />
                            {marks.goals > 1 && <b>{marks.goals}</b>}
                          </span>
                        </span>
                      )}
                      {marks.assists > 0 && (
                        <span className="pitch-corner pitch-corner-br">
                          <span
                            className={'pitch-badge badge-assist' + (marks.assists > 1 ? ' has-count' : '')}
                            title={`${marks.assists === 1 ? 'Assist' : 'Assists'} ${marks.assistMinutes.join(', ')}`}
                          >
                            A{marks.assists > 1 && <b>{marks.assists}</b>}
                          </span>
                        </span>
                      )}
                      {marks.ownGoals > 0 && (
                        <span className="pitch-corner pitch-corner-bl">
                          <span
                            className={'pitch-badge badge-og' + (marks.ownGoals > 1 ? ' has-count' : '')}
                            title={`Own goal ${marks.ownGoalMinutes.join(', ')}`}
                          >
                            OG
                            {marks.ownGoals > 1 && <b>{marks.ownGoals}</b>}
                          </span>
                        </span>
                      )}
                    </span>{' '}
                    <span className="pitch-name-row" aria-hidden="true">
                      <span className="pitch-name">{pitchLabel(player)}</span>
                    </span>
                    {off && (
                      <>
                        {' '}
                        <span
                          className="pitch-off"
                          aria-hidden="true"
                          title={
                            marks.replacedBy
                              ? `Subbed off ${off} · replaced by ${marks.replacedBy}`
                              : `Subbed off ${off}`
                          }
                        >
                          <ArrowDown size={10} strokeWidth={3} />
                          {off}
                        </span>
                      </>
                    )}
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
            <X size={13} aria-hidden="true" />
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

const samePlayerName = (a?: string | null, b?: string | null) =>
  Boolean(a && b) && a!.trim().toLocaleLowerCase() === b!.trim().toLocaleLowerCase();

/** Used substitutes first in the order they came on, then the unused ones by shirt number. */
function benchRows(substitutes: Player[], subs: Sub[], squad: Player[] = substitutes): BenchRow[] {
  const hasSubEvents = subs.length > 0;
  const rows: BenchRow[] = substitutes.map((player, index) => {
    const on = subs.find((sub) => samePlayerName(sub.playerIn, player.name));
    return {
      key: `${player.name}-${index}`,
      name: player.name,
      jersey: player.jersey,
      position: /^sub$/i.test(player.position.trim()) ? '' : player.position,
      on,
      off: subs.find((sub) => samePlayerName(sub.playerOut, player.name)),
      used: hasSubEvents ? !!on : !!player.subbedIn,
    };
  });
  // A substitution whose incoming player is not already represented in the bench list must still appear.
  for (const sub of subs) {
    if (!sub.playerIn.trim()) continue;
    const alreadyOnBench = rows.some((row) => samePlayerName(row.name, sub.playerIn));
    if (!alreadyOnBench) {
      const fromSquad = squad.find((player) => samePlayerName(player.name, sub.playerIn));
      rows.push({
        key: `sub-${sub.minute}-${sub.playerIn}`,
        name: fromSquad?.name ?? sub.playerIn,
        jersey: fromSquad?.jersey,
        position: fromSquad && !/^sub$/i.test(fromSquad.position.trim()) ? fromSquad.position : '',
        on: sub,
        off: subs.find((other) => samePlayerName(other.playerOut, sub.playerIn)),
        used: true,
      });
    }
  }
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
      {notes.map((note, index) => {
        const split = /^(.*)\s+(\d+(?:\+\d+)?['′](?:\s*\(pen\))?)$/.exec(note);
        return (
          <span key={index} className={note.startsWith('Goal') ? 'is-goal-note' : undefined}>
            <span className="note-icon" aria-hidden="true">
              {(note.startsWith('Goal') || note.startsWith('Own goal')) && (
                <FootballIcon size={11} ownGoal={note.startsWith('Own goal')} />
              )}
              {note.startsWith('Assist') && <span className="pitch-badge badge-assist note-assist-icon">A</span>}
              {note.startsWith('Yellow card') && <i className="match-card-icon card-yellow" />}
              {/^(?:Red card|Second yellow card)/.test(note) && <i className="match-card-icon card-red" />}
            </span>
            {split ? (
              <>
                <span className="note-label">{split[1]}</span> <span className="note-minute">{split[2]}</span>
              </>
            ) : (
              <span className="note-label">{note}</span>
            )}
          </span>
        );
      })}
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
                    {player.jersey && <span className="jersey">{player.jersey}</span>}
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

function BenchList({
  rows,
  used,
  marksFor,
}: {
  rows: BenchRow[];
  used: boolean;
  marksFor: (name: string) => PlayerMarks;
}) {
  const hasJerseys = rows.some((row) => Boolean(row.jersey));
  return (
    <ul className={'lineup-list bench-list ' + (used ? 'is-used-list' : 'is-unused-list')}>
      {rows.map((row) => (
        <li key={row.key} className={row.used ? 'is-used' : 'is-unused'}>
          {used && (
            <span className="bench-minute">
              {row.on ? (
                <span className="sub-marker on" title={`Substituted on at ${formatMinute(row.on.minute)}`}>
                  ↑ {formatMinute(row.on.minute)}
                </span>
              ) : (
                <span className="bench-status-used">Used</span>
              )}
              {row.off && (
                <span className="sub-marker off" title={`Substituted off at ${formatMinute(row.off.minute)}`}>
                  ↓ {formatMinute(row.off.minute)}
                </span>
              )}
            </span>
          )}
          {hasJerseys &&
            (row.jersey ? (
              <span className="jersey">{row.jersey}</span>
            ) : (
              <span className="jersey is-empty" aria-hidden="true" />
            ))}
          <span className="bench-name">
            {row.name}
            {row.on && <small className="sub-for">for {row.on.playerOut}</small>}
          </span>
          <span className="bench-meta">
            <PlayerEventNotes marks={marksFor(row.name)} />
            {row.position && (
              <small className="bench-pos">
                <Position position={row.position} />
              </small>
            )}
          </span>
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
    match.status === 'scheduled' ? unannouncedLineupNote(match.kickoff) : 'No lineup was published for this match.';
  // Without any starter flag the squad list above already covers every player, so only
  // substitutes the roster does not name can form a bench.
  const bench = benchRows(starters.length ? substitutes : [], teamSubs, selected);
  const usedBench = bench.filter((row) => row.used);
  const unusedBench = bench.filter((row) => !row.used);
  const marksFor = (name: string) => playerMarks(name, active.id, events, teamSubs);
  const kit = clubKit(active.id);
  const pitchMarks = pitch ? [...pitch.lines.flat(), pitch.keeper].map((player) => marksFor(player.name)) : [];
  const legendFlags = {
    goal: pitchMarks.some((m) => m.goals > 0),
    ownGoal: pitchMarks.some((m) => m.ownGoals > 0),
    assist: pitchMarks.some((m) => m.assists > 0),
    yellow: pitchMarks.some((m) => m.yellow > 0),
    red: pitchMarks.some((m) => m.red),
    subOff: pitchMarks.some((m) => Boolean(m.off)),
  };
  const showLegend =
    legendFlags.goal ||
    legendFlags.ownGoal ||
    legendFlags.assist ||
    legendFlags.yellow ||
    legendFlags.red ||
    legendFlags.subOff;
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
      <div
        role="tabpanel"
        id={sectionId + '-panel'}
        aria-labelledby={sectionId + '-tab-' + active.id}
        tabIndex={0}
        style={kit && ({ '--kit': kit.fill, '--kit-ink': kit.ink } as CSSProperties)}
      >
        {/* Without a pitch the selected team tab already names the side; the list has its own Starting XI heading. */}
        {pitch && (
          <div className="lineup-card lineup-pitch-card">
            <h3 className="sr-only">Starting XI</h3>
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
            <div className="lineup-key">
              {showLegend ? (
                <p className="lineup-legend" aria-label="Lineup symbols">
                  {legendFlags.goal && (
                    <span>
                      <span className="pitch-badge badge-goal" aria-hidden="true">
                        <FootballIcon size={11} />
                      </span>{' '}
                      Goal
                    </span>
                  )}
                  {legendFlags.ownGoal && (
                    <span>
                      <span className="pitch-badge badge-og" aria-hidden="true">
                        OG
                      </span>{' '}
                      Own goal
                    </span>
                  )}
                  {legendFlags.assist && (
                    <span>
                      <span className="pitch-badge badge-assist" aria-hidden="true">
                        A
                      </span>{' '}
                      Assist
                    </span>
                  )}
                  {(legendFlags.yellow || legendFlags.red) && (
                    <span>
                      <span className="pitch-badge badge-cards" aria-hidden="true">
                        {legendFlags.yellow && <i className="match-card-icon card-yellow" />}
                        {legendFlags.red && <i className="match-card-icon card-red" />}
                      </span>{' '}
                      Card
                    </span>
                  )}
                  {legendFlags.subOff && (
                    <span>
                      <ArrowDown size={11} strokeWidth={3} className="legend-sub-off" aria-hidden="true" /> Subbed off
                    </span>
                  )}
                </p>
              ) : (
                <p className="lineup-caption">Formation at kick-off</p>
              )}
              <button
                type="button"
                className="stat-info lineup-help-toggle"
                aria-label="About this lineup"
                aria-expanded={showHelp}
                aria-controls={showHelp ? sectionId + '-help' : undefined}
                title="About this lineup"
                onClick={() => setShowHelp((open) => !open)}
              >
                <Info size={12} aria-hidden="true" />
              </button>
            </div>
            {showHelp && (
              <div className="lineup-help" id={sectionId + '-help'}>
                <p>Starting positions at kick-off; icons show subsequent match events. Select a player for details.</p>
              </div>
            )}
          </div>
        )}
        {coachNames.length > 0 && (
          <div className="coach-row lineup-card">
            <span>{coachNames.length === 1 ? 'Coach' : 'Coaches'}</span>
            <strong>{coachNames.join(', ')}</strong>
          </div>
        )}
        {!pitch && starters.length === 11 && (
          <p className="field-note">
            <strong>Formation pitch unavailable for this lineup.</strong> The provider has not published this team’s
            shape; every starter is listed below.
          </p>
        )}
        {!selected.length && (
          <p className="field-note">
            <strong>Lineup unavailable</strong> {missingLineupNote}
          </p>
        )}
        {!pitch && starters.length > 0 && (
          <section className="lineup-card">
            <h3 className="lineup-section-title">
              Starting XI <small className="kickoff-note">at kick-off</small>
            </h3>
            <PlayerList players={starters} substitutions={teamSubs} marksFor={marksFor} />
          </section>
        )}
        {starters.length === 0 && selected.length > 0 && (
          <section className="lineup-card">
            <h3 className="lineup-section-title">Squad</h3>
            <PlayerList players={selected} substitutions={teamSubs} marksFor={marksFor} />
          </section>
        )}
        {bench.length > 0 && (
          <>
            <h3 className="sr-only">Substitutes</h3>
            {usedBench.length > 0 && (
              <section className="lineup-card">
                <h4 className="lineup-section-title">Used substitutes · {usedBench.length}</h4>
                <BenchList rows={usedBench} used marksFor={marksFor} />
              </section>
            )}
            {unusedBench.length > 0 && (
              <section className="lineup-card">
                <h4 className="lineup-section-title">
                  {match.status === 'fulltime' ? 'Unused substitutes' : 'On the bench'} · {unusedBench.length}
                </h4>
                <BenchList rows={unusedBench} used={false} marksFor={marksFor} />
              </section>
            )}
          </>
        )}
        {pitch && (
          <details className="lineup-roster lineup-card" key={active.id}>
            <summary>
              <ChevronRight size={14} className="disclosure-chevron" aria-hidden="true" />
              <span>Starting XI details</span>
            </summary>
            <h4 className="sr-only">Starting XI players by position</h4>
            <PlayerList players={starters} substitutions={teamSubs} marksFor={marksFor} compactPitchDetails />
          </details>
        )}
      </div>
    </div>
  );
}
