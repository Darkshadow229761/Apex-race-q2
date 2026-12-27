import { clamp } from './config'

export const DAMAGE_ZONES = [
  'engine',
  'transmission',
  'frontBumper',
  'rearBumper',
  'leftPanel',
  'rightPanel',
  'tires',
  'suspension',
  'steering',
  'windshield',
] as const

export type DamageZone = (typeof DAMAGE_ZONES)[number]
export type DamageMap = Record<DamageZone, number>
export type DamageLevel = 0 | 1 | 2 | 3

export const DAMAGE_LABELS: Record<DamageZone, string> = {
  engine: 'Engine',
  transmission: 'Transmission',
  frontBumper: 'Front bumper',
  rearBumper: 'Rear bumper',
  leftPanel: 'Left panel',
  rightPanel: 'Right panel',
  tires: 'Tyres',
  suspension: 'Suspension',
  steering: 'Steering',
  windshield: 'Windshield',
}

/** Share of the overall chassis score each component carries. */
export const DAMAGE_WEIGHTS: DamageMap = {
  engine: 0.16,
  transmission: 0.1,
  frontBumper: 0.12,
  rearBumper: 0.08,
  leftPanel: 0.08,
  rightPanel: 0.08,
  tires: 0.12,
  suspension: 0.1,
  steering: 0.06,
  windshield: 0.1,
}

export const DAMAGE_LEVEL_LABELS: Record<DamageLevel, string> = {
  0: 'HEALTHY',
  1: 'MINOR DAMAGE',
  2: 'MODERATE DAMAGE',
  3: 'CRITICAL DAMAGE',
}

export function emptyDamage(): DamageMap {
  return {
    engine: 0,
    transmission: 0,
    frontBumper: 0,
    rearBumper: 0,
    leftPanel: 0,
    rightPanel: 0,
    tires: 0,
    suspension: 0,
    steering: 0,
    windshield: 0,
  }
}

export function damageLevel(percent: number): DamageLevel {
  if (percent < 8) return 0
  if (percent < 22) return 1
  if (percent < 50) return 2
  return 3
}

export interface DamageHitResult {
  added: number
  beforeOverall: number
  afterOverall: number
  worst: DamageZone | null
}

export interface CarDamageVisual {
  overall: number
  front: number
  rear: number
  left: number
  right: number
  engine: number
  tires: number
  suspension: number
  steering: number
  windshield: number
}

/** Accumulates per-component damage for one vehicle. Values are percentages (0–100). */
export class VehicleDamage {
  zones: DamageMap = emptyDamage()
  overall = 0
  /** Bumped on every change so the visual layer only re-syncs when needed. */
  version = 0

  apply(parts: Partial<DamageMap>): DamageHitResult {
    const beforeOverall = this.overall
    let added = 0
    let worst: DamageZone | null = null
    let worstAdded = 0
    for (const zone of DAMAGE_ZONES) {
      const delta = parts[zone]
      if (!delta || delta <= 0) continue
      const before = this.zones[zone]
      const after = clamp(before + delta, 0, 100)
      const gain = after - before
      if (gain <= 0) continue
      this.zones[zone] = after
      added += gain
      if (gain > worstAdded) {
        worstAdded = gain
        worst = zone
      }
    }
    if (added > 0) {
      this.recompute()
      this.version++
    }
    return { added, beforeOverall, afterOverall: this.overall, worst }
  }

  /** Rewinds toward a previous snapshot (used by the timed repair animation). */
  setScaled(base: DamageMap, scale: number) {
    const k = clamp(scale, 0, 1)
    for (const zone of DAMAGE_ZONES) this.zones[zone] = base[zone] * k
    this.recompute()
    this.version++
  }

  reset() {
    for (const zone of DAMAGE_ZONES) this.zones[zone] = 0
    this.overall = 0
    this.version++
  }

  private recompute() {
    let weighted = 0
    let worst = 0
    for (const zone of DAMAGE_ZONES) {
      weighted += this.zones[zone] * DAMAGE_WEIGHTS[zone]
      if (this.zones[zone] > worst) worst = this.zones[zone]
    }
    // A wrecked corner matters: blend the weighted average with the worst zone.
    this.overall = weighted * 0.6 + worst * 0.4
  }

  /** Engine + transmission: drive force and top speed. */
  get engineFactor() {
    return 1 - 0.4 * (this.zones.engine / 100) - 0.14 * (this.zones.transmission / 100)
  }

  /** Steering rack: authority and response. */
  get steerFactor() {
    return 1 - 0.36 * (this.zones.steering / 100)
  }

  /** Tyres + suspension: lateral grip. */
  get gripFactor() {
    return 1 - 0.24 * (this.zones.tires / 100) - 0.26 * (this.zones.suspension / 100)
  }

  /** Engine + transmission: speed cap. */
  get topSpeedFactor() {
    return 1 - 0.15 * (this.zones.engine / 100) - 0.1 * (this.zones.transmission / 100)
  }

  toVisual(): CarDamageVisual {
    return {
      overall: this.overall / 100,
      front: Math.max(this.zones.frontBumper, this.zones.engine) / 100,
      rear: Math.max(this.zones.rearBumper, this.zones.transmission) / 100,
      left: this.zones.leftPanel / 100,
      right: this.zones.rightPanel / 100,
      engine: this.zones.engine / 100,
      tires: this.zones.tires / 100,
      suspension: this.zones.suspension / 100,
      steering: this.zones.steering / 100,
      windshield: this.zones.windshield / 100,
    }
  }
}
