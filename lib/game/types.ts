import type { CameraMode, Difficulty } from './config'
import type { DamageMap } from './Damage'

export type RacePhase = 'loading' | 'menu' | 'countdown' | 'racing' | 'finished'

export interface DamageTelemetry {
  zones: DamageMap
  overall: number
  repairing: boolean
  repairProgress: number
  /** Increments on every new impact so the HUD can flash without polling diffs. */
  hitSeq: number
  /** Normalised force of the most recent impact (0–1). */
  hitStrength: number
}

export interface RaceSetup {
  difficulty: Difficulty
  laps: number
}

export interface Telemetry {
  phase: RacePhase
  speedKmh: number
  gear: number
  rpm: number
  redline: number
  throttle: number
  brake: number
  steerInput: number
  handbrake: number
  nitro: number
  nitroActive: boolean
  lap: number
  laps: number
  completedLaps: number
  position: number
  totalCars: number
  raceTime: number
  lapTime: number
  lastLap: number | null
  bestLap: number | null
  sessionBest: number | null
  countdown: number
  goFlash: boolean
  cameraMode: CameraMode
  offTrack: boolean
  slip: number
  wrongWay: boolean
  gapAheadSec: number | null
  gapBehindSec: number | null
  topSpeed: number
  resetCooldown: number
  finalLap: boolean
  damage: DamageTelemetry
  mapCars: { x: number; y: number; id: string; number: string; color: string; isPlayer: boolean; finished: boolean }[]
}

export interface LiveStanding {
  position: number
  id: string
  number: string
  driver: string
  team: string
  shortTeam: string
  color: string
  isPlayer: boolean
  lap: number
  gapDist: number | null
  bestLap: number | null
  finished: boolean
}

export interface RaceResultRow {
  position: number
  id: string
  number: string
  driver: string
  team: string
  color: string
  isPlayer: boolean
  totalTime: number
  gap: number
  bestLap: number | null
  topSpeed: number
  status: 'FINISHED' | 'CLASSIFIED'
}

export interface RaceResults {
  rows: RaceResultRow[]
  playerPosition: number
  playerTime: number
  bestLap: number | null
  laps: number
  difficulty: Difficulty
  fastestLap: { driver: string; team: string; time: number; isPlayer: boolean } | null
  topSpeed: number
  gapToWinner: number
  setup: RaceSetup
}

export type RaceEventKind = 'overtake' | 'lost' | 'fastest' | 'final-lap' | 'finish' | 'info' | 'reset' | 'crash' | 'repair'

export interface RaceEvent {
  id: number
  kind: RaceEventKind
  title: string
  subtitle?: string
  tone?: 'good' | 'bad' | 'neutral' | 'warn'
}

export interface MenuDriver {
  id: string
  number: string
  driver: string
  team: string
  color: string
  isPlayer: boolean
}

export interface MenuInfo {
  trackName: string
  location: string
  lengthKm: number
  corners: number
  mapPoints: [number, number][]
  drivers: MenuDriver[]
}

export interface RaceCallbacks {
  onPhase: (phase: RacePhase) => void
  onEvent: (event: RaceEvent) => void
  onResults: (results: RaceResults) => void
  onPause?: (paused: boolean) => void
}
