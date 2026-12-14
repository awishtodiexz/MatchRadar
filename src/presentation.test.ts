import { describe, expect, it } from 'vitest';
import {
  aggregateLabel,
  dateLabel,
  formatMinute,
  formatTemperature,
  matchButtonId,
  relativeDay,
  resultLabel,
  resultWinner,
  setPreferredTimeFormat,
  shootoutResult,
  shortPlayerName,
  shortTieLeg,
  timeLabel,
  timeParts,
  unannouncedLineupNote,
} from './presentation';
import { mockMatches } from './test-fixtures/fixtures';

// Persisted state is validated structurally, not semantically: a valid JSON
// snapshot can still carry a damaged timestamp after a partial disk write.
// Formatting must degrade to a readable placeholder, never throw and blank the UI.
describe('date labels tolerate damaged timestamps', () => {
  it('returns placeholders instead of throwing on unparseable values', () => {
    for (const value of ['not-a-date', '', '2026-13-45T99:99:99Z']) {
      expect(() => dateLabel(value)).not.toThrow();
      expect(() => timeLabel(value)).not.toThrow();
      expect(dateLabel(value)).toBe('Date unavailable');
      expect(timeLabel(value)).toBe('Time unavailable');
    }
  });
  it('formats valid timestamps and builds stable encoded element ids', () => {
    expect(dateLabel('2026-10-31T12:00:00Z')).toMatch(/31/);
    expect(timeLabel('2026-10-31T12:00:00Z')).toMatch(/^\d{1,2}:\d{2}/);
    expect(matchButtonId('abc:123')).toBe('match-open-abc%3A123');
  });
});

describe('time labels', () => {
  it('splits the meridiem from the clock so it can be styled separately', () => {
    expect(timeParts('2:30 PM')).toEqual(['2:30', ' PM']);
    expect(timeParts('12:05\u202fam')).toEqual(['12:05', '\u202fam']);
    expect(timeParts('14:30')).toEqual(['14:30', '']);
  });
});

describe('clock preferences', () => {
  // Locales differ in the space they place before a meridiem and some use
  // narrow no-break spaces; compare the visible text, not the code points.
  const plain = (value: string) => value.replace(/[\u202f\u00a0]/g, ' ').trim();
  const at = (hour: number) => new Date(2026, 8, 27, hour, 7, 0).toISOString();
  it('pads every 24h hour to two digits and never shows a meridiem', () => {
    for (const hour of [0, 9, 12, 23]) {
      const label = plain(timeLabel(at(hour), '24h'));
      expect(label).toBe(`${String(hour).padStart(2, '0')}:07`);
      expect(label).not.toMatch(/[ap]\.?m/i);
    }
  });
  it('keeps 12h free of leading zeros and names midnight and noon correctly', () => {
    expect(plain(timeLabel(at(9), '12h'))).toMatch(/^9:07/);
    const midnight = plain(timeLabel(at(0), '12h'));
    const noon = plain(timeLabel(at(12), '12h'));
    expect(midnight).toMatch(/^12:07\s*[ap]\.?m\.?$/i);
    expect(noon).toMatch(/^12:07\s*[ap]\.?m\.?$/i);
    expect(midnight).toMatch(/a/i);
    expect(noon).toMatch(/p/i);
  });
  it('applies the saved format to labels that do not pass one explicitly', () => {
    setPreferredTimeFormat('24h');
    expect(plain(timeLabel(at(18)))).toBe('18:07');
    setPreferredTimeFormat('12h');
    expect(plain(timeLabel(at(18)))).toMatch(/^6:07/);
    setPreferredTimeFormat('system');
    expect(plain(timeLabel(at(18)))).toMatch(/^(18:07|6:07)/);
  });
});

it('labels completed results by their outcome', () => {
  const match = { ...mockMatches[0], status: 'fulltime' as const };
  for (const [detail, expected] of [
    ['FT', 'FT'],
    ['AET', 'AET'],
    ['Final - After Extra Time', 'AET'],
    ['FT-Pens', 'PEN'],
    ['Final - Penalties', 'PEN'],
    ['Forfeit', 'FF'],
  ]) {
    expect(resultLabel({ ...match, detail })).toBe(expected);
  }
});

describe('shootout presentation', () => {
  const decided = {
    ...mockMatches[0],
    status: 'fulltime' as const,
    detail: 'FT-Pens',
    homeScore: 1,
    awayScore: 1,
    shootout: { home: 5, away: 4 },
  };
  it('labels and resolves a shootout winner from the tally', () => {
    expect(resultLabel(decided)).toBe('PEN');
    expect(shootoutResult(decided)).toEqual({
      side: 'home',
      tally: '5–4',
      outcome: `${decided.home.name} won 5–4 on penalties`,
    });
    expect(resultWinner(decided)).toBe('home');
  });
  it('resolves an away shootout win', () => {
    const away = { ...decided, shootout: { home: 3, away: 4 } };
    expect(shootoutResult(away)).toEqual({
      side: 'away',
      tally: '3–4',
      outcome: `${away.away.name} won 4–3 on penalties`,
    });
    expect(resultWinner(away)).toBe('away');
  });
  it('claims no shootout winner without a decided tally, and still labels the detail', () => {
    expect(shootoutResult({ ...decided, shootout: undefined })).toBeNull();
    expect(shootoutResult({ ...decided, shootout: { home: 4, away: 4 } })).toBeNull();
    expect(shootoutResult({ ...decided, status: 'live' as const })).toBeNull();
    expect(resultLabel({ ...decided, shootout: undefined })).toBe('PEN');
    expect(resultWinner({ ...decided, shootout: undefined })).toBeNull();
    // Regulation results still resolve from the scoreline when no shootout exists.
    expect(resultWinner({ ...decided, detail: 'FT', shootout: undefined, homeScore: 2 })).toBe('home');
    expect(resultWinner({ ...decided, status: 'live' as const })).toBeNull();
  });
});

