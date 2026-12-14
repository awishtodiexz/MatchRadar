import { memo, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import ArrowDown from 'lucide-react/icons/arrow-down';
import ArrowUp from 'lucide-react/icons/arrow-up';
import ChevronRight from 'lucide-react/icons/chevron-right';
import Info from 'lucide-react/icons/info';
import X from 'lucide-react/icons/x';
import type { Match } from '../types';
import { clubKit } from '../clubColors';
import type { MatchSummary } from '../useMatchSummary';
import { formatMinute, isEastAsianSurnameFirst, shortPlayerName, unannouncedLineupNote } from '../presentation';
import { FootballIcon } from './MatchEvents';
import { goalAssist, isCard, isMatchGoal, isSecondYellowEvent } from './matchEventKinds';
import { searchText, tableTeamName } from '../teams';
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
  if (/^(LCB|LCM|LAM)$/.test(code) || /-L$/.test(code)) return 1;
  if (/^(RCB|RCM|RAM)$/.test(code) || /-R$/.test(code)) return 3;
  return 2;
};
function surnameOf(name: string): string {
  const trimmed = name.trim();
  const words = trimmed.split(/\s+/);
  if (words.length < 2) return trimmed;
  let surnameStart = words.length - 1;
  while (
    surnameStart > 1 &&
    /^(mac|mc|o['’]|st\.|san|de|del|da|das|do|dos|di|van|von|der|den|la|le|el|al|bin|ben)$/i.test(
      words[surnameStart - 1],
    )
  )
    surnameStart--;
  return words.slice(surnameStart).join(' ');
}

function pitchLabel({ name, shortName }: Player, surnameOnly = false): string {
  const trimmedShort = shortName?.trim();
  let label: string;
  let fromShortName = false;
  if (trimmedShort) {
    const surnameInitial = name.trim().charAt(0);
    if (
      isEastAsianSurnameFirst(name) &&
      surnameInitial &&
      trimmedShort.toLowerCase().startsWith(`${surnameInitial.toLowerCase()}.`)
    ) {
      label = shortPlayerName(name);
    } else {
      label = trimmedShort;
      fromShortName = true;
    }
  } else {
    label = shortPlayerName(name);
  }
  if (!surnameOnly || isEastAsianSurnameFirst(name)) return label;
  return fromShortName ? label.replace(/^[^.\s]\.\s+/, '') : surnameOf(name);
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
  const defenderCount = outfield.filter((player) => band(player.position) === 1).length;
  if (defenderCount < shape[0] || defenderCount - shape[0] > (shape[1] ?? 0)) return null;
  const orderLine = (line: MatchSummary['players']) => {
    const ordered = [...line].sort((a, b) => lateralOrder(a.position) - lateralOrder(b.position) || byPlace(a, b));
    const centrePlayers = line.filter((player) => lateralOrder(player.position) === 2);
    if (centrePlayers.length < 2) return ordered;
    const centre = (ordered.length - 1) / 2;
    const centreSlots = ordered
      .flatMap((player, index) => (lateralOrder(player.position) === 2 ? [index] : []))
      .sort((a, b) => Math.abs(a - centre) - Math.abs(b - centre) || a - b);
    const result = [...ordered];
    centreSlots.forEach((slot, index) => {
      result[slot] = centrePlayers[index];
    });
    return result;
  };
  let cursor = 0;
  const lines = shape.map((count) => {
    const sliced = outfield.slice(cursor, cursor + count);
    cursor += count;
    return orderLine(sliced);
  });
  const finalLine = lines[lines.length - 1];
  if (!finalLine?.length || Math.min(...finalLine.map((player) => band(player.position))) < 4) return null;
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
  secondYellow: boolean;
  benchRed: boolean;
  benchRedMinute?: string;
  benchYellowMinutes: string[];
  off?: string;
  replacedBy?: string;
  notes: string[];
}

/**
 * Diacritic-folded name key: rosters and event feeds spell the same player
 * differently ("Diego Gómez" vs "Diego Gomez"), so linking marks and
 * substitutions to pitch players must compare folded names, never raw text.
 */
const foldNameKey = (name?: string | null): string => searchText(name ?? '');

const samePlayerName = (a?: string | null, b?: string | null): boolean => {
  const keyA = foldNameKey(a);
  return Boolean(keyA) && keyA === foldNameKey(b);
};

/** Shirt-token label: the number when known, otherwise the player's initials. */
export const jerseyLabel = (player: { name: string; jersey?: string | null }): string => {
  const number = player.jersey?.trim();
  if (number) return number;
  const words = player.name.trim().split(/\s+/).filter(Boolean);
  if (!words.length) return '–';
  // Code-point indexing: charAt(0) would split astral characters in half.
  const first = (word: string) => Array.from(word)[0] ?? '';
  if (words.length === 1) return first(words[0]).toUpperCase();
  return `${first(words[0])}${first(words[words.length - 1])}`.toUpperCase();
};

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
    secondYellow: false,
    benchRed: false,
    benchYellowMinutes: [],
    notes: [],
  };
  for (const event of events) {
    if (event.kind !== 'own-goal' && event.teamId && event.teamId !== teamId) continue;
    const minute = formatMinute(event.minute);
    if (samePlayerName(goalAssist(event), name)) {
      marks.assists++;
      marks.assistMinutes.push(minute);
      marks.notes.push(`Assist ${minute}`);
    }
    if (!samePlayerName(event.participants?.[0], name)) continue;
    if (event.kind === 'own-goal') {
      marks.ownGoals++;
      marks.ownGoalMinutes.push(minute);
      marks.notes.push(`Own goal ${minute}`);
    } else if (isMatchGoal(event)) {
      marks.goals++;
      marks.goalMinutes.push(minute);
      marks.notes.push(`Goal ${minute}${/^penalty/i.test(event.kind) ? ' (pen)' : ''}`);
    } else if (isCard(event.kind)) {
      const isSecondYellow = isSecondYellowEvent(event);
      const isSendingOff = isSecondYellow || /red/i.test(event.kind);
      const cardLabel = isSecondYellow ? 'Second yellow card' : isSendingOff ? 'Red card' : 'Yellow card';
      if (event.benchDismissal) {
        // Sent off from the bench (often after being substituted off): show the
        // card, but never present it as a dismissal while on the pitch.
        marks.notes.push(`${cardLabel} (bench dismissal) ${minute}`);
        if (isSendingOff) {
          marks.benchRed = true;
          marks.benchRedMinute = minute;
          if (isSecondYellow) marks.secondYellow = true;
        } else {
          marks.benchYellowMinutes.push(minute);
        }
      } else if (isSendingOff) {
        marks.red = true;
        marks.redMinute = minute;
        if (isSecondYellow) marks.secondYellow = true;
        marks.notes.push(`${cardLabel} ${minute}`);
      } else {
        marks.yellow++;
        marks.yellowMinutes.push(minute);
        marks.notes.push(`Yellow card ${minute}`);
      }
    }
  }
  const off = subs.find((sub) => samePlayerName(sub.playerOut, name));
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
  const pitchSizeClass = lines.length >= 5 ? 'is-many-rows' : '';
  const pitchRef = useRef<HTMLDivElement>(null);
  const [nameLayout, setNameLayout] = useState<{
    surname: ReadonlySet<string>;
    pillMax: ReadonlyMap<string, number>;
  }>({ surname: new Set(), pillMax: new Map() });
  useLayoutEffect(() => {
    const root = pitchRef.current;
    if (!root) return;
    const measure = () => {
      const sample = root.querySelector<HTMLElement>('.pitch-name');
      if (!sample || root.clientWidth === 0) return;
      const sampleStyle = getComputedStyle(sample);
      const measurer = document.createElement('span');
      measurer.style.position = 'absolute';
      measurer.style.visibility = 'hidden';
      measurer.style.whiteSpace = 'nowrap';
      measurer.style.pointerEvents = 'none';
      measurer.style.fontFamily = sampleStyle.fontFamily;
      measurer.style.fontSize = sampleStyle.fontSize;
      measurer.style.fontWeight = sampleStyle.fontWeight;
      measurer.style.letterSpacing = sampleStyle.letterSpacing;
      document.body.appendChild(measurer);
      const textWidth = (text: string) => {
        measurer.textContent = text;
        return measurer.offsetWidth;
      };
      const flat = lines.flat();
      const surname = new Set<string>();
      const pillMax = new Map<string, number>();
      let cursor = 0;
      root.querySelectorAll('.pitch-row').forEach((row) => {
        const rowEl = row as HTMLElement;
        const buttons = [...rowEl.querySelectorAll<HTMLElement>('.pitch-player')];
        const items = buttons.flatMap((button) => {
          const player = flat[cursor++];
          const nameEl = button.querySelector<HTMLElement>('.pitch-name');
          if (!player || !nameEl) return [];
          const style = getComputedStyle(nameEl);
          const padding = Number.parseFloat(style.paddingLeft || '0') + Number.parseFloat(style.paddingRight || '0');
          const baseText = pitchLabel(player, false);
          const surnameText = pitchLabel(player, true);
          const baseWidth = textWidth(baseText);
          const surnameWidth = textWidth(surnameText);
          return [
            {
              key: String(player.formationPlace ?? player.name),
              centre: button.offsetLeft + button.offsetWidth / 2,
              centreInPitch: rowEl.offsetLeft + button.offsetLeft + button.offsetWidth / 2,
              buttonWidth: button.clientWidth,
              baseText,
              surnameText,
              basePill: baseWidth + padding,
              surnamePill: surnameWidth + padding,
              alloc: 24,
            },
          ];
        });
        const displayPill = items.map((item) =>
          item.basePill <= item.buttonWidth ? item.basePill : Math.min(item.surnamePill, item.buttonWidth),
        );
        items.forEach((item, index) => {
          const halfLeft =
            index > 0 ? item.centre - items[index - 1].centre - displayPill[index - 1] / 2 - 2 : Infinity;
          const halfRight =
            index < items.length - 1
              ? items[index + 1].centre - item.centre - displayPill[index + 1] / 2 - 2
              : Infinity;
          const half = Math.min(halfLeft, halfRight, item.centreInPitch - 2, root.clientWidth - item.centreInPitch - 2);
          item.alloc = Math.max(24, Math.floor(half * 2));
          pillMax.set(item.key, item.alloc);
        });
        if (items.some((item) => item.basePill + 2 > item.alloc && item.surnameText !== item.baseText))
          items.forEach((item) => surname.add(item.key));
      });
      measurer.remove();
      const sigOf = (names: ReadonlySet<string>, widths: ReadonlyMap<string, number>) =>
        `${[...widths.entries()]
          .map(([key, value]) => `${key}:${value}`)
          .sort()
          .join('|')}§${[...names].sort().join(',')}`;
      const sig = sigOf(surname, pillMax);
      setNameLayout((prev) => (sigOf(prev.surname, prev.pillMax) === sig ? prev : { surname, pillMax }));
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => measure());
    observer.observe(root);
    return () => observer.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pitch]);
  return (
    <>
      <div
        ref={pitchRef}
        className={'lineup-pitch' + (pitchSizeClass ? ` ${pitchSizeClass}` : '')}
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
        <span className="pitch-arc pitch-arc-tl" aria-hidden="true" />
        <span className="pitch-arc pitch-arc-tr" aria-hidden="true" />
        <span className="pitch-arc pitch-arc-bl" aria-hidden="true" />
        <span className="pitch-arc pitch-arc-br" aria-hidden="true" />
        {lines.map((line, index) => {
          return (
            <div className={`pitch-row pitch-row-n${line.length}`} key={index}>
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
                const shirtNumber = jerseyLabel(player);
                const nameKey = String(player.formationPlace ?? player.name);
                const displayName = pitchLabel(player, nameLayout.surname.has(nameKey));
                const shirt = [shirtNumber, badges, off, displayName].filter(Boolean).join(' ');
                const label = `${shirt} · ${player.name} · ${team.name} · ${position}${marks.notes.length ? ` · ${marks.notes.join(', ')}` : ''}`;
                const tooltip = `${player.name}${player.jersey ? ` (#${player.jersey})` : ''} · ${team.name} · ${position}${marks.notes.length ? ` — ${marks.notes.join(' · ')}` : ''}`;
                const benchDismissal = marks.benchRed || marks.benchYellowMinutes.length > 0;
                const cardTitle = [
                  marks.yellow > 0 ? `Yellow card ${marks.yellowMinutes.join(', ')}` : '',
                  marks.secondYellow && marks.red
                    ? `Second yellow card ${marks.redMinute}`
                    : marks.red
                      ? `Red card ${marks.redMinute}`
                      : '',
                  marks.benchYellowMinutes.length
                    ? `Yellow card (bench dismissal) ${marks.benchYellowMinutes.join(', ')}`
                    : '',
                  marks.benchRed
                    ? `${marks.secondYellow && !marks.red ? 'Second yellow card' : 'Red card'} (bench dismissal) ${marks.benchRedMinute}`
                    : '',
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
                      <span
                        className={
                          'pitch-shirt ' +
                          (player === pitch.keeper ? 'is-keeper ' : '') +
                          (player.jersey ? '' : 'is-no-number')
                        }
                      >
                        <span className="pitch-shirt-number">{shirtNumber}</span>
                      </span>{' '}
                      {(marks.yellow > 0 || marks.red || benchDismissal) && (
                        <span className="pitch-corner pitch-corner-tl">
                          <span
                            className={'pitch-badge badge-cards' + (benchDismissal ? ' is-bench-dismissal' : '')}
                            title={cardTitle}
                          >
                            {(marks.yellow > 0 || marks.secondYellow || marks.benchYellowMinutes.length > 0) && (
                              <i className={'match-card-icon card-yellow' + (marks.secondYellow ? ' is-pair' : '')} />
                            )}
                            {(marks.red || marks.benchRed) && (
                              <i className={'match-card-icon card-red' + (marks.secondYellow ? ' is-pair' : '')} />
                            )}
                          </span>
                        </span>
                      )}
                      {marks.goals > 0 && (
                        <span className="pitch-corner pitch-corner-tr">
                          <span
                            className={'pitch-badge badge-goal' + (marks.goals > 1 ? ' has-count' : '')}
                            title={`${marks.goals === 1 ? 'Goal' : 'Goals'} ${marks.goalMinutes.join(', ')}`}
                          >
                            <FootballIcon size={10} />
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
                            <FootballIcon size={10} ownGoal />
                            {marks.ownGoals > 1 && <b>{marks.ownGoals}</b>}
                          </span>
                        </span>
                      )}
                    </span>{' '}
                    {off && (
                      <span
                        className="pitch-off pitch-off-corner"
                        aria-hidden="true"
                        title={
                          marks.replacedBy ? `Subbed off ${off} · replaced by ${marks.replacedBy}` : `Subbed off ${off}`
                        }
                      >
                        <ArrowDown size={9} strokeWidth={2} />
                        {off}
                      </span>
                    )}
                    <span className="pitch-name-row" aria-hidden="true">
                      <span
                        className="pitch-name"
                        style={
                          {
                            '--pitch-name-max': nameLayout.pillMax.has(nameKey)
                              ? `${nameLayout.pillMax.get(nameKey)}px`
                              : undefined,
                          } as CSSProperties
                        }
                      >
                        {displayName}
                      </span>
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
            className={
              'inspection-jersey' +
              (inspectedPlayer === pitch.keeper ? ' is-keeper' : '') +
              (inspectedPlayer.jersey ? '' : ' is-no-number')
            }
            aria-hidden="true"
          >
            {jerseyLabel(inspectedPlayer)}
          </span>
          <div className="inspection-copy">
            <strong>{inspectedPlayer.name}</strong>
            <span>
              {inspectedPlayer.jersey && <span className="sr-only">#{inspectedPlayer.jersey} · </span>}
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
            <X size={12} aria-hidden="true" />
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
  const grouped = notes.reduce<{ label: string; minutes: string[] }[]>((rows, note) => {
    const split = /^(.*)\s+(\d+(?:\+\d+)?['′](?:\s*\(pen\))?)$/.exec(note);
    const label = split ? split[1] : note;
    const minute = split ? split[2] : null;
    const existing = minute ? rows.find((row) => row.label === label) : undefined;
    if (existing && minute) existing.minutes.push(minute);
    else rows.push({ label, minutes: minute ? [minute] : [] });
    return rows;
  }, []);
  return grouped.length ? (
    <span className="player-event-notes">
      {grouped.map((row, index) => (
        <span key={index} className={row.label.startsWith('Goal') ? 'is-goal-note' : undefined}>
          <span className="note-icon" aria-hidden="true">
            {(row.label.startsWith('Goal') || row.label.startsWith('Own goal')) && (
              <FootballIcon size={11} ownGoal={row.label.startsWith('Own goal')} />
            )}
            {row.label.startsWith('Assist') && <span className="pitch-badge badge-assist note-assist-icon">A</span>}
            {(row.label.startsWith('Yellow card') || row.label.startsWith('Second yellow card')) && (
              <i className="match-card-icon card-yellow" />
            )}
            {/^(?:Red card|Second yellow card)/.test(row.label) && <i className="match-card-icon card-red" />}
          </span>
          <span className="note-label">{row.label}</span>
          {row.minutes.length > 0 && (
            <>
              {' '}
              <span className="note-minute">{row.minutes.join(', ')}</span>
            </>
          )}
        </span>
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
                const on = substitutions.find((sub) => samePlayerName(sub.playerIn, player.name));
                const off = substitutions.find((sub) => samePlayerName(sub.playerOut, player.name));
                return (
                  <li key={`${player.name}-${index}`}>
                    {player.jersey && <span className="jersey">{player.jersey}</span>}
                    <span>
                      {player.name}
                      {off?.playerIn && <small className="sub-for">replaced by {off.playerIn}</small>}
                      <PlayerEventNotes marks={marksFor(player.name)} />
                    </span>
                    <small>
                      <Position position={player.position} />
                      {off && (
                        <span className="sub-marker off" title={`Substituted off at ${formatMinute(off.minute)}`}>
                          {' '}
                          <ArrowDown size={12} strokeWidth={2} aria-hidden="true" /> {formatMinute(off.minute)}
                        </span>
                      )}
                      {on && (
                        <span className="sub-marker on" title={`Substituted on at ${formatMinute(on.minute)}`}>
                          {' '}
                          <ArrowUp size={12} strokeWidth={2} aria-hidden="true" /> {formatMinute(on.minute)}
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
                  <ArrowUp size={12} strokeWidth={2} aria-hidden="true" /> {formatMinute(row.on.minute)}
                </span>
              ) : (
                <span className="bench-status-used">Used</span>
              )}
              {row.off && (
                <span className="sub-marker off" title={`Substituted off at ${formatMinute(row.off.minute)}`}>
                  <ArrowDown size={12} strokeWidth={2} aria-hidden="true" /> {formatMinute(row.off.minute)}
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

export const MatchLineups = memo(function MatchLineups({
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
  const totals = useMemo(
    () =>
      Object.fromEntries(teams.map((team) => [team.id, players.filter((player) => player.teamId === team.id).length])),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [match.home.id, match.away.id, players],
  );
  const activeId =
    (selection ? selection.teamId : teamId) ??
    (totals[match.home.id] ? match.home.id : totals[match.away.id] ? match.away.id : match.home.id);
  const active = teams.find((team) => team.id === activeId) ?? match.home;
  const selected = useMemo(() => players.filter((player) => player.teamId === active.id), [players, active.id]);
  const starters = useMemo(() => selected.filter((player) => player.starter), [selected]);
  const substitutes = useMemo(() => selected.filter((player) => !player.starter), [selected]);
  const formation = formations[active.id];
  const pitch = useMemo(() => buildPitch(selected, formation), [selected, formation]);
  const rememberedPlayer = selection?.inspectedPlayer ?? null;
  const inspectedName = rememberedPlayer && rememberedPlayer.teamId === active.id ? rememberedPlayer.name : null;
  // ESPN sometimes omits the team on a substitution; infer it from the players
  // instead of showing the same substitution under both teams.
  const teamSubs = useMemo(() => {
    const playerTeam = (name: string) => players.find((player) => samePlayerName(player.name, name))?.teamId;
    return substitutions.filter(
      (sub) => (sub.teamId || playerTeam(sub.playerIn) || playerTeam(sub.playerOut)) === active.id,
    );
  }, [substitutions, players, active.id]);
  const coachNames = useMemo(
    () => coaches.filter((coach) => coach.teamId === active.id && coach.name.trim()).map((coach) => coach.name),
    [coaches, active.id],
  );
  const lineupCount = (id: string) =>
    totals[id] ? `${totals[id]} ${totals[id] === 1 ? 'player' : 'players'}` : 'No lineup';
  const missingLineupNote =
    match.status === 'scheduled' ? unannouncedLineupNote(match.kickoff) : 'No lineup was published for this match.';
  // Without any starter flag the squad list above already covers every player, so only
  // substitutes the roster does not name can form a bench.
  const bench = useMemo(
    () => benchRows(starters.length ? substitutes : [], teamSubs, selected),
    [starters.length, substitutes, teamSubs, selected],
  );
  const usedBench = useMemo(() => bench.filter((row) => row.used), [bench]);
  const unusedBench = useMemo(() => bench.filter((row) => !row.used), [bench]);
  const marksFor = (name: string) => playerMarks(name, active.id, events, teamSubs);
  const kit = clubKit(active.id);
  const pitchMarks = useMemo(
    () => (pitch ? [...pitch.lines.flat(), pitch.keeper].map((player) => marksFor(player.name)) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [pitch, active.id, events, teamSubs],
  );
  const legendFlags = useMemo(
    () => ({
      goal: pitchMarks.some((m) => m.goals > 0),
      ownGoal: pitchMarks.some((m) => m.ownGoals > 0),
      assist: pitchMarks.some((m) => m.assists > 0),
      yellow: pitchMarks.some((m) => m.yellow > 0 || m.benchYellowMinutes.length > 0),
      red: pitchMarks.some((m) => (m.red || m.benchRed) && !m.secondYellow),
      secondYellow: pitchMarks.some((m) => m.secondYellow),
      subOff: pitchMarks.some((m) => Boolean(m.off)),
    }),
    [pitchMarks],
  );
  const showLegend =
    legendFlags.goal ||
    legendFlags.ownGoal ||
    legendFlags.assist ||
    legendFlags.yellow ||
    legendFlags.red ||
    legendFlags.secondYellow ||
    legendFlags.subOff;
  const lineupRef = useRef<HTMLDivElement>(null);
  const lineupScrollRaf = useRef<number | null>(null);
  useEffect(
    () => () => {
      if (lineupScrollRaf.current !== null) cancelAnimationFrame(lineupScrollRaf.current);
    },
    [],
  );
  const selectTeam = (id: string) => {
    if (id === active.id) return;
    setShowHelp(false);
    if (selection) selection.onChange(id);
    else setTeamId(id);
    if (lineupScrollRaf.current !== null) cancelAnimationFrame(lineupScrollRaf.current);
    lineupScrollRaf.current = requestAnimationFrame(() => {
      lineupScrollRaf.current = null;
      const body = lineupRef.current?.closest<HTMLElement>('.detail-body');
      const centre = lineupRef.current?.closest<HTMLElement>('.match-centre');
      if (body && centre)
        body.scrollTo({ top: body.scrollTop + centre.getBoundingClientRect().top - body.getBoundingClientRect().top });
    });
  };
  const coachRow =
    coachNames.length > 0 ? (
      <div className="coach-row">
        <span>{coachNames.length === 1 ? 'Coach' : 'Coaches'}</span>
        <strong>{coachNames.join(', ')}</strong>
      </div>
    ) : null;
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
              <span className="lineup-team-name">
                <span className="lineup-team-name-full">{team.name}</span>
                <span className="lineup-team-name-short" aria-hidden="true">
                  {tableTeamName(team)}
                </span>
              </span>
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
              <p className="lineup-caption">Formation at kick-off</p>
              {showLegend && (
                <p className="lineup-legend" aria-label="Lineup symbols">
                  {legendFlags.goal && (
                    <span title="Scored a goal">
                      <span className="pitch-badge badge-goal" aria-hidden="true">
                        <FootballIcon size={10} />
                      </span>{' '}
                      Goal
                    </span>
                  )}
                  {legendFlags.ownGoal && (
                    <span title="Scored an own goal">
                      <span className="pitch-badge badge-og" aria-hidden="true">
                        <FootballIcon size={10} ownGoal />
                      </span>{' '}
                      Own goal
                    </span>
                  )}
                  {legendFlags.assist && (
                    <span title="Provided the final pass for a goal">
                      <span className="pitch-badge badge-assist" aria-hidden="true">
                        A
                      </span>{' '}
                      Assist
                    </span>
                  )}
                  {legendFlags.yellow && (
                    <span title="Yellow card">
                      <span className="pitch-badge badge-cards" aria-hidden="true">
                        <i className="match-card-icon card-yellow" />
                      </span>{' '}
                      Yellow card
                    </span>
                  )}
                  {legendFlags.red && (
                    <span title="Red card">
                      <span className="pitch-badge badge-cards" aria-hidden="true">
                        <i className="match-card-icon card-red" />
                      </span>{' '}
                      Red card
                    </span>
                  )}
                  {legendFlags.secondYellow && (
                    <span title="Second yellow card">
                      <span className="pitch-badge badge-cards" aria-hidden="true">
                        <span className="card-second-yellow" aria-hidden="true">
                          <i className="match-card-icon card-yellow is-pair" />
                          <i className="match-card-icon card-red is-pair" />
                        </span>
                      </span>{' '}
                      Second yellow
                    </span>
                  )}
                  {legendFlags.subOff && (
                    <span title="Minute the player was substituted off">
                      <ArrowDown size={12} strokeWidth={2} className="legend-sub-off" aria-hidden="true" /> Subbed off
                    </span>
                  )}
                </p>
              )}
              <button
                type="button"
                className="stat-info lineup-help-toggle"
                aria-label="About this lineup"
                aria-expanded={showHelp}
                aria-controls={showHelp ? sectionId + '-help' : undefined}
                title="About this lineup"
                onClick={() => setShowHelp((open) => !open)}
                onKeyDown={(event) => {
                  if (event.key === 'Escape' && showHelp) {
                    event.preventDefault();
                    event.stopPropagation();
                    setShowHelp(false);
                    event.currentTarget.focus();
                  }
                }}
              >
                <Info size={12} aria-hidden="true" />
              </button>
            </div>
            {showHelp && (
              <div className="lineup-help" id={sectionId + '-help'}>
                <p>Starting positions at kick-off; icons show subsequent match events. Select a player for details.</p>
              </div>
            )}
            {coachRow}
          </div>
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
        {!pitch && coachRow}
        {!pitch && starters.length === 11 && (
          <p className="field-note">
            <strong>Formation pitch unavailable for this lineup.</strong> There isn’t enough position data to place
            every starter. See the full list below.
          </p>
        )}
        {!selected.length && (
          <p className="field-note">
            <strong>Lineup unavailable</strong> {missingLineupNote}
          </p>
        )}
        {!pitch && starters.length > 0 && (
          <section className="lineup-card">
            <h3
              className="lineup-section-title"
              aria-label={`Starting XI at kick-off · ${starters.length}`}
              data-count={starters.length}
            >
              Starting XI <small className="kickoff-note">at kick-off</small>
            </h3>
            <PlayerList players={starters} substitutions={teamSubs} marksFor={marksFor} />
          </section>
        )}
        {starters.length === 0 && selected.length > 0 && (
          <section className="lineup-card">
            <h3 className="lineup-section-title" aria-label={`Squad · ${selected.length}`} data-count={selected.length}>
              Squad
            </h3>
            <PlayerList players={selected} substitutions={teamSubs} marksFor={marksFor} />
          </section>
        )}
        {bench.length > 0 && (
          <>
            <h3 className="sr-only">Substitutes</h3>
            {usedBench.length > 0 && (
              <section className="lineup-card">
                <h4
                  className="lineup-section-title"
                  aria-label={`Used substitutes · ${usedBench.length}`}
                  data-count={usedBench.length}
                >
                  Used substitutes
                </h4>
                <BenchList rows={usedBench} used marksFor={marksFor} />
              </section>
            )}
            {unusedBench.length > 0 && (
              <section className="lineup-card">
                <h4
                  className="lineup-section-title"
                  aria-label={`${match.status === 'fulltime' ? 'Unused substitutes' : 'On the bench'} · ${unusedBench.length}`}
                  data-count={unusedBench.length}
                >
                  {match.status === 'fulltime' ? 'Unused substitutes' : 'On the bench'}
                </h4>
                <BenchList rows={unusedBench} used={false} marksFor={marksFor} />
              </section>
            )}
          </>
        )}
      </div>
    </div>
  );
});
