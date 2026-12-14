// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { groupSameIncidentEvents, MatchEvents, minuteSeconds } from './MatchEvents';
import { mockMatches } from '../test-fixtures/fixtures';
import type { MatchSummary } from '../useMatchSummary';

afterEach(cleanup);
const match = mockMatches[0];
const events: MatchSummary['events'] = [
  {
    id: 'late',
    minute: "60'",
    period: 2,
    seconds: 3600,
    kind: 'substitution',
    text: 'Away substitution',
    teamId: match.away.id,
  },
  { id: 'unknown', minute: "10'", period: 1, seconds: 600, kind: 'kickoff', text: 'Neutral event', teamId: null },
  { id: 'early', minute: "20'", period: 1, seconds: 1200, kind: 'goal', text: 'Home goal', teamId: match.home.id },
];
it('keeps unknown-team events neutral and orders a side-aware summary chronologically', () => {
  render(<MatchEvents match={match} events={events} />);
  expect(screen.getAllByRole('listitem').map((row) => row.querySelector('.incident-player, p')?.textContent)).toEqual([
    'Kick-off',
    'Home goal',
    'Away substitution',
  ]);
  expect(screen.getByText('Kick-off').closest('li')?.classList.contains('neutral')).toBe(true);
  expect(screen.getByText('Home goal').closest('li')?.classList.contains('home')).toBe(true);
  expect(screen.getByText('Away substitution').closest('li')?.classList.contains('away')).toBe(true);
  expect(events[0].id).toBe('late');
});
it('shows verified running and period scores only when goal events reconcile with the scoreboard', () => {
  const goal = { ...events[2], participants: ['Scorer'] };
  const { container, unmount } = render(
    <MatchEvents match={{ ...match, homeScore: 1, awayScore: 0 }} events={[goal]} />,
  );
  expect(container.querySelector('.score-chip')?.textContent).toBe('1–0');
  expect(screen.getByText('HT · 1–0')).toBeTruthy();
  unmount();
  const incomplete = render(<MatchEvents match={{ ...match, homeScore: 2, awayScore: 0 }} events={[goal]} />);
  expect(incomplete.container.querySelector('.score-chip')).toBeNull();
  expect(screen.queryByText(/HT ·/)).toBeNull();
});
it('supports chronological commentary without shortening its provider description', () => {
  const text = 'Full provider text. '.repeat(40);
  render(<MatchEvents match={match} events={[{ ...events[2], text }, events[0]]} commentary newestFirst={false} />);
  expect(screen.getAllByRole('listitem')[0].querySelector('p')?.textContent).toBe(text.trim());
});
it('does not duplicate the team code when commentary crest fallback text is needed', () => {
  const home = { ...match.home, id: 'unresolved-club' };
  const { container } = render(
    <MatchEvents match={{ ...match, home }} events={[{ ...events[2], teamId: home.id }]} commentary />,
  );
  expect(container.querySelector('.event-team')?.textContent).toBe(home.short || home.name);
});
it('drops a provider goal stub from the commentary body and labels periods at heading level 3', () => {
  const stub = { ...events[2], participants: [], text: 'A goal is scored.' };
  const { container } = render(<MatchEvents match={match} events={[stub]} commentary />);
  expect(container.querySelector('.event-body p')).toBeNull();
  expect(screen.getByRole('heading', { level: 3, name: /First half/ })).toBeTruthy();
  expect(screen.getByText('Goal')).toBeTruthy();
});
it('orders full commentary newest first across halves without dropping provider text', () => {
  render(<MatchEvents match={match} events={events} commentary />);
  expect(screen.getAllByRole('listitem').map((row) => row.querySelector('.incident-player, p')?.textContent)).toEqual([
    'Away substitution',
    'Home goal',
    'Neutral event',
  ]);
});
it('uses participant names in compact rows and does not color a scored penalty as a red card', () => {
  const penalty = {
    ...events[2],
    kind: 'penalty-scored',
    participants: ['Enzo Le Fee'],
    text: 'Goal! Sunderland 1, Chelsea 0. Enzo Le Fee converts the penalty.',
  };
  render(<MatchEvents match={match} events={[penalty]} />);
  expect(screen.getByText('Enzo Le Fee')).toBeTruthy();
  expect(screen.queryByText(penalty.text)).toBeNull();
  expect(screen.getByRole('listitem').classList.contains('red')).toBe(false);
  expect(screen.getByRole('listitem').classList.contains('goal')).toBe(true);
});
it('makes card reasons and both substitution directions visible without commentary paragraphs', () => {
  render(
    <MatchEvents
      match={match}
      events={[
        { ...events[2], kind: 'yellow-card', participants: ['Booked player'], reason: 'Bad foul' },
        { ...events[0], participants: ['Incoming player', 'Outgoing player'], reason: 'Injury' },
      ]}
    />,
  );
  expect(screen.getByText('Yellow card · Bad foul')).toBeTruthy();
  expect(screen.getByText('On')).toBeTruthy();
  expect(screen.getByText('Off')).toBeTruthy();
  expect(screen.getByText('Incoming player')).toBeTruthy();
  expect(screen.getByText(/Outgoing player/)).toBeTruthy();
  expect(screen.getByText(/\(Injury\)/)).toBeTruthy();
});
it('keeps yellow cards compact while reserving major emphasis for red cards', () => {
  render(
    <MatchEvents
      match={match}
      events={[
        { ...events[2], id: 'yellow', kind: 'yellow-card', participants: ['Booked player'] },
        { ...events[2], id: 'red', kind: 'red-card', participants: ['Sent-off player'] },
      ]}
      commentary
    />,
  );
  const rows = screen.getAllByRole('listitem');
  const yellow = rows.find((row) => row.classList.contains('yellow'));
  const red = rows.find((row) => row.classList.contains('red'));
  expect(yellow?.classList.contains('is-routine')).toBe(true);
  expect(red?.classList.contains('is-routine')).toBe(false);
});
it('keeps operational delay and added-time rows routine instead of bolding them over match action', () => {
  render(
    <MatchEvents
      match={match}
      events={[
        { ...events[2], id: 'delay', kind: 'start-delay', text: 'Delay in match.' },
        { ...events[2], id: 'resumed', kind: 'end-delay', text: 'Delay over. They are ready to continue.' },
        {
          ...events[2],
          id: 'added',
          kind: 'commentary',
          text: 'Fourth official has announced 9 minutes of added time.',
        },
        { ...events[2], id: 'goal', kind: 'goal', participants: ['Scorer'] },
      ]}
      commentary
    />,
  );
  const rows = screen.getAllByRole('listitem');
  expect(rows.filter((row) => row.classList.contains('is-routine'))).toHaveLength(3);
  expect(rows.find((row) => row.classList.contains('goal'))?.classList.contains('is-routine')).toBe(false);
});