describe('relativeDay', () => {
  it('labels today, tomorrow and yesterday by calendar day', () => {
    const now = new Date(2026, 8, 27, 12, 0, 0);
    expect(relativeDay(new Date(2026, 8, 27, 23, 30, 0).toISOString(), now)).toBe('Today');
    expect(relativeDay(new Date(2026, 8, 28, 0, 30, 0).toISOString(), now)).toBe('Tomorrow');
    expect(relativeDay(new Date(2026, 8, 26, 18, 0, 0).toISOString(), now)).toBe('Yesterday');
  });
});

describe('timeLabel 24h midnight', () => {
  it('formats midnight as 00:00 rather than 24:00 in 24-hour mode', () => {
    const midnight = new Date(2026, 8, 27, 0, 0, 0).toISOString();
    expect(timeLabel(midnight, '24h')).toBe('00:00');
  });
});

describe('formatMinute', () => {
  it('normalises provider stoppage-time spellings to football convention', () => {
    for (const minute of ["45+2'", "90+8'", "105+1'", "120+3'"]) {
      expect(formatMinute(minute)).toBe(minute);
    }
    expect(formatMinute("90'+7'")).toBe("90+7'");
    expect(formatMinute("45'+2")).toBe("45+2'");
    expect(formatMinute('45 + 2')).toBe("45+2'");
    expect(formatMinute('34')).toBe("34'");
    expect(formatMinute('HT')).toBe('HT');
    expect(formatMinute('')).toBe('');
  });
});

describe('aggregateLabel', () => {
  it('avoids repeating Agg or Aggregate when the feed already includes it', () => {
    expect(aggregateLabel('3-2', 'short')).toBe('Agg 3-2');
    expect(aggregateLabel('3-2 agg', 'short')).toBe('Agg 3-2');
    expect(aggregateLabel('Agg 3-2', 'short')).toBe('Agg 3-2');
    expect(aggregateLabel('2-2 agg', 'long')).toBe('Aggregate 2-2');
    expect(aggregateLabel('Aggregate 2-2', 'long')).toBe('Aggregate 2-2');
    expect(aggregateLabel('  ', 'short')).toBe('');
    expect(aggregateLabel(null, 'long')).toBe('');
  });
});

describe('shortTieLeg', () => {
  it('abbreviates long knockout stage labels while keeping short leg tags intact', () => {
    expect(shortTieLeg('2nd leg')).toBe('2nd leg');
    expect(shortTieLeg('Quarter-final, 2nd leg')).toBe('QF, 2nd leg');
    expect(shortTieLeg('Semi-final, 2nd leg')).toBe('SF, 2nd leg');
    expect(shortTieLeg('Round of 16, 1st leg')).toBe('R16, 1st leg');
  });
});

describe('unannouncedLineupNote', () => {
  it('switches copy once kick-off is within the final hour', () => {
    const now = Date.parse('2026-12-06T18:00:00Z');
    expect(unannouncedLineupNote('2026-12-06T18:17:00Z', now)).toBe('Lineups have not been published yet.');
    expect(unannouncedLineupNote('2026-12-06T20:00:00Z', now)).toBe(
      'Lineups usually appear about an hour before kick-off.',
    );
  });
});

describe('shortPlayerName', () => {
  it('preserves East Asian family-name-first names instead of abbreviating the surname', () => {
    expect(shortPlayerName('Lee Kang-In')).toBe('Lee Kang-In');
    expect(shortPlayerName('Kim Min-Jae')).toBe('Kim Min-Jae');
    expect(shortPlayerName('Son Heung-Min')).toBe('Son Heung-Min');
    expect(shortPlayerName('Hwang Hee-Chan')).toBe('Hwang Hee-Chan');
    expect(shortPlayerName('Lee Kang In')).toBe('Lee Kang In');
    expect(shortPlayerName('Lee Cattermole')).toBe('L. Cattermole');
    expect(shortPlayerName('Brandon Thomas-Asante')).toBe('B. Thomas-Asante');
  });
  it('abbreviates by code point so astral first names stay intact', () => {
    expect(shortPlayerName('\u{20BB7}野家 Smith')).toBe('\u{20BB7}. Smith');
    expect(shortPlayerName('😀 Smith')).toBe('😀. Smith');
  });
});

describe('formatTemperature', () => {
  it('never renders NaN or Infinity for a damaged reading', () => {
    expect(formatTemperature(Number.NaN)).toBe('–');
    expect(formatTemperature(Number.POSITIVE_INFINITY)).toBe('–');
    expect(formatTemperature(32)).toBe('0°C');
    expect(formatTemperature(32, 'fahrenheit')).toBe('32°F');
  });
});
