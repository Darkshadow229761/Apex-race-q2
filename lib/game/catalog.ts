import * as THREE from 'three'
import type { CarBodyId, WheelStyleId } from './carStyles'
import {
  PLAYER_DRIVER,
  TRACK_CONTROL_POINTS,
  WORLD_SCALE,
  clamp,
  type CarLivery,
  type DriverConfig,
} from './config'

/* ------------------------------------------------------------------ */
/* Vehicles                                                            */
/* ------------------------------------------------------------------ */

export type Drivetrain = 'RWD' | 'AWD'
export type PaintFinish = 'gloss' | 'metallic' | 'satin' | 'matte'

export interface PaintOption {
  id: string
  name: string
  primary: number
  stripe: number
  finish: PaintFinish
}

export interface CarTuningScale {
  accel: number
  speed: number
  grip: number
  brake: number
  steer: number
}

export interface CarSpec {
  id: string
  name: string
  manufacturer: string
  team: string
  year: number
  carClass: string
  drivetrain: Drivetrain
  engine: string
  weightKg: number
  /** Body archetype — determines silhouette, wheelbase, aero and lighting signature. */
  body: CarBodyId
  /** Factory wheel design. */
  wheel: WheelStyleId
  stripes: CarLivery['stripes']
  secondary: number
  accent: number
  alloy: number
  caliper: number
  tuning: CarTuningScale
  paints: PaintOption[]
  blurb: string
}

/** Sim tuning baseline for the player car — every car scales this in RaceGame. */
export const PLAYER_BASE_TUNING = {
  engineAccel: 14.25,
  maxSpeed: 87,
  gripScale: 1.0,
  brakeScale: 1.0,
  steerRate: 4.5,
}

const finishProps: Record<PaintFinish, { metallic: number; roughness: number }> = {
  gloss: { metallic: 0.3, roughness: 0.17 },
  metallic: { metallic: 0.78, roughness: 0.25 },
  satin: { metallic: 0.5, roughness: 0.44 },
  matte: { metallic: 0.28, roughness: 0.68 },
}

const paint = (id: string, name: string, primary: number, stripe: number, finish: PaintFinish = 'metallic'): PaintOption => ({
  id,
  name,
  primary,
  stripe,
  finish,
})

