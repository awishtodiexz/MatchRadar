import type { Team } from './types';

interface ClubPalette {
  primary: string;
  secondary?: string;
}

/**
 * Recognizable club identity colours indexed by ESPN team id.
 * Reserved strictly for team identity (Match Momentum, Matchup Predictor,
 * lineup shirts), never for statistical superiority.
 */
const CLUB_COLORS_BY_ID: Record<string, ClubPalette> = {
  // Premier League
  '359': { primary: '#EF0107', secondary: '#F59E0B' }, // Arsenal
  '363': { primary: '#1D64D8', secondary: '#F59E0B' }, // Chelsea
  '364': { primary: '#D41935', secondary: '#14B8A6' }, // Liverpool
  '382': { primary: '#6CABDD', secondary: '#8B5CF6' }, // Manchester City
  '360': { primary: '#DA291C', secondary: '#F59E0B' }, // Manchester United
  '367': { primary: '#5B7DB1', secondary: '#94A3B8' }, // Tottenham Hotspur
  '368': { primary: '#2563EB', secondary: '#F59E0B' }, // Everton
  '362': { primary: '#951B47', secondary: '#67B7E1' }, // Aston Villa
  '361': { primary: '#94A3B8', secondary: '#38BDF8' }, // Newcastle United
  '331': { primary: '#0057B8', secondary: '#F59E0B' }, // Brighton
  '384': { primary: '#1B458F', secondary: '#C4122E' }, // Crystal Palace
  '370': { primary: '#94A3B8', secondary: '#E11D48' }, // Fulham
  '337': { primary: '#E30613', secondary: '#F59E0B' }, // Brentford
  '393': { primary: '#DD0000', secondary: '#38BDF8' }, // Nottingham Forest
  '357': { primary: '#EAB308', secondary: '#2563EB' }, // Leeds United
  '366': { primary: '#EB172B', secondary: '#38BDF8' }, // Sunderland
  '349': { primary: '#DA291C', secondary: '#94A3B8' }, // Bournemouth
  '388': { primary: '#38BDF8', secondary: '#6366F1' }, // Coventry City
  '306': { primary: '#F59E0B', secondary: '#64748B' }, // Hull City
  '373': { primary: '#2563EB', secondary: '#38BDF8' }, // Ipswich Town
  '380': { primary: '#FDB913', secondary: '#64748B' }, // Wolves
  '371': { primary: '#7A263A', secondary: '#38BDF8' }, // West Ham
  '379': { primary: '#6C1D45', secondary: '#67B7E1' }, // Burnley

  // La Liga
  '86': { primary: '#D4AF37', secondary: '#818CF8' }, // Real Madrid
  '83': { primary: '#A50044', secondary: '#2563EB' }, // Barcelona
  '1068': { primary: '#CB3524', secondary: '#3B82F6' }, // Atlético Madrid
  '93': { primary: '#EE2523', secondary: '#94A3B8' }, // Athletic Club
  '102': { primary: '#EAB308', secondary: '#2563EB' }, // Villarreal
  '9812': { primary: '#CD2534', secondary: '#38BDF8' }, // Girona
  '244': { primary: '#00954C', secondary: '#EAB308' }, // Real Betis
  '243': { primary: '#D61F2C', secondary: '#F59E0B' }, // Sevilla
  '89': { primary: '#1D64D8', secondary: '#38BDF8' }, // Real Sociedad
  '94': { primary: '#F97316', secondary: '#94A3B8' }, // Valencia
  '85': { primary: '#60A5FA', secondary: '#E11D48' }, // Celta Vigo
  '88': { primary: '#2563EB', secondary: '#38BDF8' }, // Espanyol
  '2922': { primary: '#2563EB', secondary: '#E11D48' }, // Getafe
  '97': { primary: '#D91A21', secondary: '#2563EB' }, // Osasuna
  '101': { primary: '#E11D48', secondary: '#94A3B8' }, // Rayo Vallecano
  '96': { primary: '#2563EB', secondary: '#F59E0B' }, // Alavés
  '99': { primary: '#38BDF8', secondary: '#2563EB' }, // Málaga

  // Bundesliga
  '132': { primary: '#DC052D', secondary: '#3B82F6' }, // Bayern Munich
  '124': { primary: '#FDE100', secondary: '#64748B' }, // Borussia Dortmund
  '131': { primary: '#E32221', secondary: '#F59E0B' }, // Bayer Leverkusen
  '11420': { primary: '#DD0741', secondary: '#38BDF8' }, // RB Leipzig
  '125': { primary: '#E1000F', secondary: '#94A3B8' }, // Eintracht Frankfurt
  '134': { primary: '#E32219', secondary: '#94A3B8' }, // VfB Stuttgart
  '598': { primary: '#EB1923', secondary: '#F59E0B' }, // Union Berlin
  '268': { primary: '#22C55E', secondary: '#94A3B8' }, // Borussia Mönchengladbach
  '126': { primary: '#E11D48', secondary: '#94A3B8' }, // SC Freiburg
  '137': { primary: '#1D9053', secondary: '#F59E0B' }, // Werder Bremen
  '7911': { primary: '#2563EB', secondary: '#38BDF8' }, // Hoffenheim
  '133': { primary: '#2563EB', secondary: '#38BDF8' }, // Schalke 04
  '122': { primary: '#ED1C24', secondary: '#94A3B8' }, // FC Cologne
  '127': { primary: '#2563EB', secondary: '#38BDF8' }, // Hamburg SV
  '2950': { primary: '#C3141E', secondary: '#94A3B8' }, // Mainz
  '3841': { primary: '#BA3733', secondary: '#16A34A' }, // Augsburg

  // Serie A
  '110': { primary: '#2563EB', secondary: '#D4AF37' }, // Inter Milan
  '103': { primary: '#FB090B', secondary: '#94A3B8' }, // AC Milan
  '111': { primary: '#94A3B8', secondary: '#EAB308' }, // Juventus
  '114': { primary: '#12A0D7', secondary: '#2563EB' }, // Napoli
  '105': { primary: '#2563EB', secondary: '#38BDF8' }, // Atalanta
  '107': { primary: '#9E1B32', secondary: '#2563EB' }, // Bologna
  '104': { primary: '#A81C2F', secondary: '#F59E0B' }, // AS Roma
  '112': { primary: '#60A5FA', secondary: '#F59E0B' }, // Lazio
  '109': { primary: '#7C3AED', secondary: '#C084FC' }, // Fiorentina
  '2925': { primary: '#B91C1C', secondary: '#2563EB' }, // Cagliari
  '2572': { primary: '#2563EB', secondary: '#38BDF8' }, // Como
  '3997': { primary: '#16A34A', secondary: '#94A3B8' }, // Sassuolo
  '17530': { primary: '#F97316', secondary: '#10B981' }, // Venezia
  '239': { primary: '#8B1E3F', secondary: '#94A3B8' }, // Torino
  '118': { primary: '#94A3B8', secondary: '#F59E0B' }, // Udinese
  '115': { primary: '#EAB308', secondary: '#2563EB' }, // Parma
  '3263': { primary: '#C8102E', secondary: '#2563EB' }, // Genoa

  // Ligue 1
  '160': { primary: '#2563EB', secondary: '#E11D48' }, // PSG
  '174': { primary: '#E51B22', secondary: '#F59E0B' }, // AS Monaco
  '176': { primary: '#38BDF8', secondary: '#D4AF37' }, // Marseille
  '166': { primary: '#E01E13', secondary: '#2563EB' }, // Lille
  '175': { primary: '#EAB308', secondary: '#DC2626' }, // Lens
  '167': { primary: '#2563EB', secondary: '#E11D48' }, // Lyon
  '2502': { primary: '#E11D48', secondary: '#94A3B8' }, // Nice
  '169': { primary: '#DC2626', secondary: '#94A3B8' }, // Rennes
  '180': { primary: '#2563EB', secondary: '#38BDF8' }, // Strasbourg
  '179': { primary: '#7C3AED', secondary: '#C084FC' }, // Toulouse
  '6997': { primary: '#DC2626', secondary: '#94A3B8' }, // Brest
  '170': { primary: '#2563EB', secondary: '#38BDF8' }, // Troyes

  // Champions League & European clubs
  '1929': { primary: '#E83030', secondary: '#F59E0B' }, // Benfica
  '2250': { primary: '#008057', secondary: '#EAB308' }, // Sporting CP
  '437': { primary: '#2563EB', secondary: '#38BDF8' }, // Porto
  '148': { primary: '#EF4444', secondary: '#94A3B8' }, // PSV
  '139': { primary: '#D2122E', secondary: '#94A3B8' }, // Ajax
  '142': { primary: '#E31B23', secondary: '#94A3B8' }, // Feyenoord
  '256': { primary: '#16A34A', secondary: '#EAB308' }, // Celtic
  '570': { primary: '#2563EB', secondary: '#38BDF8' }, // Club Brugge
  '493': { primary: '#F97316', secondary: '#94A3B8' }, // Shakhtar
  '2790': { primary: '#E11D48', secondary: '#F59E0B' }, // Salzburg
  '432': { primary: '#F59E0B', secondary: '#DC2626' }, // Galatasaray
  '436': { primary: '#EAB308', secondary: '#2563EB' }, // Fenerbahçe
  '435': { primary: '#DC2626', secondary: '#94A3B8' }, // Olympiacos
  '887': { primary: '#EAB308', secondary: '#94A3B8' }, // AEK Athens
  '2980': { primary: '#FACC15', secondary: '#64748B' }, // Bodø/Glimt
  '909': { primary: '#2563EB', secondary: '#38BDF8' }, // Copenhagen
};

