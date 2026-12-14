import { describe, expect, it } from 'vitest';
import { CLUB_COLORS_BY_ID, clubKit, contrastRatio } from './clubColors';

const CLUB_KIT_TEAM_IDS = Object.keys(CLUB_COLORS_BY_ID);

describe('clubColors', () => {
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

  it('guarantees WCAG 4.5:1 shirt-number contrast for every indexed club kit', () => {
    expect(CLUB_KIT_TEAM_IDS.length).toBeGreaterThan(80);
    const grayscale: string[] = [];
    for (const id of CLUB_KIT_TEAM_IDS) {
      const kit = clubKit(id);
      if (!kit) {
        // Only flat black-and-white identities fall back to the plain token.
        grayscale.push(id);
        continue;
      }
      expect(contrastRatio(kit.fill, kit.ink), `club ${id} fill ${kit.fill} ink ${kit.ink}`).toBeGreaterThanOrEqual(
        4.5,
      );
    }
    // Newcastle, Fulham, Juventus and Udinese share the reserved grey primary.
    expect(grayscale.sort()).toEqual(['111', '118', '361', '370']);
  });

  it('keeps tricky mid-luminance kits readable in both ink directions', () => {
    // Sky blue and bright yellow take dark ink; deep reds take white ink.
    for (const id of ['382', '124', '357', '380']) {
      const kit = clubKit(id)!;
      expect(kit.ink).toBe('#111827');
      expect(contrastRatio(kit.fill, kit.ink)).toBeGreaterThanOrEqual(4.5);
    }
    for (const id of ['359', '364', '132', '83']) {
      const kit = clubKit(id)!;
      expect(kit.ink).toBe('#FFFFFF');
      expect(contrastRatio(kit.fill, kit.ink)).toBeGreaterThanOrEqual(4.5);
    }
  });
});