export const CARS: CarSpec[] = [
  {
    id: 'apex-gt-r',
    name: 'GT-R',
    manufacturer: 'APEX MOTORWORKS',
    body: 'gt',
    wheel: 'mesh',
    team: 'APEX FACTORY',
    year: 2024,
    carClass: 'GT-R · FACTORY',
    drivetrain: 'RWD',
    engine: '4.0L TWIN-TURBO V8',
    weightKg: 1420,
    stripes: 'twin',
    secondary: 0x15171a,
    accent: 0xff4a1c,
    alloy: 0xc9ccd0,
    caliper: 0xff4a1c,
    tuning: { accel: 1.0, speed: 1.0, grip: 1.0, brake: 1.0, steer: 1.0 },
    paints: [
      paint('factory-white', 'Factory White', 0xe7e3da, 0xff4a1c, 'gloss'),
      paint('obsidian', 'Obsidian', 0x121417, 0xff4a1c, 'metallic'),
      paint('apex-red', 'Apex Red', 0xb01218, 0xf1ede4, 'metallic'),
      paint('titanium', 'Titanium', 0x7d8288, 0x15171a, 'satin'),
      paint('racing-yellow', 'Racing Yellow', 0xe4c321, 0x15171a, 'gloss'),
    ],
    blurb: 'The factory homologation car. Balanced, neutral and quick everywhere — the reference point for the whole grid.',
  },
  {
    id: 'apex-rs-clubsport',
    name: 'RS Clubsport',
    manufacturer: 'APEX MOTORWORKS',
    body: 'coupe',
    wheel: 'twin5',
    team: 'APEX FACTORY',
    year: 2023,
    carClass: 'GT-R · CLUBSPORT',
    drivetrain: 'RWD',
    engine: '3.8L TWIN-TURBO FLAT-6',
    weightKg: 1290,
    stripes: 'center',
    secondary: 0x1b1d20,
    accent: 0xd7dbe0,
    alloy: 0x9ea3a9,
    caliper: 0xd2222c,
    tuning: { accel: 1.03, speed: 0.955, grip: 1.06, brake: 1.03, steer: 1.08 },
    paints: [
      paint('club-white', 'Club White', 0xece9e1, 0x15171a, 'gloss'),
      paint('graphite', 'Graphite', 0x2a2d33, 0xd2222c, 'metallic'),
      paint('signal-red', 'Signal Red', 0xc4141c, 0xf1ede4, 'gloss'),
      paint('mint', 'Mint Silver', 0xa9b3ad, 0x15171a, 'satin'),
    ],
    blurb: 'A stripped, track-focused coupe. Less top speed, more mid-corner bite and a steering rack that talks back.',
  },
  {
    id: 'veloce-corsa',
    name: '458 Corsa',
    manufacturer: 'VELOCE CORSE',
    body: 'supercar',
    wheel: 'star',
    team: 'VELOCE CORSE',
    year: 2024,
    carClass: 'GT-R · CORSA',
    drivetrain: 'RWD',
    engine: '4.5L NATURALLY ASPIRATED V8',
    weightKg: 1390,
    stripes: 'center',
    secondary: 0xf1ede4,
    accent: 0x141518,
    alloy: 0xd0d2d4,
    caliper: 0xe7bd3f,
    tuning: { accel: 1.06, speed: 1.02, grip: 1.01, brake: 1.02, steer: 1.0 },
    paints: [
      paint('rosso', 'Rosso Corsa', 0xa8121c, 0xf1ede4, 'gloss'),
      paint('giallo', 'Giallo Modena', 0xe6b51c, 0x15171a, 'gloss'),
      paint('bianco', 'Bianco Avus', 0xf0ede6, 0xa8121c, 'gloss'),
      paint('nero', 'Nero Daytona', 0x101114, 0xa8121c, 'metallic'),
    ],
    blurb: 'A screaming, high-revving Italian berlinetta. Linear power, ferocious brakes and a razor-sharp front axle.',
  },
  {
    id: 'nordlicht-m8',
    name: 'M8 GTR',
    manufacturer: 'NORDLICHT',
    body: 'sedan',
    wheel: 'split10',
    team: 'NORDLICHT',
    year: 2024,
    carClass: 'GT-R · AWD',
    drivetrain: 'AWD',
    engine: '4.4L TWIN-TURBO V8',
    weightKg: 1580,
    stripes: 'twin',
    secondary: 0xf0f1f2,
    accent: 0x11161c,
    alloy: 0xcdd0d4,
    caliper: 0x1b6ad1,
    tuning: { accel: 1.1, speed: 1.01, grip: 1.04, brake: 0.98, steer: 0.92 },
    paints: [
      paint('nord-blue', 'Nord Blue', 0x1a4f9c, 0xf0f1f2, 'metallic'),
      paint('m-frozen', 'Frozen Grey', 0x8a9096, 0x1a4f9c, 'satin'),
      paint('sapphire', 'Sapphire Black', 0x0f1218, 0xf0f1f2, 'metallic'),
      paint('alpine', 'Alpine White', 0xeff1f2, 0x1b6ad1, 'gloss'),
    ],
    blurb: 'Twin-turbo all-wheel-drive muscle. Launches like a catapult and carries momentum through fast sweepers.',
  },
  {
    id: 'kestrel-720',
    name: '720 Spyder',
    manufacturer: 'KESTREL GP',
    body: 'coupe',
    wheel: 'star',
    team: 'KESTREL GP',
    year: 2023,
    carClass: 'GT-R · SPYDER',
    drivetrain: 'RWD',
    engine: '4.0L TWIN-TURBO V8',
    weightKg: 1340,
    stripes: 'center',
    secondary: 0xd9b458,
    accent: 0xefece5,
    alloy: 0xc4a25a,
    caliper: 0xe7c052,
    tuning: { accel: 1.02, speed: 1.03, grip: 1.03, brake: 1.0, steer: 1.05 },
    paints: [
      paint('british-green', 'British Green', 0x124a38, 0xd9b458, 'metallic'),
      paint('papaya', 'Papaya', 0xe86a17, 0x15171a, 'gloss'),
      paint('storm', 'Storm Grey', 0x353b41, 0xd9b458, 'satin'),
      paint('pearl', 'Pearl White', 0xece9e1, 0x124a38, 'gloss'),
    ],
    blurb: 'A carbon-tubbed lightweight with a huge power-to-weight ratio. Rewards a clean, early throttle.',
  },
  {
    id: 'orbital-v12',
    name: 'V12 S',
    manufacturer: 'ORBITAL MOTORWORKS',
    body: 'muscle',
    wheel: 'star',
    team: 'ORBITAL MOTORWORKS',
    year: 2022,
    carClass: 'GT-R · V12',
    drivetrain: 'RWD',
    engine: '6.5L NATURALLY ASPIRATED V12',
    weightKg: 1510,
    stripes: 'twin',
    secondary: 0xff6a2a,
    accent: 0xe6e3dc,
    alloy: 0x9da2a8,
    caliper: 0xff5a1f,
    tuning: { accel: 1.05, speed: 1.055, grip: 0.97, brake: 1.0, steer: 0.95 },
    paints: [
      paint('orbital-grey', 'Orbital Grey', 0x2a2d33, 0xff6a2a, 'satin'),
      paint('ultimate-black', 'Ultimate Black', 0x0d0f11, 0xff6a2a, 'metallic'),
      paint('volcano', 'Volcano Red', 0x9a161a, 0xe6e3dc, 'metallic'),
      paint('grigio', 'Grigio Silver', 0xa8adb3, 0x15171a, 'metallic'),
    ],
    blurb: 'A long-legged V12 grand tourer. Devastating top-end speed — calm hands required on corner exit.',
  },
  {
    id: 'solaris-gts',
    name: 'GTS Coupe',
    manufacturer: 'SOLARIS RACING',
    body: 'coupe',
    wheel: 'mesh',
    team: 'SOLARIS RACING',
    year: 2024,
    carClass: 'GT-R · GTS',
    drivetrain: 'AWD',
    engine: '3.0L TWIN-TURBO FLAT-6',
    weightKg: 1640,
    stripes: 'center',
    secondary: 0x17181b,
    accent: 0xf2efe7,
    alloy: 0x1d1f22,
    caliper: 0xff4a1c,
    tuning: { accel: 1.04, speed: 0.99, grip: 1.02, brake: 1.01, steer: 0.94 },
    paints: [
      paint('speed-yellow', 'Speed Yellow', 0xdfa51f, 0x17181b, 'gloss'),
      paint('shark-blue', 'Shark Blue', 0x1d5c8c, 0xf2efe7, 'metallic'),
      paint('agate', 'Agate Grey', 0x4a4e52, 0xdfa51f, 'metallic'),
      paint('carrara', 'Carrara White', 0xf0ede6, 0x17181b, 'gloss'),
    ],
    blurb: 'The dependable all-weather GT. Broad torque, planted AWD grip and brakes that never fade.',
  },
  {
    id: 'aquila-type-r',
    name: 'Type-R',
    manufacturer: 'AQUILA CORSE',
    body: 'jdm',
    wheel: 'twin5',
    team: 'AQUILA CORSE',
    year: 2023,
    carClass: 'GT-R · TYPE-R',
    drivetrain: 'RWD',
    engine: '3.5L TWIN-TURBO V6 HYBRID',
    weightKg: 1260,
    stripes: 'twin',
    secondary: 0xb91f28,
    accent: 0x15171a,
    alloy: 0x484b50,
    caliper: 0xd2222c,
    tuning: { accel: 0.97, speed: 0.975, grip: 1.08, brake: 1.04, steer: 1.1 },
    paints: [
      paint('titan-silver', 'Titan Silver', 0x8b9096, 0xb91f28, 'metallic'),
      paint('formula-white', 'Formula White', 0xf2efe8, 0xb91f28, 'gloss'),
      paint('midnight', 'Midnight Purple', 0x2b2350, 0xd2222c, 'metallic'),
      paint('berlina-black', 'Berlina Black', 0x0f1013, 0xb91f28, 'gloss'),
    ],
    blurb: 'A surgical mid-engined cornering machine. Lower peak power, but it changes direction like a formula car.',
  },
  {
    id: 'meridian-valkyrie',
    name: 'Valkyrie GT',
    manufacturer: 'MERIDIAN AUTOMOBILI',
    body: 'hyper',
    wheel: 'aero',
    team: 'MERIDIAN AUTOMOBILI',
    year: 2025,
    carClass: 'GT-R · PROTOTIPO',
    drivetrain: 'RWD',
    engine: '5.2L NATURALLY ASPIRATED V10',
    weightKg: 1460,
    stripes: 'center',
    secondary: 0x0f1a24,
    accent: 0x6fc7e8,
    alloy: 0xb7bcc2,
    caliper: 0x6fc7e8,
    tuning: { accel: 1.0, speed: 1.06, grip: 0.99, brake: 0.99, steer: 0.98 },
    paints: [
      paint('meridian-blue', 'Meridian Blue', 0x153f64, 0x6fc7e8, 'metallic'),
      paint('liquid-silver', 'Liquid Silver', 0xc4c9ce, 0x0f1a24, 'metallic'),
      paint('arancio', 'Arancio', 0xd9551a, 0x0f1a24, 'gloss'),
      paint('stealth', 'Stealth Matte', 0x191b1e, 0x6fc7e8, 'matte'),
    ],
    blurb: 'A wind-tunnel experiment with number plates. The highest top speed on the grid, if the straight is long enough.',
  },
  {
    id: 'stella-r4',
    name: 'R4 Competizione',
    manufacturer: 'STELLA COMPETIZIONE',
    body: 'jdm',
    wheel: 'star',
    team: 'STELLA COMPETIZIONE',
    year: 2024,
    carClass: 'GT-R · R4',
    drivetrain: 'AWD',
    engine: '2.9L TWIN-TURBO V6',
    weightKg: 1380,
    stripes: 'none',
    secondary: 0x15171a,
    accent: 0xb9f230,
    alloy: 0x2a2d31,
    caliper: 0xb9f230,
    tuning: { accel: 1.0, speed: 0.94, grip: 0.98, brake: 1.02, steer: 1.02 },
    paints: [
      paint('verde', 'Verde Competizione', 0x1f6b43, 0xb9f230, 'metallic'),
      paint('stelvio', 'Stelvio White', 0xeeeee9, 0x1f6b43, 'gloss'),
      paint('misano', 'Misano Blue', 0x214a86, 0xb9f230, 'metallic'),
      paint('etna', 'Etna Black', 0x111214, 0xb9f230, 'metallic'),
    ],
    blurb: 'A short-wheelbase rally-bred rocket. The lowest top speed here, but it out-brakes and out-turns bigger machinery.',
  },
  {
    id: 'halvard-rx9',
    name: 'RX-9 Track',
    manufacturer: 'HALVARD MOTOR',
    body: 'prototype',
    wheel: 'mesh',
    team: 'HALVARD MOTORSPORT',
    year: 2024,
    carClass: 'GT-R · TRACK',
    drivetrain: 'RWD',
    engine: '3.0L TURBO INLINE-6',
    weightKg: 1190,
    stripes: 'twin',
    secondary: 0x15171a,
    accent: 0x4ad0ff,
    alloy: 0x3a3e44,
    caliper: 0x4ad0ff,
    tuning: { accel: 1.0, speed: 0.93, grip: 1.11, brake: 1.08, steer: 1.12 },
    paints: [
      paint('nordic-blue', 'Nordic Blue', 0x1f5fa9, 0xf2f5f7, 'metallic'),
      paint('fjord-silver', 'Fjord Silver', 0xaab3ba, 0x15171a, 'satin'),
      paint('rally-white', 'Rally White', 0xf1f0ea, 0x1f5fa9, 'gloss'),
      paint('polar-night', 'Polar Night', 0x14161a, 0x4ad0ff, 'metallic'),
    ],
    blurb: 'A stripped Nordic track special. The lightest car in the paddock — surgical turn-in and giant-killing brakes on tight circuits.',
  },
  {
    id: 'tessera-e-proto',
    name: 'E-Prototype',
    manufacturer: 'TESSERA DYNAMICS',
    body: 'ev',
    wheel: 'aero',
    team: 'TESSERA WORKS',
    year: 2026,
    carClass: 'GT-R · E-PROTO',
    drivetrain: 'AWD',
    engine: 'DUAL-MOTOR 800V EV',
    weightKg: 1760,
    stripes: 'center',
    secondary: 0x0d1a20,
    accent: 0x39d7ff,
    alloy: 0x1c2024,
    caliper: 0x39d7ff,
    tuning: { accel: 1.2, speed: 0.965, grip: 1.0, brake: 1.02, steer: 0.9 },
    paints: [
      paint('ion-cyan', 'Ion Cyan', 0x0f8ea8, 0x39d7ff, 'metallic'),
      paint('graphite-ev', 'Graphite', 0x2b3036, 0x39d7ff, 'metallic'),
      paint('glacier', 'Glacier White', 0xeef2f3, 0x0f8ea8, 'gloss'),
      paint('stealth-ev', 'Stealth Matte', 0x0e1013, 0x39d7ff, 'matte'),
    ],
    blurb: 'Instant torque from a standstill. Brutal off the line and heavy on its brakes into a hairpin — a new kind of GT weapon.',
  },
  {
    id: 'aurelia-250',
    name: '250 Stradale',
    manufacturer: 'AURELIA CARROZZERIA',
    body: 'classic',
    wheel: 'classic',
    team: 'AURELIA CLASSICO',
    year: 1965,
    carClass: 'GT-R · CLASSICO',
    drivetrain: 'RWD',
    engine: '3.0L NATURALLY ASPIRATED V12',
    weightKg: 1240,
    stripes: 'none',
    secondary: 0xd9c9a3,
    accent: 0xd9c9a3,
    alloy: 0xb9b3a3,
    caliper: 0x1c1d20,
    tuning: { accel: 0.9, speed: 0.9, grip: 0.9, brake: 0.9, steer: 0.94 },
    paints: [
      paint('rosso-classico', 'Rosso Classico', 0xa3181d, 0xd9c9a3, 'gloss'),
      paint('blu-notte', 'Blu Notte', 0x1b2f55, 0xd9c9a3, 'gloss'),
      paint('verde-bosco', 'Verde Bosco', 0x184a34, 0xd9c9a3, 'gloss'),
      paint('avorio', 'Avorio', 0xe6dcc2, 0x7a2a1e, 'gloss'),
    ],
    blurb: 'A 1960s grand tourer with a singing V12 and skinny tyres. Down on grip and brakes, but feather-light and full of feel.',
  },
  {
    id: 'vanta-xr',
    name: 'XR Hypercar',
    manufacturer: 'VANTA ATELIER',
    body: 'hyper',
    wheel: 'aero',
    team: 'VANTA FACTORY',
    year: 2026,
    carClass: 'GT-R · HYPERCAR',
    drivetrain: 'AWD',
    engine: '4.0L TWIN-TURBO V8 HYBRID',
    weightKg: 1345,
    stripes: 'center',
    secondary: 0x0d0f12,
    accent: 0xe8b53a,
    alloy: 0x16181b,
    caliper: 0xe8b53a,
    tuning: { accel: 1.13, speed: 1.085, grip: 1.05, brake: 1.05, steer: 1.0 },
    paints: [
      paint('solar-amber', 'Solar Amber', 0xc9861a, 0x0d0f12, 'metallic'),
      paint('deep-teal', 'Deep Teal', 0x0e3b3e, 0xe8b53a, 'metallic'),
      paint('liquid-black', 'Liquid Black', 0x0b0c0f, 0xe8b53a, 'gloss'),
      paint('chalk', 'Chalk White', 0xecebe6, 0xc9861a, 'gloss'),
    ],
    blurb: 'The new benchmark. Hybrid-assisted V8, active aero and an all-wheel-drive launch that rewrites the lap record board.',
  },
]