it('orders stoppage-time events by the displayed minute when provider clocks disagree', () => {
  const stoppage: MatchSummary['events'] = [
    {
      id: 'four',
      minute: "90'+4'",
      period: 2,
      seconds: 5632,
      kind: 'shot-blocked',
      text: 'Blocked in 90+4',
      teamId: match.home.id,
    },
    {
      id: 'end',
      minute: "90'+6'",
      period: 2,
      seconds: 5400,
      kind: 'end-regular-time',
      text: 'Second half ends',
      teamId: null,
    },
    {
      id: 'one',
      minute: "90'+1'",
      period: 2,
      seconds: 5405,
      kind: 'offside',
      text: 'Offside in 90+1',
      teamId: match.home.id,
    },
    {
      id: 'three',
      minute: "90'+3'",
      period: 2,
      seconds: 5568,
      kind: 'foul',
      text: 'Foul in 90+3',
      teamId: match.away.id,
    },
  ];
  const text = () => screen.getAllByRole('listitem').map((row) => row.querySelector('p')?.textContent);
  const { unmount } = render(<MatchEvents match={match} events={stoppage} commentary newestFirst={false} />);
  expect(text()).toEqual(['Offside in 90+1', 'Foul in 90+3', 'Blocked in 90+4', 'Second half ends']);
  unmount();
  render(<MatchEvents match={match} events={stoppage} commentary newestFirst />);
  expect(text()).toEqual(['Second half ends', 'Blocked in 90+4', 'Foul in 90+3', 'Offside in 90+1']);
});

const shownRows = (view: { container: HTMLElement }) =>
  [...view.container.querySelectorAll('.event-list li')].map((row) => [
    row.querySelector('time')?.textContent,
    row.querySelector('.event-kind')?.textContent,
  ]);
const addedTimeRows = (openerPeriod: number): MatchSummary['events'] => [
  {
    id: 'opener',
    minute: "46'",
    period: openerPeriod,
    seconds: 2760,
    kind: 'goal',
    text: 'Second half goal',
    teamId: match.away.id,
  },
  { id: 'ht', minute: "45'", period: 1, seconds: 2700, kind: 'half-time', text: 'First Half ends.', teamId: null },
  {
    id: 'plus-ten',
    minute: "45'+10'",
    period: 1,
    seconds: 2880,
    kind: 'yellow-card',
    text: 'Late booking.',
    teamId: match.home.id,
  },
  {
    id: 'plus-two',
    minute: "45'+2'",
    period: 1,
    seconds: 2820,
    kind: 'foul',
    text: 'Late foul.',
    teamId: match.home.id,
  },
];
it("places first-half added time after 45' and before half-time and the second-half opener", () => {
  const { container } = render(<MatchEvents match={match} events={addedTimeRows(2)} commentary newestFirst={false} />);
  expect(shownRows({ container })).toEqual([
    ["45+2'", 'Foul'],
    ["45+10'", 'Yellow card'],
    ["45'", 'Half-time'],
    ["46'", 'Goal'],
  ]);
});
it('keeps first-half added time ahead of the second-half opener when both rows share a period', () => {
  const { container } = render(<MatchEvents match={match} events={addedTimeRows(1)} commentary newestFirst={false} />);
  const rows = shownRows({ container });
  expect(rows.slice(0, 3)).toEqual([
    ["45+2'", 'Foul'],
    ["45+10'", 'Yellow card'],
    ["46'", 'Goal'],
  ]);
  expect(rows[3]).toEqual(["45'", 'Half-time']);
});
it('keeps a numerically timed row inside its own minute instead of treating stoppage minutes as seconds', () => {
  const { container } = render(
    <MatchEvents
      match={match}
      events={[
        {
          id: 'opener',
          minute: "46'",
          period: 1,
          seconds: 2760,
          kind: 'goal',
          text: 'Second half goal',
          teamId: match.away.id,
        },
        {
          id: 'plus-ten',
          minute: "45'+10'",
          period: 1,
          seconds: 2880,
          kind: 'yellow-card',
          text: 'Late booking.',
          teamId: match.home.id,
        },
        {
          id: 'real-clock',
          minute: '—',
          period: 1,
          seconds: 2730,
          kind: 'commentary',
          text: 'Real 45:30.',
          teamId: null,
        },
        {
          id: 'plus-two',
          minute: "45'+2'",
          period: 1,
          seconds: 2820,
          kind: 'foul',
          text: 'Late foul.',
          teamId: match.home.id,
        },
      ]}
      commentary
      newestFirst={false}
    />,
  );
  expect(shownRows({ container })).toEqual([
    ['—', 'Commentary'],
    ["45+2'", 'Foul'],
    ["45+10'", 'Yellow card'],
    ["46'", 'Goal'],
  ]);
});
it('keeps minuteSeconds inside the displayed minute because MatchOverview sorts scorers with it', () => {
  expect(minuteSeconds("45'+2'")).toBe(2702);
  expect(minuteSeconds("45'+10'")).toBe(2710);
  expect(minuteSeconds("45'+10'")).toBeLessThan(minuteSeconds("46'")!);
  expect(minuteSeconds('FT')).toBe(Number.POSITIVE_INFINITY);
  expect(minuteSeconds('—')).toBeNull();
  expect(minuteSeconds(`${'9'.repeat(400)}'`)).toBeNull();
});
it('falls back to the numeric clock when the displayed minute is unreadable', () => {
  const { container } = render(
    <MatchEvents
      match={match}
      events={[
        {
          id: 'opener',
          minute: "46'",
          period: 2,
          seconds: 2760,
          kind: 'goal',
          text: 'Second half goal',
          teamId: match.away.id,
        },
        {
          id: 'unreadable',
          minute: '—',
          period: 2,
          seconds: 2820,
          kind: 'commentary',
          text: 'Clock is unreadable.',
          teamId: null,
        },
        {
          id: 'booking',
          minute: "60'",
          period: 2,
          seconds: 3600,
          kind: 'yellow-card',
          text: 'Booking.',
          teamId: match.home.id,
        },
      ]}
      commentary
      newestFirst={false}
    />,
  );
  expect(shownRows({ container })).toEqual([
    ["46'", 'Goal'],
    ['—', 'Commentary'],
    ["60'", 'Yellow card'],
  ]);
});

