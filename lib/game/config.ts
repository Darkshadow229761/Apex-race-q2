import type { CarBodyId, WheelStyleId } from './carStyles'

export const WORLD_SCALE = 1.12
/** Half-width of the asphalt. Widened ~18% over the original 8.0 m for overtaking room. */
export const ROAD_HALF = 9.4
export const KERB_WIDTH = 1.15
export const TRACK_NAME = 'VALE CIRCUIT'
export const TRACK_LOCATION = 'LIGURIA · ITALIA'
export const TOTAL_CARS = 7
export const LAP_OPTIONS = [3, 5] as const
/** Short race start: 3 · 2 · 1 straight into green, no intro cinematics. */
export const COUNTDOWN_STEP = 0.85
export const COUNTDOWN_DURATION = COUNTDOWN_STEP * 3
export const GO_FLASH_DURATION = 0.85

export function countdownNumber(t: number): number {
  if (t < 0) return 3
  if (t >= COUNTDOWN_DURATION) return 0
  return 3 - Math.floor(t / COUNTDOWN_STEP)
}
export const CAMERA_MODES = ['CHASE', 'CLOSE', 'HOOD', 'BUMPER', 'COCKPIT', 'CINEMATIC'] as const
export type CameraMode = (typeof CAMERA_MODES)[number]
export const CAMERA_META: Record<CameraMode, { label: string; blurb: string }> = {
  CHASE: { label: 'CHASE', blurb: 'Third-person TV chase' },
  CLOSE: { label: 'CLOSE CHASE', blurb: 'Tight rear follow' },
  HOOD: { label: 'HOOD', blurb: 'Bonnet-mounted camera' },
  BUMPER: { label: 'BUMPER', blurb: 'Front bumper cam' },
  COCKPIT: { label: 'COCKPIT', blurb: 'Driver eye-line view' },
  CINEMATIC: { label: 'CINEMATIC', blurb: 'Floating broadcast cam' },
}
export type GridPosition = 'pole' | 'frontRow' | 'middle' | 'last' | 'random' | 'qualifying'

export const GRID_POSITION_OPTIONS: { id: GridPosition; label: string; blurb: string; slotLabel: string }[] = [
  { id: 'pole', label: 'POLE POSITION', slotLabel: 'P1', blurb: 'P1 — the whole grid lines up behind you' },
  { id: 'frontRow', label: 'FRONT ROW', slotLabel: 'P2', blurb: 'P2 — outside of the front row' },
  { id: 'middle', label: 'MIDDLE GRID', slotLabel: 'P4', blurb: 'P4 — mid-pack start in the middle of the grid' },
  { id: 'last', label: 'LAST POSITION', slotLabel: 'P7', blurb: 'P7 — back of the grid, slice your way forward' },
  { id: 'random', label: 'RANDOM', slotLabel: 'P?', blurb: 'A random slot on the grid each time you start' },
  { id: 'qualifying', label: 'QUALIFICATION-BASED', slotLabel: 'P7', blurb: 'Championship seeding — no qualifying lap, so you line up last' },
]

/** 0-based grid slot for a starting position; slot 0 is pole. */
export function gridSlotFor(position: GridPosition, total: number, rand: () => number = Math.random): number {
  const last = Math.max(0, total - 1)
  switch (position) {
    case 'pole':
      return 0
    case 'frontRow':
      return Math.min(1, last)
    case 'middle':
      return Math.floor(total / 2)
    case 'last':
    case 'qualifying':
      return last
    case 'random':
      return Math.min(last, Math.floor(rand() * total))
  }
}

export type Difficulty = 'rookie' | 'pro' | 'ace'

export const DIFFICULTY_META: Record<
  Difficulty,
  { label: string; blurb: string; pace: number; corner: number; brake: number; aggression: number; reaction: number; rubber: number }