export const DEFAULT_CAR_ID = CARS[0].id

export function getCar(id: string | null | undefined): CarSpec {
  return CARS.find((c) => c.id === id) ?? CARS[0]
}

export function getPaint(car: CarSpec, paintId: string | null | undefined): PaintOption {
  return car.paints.find((p) => p.id === paintId) ?? car.paints[0]
}

/* ------------------------------------------------------------------ */
/* Customization                                                       */
/* ------------------------------------------------------------------ */

export type RimFinishId = 'silver' | 'graphite' | 'black' | 'bronze' | 'chrome' | 'white'
export type CaliperId = 'red' | 'yellow' | 'orange' | 'blue' | 'green' | 'black' | 'silver'
export type TintId = 'clear' | 'light' | 'smoke' | 'dark'
export type InteriorId = 'black' | 'tan' | 'oxblood' | 'ivory' | 'alcantara'

export const RIM_OPTIONS: { id: RimFinishId; name: string; color: number }[] = [
  { id: 'silver', name: 'Silver', color: 0xc9ccd0 },
  { id: 'graphite', name: 'Graphite', color: 0x4a4f56 },
  { id: 'black', name: 'Satin Black', color: 0x16181b },
  { id: 'bronze', name: 'Bronze', color: 0x9a6a2f },
  { id: 'chrome', name: 'Chrome', color: 0xe8ecf0 },
  { id: 'white', name: 'White', color: 0xeceef0 },
]