it('places events with a non-finite numeric clock at the start of their period', () => {
  const { container } = render(
    <MatchEvents
      match={match}
      events={[
        {
          id: 'goal',
          minute: "46'",
          period: 2,
          seconds: 2760,
          kind: 'goal',
          text: 'Second half goal',
          teamId: match.away.id,
        },
        {
          id: 'garbled',
          minute: '—',
          period: 2,
          seconds: Number.NaN,
          kind: 'commentary',
          text: 'Clock is garbled.',
          teamId: null,
        },
      ]}
      commentary
      newestFirst={false}
    />,
  );
  expect(shownRows({ container })).toEqual([
    ['—', 'Commentary'],
    ["46'", 'Goal'],
  ]);
});

it("shows added time as 90+7' and uses a compact text team identifier", () => {
  const { container } = render(
    <MatchEvents
      match={match}
      events={[
        {
          id: 'a',
          minute: "90'+7'",
          period: 2,
          seconds: 5820,
          kind: 'foul',
          text: `Levi Colwill (${match.away.name}) wins a free kick.`,
          teamId: match.home.id,
          participants: ['Someone', 'Levi Colwill'],
        },
      ]}
      commentary
    />,
  );
  expect(screen.getByText("90+7'")).toBeTruthy();
  expect(container.querySelector('.event-kind')?.textContent).toBe('Foul by Someone on Levi Colwill');
  expect(container.querySelector('.event-team')?.getAttribute('aria-label')).toBe(match.home.name);
  expect(container.querySelector('.event-team')?.textContent).toBe('ARS');
  expect(container.querySelector('.event-team .badge')).toBeNull();
});
it('uses the committing side for a foul even when the provider tagged the fouled side', () => {
  const text = `Foul by Someone (${match.home.name}).`;
  const { container } = render(
    <MatchEvents
      match={match}
      events={[{ id: 'f', minute: "12'", period: 1, seconds: 720, kind: 'foul', text, teamId: match.away.id }]}
      commentary
    />,
  );
  expect(container.querySelector('.event')?.classList.contains('home')).toBe(true);
  expect(container.querySelector('.event-team')?.getAttribute('aria-label')).toBe(match.home.name);
});
it('draws a different icon for different kinds of event', () => {
  const kinds = [
    'goal',
    'shot-on-target',
    'shot-off-target',
    'foul',
    'corner',
    'offside',
    'yellow-card',
    'substitution',
    'var-decision',
    'kickoff',
    'halftime',
    'end-regular-time',
  ];
  const icons = kinds.map((kind, i) => {
    const { container, unmount } = render(
      <MatchEvents
        match={match}
        events={[{ id: String(i), minute: "1'", period: 1, seconds: 60, kind, text: kind, teamId: null }]}
        commentary
      />,
    );
    const svg = container.querySelector('.event-icon svg');
    const markup = svg?.innerHTML ?? '';
    unmount();
    return markup;
  });
  expect(new Set(icons).size).toBe(kinds.length);
});
it('gives a VAR row in compact view a headline and its detail', () => {
  render(
    <MatchEvents
      match={match}
      events={[
        {
          id: 'v',
          minute: "34'",
          period: 1,
          seconds: 2040,
          kind: 'var-decision',
          text: 'VAR Decision: Goal disallowed Matheus Cunha (Wolves).',
          teamId: match.home.id,
          participants: ['Matheus Cunha'],
        },
        {
          id: 'v2',
          minute: "61'",
          period: 2,
          seconds: 3660,
          kind: 'var-decision',
          text: 'VAR Decision: No penalty.',
          teamId: match.away.id,
        },
      ]}
    />,
  );
  expect(screen.getByText('VAR · Goal disallowed')).toBeTruthy();
  expect(screen.getByText('Matheus Cunha')).toBeTruthy();
  expect(screen.getByText('VAR · No penalty')).toBeTruthy();
  expect(screen.getByText('VAR Decision: No penalty.')).toBeTruthy();
});