> = {
  rookie: {
    label: 'ROOKIE',
    blurb: 'Clean racing, forgiving pace',
    pace: 0.925,
    corner: 0.9,
    brake: 0.89,
    aggression: 0.35,
    reaction: 0.55,
    rubber: 0.9,
  },
  pro: {
    label: 'PRO',
    blurb: 'Balanced grid, real pressure',
    pace: 0.962,
    corner: 0.948,
    brake: 0.95,
    aggression: 0.62,
    reaction: 0.32,
    rubber: 0.97,
  },
  ace: {
    label: 'ACE',
    blurb: 'Relentless, precise, fast',
    pace: 0.992,
    corner: 0.985,
    brake: 0.988,
    aggression: 0.82,
    reaction: 0.16,
    rubber: 0.99,
  },
}

export interface CarLivery {
  primary: number
  secondary: number
  accent: number
  alloy: number
  caliper: number
  stripes: 'twin' | 'center' | 'none'
  stripeColor: number
  metallic: number
  roughness: number
  /** Body archetype (see carStyles.ts). Defaults to the sports coupe. */
  body?: CarBodyId
  /** Wheel design. Defaults to the split five-spoke. */
  wheel?: WheelStyleId
  /** Glass tint colour and opacity (0..1) applied to the greenhouse. */
  tint?: number
  tintOpacity?: number
  /** Interior upholstery colour. */
  interior?: number
}

export interface DriverConfig {
  id: string
  number: string
  driver: string
  team: string
  shortTeam: string
  country: string
  isPlayer?: boolean
  livery: CarLivery
  ai: {
    laneBias: number
    aggression: number
    smoothness: number
    consistency: number
    reaction: number
    paceTrait: number
    cornerTrait: number
    brakeTrait: number
    overtake: number
    defense: number
    noise: number
    lineUse: number
    startSkill: number
  }
}