export const CALIPER_OPTIONS: { id: CaliperId; name: string; color: number }[] = [
  { id: 'red', name: 'Red', color: 0xd2222c },
  { id: 'yellow', name: 'Yellow', color: 0xe7bd3f },
  { id: 'orange', name: 'Orange', color: 0xff5a1f },
  { id: 'blue', name: 'Blue', color: 0x1b6ad1 },
  { id: 'green', name: 'Green', color: 0x39b54a },
  { id: 'black', name: 'Black', color: 0x141518 },
  { id: 'silver', name: 'Silver', color: 0x9ea3a9 },
]

export const TINT_OPTIONS: { id: TintId; name: string; color: number; opacity: number }[] = [
  { id: 'clear', name: 'Clear', color: 0xbfd6e4, opacity: 0.26 },
  { id: 'light', name: 'Light Tint', color: 0x7c98a6, opacity: 0.36 },
  { id: 'smoke', name: 'Smoked', color: 0x31414c, opacity: 0.46 },
  { id: 'dark', name: 'Dark Privacy', color: 0x0d141b, opacity: 0.6 },
]

export const INTERIOR_OPTIONS: { id: InteriorId; name: string; color: number }[] = [
  { id: 'black', name: 'Black Leather', color: 0x151618 },
  { id: 'tan', name: 'Tan Leather', color: 0x8a5a2b },
  { id: 'oxblood', name: 'Oxblood', color: 0x5c1616 },
  { id: 'ivory', name: 'Ivory', color: 0xcfc4ad },
  { id: 'alcantara', name: 'Alcantara', color: 0x23262b },
]