it('preserves backend order for events tied on period, minute and second', () => {
  const ids = ['55075315', 'c-49', '55075585', '55075391'];
  const tied: MatchSummary['events'] = ids.map((id) => ({
    id,
    minute: "49'",
    period: 2,
    seconds: 2940,
    kind: 'commentary',
    text: `Tied event ${id}`,
    teamId: null,
  }));
  render(<MatchEvents match={match} events={tied} commentary newestFirst={false} />);
  expect(screen.getAllByRole('listitem').map((row) => row.querySelector('p')?.textContent)).toEqual(
    ids.map((id) => `Tied event ${id}`),
  );
});

it('deduplicates synthetic FT rows when regular-time end already exists and keeps standalone FT last', () => {
  const cached: MatchSummary['events'] = [
    {
      id: 'red',
      minute: "90'+1'",
      period: 2,
      seconds: 5400,
      kind: 'red-card',
      text: 'Red card in 90+1',
      teamId: match.away.id,
    },
    {
      id: 'c-ft',
      minute: 'FT',
      period: 2,
      seconds: 5401,
      kind: 'full-time',
      text: 'Match ends, Home 2, Away 0.',
      teamId: null,
    },
    {
      id: 'shot',
      minute: "90'+3'",
      period: 2,
      seconds: 5400,
      kind: 'shot-blocked',
      text: 'Blocked in 90+3',
      teamId: match.home.id,
    },
    {
      id: 'end',
      minute: "90'+4'",
      period: 2,
      seconds: 5400,
      kind: 'halftime',
      text: 'Second Half ends, Home 2, Away 0.',
      teamId: null,
    },
  ];
  const { unmount } = render(
    <MatchEvents match={{ ...match, status: 'fulltime' }} events={cached} commentary newestFirst />,
  );
  expect(screen.getAllByRole('listitem').map((row) => row.querySelector('p')?.textContent)).toEqual([
    undefined,
    'Blocked in 90+3',
    'Red card in 90+1',
  ]);
  expect(screen.queryByText(/Home 2, Away 0/)).toBeNull();
  expect(screen.getAllByText('Full-time')).toHaveLength(1);
  unmount();

  render(
    <MatchEvents
      match={{ ...match, status: 'fulltime' }}
      events={cached.filter((event) => event.id !== 'end')}
      commentary
      newestFirst
    />,
  );
  expect(screen.getAllByRole('listitem').map((row) => row.querySelector('p')?.textContent)).toEqual([
    undefined,
    'Blocked in 90+3',
    'Red card in 90+1',
  ]);
  expect(screen.queryByText(/Home 2, Away 0/)).toBeNull();
});

it('deduplicates a canonical substitution while preserving both participants and the source event', () => {
  const substitution = {
    id: 'sub-canonical',
    minute: "62'",
    period: 2,
    seconds: 3720,
    kind: 'substitution',
    text: 'Substitution, Coventry City. Sidiki Cherif replaces Jack Rudoni.',
    teamId: match.home.id,
    participants: ['Sidiki Cherif', 'Jack Rudoni'],
  };
  const original = structuredClone(substitution);
  const { container } = render(<MatchEvents match={match} events={[substitution]} commentary />);
  expect(container.querySelector('.event-kind')?.textContent).toBe('Substitution Sidiki Cherif replaces Jack Rudoni');
  expect(screen.queryByText(substitution.text)).toBeNull();
  expect(screen.getByRole('listitem').querySelector('p')).toBeNull();
  expect(substitution).toEqual(original);
});

it('inserts a missing space after a period before a capitalized sentence in commentary text', () => {
  render(
    <MatchEvents
      match={match}
      events={[
        {
          id: 'goal-var',
          minute: "42'",
          period: 1,
          seconds: 2520,
          kind: 'goal',
          text: 'Right footed shot to the bottom left corner.Goal confirmed following VAR Review.',
          teamId: match.home.id,
          participants: ['Brandon Thomas-Asante'],
        },
      ]}
      commentary
    />,
  );
  expect(
    screen.getByText('Right footed shot to the bottom left corner. Goal confirmed following VAR Review.'),
  ).toBeTruthy();
});

it('keeps a substitution reason and leaves non-canonical provider descriptions intact', () => {
  render(
    <MatchEvents
      match={match}
      events={[
        {
          id: 'sub-reason',
          minute: "63'",
          period: 2,
          seconds: 3780,
          kind: 'substitution',
          text: 'Substitution, Arsenal. Jurriën Timber replaces Ben White because of an injury.',
          teamId: match.home.id,
          participants: ['Jurriën Timber', 'Ben White'],
        },
        {
          id: 'sub-unusual',
          minute: "64'",
          period: 2,
          seconds: 3840,
          kind: 'substitution',
          text: 'Substitution, Arsenal. Tactical reshuffle announced by the fourth official.',
          teamId: match.home.id,
        },
      ]}
      commentary
      newestFirst={false}
    />,
  );
  expect(screen.getByText('Because of an injury.')).toBeTruthy();
  expect(screen.getByText('Substitution, Arsenal. Tactical reshuffle announced by the fourth official.')).toBeTruthy();
});