export const DRIVERS: DriverConfig[] = [
  {
    id: 'apex',
    number: '07',
    driver: 'YOU',
    team: 'APEX FACTORY',
    shortTeam: 'APEX',
    country: 'ITA',
    isPlayer: true,
    livery: {
      primary: 0xe7e3da,
      secondary: 0x15171a,
      accent: 0xff4a1c,
      alloy: 0xc9ccd0,
      caliper: 0xff4a1c,
      stripes: 'twin',
      stripeColor: 0xff4a1c,
      metallic: 0.35,
      roughness: 0.24,
      body: 'coupe',
      wheel: 'twin5',
    },
    ai: {
      laneBias: 0,
      aggression: 0,
      smoothness: 1,
      consistency: 1,
      reaction: 0,
      paceTrait: 1,
      cornerTrait: 1,
      brakeTrait: 1,
      overtake: 0,
      defense: 0,
      noise: 0,
      lineUse: 1,
      startSkill: 1,
    },
  },
  {
    id: 'veloce',
    number: '01',
    driver: 'L. MARCHETTI',
    team: 'VELOCE CORSE',
    shortTeam: 'VELOCE',
    country: 'ITA',
    livery: {
      primary: 0xa8121c,
      secondary: 0xf1ede4,
      accent: 0x141518,
      alloy: 0xd0d2d4,
      caliper: 0xe7bd3f,
      stripes: 'center',
      stripeColor: 0xf1ede4,
      metallic: 0.5,
      roughness: 0.23,
      body: 'supercar',
      wheel: 'star',
    },
    ai: {
      laneBias: -1.1,
      aggression: 0.9,
      smoothness: 0.72,
      consistency: 0.86,
      reaction: 0.16,
      paceTrait: 1.012,
      cornerTrait: 0.995,
      brakeTrait: 1.03,
      overtake: 0.95,
      defense: 0.7,
      noise: 0.55,
      lineUse: 1.04,
      startSkill: 0.97,
    },
  },
  {
    id: 'nord',
    number: '12',
    driver: 'A. LINDQVIST',
    team: 'NORDLICHT',
    shortTeam: 'NORDLICHT',
    country: 'SWE',
    livery: {
      primary: 0x1a4f9c,
      secondary: 0xf0f1f2,
      accent: 0x11161c,
      alloy: 0xcdd0d4,
      caliper: 0x1b6ad1,
      stripes: 'twin',
      stripeColor: 0xf0f1f2,
      metallic: 0.55,
      roughness: 0.25,
      body: 'sedan',
      wheel: 'split10',
    },
    ai: {
      laneBias: 1.3,
      aggression: 0.52,
      smoothness: 0.94,
      consistency: 0.94,
      reaction: 0.28,
      paceTrait: 1.0,
      cornerTrait: 1.008,
      brakeTrait: 0.99,
      overtake: 0.6,
      defense: 0.55,
      noise: 0.22,
      lineUse: 1.0,
      startSkill: 0.86,
    },
  },
  {
    id: 'kestrel',
    number: '23',
    driver: 'J. OKONKWO',
    team: 'KESTREL GP',
    shortTeam: 'KESTREL',
    country: 'GBR',
    livery: {
      primary: 0x124a38,
      secondary: 0xd9b458,
      accent: 0xefece5,
      alloy: 0xc4a25a,
      caliper: 0xe7c052,
      stripes: 'center',
      stripeColor: 0xd9b458,
      metallic: 0.6,
      roughness: 0.27,
      body: 'coupe',
      wheel: 'star',
    },
    ai: {
      laneBias: 0.4,
      aggression: 0.74,
      smoothness: 0.82,
      consistency: 0.88,
      reaction: 0.36,
      paceTrait: 0.995,
      cornerTrait: 0.985,
      brakeTrait: 1.06,
      overtake: 0.8,
      defense: 0.78,
      noise: 0.35,
      lineUse: 0.98,
      startSkill: 0.9,
    },
  },
  {
    id: 'orbital',
    number: '44',
    driver: 'S. VOSS',
    team: 'ORBITAL MOTORWORKS',
    shortTeam: 'ORBITAL',
    country: 'DEU',
    livery: {
      primary: 0x2a2d33,
      secondary: 0xff6a2a,
      accent: 0xe6e3dc,
      alloy: 0x9da2a8,
      caliper: 0xff5a1f,
      stripes: 'twin',
      stripeColor: 0xff6a2a,
      metallic: 0.7,
      roughness: 0.32,
      body: 'muscle',
      wheel: 'star',
    },
    ai: {
      laneBias: -1.6,
      aggression: 0.96,
      smoothness: 0.64,
      consistency: 0.8,
      reaction: 0.2,
      paceTrait: 1.006,
      cornerTrait: 0.972,
      brakeTrait: 1.01,
      overtake: 1.0,
      defense: 0.5,
      noise: 0.8,
      lineUse: 0.96,
      startSkill: 0.94,
    },
  },
  {
    id: 'solaris',
    number: '08',
    driver: 'M. ALVAREZ',
    team: 'SOLARIS RACING',
    shortTeam: 'SOLARIS',
    country: 'ESP',
    livery: {
      primary: 0xdfa51f,
      secondary: 0x17181b,
      accent: 0xf2efe7,
      alloy: 0x1d1f22,
      caliper: 0xff4a1c,
      stripes: 'center',
      stripeColor: 0x17181b,
      metallic: 0.45,
      roughness: 0.26,
      body: 'coupe',
      wheel: 'mesh',
    },
    ai: {
      laneBias: 0.2,
      aggression: 0.42,
      smoothness: 0.88,
      consistency: 0.96,
      reaction: 0.46,
      paceTrait: 0.985,
      cornerTrait: 0.992,
      brakeTrait: 0.96,
      overtake: 0.5,
      defense: 0.42,
      noise: 0.25,
      lineUse: 1.02,
      startSkill: 0.8,
    },
  },
  {
    id: 'aquila',
    number: '31',
    driver: 'R. TANAKA',
    team: 'AQUILA CORSE',
    shortTeam: 'AQUILA',
    country: 'JPN',
    livery: {
      primary: 0x8b9096,
      secondary: 0xb91f28,
      accent: 0x15171a,
      alloy: 0x484b50,
      caliper: 0xd2222c,
      stripes: 'twin',
      stripeColor: 0xb91f28,
      metallic: 0.68,
      roughness: 0.29,
      body: 'jdm',
      wheel: 'twin5',
    },
    ai: {
      laneBias: 1.7,
      aggression: 0.62,
      smoothness: 0.78,
      consistency: 0.9,
      reaction: 0.34,
      paceTrait: 0.99,
      cornerTrait: 0.978,
      brakeTrait: 1.0,
      overtake: 0.66,
      defense: 0.88,
      noise: 0.4,
      lineUse: 0.94,
      startSkill: 0.88,
    },
  },
]