export const LIVERY_OPTIONS: { id: CarLivery['stripes']; name: string }[] = [
  { id: 'none', name: 'Clean' },
  { id: 'center', name: 'Centre Stripe' },
  { id: 'twin', name: 'Twin Stripe' },
]

export const WHEEL_NAMES: Record<WheelStyleId, string> = {
  twin5: 'Twin 5-Spoke',
  mesh: 'Y-Mesh',
  star: 'Star 5-Spoke',
  aero: 'Aero Turbine',
  classic: 'Wire Classic',
  split10: 'Split 10-Spoke',
}

export interface CarCustomization {
  livery?: CarLivery['stripes']
  wheel?: WheelStyleId
  rim?: RimFinishId
  caliper?: CaliperId
  tint?: TintId
  interior?: InteriorId
}

/** Drops unknown ids from persisted customization payloads. */
export function sanitizeCustomization(raw: unknown): CarCustomization {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const out: CarCustomization = {}
  if (LIVERY_OPTIONS.some((o) => o.id === r.livery)) out.livery = r.livery as CarCustomization['livery']
  if (typeof r.wheel === 'string' && r.wheel in WHEEL_NAMES) out.wheel = r.wheel as WheelStyleId
  if (RIM_OPTIONS.some((o) => o.id === r.rim)) out.rim = r.rim as RimFinishId
  if (CALIPER_OPTIONS.some((o) => o.id === r.caliper)) out.caliper = r.caliper as CaliperId
  if (TINT_OPTIONS.some((o) => o.id === r.tint)) out.tint = r.tint as TintId
  if (INTERIOR_OPTIONS.some((o) => o.id === r.interior)) out.interior = r.interior as InteriorId
  return out
}