it('keeps corner, shot, assist and location context while removing only repeated templates', () => {
  render(
    <MatchEvents
      match={match}
      events={[
        {
          id: 'corner',
          minute: "13'",
          period: 1,
          seconds: 780,
          kind: 'corner-awarded',
          text: 'Corner, Ipswich Town. Conceded by Gustavo Hamer.',
          teamId: match.away.id,
        },
        {
          id: 'shot',
          minute: "12'",
          period: 1,
          seconds: 720,
          kind: 'shot-off-target',
          text: 'Attempt missed. Zian Flemming (Ipswich Town) header from the centre of the box misses to the right following a corner.',
          teamId: match.away.id,
          participants: ['Zian Flemming'],
        },
        {
          id: 'saved',
          minute: "15'",
          period: 1,
          seconds: 900,
          kind: 'shot-on-target',
          text: 'Attempt saved. Haji Wright (Arsenal) left footed shot from outside the box is saved in the bottom left corner by Alex Palmer (Chelsea). Assisted by Tatsuhiro Sakamoto with a cross.',
          teamId: match.home.id,
          participants: ['Haji Wright', 'Tatsuhiro Sakamoto'],
        },
      ]}
      commentary
      newestFirst={false}
    />,
  );
  expect(screen.getByText('Conceded by Gustavo Hamer.')).toBeTruthy();
  expect(screen.getByText('Header from the centre of the box misses to the right following a corner.')).toBeTruthy();
  expect(screen.getByText(/Left footed shot from outside the box is saved in the bottom left corner/)).toBeTruthy();
  expect(screen.getByText(/Assisted by Tatsuhiro Sakamoto with a cross\./)).toBeTruthy();
  expect(screen.queryByText(/^Attempt missed\./)).toBeNull();
});

it('removes only the redundant score from half-time and full-time boundary rows', () => {
  render(
    <MatchEvents
      match={{ ...match, status: 'fulltime' }}
      events={[
        {
          id: 'ht',
          minute: "45'+2'",
          period: 1,
          seconds: 2820,
          kind: 'halftime',
          text: 'First Half ends, Arsenal 1, Chelsea 0.',
          teamId: null,
        },
        {
          id: 'ft',
          minute: "90'+5'",
          period: 2,
          seconds: 5700,
          kind: 'end-regular-time',
          text: 'Second Half ends, Arsenal 2, Chelsea 0.',
          teamId: null,
        },
      ]}
      commentary
    />,
  );
  expect(screen.getByText('Half-time')).toBeTruthy();
  expect(screen.getByText('Full-time')).toBeTruthy();
  expect(screen.queryByText(/Arsenal [12], Chelsea 0/)).toBeNull();
  expect(screen.queryByText(/First Half ends|Second Half ends/)).toBeNull();
});

it('places half-time after first-half stoppage-time events even when half-time is stamped 45′', () => {
  const { container } = render(
    <MatchEvents
      match={{ ...match, status: 'fulltime' }}
      events={[
        {
          id: 'ht',
          minute: "45'",
          period: 1,
          seconds: 2700,
          kind: 'half-time',
          text: 'First Half ends.',
          teamId: null,
        },
        {
          id: 'stoppage-card',
          minute: "45'+3'",
          period: 1,
          seconds: 2880,
          kind: 'yellow-card',
          text: 'Late booking.',
          teamId: match.home.id,
          participants: ['Declan Rice'],
        },
      ]}
      commentary
      newestFirst={false}
    />,
  );
  const kinds = [...container.querySelectorAll('.commentary .event-kind')].map((el) => el.textContent);
  expect(kinds).toEqual(['Yellow card Declan Rice', 'Half-time']);
});

it('keeps a running goal score when the goal feed does not reconcile with the scoreboard', () => {
  render(
    <MatchEvents
      match={{ ...match, homeScore: 2, awayScore: 0 }}
      events={[
        {
          id: 'goal-unreconciled',
          minute: "42'",
          period: 1,
          seconds: 2520,
          kind: 'goal',
          text: 'Goal! Arsenal 1, Chelsea 0. Brandon Thomas-Asante (Arsenal) right footed shot from the centre of the box to the bottom right corner.',
          teamId: match.home.id,
          participants: ['Brandon Thomas-Asante'],
        },
      ]}
      commentary
    />,
  );
  expect(screen.getByText(/Arsenal 1, Chelsea 0\./)).toBeTruthy();
});

it('shows both foul participants and retains the free-kick location context', () => {
  const { container } = render(
    <MatchEvents
      match={match}
      events={[
        {
          id: 'foul-context',
          minute: "5'",
          period: 1,
          seconds: 300,
          kind: 'foul',
          text: 'Maxim De Cuyper (Chelsea) wins a free kick in the attacking half.',
          teamId: match.home.id,
          participants: ['Gustavo Hamer', 'Maxim De Cuyper'],
        },
        {
          id: 'foul-canonical',
          minute: "8'",
          period: 1,
          seconds: 480,
          kind: 'foul',
          text: 'Foul by Chema Andrés (Arsenal).',
          teamId: match.home.id,
          participants: ['Chema Andrés', 'Vitaly Janelt'],
        },
        {
          id: 'foul-alias',
          minute: "26'",
          period: 1,
          seconds: 1560,
          kind: 'foul',
          text: 'Foul by Charalampos Kostoulas (Brighton and Hove Albion).',
          teamId: match.home.id,
          participants: ['Charalambos Kostoulas', 'Jack Grealish'],
        },
      ]}
      commentary
      newestFirst={false}
    />,
  );
  const kinds = [...container.querySelectorAll('.event-kind')].map((element) => element.textContent);
  expect(kinds).toContain('Foul by Gustavo Hamer on Maxim De Cuyper');
  expect(screen.getByText('Free kick in the attacking half.')).toBeTruthy();
  expect(kinds).toContain('Foul by Chema Andrés on Vitaly Janelt');
  expect(screen.queryByText('Foul by Chema Andrés (Arsenal).')).toBeNull();
  expect(kinds).toContain('Foul by Charalambos Kostoulas on Jack Grealish');
  expect(container.querySelectorAll('.event p')).toHaveLength(1);
});

