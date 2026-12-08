import { describe, expect, it } from 'vitest';
import { clubKit, contrastRatio, resolveMatchTeamColors } from './clubColors';

const team = (id: string, name: string, short: string) => ({ id, name, short });

describe('clubColors', () => {
  it('resolves recognizable contrast-safe club colours in dark and light themes', () => {
    const atm = team('1068', 'Atlético Madrid', 'ATM');
    const bet = team('244', 'Real Betis', 'BET');

    const dark = resolveMatchTeamColors(atm, bet, 'dark');
    expect(contrastRatio(dark.home, '#111317')).toBeGreaterThanOrEqual(3.2);
    expect(contrastRatio(dark.away, '#111317')).toBeGreaterThanOrEqual(3.2);
    expect(dark.home).not.toBe(dark.away);

    const light = resolveMatchTeamColors(atm, bet, 'light');
    expect(contrastRatio(light.home, '#FFFFFF')).toBeGreaterThanOrEqual(3.2);
    expect(contrastRatio(light.away, '#FFFFFF')).toBeGreaterThanOrEqual(3.2);
    expect(light.home).not.toBe(light.away);
  });

  it('switches away colour when two clubs share a similar primary identity', () => {
    const arsenal = team('359', 'Arsenal', 'ARS');
    const liverpool = team('364', 'Liverpool', 'LIV');

    const dark = resolveMatchTeamColors(arsenal, liverpool, 'dark');
    expect(dark.home).not.toBe(dark.away);
    // Liverpool falls back from red to its distinct secondary teal
    expect(dark.away.toLowerCase()).not.toBe('#d41935');
  });

  it('picks contrast-safe shirt ink and leaves black-and-white or unknown clubs white', () => {
    const arsenal = clubKit('359')!;
    expect(arsenal.ink).toBe('#FFFFFF');
    expect(contrastRatio(arsenal.fill, arsenal.ink)).toBeGreaterThanOrEqual(4.5);

    const dortmund = clubKit('124')!;
    expect(dortmund.ink).toBe('#111827');
    expect(contrastRatio(dortmund.fill, dortmund.ink)).toBeGreaterThanOrEqual(4.5);

    expect(clubKit('111')).toBeUndefined();
    expect(clubKit('unknown-club')).toBeUndefined();
  });
});