export function liveryForCar(car: CarSpec, paintId?: string | null, custom?: CarCustomization): CarLivery {
  const p = getPaint(car, paintId)
  const f = finishProps[p.finish]
  const c = custom ?? {}
  const rim = RIM_OPTIONS.find((o) => o.id === c.rim)
  const caliper = CALIPER_OPTIONS.find((o) => o.id === c.caliper)
  const tint = TINT_OPTIONS.find((o) => o.id === c.tint)
  const interior = INTERIOR_OPTIONS.find((o) => o.id === c.interior)
  return {
    primary: p.primary,
    secondary: car.secondary,
    accent: car.accent,
    alloy: rim ? rim.color : car.alloy,
    caliper: caliper ? caliper.color : car.caliper,
    stripes: c.livery ?? car.stripes,
    stripeColor: p.stripe,
    metallic: f.metallic,
    roughness: f.roughness,
    body: car.body,
    wheel: c.wheel ?? car.wheel,
    tint: tint ? tint.color : 0x1a2530,
    tintOpacity: tint ? tint.opacity : 0.34,
    interior: interior ? interior.color : 0x17181b,
  }
}

/** Player driver config for the selected car, paint and customization. */
export function getPlayerConfig(carId: string, paintId?: string | null, custom?: CarCustomization): DriverConfig {
  const car = getCar(carId)
  return {
    ...PLAYER_DRIVER,
    team: car.team,
    shortTeam: car.manufacturer.split(' ')[0],
    livery: liveryForCar(car, paintId, custom),
  }
}

export interface CarStats {
  hp: number
  torqueNm: number
  topSpeedKmh: number
  zeroToHundred: number
  handling: number
  weightKg: number
  powerToWeight: number
  engineAccel: number
  maxSpeed: number
  gripScale: number
  brakeScale: number
  steerRate: number
}

const statsCache = new Map<string, CarStats>()

/**
 * Stats are derived from the same tuning values that drive the simulation,
 * so the numbers shown in the garage are the numbers the car actually runs.
 */
export function getCarStats(car: CarSpec): CarStats {
  const cached = statsCache.get(car.id)
  if (cached) return cached
  const engineAccel = PLAYER_BASE_TUNING.engineAccel * car.tuning.accel
  const maxSpeed = PLAYER_BASE_TUNING.maxSpeed * car.tuning.speed
  const gripScale = car.tuning.grip
  const brakeScale = car.tuning.brake
  const steerRate = PLAYER_BASE_TUNING.steerRate * car.tuning.steer

  // 0–100 km/h integrated against the same powertrain curve Vehicle.step uses
  let v = 0
  let t = 0
  const dt = 0.005
  while (v < 100 / 3.6 && t < 15) {
    const ratio = clamp(v / maxSpeed, 0, 1)
    const powerCurve = Math.max(0, 1 - ratio ** 3)
    const launch = 1 - 0.24 * Math.exp(-Math.abs(v) / 7.5)
    let a = engineAccel * powerCurve * launch
    a -= 0.00033 * 1.12 * v * v + 0.32 * v
    v += a * dt
    t += dt
  }
  const hp = Math.round(car.weightKg * engineAccel * 0.028)
  const stats: CarStats = {
    hp,
    torqueNm: Math.round(hp * 1.18),
    topSpeedKmh: Math.round(maxSpeed * 3.6),
    zeroToHundred: Math.round(t * 10) / 10,
    handling: Math.round(clamp((gripScale * 0.62 + (steerRate / PLAYER_BASE_TUNING.steerRate) * 0.3 + brakeScale * 0.08) * 86, 1, 100)),
    weightKg: car.weightKg,
    powerToWeight: Math.round((hp / car.weightKg) * 1000),
    engineAccel,
    maxSpeed,
    gripScale,
    brakeScale,
    steerRate,
  }
  statsCache.set(car.id, stats)
  return stats
}

/* ------------------------------------------------------------------ */
/* Circuits                                                            */
/* ------------------------------------------------------------------ */