it('preserves uncommon provider copy exactly beneath its human-readable kind', () => {
  const text = 'Fourth official has indicated a brief hold in play while the ball is replaced.';
  render(
    <MatchEvents
      match={match}
      events={[
        { id: 'rare', minute: "80'", period: 2, seconds: 4800, kind: 'uncommon-provider-note', text, teamId: null },
      ]}
      commentary
    />,
  );
  expect(screen.getByText('Uncommon provider note')).toBeTruthy();
  expect(screen.getByText(text)).toBeTruthy();
});

it('labels stoppage-time announcements as Added time instead of generic Commentary', () => {
  const text = 'Fourth official has announced 4 minutes of added time.';
  render(
    <MatchEvents
      match={match}
      events={[{ id: 'added', minute: "90'", period: 2, seconds: 5400, kind: 'commentary', text, teamId: null }]}
      commentary
    />,
  );
  expect(screen.getByText('Added time')).toBeTruthy();
  expect(screen.queryByText('Commentary')).toBeNull();
  expect(screen.getByText(text)).toBeTruthy();
});

it('uses the caught-offside player, promotes handball to the title, and prefers full participant names in substitutions', () => {
  const { container } = render(
    <MatchEvents
      match={match}
      events={[
        {
          id: 'offside',
          minute: "81'",
          period: 2,
          seconds: 4860,
          kind: 'offside',
          text: `Offside, ${match.away.name}. Ethan Ampadu is caught offside.`,
          teamId: match.away.id,
          participants: ['Tarik Muharemovic', 'Ethan Ampadu'],
        },
        {
          id: 'handball',
          minute: "2'",
          period: 1,
          seconds: 120,
          kind: 'foul',
          text: `Handball by Enzo Fernández (${match.home.name}).`,
          teamId: match.home.id,
          participants: ['Enzo Fernández'],
        },
        {
          id: 'sub',
          minute: "82'",
          period: 2,
          seconds: 4920,
          kind: 'substitution',
          text: `Substitution, ${match.home.name}. Allan replaces Jérémy Doku.`,
          teamId: match.home.id,
          participants: ['Allan Elias', 'Jérémy Doku'],
        },
      ]}
      commentary
      newestFirst={false}
    />,
  );
  const kinds = [...container.querySelectorAll('.event-kind')].map((element) => element.textContent);
  expect(kinds).toContain('Offside Ethan Ampadu');
  expect(kinds).not.toContain('Offside Tarik Muharemovic');
  expect(kinds).toContain('Handball Enzo Fernández');
  expect(screen.queryByText(`Handball by Enzo Fernández (${match.home.name}).`)).toBeNull();
  expect(kinds).toContain('Substitution Allan Elias replaces Jérémy Doku');
});

it('drops redundant commentary lines, marks half-time/full-time boundaries, and preserves same-stoppage-minute order', () => {
  const { container } = render(
    <MatchEvents
      match={{ ...match, status: 'fulltime', homeScore: 1, awayScore: 0 }}
      events={[
        {
          id: 'handball-no-dot',
          minute: "14'",
          period: 1,
          seconds: 840,
          kind: 'foul',
          text: `Handball by Otávio (${match.home.name})`,
          teamId: match.home.id,
          participants: ['Otávio'],
        },
        {
          id: 'ht',
          minute: "45'+2'",
          period: 1,
          seconds: 2820,
          kind: 'halftime',
          text: 'First Half ends.',
          teamId: null,
        },
        {
          id: 'st-1',
          minute: "90'+2'",
          period: 2,
          seconds: 5525,
          kind: 'foul',
          text: `Foul by Defender (${match.away.name}).`,
          teamId: match.away.id,
          participants: ['Defender'],
        },
        {
          id: 'st-2',
          minute: "90'+2'",
          period: 2,
          seconds: 5540,
          kind: 'goal',
          text: `Goal! ${match.home.name} 1, ${match.away.name} 0. Striker (${match.home.name}) right footed shot from close range.`,
          teamId: match.home.id,
          participants: ['Striker'],
        },
        {
          id: 'ft',
          minute: "90'+4'",
          period: 2,
          seconds: 5640,
          kind: 'end-regular-time',
          text: 'Second Half ends.',
          teamId: null,
        },
      ]}
      commentary
      newestFirst
    />,
  );
  expect([...container.querySelectorAll('.event-kind')].map((element) => element.textContent)).toContain(
    'Handball Otávio',
  );
  expect(screen.queryByText(`Handball by Otávio (${match.home.name})`)).toBeNull();
  expect(screen.getByText('Right footed shot from close range.')).toBeTruthy();
  const rows = [...container.querySelectorAll('.commentary .event')];
  expect(rows[0].classList.contains('is-boundary')).toBe(true);
  expect(rows[0].querySelector('.event-kind')?.textContent).toBe('Full-time');
  expect(rows[1].querySelector('.event-kind')?.textContent).toBe('Goal Striker');
  expect(rows[2].querySelector('.event-kind')?.textContent).toBe('Foul by Defender');
  expect(rows[3].classList.contains('is-boundary')).toBe(true);
  expect(rows[3].querySelector('.event-kind')?.textContent).toBe('Half-time');
});