export const PLAYER_DRIVER = DRIVERS[0]
export const AI_DRIVERS = DRIVERS.filter((d) => !d.isPlayer)

/**
 * Control points of the circuit centreline as [x, z, elevation] in metres, before WORLD_SCALE.
 * Increasing index = race direction. Track.ts converts these into Y-up world positions.
 */
export const TRACK_CONTROL_POINTS: [number, number, number][] = [
  [0, 0, 1.5],
  [0, 40, 1.5],
  [0, 82, 1.8],
  [0, 122, 2.6],
  [-10, 156, 3.6],
  [-36, 180, 4.6],
  [-74, 192, 5.4],
  [-116, 193, 5.6],
  [-158, 184, 5.4],
  [-194, 165, 4.8],
  [-222, 138, 3.8],
  [-240, 102, 2.8],
  [-246, 62, 1.8],
  [-240, 22, 0.8],
  [-224, -14, 0.0],
  [-200, -48, -0.6],
  [-168, -75, -0.8],
  [-128, -92, -0.5],
  [-105, -112, -0.2],
  [-95, -136, 0.2],
  [-72, -154, 0.8],
  [-42, -162, 1.2],
  [-18, -151, 1.4],
  [-2, -132, 1.5],
  [0, -95, 1.5],
  [0, -55, 1.5],
  [0, -25, 1.5],
]

/** Named corners for the in-game track map / UI. Distances are fractions of lap length. */
export const CORNER_NAMES: { at: number; name: string }[] = [
  { at: 0.135, name: 'T1 · CURVA ALTA' },
  { at: 0.31, name: 'T2 · COSTA' },
  { at: 0.525, name: 'T3 · DISCESA' },
  { at: 0.655, name: 'T4 · ESSES' },
  { at: 0.79, name: 'T5 · VALE' },
]

export const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v))
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t
export const smoothstep = (e0: number, e1: number, x: number) => {
  const t = clamp((x - e0) / (e1 - e0), 0, 1)
  return t * t * (3 - 2 * t)
}
export const signNoise = (x: number) => Math.sin(x) // placeholder for readability in some call-sites
export const mod = (n: number, m: number) => ((n % m) + m) % m

/** Deterministic RNG (mulberry32). */
export function makeRng(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export function formatTime(seconds: number | null | undefined, showMinutes = true): string {
  if (seconds == null || !Number.isFinite(seconds)) return '--:--.---'
  const s = Math.max(0, seconds)
  const m = Math.floor(s / 60)
  const sec = Math.floor(s % 60)
  const ms = Math.floor((s % 1) * 1000)
  if (!showMinutes && m === 0) return `${sec}.${ms.toString().padStart(3, '0')}`
  return `${m}:${sec.toString().padStart(2, '0')}.${ms.toString().padStart(3, '0')}`
}

export function formatGap(seconds: number): string {
  if (!Number.isFinite(seconds)) return '—'
  if (seconds >= 60) return `+${formatTime(seconds)}`
  return `+${seconds.toFixed(3)}`
}