export type RoutePoints = [number, number, number][]
export type TrackDifficulty = 'easy' | 'medium' | 'hard'

export interface TrackSpec {
  id: string
  name: string
  subtitle: string
  location: string
  blurb: string
  environment: string
  difficulty: TrackDifficulty
  scale: number
  points: RoutePoints
}

export const TRACK_DIFFICULTY_LABEL: Record<TrackDifficulty, string> = {
  easy: 'ROOKIE',
  medium: 'PRO',
  hard: 'ACE',
}

const VALE_GP: RoutePoints = TRACK_CONTROL_POINTS

const VALE_RIVIERA: RoutePoints = [
  [0, 0, 1.5],
  [0, 50, 1.8],
  [4, 102, 2.6],
  [16, 150, 3.4],
  [-6, 190, 4.2],
  [-44, 214, 4.8],
  [-92, 222, 5.2],
  [-140, 216, 5.0],
  [-186, 198, 4.4],
  [-224, 166, 3.6],
  [-248, 124, 2.8],
  [-258, 76, 2.0],
  [-250, 28, 1.2],
  [-230, -14, 0.4],
  [-198, -46, -0.2],
  [-158, -68, -0.6],
  [-118, -82, -0.6],
  [-86, -102, -0.4],
  [-62, -128, -0.1],
  [-34, -142, 0.3],
  [-10, -126, 0.8],
  [0, -92, 1.2],
  [0, -50, 1.4],
  [0, -22, 1.5],
]

const VALE_CLUB: RoutePoints = [
  [0, 0, 1.5],
  [0, 42, 1.6],
  [0, 84, 2.2],
  [-10, 116, 2.9],
  [-40, 134, 3.4],
  [-80, 136, 3.6],
  [-112, 120, 3.2],
  [-126, 92, 2.6],
  [-118, 62, 1.9],
  [-92, 44, 1.5],
  [-66, 26, 1.0],
  [-50, 0, 0.5],
  [-32, -22, 0.1],
  [-8, -26, 0.0],
  [0, -14, 0.4],
]

export const TRACKS: TrackSpec[] = [
  {
    id: 'vale-gp',
    name: 'VALE CIRCUIT',
    subtitle: 'GRAND PRIX LAYOUT',
    location: 'LIGURIA · ITALIA',
    blurb: 'The original technical Ligurian circuit. A long start straight, a fast uphill sweep and a tight final complex.',
    environment: 'Hills · Forest',
    difficulty: 'medium',
    scale: WORLD_SCALE,
    points: VALE_GP,
  },
  {
    id: 'vale-riviera',
    name: 'VALE RIVIERA',
    subtitle: 'COASTAL GRAND CIRCUIT',
    location: 'LIGURIA · ITALIA',
    blurb: 'A longer, faster evolution of the circuit with high-speed sweepers and a huge top-speed run along the coast.',
    environment: 'Coast · Hills',
    difficulty: 'hard',
    scale: WORLD_SCALE,
    points: VALE_RIVIERA,
  },
  {
    id: 'vale-club',
    name: 'VALE CLUB',
    subtitle: 'INFIELD CLUB CIRCUIT',
    location: 'LIGURIA · ITALIA',
    blurb: 'A compact, technical infield loop. Constant direction changes — ideal for sharpening your braking and rotation.',
    environment: 'Infield · Forest',
    difficulty: 'easy',
    scale: WORLD_SCALE,
    points: VALE_CLUB,
  },
  {
    id: 'vale-reverse',
    name: 'VALE REVERSE',
    subtitle: 'REVERSED GRAND PRIX',
    location: 'LIGURIA · ITALIA',
    blurb: 'Vale Circuit run in the opposite direction. Same valley, entirely different rhythm — the final complex becomes a launchpad.',
    environment: 'Hills · Forest',
    difficulty: 'medium',
    scale: WORLD_SCALE,
    points: [...VALE_GP].reverse(),
  },
]

export const DEFAULT_TRACK_ID = TRACKS[0].id

export function getTrack(id: string | null | undefined): TrackSpec {
  return TRACKS.find((t) => t.id === id) ?? TRACKS[0]
}

export function nextTrackId(id: string | null | undefined): string {
  const idx = TRACKS.findIndex((t) => t.id === id)
  return TRACKS[(idx + 1) % TRACKS.length].id
}

export interface TrackGeometryInfo {
  lengthKm: number
  corners: number
  mapPoints: [number, number][]
  /** partial start-light style elevation profile for UI */
  profile: number[]
}

const geometryCache = new Map<string, TrackGeometryInfo>()

