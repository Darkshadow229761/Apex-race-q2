import type { CameraMode, Difficulty, GridPosition } from './config'
import type { CarCustomization, TimeOfDayId, WeatherId } from './catalog'

export type RacePhase = 'loading' | 'menu' | 'countdown' | 'racing' | 'finished'
export type RaceMode = 'race' | 'career' | 'timetrial' | 'freedrive'

export interface RaceAssists {
  transmission: 'auto' | 'manual'
  abs: boolean
  tractionControl: boolean
  stabilityControl: boolean
  steeringSensitivity: number
  steeringResponse: number
  brakeSensitivity: number
}

export interface RaceSetup {
  difficulty: Difficulty
  laps: number
  mode: RaceMode
  carId: string
  paintId: string
  /** Wheel, rim, caliper, tint, interior and livery preferences for the player car. */
  custom: CarCustomization
  trackId: string
  weather: WeatherId
  timeOfDay: TimeOfDayId
  camera: CameraMode
  gridPosition: GridPosition
  assists: RaceAssists
}

export interface Telemetry {
  phase: RacePhase
  raceMode: RaceMode
  speedKmh: number
  gear: number
  rpm: number
  redline: number
  throttle: number
  brake: number
  /** Nitro reserve, 0..1. */
  nitro: number
  /** True while the nitro boost is firing. */
  nitroActive: boolean
  /** Bodywork damage accumulated this race, 0 (pristine) .. 1 (wrecked). */
  damage: number
  steerInput: number
  handbrake: number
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
  sector: number
  lastSector: number | null
  bestSector: number | null
  cameraMode: CameraMode
  offTrack: boolean
  slip: number
  wrongWay: boolean
  gapAheadSec: number | null
  gapBehindSec: number | null
  topSpeed: number
  resetCooldown: number
  finalLap: boolean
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
  playerLaps: number[]
  trackId: string
  trackName: string
  trackLocation: string
  mode: RaceMode
  carName: string
  carManufacturer: string
  totalCars: number
}

export type RaceEventKind = 'overtake' | 'lost' | 'fastest' | 'final-lap' | 'finish' | 'info' | 'reset' | 'pb' | 'sector'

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
  trackId: string
  trackName: string
  trackSubtitle: string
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
  onLap?: (lap: number, time: number, isBest: boolean) => void
}
