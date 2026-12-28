import { DRIVERS, type Difficulty } from './config'
import type { TimeOfDayId, WeatherId } from './catalog'

/* ------------------------------------------------------------------ */
/* Career championship                                                 */
/* ------------------------------------------------------------------ */

export interface CareerRound {
  id: string
  name: string
  venue: string
  trackId: string
  laps: number
  difficulty: Difficulty
  weather: WeatherId
  timeOfDay: TimeOfDayId
  brief: string
  carClass: string
}

export const CAREER_ROUNDS: CareerRound[] = [
  {
    id: 'r1',
    name: 'ROUND 1 · GOLDEN HOUR SPRINT',
    venue: 'Vale Circuit',
    trackId: 'vale-gp',
    laps: 3,
    difficulty: 'rookie',
    weather: 'clear',
    timeOfDay: 'golden',
    carClass: 'GT-R · ALL CARS ELIGIBLE',
    brief: 'Welcome to the series. Learn the circuit, hold the racing line and bring the car home clean.',
  },
  {
    id: 'r2',
    name: 'ROUND 2 · COASTAL CHALLENGE',
    venue: 'Vale Riviera',
    trackId: 'vale-riviera',
    laps: 3,
    difficulty: 'pro',
    weather: 'clear',
    timeOfDay: 'day',
    carClass: 'GT-R · ALL CARS ELIGIBLE',
    brief: 'A faster, longer circuit. Top speed matters here — pick a car that can breathe on the long straights.',
  },
  {
    id: 'r3',
    name: 'ROUND 3 · INFIELD TWILIGHT',
    venue: 'Vale Club',
    trackId: 'vale-club',
    laps: 5,
    difficulty: 'pro',
    weather: 'overcast',
    timeOfDay: 'dusk',
    carClass: 'GT-R · ALL CARS ELIGIBLE',
    brief: 'Technique over power. Five laps around the tight club circuit under flat dusk light.',
  },
  {
    id: 'r4',
    name: 'ROUND 4 · THE VALE FINALE',
    venue: 'Vale Circuit',
    trackId: 'vale-gp',
    laps: 5,
    difficulty: 'ace',
    weather: 'clear',
    timeOfDay: 'golden',
    carClass: 'GT-R · ALL CARS ELIGIBLE',
    brief: 'Everything on the line. Five laps against the fastest grid in the series at golden hour.',
  },
]

export const CAREER_POINTS = [10, 7, 5, 4, 3, 2, 1]

export interface CareerState {
  currentRound: number
  completed: number[]
  points: Record<string, number>
  bestFinish: number | null
  roundsWon: number
}

export const DEFAULT_CAREER: CareerState = {
  currentRound: 0,
  completed: [],
  points: {},
  bestFinish: null,
  roundsWon: 0,
}

const CAREER_KEY = 'apex.career.v1'

export function loadCareer(): CareerState {
  if (typeof window === 'undefined') return { ...DEFAULT_CAREER, points: {} }
  try {
    const raw = window.localStorage.getItem(CAREER_KEY)
    if (!raw) return { ...DEFAULT_CAREER, points: {} }
    const parsed = JSON.parse(raw) as Partial<CareerState>
    return {
      currentRound: typeof parsed.currentRound === 'number' ? parsed.currentRound : 0,
      completed: Array.isArray(parsed.completed) ? parsed.completed : [],
      points: parsed.points ?? {},
      bestFinish: parsed.bestFinish ?? null,
      roundsWon: parsed.roundsWon ?? 0,
    }
  } catch {
    return { ...DEFAULT_CAREER, points: {} }
  }
}

export function saveCareer(state: CareerState): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(CAREER_KEY, JSON.stringify(state))
  } catch {
    /* ignore */
  }
}

export function resetCareer(): CareerState {
  const fresh = { ...DEFAULT_CAREER, points: {} }
  saveCareer(fresh)
  return fresh
}

export interface CareerClassificationRow {
  id: string
  position: number
  isPlayer: boolean
}

/** Apply a finished round's classification to the championship standings. Idempotent per round. */
export function applyCareerResult(state: CareerState, roundIndex: number, rows: CareerClassificationRow[]): CareerState {
  if (state.completed.includes(roundIndex)) return state
  const points = { ...state.points }
  for (const row of rows) {
    const pts = CAREER_POINTS[row.position - 1] ?? 0
    points[row.id] = (points[row.id] ?? 0) + pts
  }
  const player = rows.find((r) => r.isPlayer)
  const completed = [...state.completed, roundIndex]
  const nextRound = Math.min(CAREER_ROUNDS.length, roundIndex + 1)
  return {
    currentRound: Math.max(state.currentRound, nextRound),
    completed,
    points,
    bestFinish: state.bestFinish == null || (player && player.position < state.bestFinish) ? (player?.position ?? state.bestFinish) : state.bestFinish,
    roundsWon: state.roundsWon + (player?.position === 1 ? 1 : 0),
  }
}

export interface StandingRow {
  position: number
  id: string
  driver: string
  team: string
  number: string
  color: string
  isPlayer: boolean
  points: number
}

export function careerStandings(state: CareerState): StandingRow[] {
  const rows = DRIVERS.map((d) => ({
    id: d.id,
    driver: d.isPlayer ? 'YOU' : d.driver,
    team: d.team,
    number: d.number,
    color: '#' + d.livery.primary.toString(16).padStart(6, '0'),
    isPlayer: !!d.isPlayer,
    points: state.points[d.id] ?? 0,
  }))
  rows.sort((a, b) => b.points - a.points)
  return rows.map((r, i) => ({ ...r, position: i + 1 }))
}

/* ------------------------------------------------------------------ */
/* Personal bests                                                      */
/* ------------------------------------------------------------------ */

const PB_KEY = 'apex.pb.v1'

export function loadPersonalBests(): Record<string, number> {
  if (typeof window === 'undefined') return {}
  try {
    const raw = window.localStorage.getItem(PB_KEY)
    return raw ? (JSON.parse(raw) as Record<string, number>) : {}
  } catch {
    return {}
  }
}

export function getTrackBest(trackId: string): number | null {
  const all = loadPersonalBests()
  const v = all[trackId]
  return typeof v === 'number' && Number.isFinite(v) ? v : null
}

/** Returns the previous best and whether the new lap is a personal best. */
export function recordTrackBest(trackId: string, lap: number | null | undefined): { previous: number | null; isNew: boolean } {
  const previous = getTrackBest(trackId)
  if (lap == null || !Number.isFinite(lap) || lap <= 0) return { previous, isNew: false }
  if (previous == null || lap < previous) {
    const all = loadPersonalBests()
    all[trackId] = lap
    try {
      window.localStorage.setItem(PB_KEY, JSON.stringify(all))
    } catch {
      /* ignore */
    }
    return { previous, isNew: true }
  }
  return { previous, isNew: false }
}