it('drops a free-kick row that repeats the foul on the same player', () => {
  const row = { minute: "51'", period: 2, seconds: 3005 };
  const foul = {
    ...row,
    id: 'foul',
    kind: 'foul',
    text: 'Foul by Lukas Petkov (Elversberg).',
    teamId: match.home.id,
    participants: ['Lukas Petkov', 'Chris Führich'],
  };
  const won = {
    ...row,
    id: 'won',
    kind: 'free-kick',
    text: 'Chris Führich (Stuttgart) wins a free kick in the defensive half.',
    teamId: match.away.id,
    participants: ['Chris Führich'],
  };
  expect(groupSameIncidentEvents([foul, won]).map((event) => event.id)).toEqual(['foul']);
  expect(groupSameIncidentEvents([{ ...foul, minute: "50'" }, won]).map((event) => event.id)).toEqual(['foul', 'won']);
});

it('fixes injury-delay grammar, strips redundant club names, and uses distinct icons for added time, stoppages and resumptions', () => {
  const { container } = render(
    <MatchEvents
      match={match}
      events={[
        {
          id: 'delay-start',
          minute: "87'",
          period: 2,
          seconds: 5220,
          kind: 'start-delay',
          text: `Delay in match because of an injury Dani Ceballos (${match.away.name}).`,
          teamId: match.away.id,
        },
        {
          id: 'delay-end',
          minute: "87'",
          period: 2,
          seconds: 5230,
          kind: 'end-delay',
          text: 'Delay over. They are ready to continue.',
          teamId: match.away.id,
        },
        {
          id: 'added-time',
          minute: "90'",
          period: 2,
          seconds: 5400,
          kind: 'commentary',
          text: 'Fourth official has announced 9 minutes of added time.',
          teamId: null,
        },
      ]}
      commentary
      newestFirst={false}
    />,
  );
  expect(screen.getByText('Injury to Dani Ceballos.')).toBeTruthy();
  expect(screen.queryByText(new RegExp(`\\(${match.away.name}\\)`))).toBeNull();
  expect(screen.getByText('They are ready to continue.')).toBeTruthy();
  const svgs = [...container.querySelectorAll('.commentary .event-icon svg')].map((svg) => svg.innerHTML);
  expect(svgs).toHaveLength(3);
  expect(new Set(svgs).size).toBe(3);
});

it('normalizes Opta nickname/alias prefixes and assist aliases against roster participant names', () => {
  render(
    <MatchEvents
      match={{ ...match, homeScore: 2, awayScore: 0, status: 'fulltime' }}
      events={[
        {
          id: 'g-alias',
          minute: "81'",
          period: 2,
          seconds: 4860,
          kind: 'goal',
          text: 'Goal! Arsenal 1, Chelsea 0. Peque Fernández (Arsenal) left footed shot from a difficult angle.',
          teamId: match.home.id,
          participants: ['Peque'],
        },
        {
          id: 's-alias',
          minute: "85'",
          period: 2,
          seconds: 5100,
          kind: 'shot-off',
          text: 'Attempt missed. Kike Salas (Arsenal) header from the centre of the box misses to the right.',
          teamId: match.home.id,
          participants: ['Enrique Salas'],
        },
        {
          id: 'g-assist-alias',
          minute: "86'",
          period: 2,
          seconds: 5160,
          kind: 'goal',
          text: 'Goal! Arsenal 2, Chelsea 0. Isaac Romero (Arsenal) right footed shot. Assisted by Kike Salas following a set piece.',
          teamId: match.home.id,
          participants: ['Isaac Romero', 'Enrique Salas'],
        },
      ]}
      commentary
      newestFirst={false}
    />,
  );
  expect(screen.getByText('Left footed shot from a difficult angle.')).toBeTruthy();
  expect(screen.getByText('Header from the centre of the box misses to the right.')).toBeTruthy();
  expect(screen.getByText('Right footed shot. Assisted by Enrique Salas following a set piece.')).toBeTruthy();
  expect(screen.queryByText(/Peque Fernández/)).toBeNull();
  expect(screen.queryByText(/Kike Salas/)).toBeNull();
});

it('shows a second yellow card with its own headline and double-card icon', () => {
  const { container } = render(
    <MatchEvents
      match={match}
      events={[
        {
          ...events[2],
          id: 'second-yellow',
          minute: "90'+8'",
          period: 2,
          seconds: 5880,
          kind: 'second-yellow-card',
          text: 'Second yellow card to Lazaros Rota (AEK Athens) for dissent.',
          teamId: match.away.id,
          participants: ['Lazaros Rota'],
        },
      ]}
      commentary
    />,
  );
  expect(container.querySelector('.event-kind')?.textContent).toBe('Second yellow card Lazaros Rota');
  expect(container.querySelector('.event-kind')?.textContent).not.toBe('Red card Lazaros Rota');
  expect(screen.getByText('For dissent.')).toBeTruthy();
  expect(screen.queryByText(/Second yellow card to Lazaros Rota/)).toBeNull();
  const row = screen.getByRole('listitem');
  expect(row.classList.contains('red')).toBe(true);
  expect(row.classList.contains('is-second-yellow')).toBe(true);
  expect(row.classList.contains('is-routine')).toBe(false);
  const doubleCard = container.querySelector('.card-second-yellow');
  expect(doubleCard?.querySelector('.card-yellow')).toBeTruthy();
  expect(doubleCard?.querySelector('.card-red')).toBeTruthy();
});