const FALLBACK_CANDIDATES_DARK = ['#38BDF8', '#F59E0B', '#A78BFA', '#2DD4BF', '#FB7185'];
const FALLBACK_CANDIDATES_LIGHT = ['#0284C7', '#D97706', '#7C3AED', '#0D9488', '#E11D48'];

type Rgb = [number, number, number];

function hexToRgb(hex: string): Rgb {
  const clean = hex.replace('#', '');
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean;
  const n = Number.parseInt(full, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function rgbToHex([r, g, b]: Rgb): string {
  const clamp = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
  return '#' + [clamp(r), clamp(g), clamp(b)].map((v) => v.toString(16).padStart(2, '0')).join('');
}

function relativeLuminance([r, g, b]: Rgb): number {
  const channel = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

export function contrastRatio(hexA: string, hexB: string): number {
  const lumA = relativeLuminance(hexToRgb(hexA));
  const lumB = relativeLuminance(hexToRgb(hexB));
  const [light, dark] = lumA >= lumB ? [lumA, lumB] : [lumB, lumA];
  return (light + 0.05) / (dark + 0.05);
}

/** Weighted RGB perceptual distance (0..765). Values < 140 feel visually too close on small bars. */
function colorDistance(hexA: string, hexB: string): number {
  const [r1, g1, b1] = hexToRgb(hexA);
  const [r2, g2, b2] = hexToRgb(hexB);
  const rMean = (r1 + r2) / 2;
  const dr = r1 - r2;
  const dg = g1 - g2;
  const db = b1 - b2;
  return Math.sqrt((2 + rMean / 256) * dr * dr + 4 * dg * dg + (2 + (255 - rMean) / 256) * db * db);
}

function mixRgb(a: Rgb, b: Rgb, amount: number): Rgb {
  return [a[0] + (b[0] - a[0]) * amount, a[1] + (b[1] - a[1]) * amount, a[2] + (b[2] - a[2]) * amount];
}

/**
 * Ensures a club colour meets a minimum WCAG graphical contrast ratio (default 3.2:1)
 * against the widget surface background by lightening in dark mode or darkening in light mode.
 */
function ensureContrastSafe(hex: string, theme: 'dark' | 'light', minRatio = 3.2): string {
  const surface = theme === 'dark' ? '#111317' : '#FFFFFF';
  if (contrastRatio(hex, surface) >= minRatio) return hex;
  const target: Rgb = theme === 'dark' ? [245, 247, 250] : [17, 24, 39];
  const base = hexToRgb(hex);
  for (let step = 1; step <= 16; step++) {
    const candidate = rgbToHex(mixRgb(base, target, step / 16));
    if (contrastRatio(candidate, surface) >= minRatio) return candidate;
  }
  return theme === 'dark' ? '#CBD5E1' : '#334155';
}

const BLACK_AND_WHITE = '#94A3B8';

export function clubKit(teamId: string): { fill: string; ink: string } | undefined {
  const primary = CLUB_COLORS_BY_ID[teamId]?.primary;
  if (!primary || primary === BLACK_AND_WHITE) return undefined;
  if (contrastRatio(primary, '#FFFFFF') < 3) return { fill: primary, ink: '#111827' };
  return { fill: ensureContrastSafe(primary, 'light', 4.5), ink: '#FFFFFF' };
}

export interface MatchTeamColors {
  home: string;
  away: string;
}

/**
 * Resolves recognizable, contrast-safe club colours for a home/away pairing.
 * When both teams share similar identities (e.g. Arsenal vs Liverpool), the away side
 * switches to its secondary kit colour or an accessible distinct fallback.
 */
export function resolveMatchTeamColors(home: Team, away: Team, theme: 'dark' | 'light'): MatchTeamColors {
  const fallbacks = theme === 'dark' ? FALLBACK_CANDIDATES_DARK : FALLBACK_CANDIDATES_LIGHT;
  const homePalette = CLUB_COLORS_BY_ID[home.id];
  const awayPalette = CLUB_COLORS_BY_ID[away.id];

  const homeColor = ensureContrastSafe(homePalette?.primary ?? fallbacks[0], theme);

  const MIN_PAIR_DISTANCE = 145;
  const awayCandidates = [awayPalette?.primary, awayPalette?.secondary, ...fallbacks].filter((c): c is string =>
    Boolean(c),
  );

  let awayColor = ensureContrastSafe(fallbacks[1], theme);
  for (const raw of awayCandidates) {
    const safe = ensureContrastSafe(raw, theme);
    if (colorDistance(homeColor, safe) >= MIN_PAIR_DISTANCE) {
      awayColor = safe;
      break;
    }
  }

  return { home: homeColor, away: awayColor };
}
