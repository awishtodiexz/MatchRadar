import { expect, it } from 'vitest';
import {
  eventIconKey,
  eventLabel,
  eventTeamId,
  formatVarDetail,
  isIncident,
  isMatchMilestone,
  keyEvent,
  varLabel,
} from './matchEventKinds';

it('keeps routine period boundaries out of key moments', () => {
  for (const kind of ['kickoff', 'half-time', 'halftime', 'end-regular-time', 'full-time', 'start-2nd-half'])
    expect(keyEvent(kind)).toBe(false);
  expect(keyEvent('foul')).toBe(false);
  expect(keyEvent('shot-off-target')).toBe(false);
  expect(isIncident('var---referee-decision-cancelled')).toBe(true);
  expect(isIncident('var-goal-awarded')).toBe(true);
  expect(isIncident('kickoff')).toBe(false);
});
it('gives provider-specific markers and VAR reviews readable labels', () => {
  expect(eventLabel('halftime')).toBe('Half-time');
  expect(eventLabel('end-regular-time')).toBe('Full-time');
  expect(eventLabel('start-2nd-half')).toBe('Second half');
  expect(eventLabel('goal---header')).toBe('Header goal');
  expect(eventLabel('var---referee-decision-cancelled')).toBe('VAR review · Referee decision cancelled');
  expect(eventLabel('var---goal-cancelled')).toBe('VAR review · Goal cancelled');
});

it('maps each kind of commentary to its own icon', () => {
  const expected: Record<string, string> = {
    goal: 'goal',
    'goal---header': 'goal',
    'penalty---scored': 'goal',
    'own-goal': 'goal',
    'penalty---missed': 'penalty-miss',
    'yellow-card': 'card-yellow',
    'red-card': 'card-red',
    'second-yellow-card': 'card-red',
    substitution: 'substitution',
    'var-decision': 'var',
    'var---goal-cancelled': 'var',
    kickoff: 'kickoff',
    'start-2nd-half': 'kickoff',
    halftime: 'half-time',
    'half-time': 'half-time',
    'end-regular-time': 'full-time',
    'full-time': 'full-time',
    'start-delay': 'delay',
    'end-delay': 'play-resumed',
    'added-time': 'added-time',
    corner: 'corner',
    offside: 'offside',
    foul: 'foul',
    'shot-on-target': 'shot-on',
    'shot-off-target': 'shot-off',
    'shot-blocked': 'shot-blocked',
    'attempt-saved': 'save',
    'pre-match': 'pre-match',
    commentary: 'commentary',
  };
  for (const [kind, key] of Object.entries(expected)) expect([kind, eventIconKey(kind)]).toEqual([kind, key]);
  expect(new Set(Object.values(expected)).size).toBeGreaterThanOrEqual(18);
});
it('attributes a foul to the side that committed it whichever way ESPN words the text or tags the team', () => {
  const home = { id: '1', name: 'Manchester City', short: 'MAN' },
    away = { id: '2', name: 'Chelsea', short: 'CHE' };
  const foul = (text: string, teamId: string | null) => ({ kind: 'foul', text, teamId });
  // "wins a free kick" names the fouled side; the team tag is the committer.
  expect(eventTeamId(foul('Levi Colwill (Chelsea) wins a free kick in the defensive half.', '1'), home, away)).toBe(
    '1',
  );
  // If the tag is the fouled side instead, the prose corrects it.
  expect(eventTeamId(foul('Levi Colwill (Chelsea) wins a free kick in the defensive half.', '2'), home, away)).toBe(
    '1',
  );
  expect(eventTeamId(foul('Foul by Rodri (Manchester City).', '2'), home, away)).toBe('1');
  expect(eventTeamId(foul('Foul by Rodri (Manchester City).', '1'), home, away)).toBe('1');
  expect(eventTeamId(foul('A foul.', '2'), home, away)).toBe('2');
  expect(eventTeamId({ kind: 'corner', text: 'Corner, Chelsea (Chelsea).', teamId: '1' }, home, away)).toBe('1');
});
it('gives VAR rows a readable headline', () => {
  expect(varLabel('var-decision', 'VAR Decision: Goal disallowed Matheus Cunha (Wolves).')).toBe(
    'VAR · Goal disallowed',
  );
  expect(varLabel('var---referee-decision-cancelled', 'VAR Decision: Card upgraded Igor Thiago.')).toBe(
    'VAR · Card upgraded',
  );
  expect(varLabel('var---goal-cancelled', '')).toBe('VAR · Goal cancelled');
  expect(varLabel('var-decision', 'VAR review in progress.')).toBe('VAR review');
  expect(varLabel('var', '')).toBe('VAR review');
  expect(varLabel('var---referee-decision-cancelled', 'VAR Decision: Other Decision Cancelled.')).toBe(
    'VAR · Decision overturned',
  );
  expect(varLabel('var---referee-decision-confirmed', 'VAR Decision: Referee Decision Confirmed.')).toBe(
    'VAR · Decision confirmed',
  );
});

it('says what a VAR check gave instead of a bare review', () => {
  const kind = 'var---referee-decision-cancelled';
  expect(varLabel(kind, 'VAR Decision: Penalty Sunderland.')).toBe('VAR · Penalty awarded');
  expect(varLabel(kind, 'VAR Decision: Goal Osasuna 1-0 Elche (Aimar Oroz).')).toBe('VAR · Goal awarded');
  expect(varLabel(kind, 'VAR Decision: No Goal Osasuna 0-0 Elche.')).toBe('VAR · No goal');
});

it('translates cryptic provider VAR descriptions without fabricating ambiguous outcomes', () => {
  expect(formatVarDetail('VAR Decision: Other Decision Cancelled.')).toBe(
    'On-field decision overturned following VAR review.',
  );
  expect(formatVarDetail('VAR Decision: Referee Decision Confirmed.')).toBe(
    'On-field decision confirmed following VAR review.',
  );
  expect(formatVarDetail('VAR Decision: No Goal.')).toBe('Goal disallowed following VAR review.');
  expect(formatVarDetail('VAR Decision: Penalty.')).toBe('Penalty awarded following VAR review.');
  expect(formatVarDetail('VAR Decision: Other.')).toBe('VAR review completed.');
  expect(formatVarDetail('Goal stands after offside check.')).toBe('Goal stands after offside check.');
});

it('identifies half-time, full-time, and extra-time transitions as match milestones', () => {
  for (const kind of ['half-time', 'halftime', 'full-time', 'end-regular-time', 'end-extra-time', 'start-extra-time'])
    expect(isMatchMilestone(kind)).toBe(true);
  for (const kind of ['foul', 'corner', 'substitution', 'kickoff']) expect(isMatchMilestone(kind)).toBe(false);
});