it('promotes a second-yellow dismissal described in the text of a red-card event', () => {
  const { container } = render(
    <MatchEvents
      match={match}
      events={[
        {
          ...events[2],
          id: 'promoted-second-yellow',
          minute: "90'+8'",
          period: 2,
          seconds: 5880,
          kind: 'red-card',
          text: 'Second yellow card to Lazaros Rota (AEK Athens).',
          teamId: match.away.id,
          participants: ['Lazaros Rota'],
        },
      ]}
      commentary
    />,
  );
  expect(container.querySelector('.event-kind')?.textContent).toBe('Second yellow card Lazaros Rota');
  expect(screen.getByRole('listitem').querySelector('p')).toBeNull();
  expect(container.querySelector('.card-second-yellow .card-yellow')).toBeTruthy();
  expect(container.querySelector('.card-second-yellow .card-red')).toBeTruthy();
});

it('marks a bench dismissal, upgrades stripped participant spelling, and keeps only the card reason', () => {
  const { container } = render(
    <MatchEvents
      match={match}
      events={[
        {
          ...events[2],
          id: 'bench-red',
          minute: "90'+8'",
          period: 2,
          seconds: 5880,
          kind: 'red-card',
          text: 'Barış Alper Yılmaz (Galatasaray) is shown the red card for violent conduct.',
          teamId: match.home.id,
          participants: ['Baris Alper Yilmaz'],
          benchDismissal: true,
        },
      ]}
      commentary
    />,
  );
  expect(container.querySelector('.event-kind')?.textContent).toBe('Red card Barış Alper Yılmaz');
  expect(screen.queryByText(/Baris Alper Yilmaz/)).toBeNull();
  expect(screen.getByText('For violent conduct.')).toBeTruthy();
  expect(screen.queryByText(/is shown the red card/)).toBeNull();
  expect(container.querySelector('.bench-tag')?.textContent).toBe('After substitution');
});

it('does not render a bench tag for an ordinary dismissal', () => {
  const { container } = render(
    <MatchEvents
      match={match}
      events={[
        {
          ...events[2],
          id: 'plain-red',
          kind: 'red-card',
          text: 'Sent-off player (Arsenal) is shown the red card for violent conduct.',
          teamId: match.home.id,
          participants: ['Sent-off player'],
        },
      ]}
      commentary
    />,
  );
  expect(container.querySelector('.bench-tag')).toBeNull();
  expect(screen.getByText('For violent conduct.')).toBeTruthy();
});

it('drops a yellow-card sentence that only repeats the headline, including Turkish dotless i names', () => {
  const { container } = render(
    <MatchEvents
      match={match}
      events={[
        {
          ...events[2],
          id: 'eren-yellow',
          minute: "90'+1'",
          period: 2,
          seconds: 5460,
          kind: 'yellow-card',
          text: 'Eren Elmalı (Galatasaray) is shown the yellow card.',
          teamId: match.home.id,
          participants: ['Eren Elmali'],
        },
        {
          ...events[2],
          id: 'eren-reason',
          minute: "90'+3'",
          period: 2,
          seconds: 5580,
          kind: 'yellow-card',
          text: 'Eren Elmalı (Galatasaray) is shown the yellow card for a bad foul.',
          teamId: match.home.id,
          participants: ['Eren Elmali'],
        },
      ]}
      commentary
      newestFirst={false}
    />,
  );
  expect(
    [...container.querySelectorAll('.event-kind')].filter(
      (element) => element.textContent === 'Yellow card Eren Elmalı',
    ),
  ).toHaveLength(2);
  expect(screen.queryByText(/Elmali/)).toBeNull();
  expect(screen.queryByText(/Eren Elmalı \(Galatasaray\) is shown/)).toBeNull();
  const bodies = [...container.querySelectorAll('.event-body p')].map((body) => body.textContent);
  expect(bodies).toEqual(['For a bad foul.']);
});

it('renders stoppage-time minutes without wrapping and keeps half-time and full-time as calm boundaries', () => {
  const { container } = render(
    <MatchEvents
      match={{ ...match, status: 'fulltime' }}
      events={[
        {
          ...events[2],
          id: 'stoppage-card',
          minute: "90'+11'",
          period: 2,
          seconds: 6000,
          kind: 'yellow-card',
          text: 'Late booking.',
          teamId: match.home.id,
          participants: ['Declan Rice'],
        },
        {
          id: 'ht-boundary',
          minute: "45'+3'",
          period: 1,
          seconds: 2880,
          kind: 'half-time',
          text: 'First Half ends.',
          teamId: null,
        },
        {
          id: 'ft-boundary',
          minute: "90'+12'",
          period: 2,
          seconds: 6120,
          kind: 'end-regular-time',
          text: 'Second Half ends.',
          teamId: null,
        },
      ]}
      commentary
      newestFirst={false}
    />,
  );
  expect(screen.getByText("90+11'")).toBeTruthy();
  const rows = [...container.querySelectorAll('.commentary .event')];
  const boundaryKinds = rows
    .filter((row) => row.classList.contains('is-boundary'))
    .map((row) => row.querySelector('.event-kind')?.textContent);
  expect(boundaryKinds).toEqual(['Half-time', 'Full-time']);
});

it('highlights only newly arrived recent events without duplicating any event', () => {
  const { container } = render(
    <MatchEvents match={match} events={events} commentary recentEventIds={new Set(['early'])} />,
  );
  const rows = [...container.querySelectorAll('.event-list li')];
  expect(rows).toHaveLength(3);
  const highlighted = rows.filter((row) => row.classList.contains('is-new-event'));
  expect(highlighted).toHaveLength(1);
  expect(highlighted[0].querySelector('time')?.textContent).toBe("20'");
  expect(screen.getAllByText('Home goal')).toHaveLength(1);
});

it('does not highlight any event when no recent event ids are supplied', () => {
  const { container } = render(<MatchEvents match={match} events={events} commentary />);
  expect(container.querySelectorAll('.is-new-event')).toHaveLength(0);
});