/** Lightweight route analysis identical in spirit to Track.ts, for menus. */
export function getTrackGeometry(spec: TrackSpec): TrackGeometryInfo {
  const cached = geometryCache.get(spec.id)
  if (cached) return cached
  const pts = spec.points.map(([x, z, elevation]) => new THREE.Vector3(x * spec.scale, elevation, z * spec.scale))
  const curve = new THREE.CatmullRomCurve3(pts, true, 'centripetal', 0.5)
  curve.arcLengthDivisions = 2400
  const N = 360
  const sampled = curve.getSpacedPoints(N)
  const length = curve.getLength()
  const spacing = length / N
  const fwdX = new Float32Array(N)
  const fwdZ = new Float32Array(N)
  for (let i = 0; i < N; i++) {
    const a = sampled[(i - 1 + N) % N]
    const b = sampled[(i + 1) % N]
    const dx = b.x - a.x
    const dz = b.z - a.z
    const l = Math.hypot(dx, dz) || 1
    fwdX[i] = dx / l
    fwdZ[i] = dz / l
  }
  const rawK = new Float32Array(N)
  for (let i = 0; i < N; i++) {
    const a = (i - 1 + N) % N
    const b = (i + 1) % N
    let d = Math.atan2(fwdX[b], fwdZ[b]) - Math.atan2(fwdX[a], fwdZ[a])
    while (d > Math.PI) d -= Math.PI * 2
    while (d < -Math.PI) d += Math.PI * 2
    rawK[i] = d / (2 * spacing)
  }
  const ks = new Float32Array(N)
  for (let i = 0; i < N; i++) {
    let s = 0
    for (let k = -4; k <= 4; k++) s += rawK[(i + k + N) % N]
    ks[i] = s / 9
  }
  let corners = 0
  let inCorner = false
  for (let i = 0; i < N; i++) {
    const c = Math.abs(ks[i]) > 0.012
    if (c && !inCorner) corners++
    if (!c) {
      let gap = 0
      for (let k = 1; k < 8; k++) if (Math.abs(ks[(i + k) % N]) > 0.012) gap = k
      if (gap === 0) inCorner = false
    } else {
      inCorner = true
    }
  }

  // normalised outline (matches Track.mapPoints orientation)
  let minX = Infinity
  let maxX = -Infinity
  let minZ = Infinity
  let maxZ = -Infinity
  for (const p of sampled) {
    minX = Math.min(minX, p.x)
    maxX = Math.max(maxX, p.x)
    minZ = Math.min(minZ, p.z)
    maxZ = Math.max(maxZ, p.z)
  }
  const pad = 6
  const w = 100 - pad * 2
  const h = 100 - pad * 2
  const scale = Math.min(w / Math.max(1, maxX - minX), h / Math.max(1, maxZ - minZ))
  const ox = pad + (w - (maxX - minX) * scale) / 2
  const oy = pad + (h - (maxZ - minZ) * scale) / 2
  const mapPoints: [number, number][] = []
  for (let i = 0; i < N; i += 4) {
    const p = sampled[i]
    mapPoints.push([ox + (p.x - minX) * scale, 100 - (oy + (p.z - minZ) * scale)])
  }
  const profile: number[] = []
  for (let i = 0; i < N; i += 12) profile.push(sampled[i].y)

  const info: TrackGeometryInfo = {
    lengthKm: length / 1000,
    corners: Math.max(1, corners),
    mapPoints,
    profile,
  }
  geometryCache.set(spec.id, info)
  return info
}

/* ------------------------------------------------------------------ */
/* Weather & time of day                                               */
/* ------------------------------------------------------------------ */

export type WeatherId = 'clear' | 'overcast' | 'mist' | 'rain' | 'rainy-sunset'
export type TimeOfDayId = 'dawn' | 'day' | 'golden' | 'sunset' | 'dusk'

export const WEATHER_OPTIONS: { id: WeatherId; label: string; blurb: string }[] = [
  { id: 'clear', label: 'CLEAR', blurb: 'Dry track, full grip, high sun' },
  { id: 'overcast', label: 'OVERCAST', blurb: 'Flat light, cool tarmac' },
  { id: 'mist', label: 'MIST', blurb: 'Low visibility, soft light' },
  { id: 'rain', label: 'RAIN', blurb: 'Wet asphalt, spray and reduced grip' },
  { id: 'rainy-sunset', label: 'RAINY SUNSET', blurb: 'Orange and purple sunset through falling rain — the cinematic combo' },
]

export const TIME_OPTIONS: { id: TimeOfDayId; label: string; blurb: string }[] = [
  { id: 'dawn', label: 'DAWN', blurb: 'Low sun, long shadows' },
  { id: 'day', label: 'MIDDAY', blurb: 'High sun, neutral light' },
  { id: 'golden', label: 'GOLDEN HOUR', blurb: 'Warm evening light' },
  { id: 'sunset', label: 'SUNSET', blurb: 'Orange, pink and purple skies' },
  { id: 'dusk', label: 'DUSK', blurb: 'Deep orange twilight' },
]

export const LAPS_OPTIONS = [3, 5, 8] as const
