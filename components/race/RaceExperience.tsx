'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { GRID_POSITION_OPTIONS, formatTime, type CameraMode, type GridPosition } from '@/lib/game/config'
import {
  DEFAULT_CAR_ID,
  DEFAULT_TRACK_ID,
  getCar,
  getCarStats,
  getPaint,
  getTrack,
  getTrackGeometry,
  nextTrackId,
  sanitizeCustomization,
} from '@/lib/game/catalog'
import {
  DEFAULT_CAREER,
  CAREER_ROUNDS,
  applyCareerResult,
  careerStandings,
  getTrackBest,
  loadCareer,
  loadPersonalBests,
  recordTrackBest,
  resetCareer,
  saveCareer,
  type CareerState,
  type StandingRow,
} from '@/lib/game/progress'
import { DEFAULT_SETTINGS, loadSettings, resolveAutoGraphics, saveSettings, type GameSettings, type HudMode } from '@/lib/game/settings'
import { requestTiltPermission, tiltEngine, tiltNeedsPermission, tiltSupported } from '@/lib/game/tilt'
import type {
  MenuInfo,
  RaceAssists,
  RaceEvent as RaceFeedEvent,
  RaceMode,
  RacePhase,
  RaceResults,
  RaceSetup,
} from '@/lib/game/types'
import type { RaceGame } from '@/lib/game/RaceGame'
import { CareerScreen } from './CareerScreen'
import { CreditsScreen } from './CreditsScreen'
import { GarageScreen } from './GarageScreen'
import { Hud } from './Hud'
import { IntroScreen } from './IntroScreen'
import { LoadingScreen } from './LoadingScreen'
import { MainMenu, type MainDestination } from './MainMenu'
import { PauseMenu } from './PauseMenu'
import { PhotoOverlay } from './PhotoOverlay'
import { RacePrepScreen } from './RacePrepScreen'
import { ResultsScreen } from './ResultsScreen'
import type { SettingsTab } from './SettingsPanel'
import { SettingsScreen } from './SettingsScreen'
import { TouchControls } from './TouchControls'
import { TrackScreen } from './TrackScreen'

type Screen = 'menu' | 'career' | 'garage' | 'tracks' | 'prep' | 'settings' | 'credits'

const SETUP_KEY = 'apex.setup.v1'
const DEFAULT_ASSISTS: RaceAssists = {
  transmission: 'auto',
  abs: true,
  tractionControl: true,
  stabilityControl: true,
  steeringSensitivity: 1,
  steeringResponse: 1,
  brakeSensitivity: 1,
}

function buildDefaultSetup(): RaceSetup {
  return {
    difficulty: 'pro',
    laps: 3,
    mode: 'race',
    carId: DEFAULT_CAR_ID,
    paintId: getCar(DEFAULT_CAR_ID).paints[0].id,
    custom: {},
    trackId: DEFAULT_TRACK_ID,
    weather: 'clear',
    timeOfDay: 'golden',
    camera: 'CHASE',
    gridPosition: 'pole',
    assists: { ...DEFAULT_ASSISTS },
  }
}

function isGridPosition(value: unknown): value is GridPosition {
  return GRID_POSITION_OPTIONS.some((g) => g.id === value)
}

function loadSetup(): RaceSetup {
  const base = buildDefaultSetup()
  if (typeof window === 'undefined') return base
  try {
    const raw = window.localStorage.getItem(SETUP_KEY)
    if (!raw) return base
    const s = JSON.parse(raw) as Partial<RaceSetup>
    const car = getCar(s.carId)
    const mode: RaceMode = s.mode === 'timetrial' || s.mode === 'freedrive' ? s.mode : 'race'
    return {
      ...base,
      difficulty: s.difficulty === 'rookie' || s.difficulty === 'ace' || s.difficulty === 'pro' ? s.difficulty : base.difficulty,
      laps: typeof s.laps === 'number' && s.laps > 0 ? s.laps : base.laps,
      mode,
      carId: car.id,
      paintId: getPaint(car, s.paintId).id,
      custom: sanitizeCustomization(s.custom),
      trackId: getTrack(s.trackId).id,
      weather:
        s.weather === 'overcast' || s.weather === 'mist' || s.weather === 'clear' || s.weather === 'rain' || s.weather === 'rainy-sunset'
          ? s.weather
          : base.weather,
      timeOfDay:
        s.timeOfDay === 'dawn' || s.timeOfDay === 'day' || s.timeOfDay === 'dusk' || s.timeOfDay === 'golden' || s.timeOfDay === 'sunset'
          ? s.timeOfDay
          : base.timeOfDay,
      camera: s.camera ?? 'CHASE',
      gridPosition: isGridPosition(s.gridPosition) ? s.gridPosition : base.gridPosition,
      assists: { ...DEFAULT_ASSISTS, ...(s.assists ?? {}) },
    }
  } catch {
    return base
  }
}

interface ResultMeta {
  isNewPB: boolean
  standings: StandingRow[] | null
  roundLabel: string | null
  careerComplete: boolean
}

export function RaceExperience() {
  const wrapRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const gameRef = useRef<RaceGame | null>(null)

  const [phase, setPhase] = useState<RacePhase>('loading')
  const [screen, setScreen] = useState<Screen>('menu')
  const [settingsTab, setSettingsTab] = useState<SettingsTab>('graphics')
  const [menuInfo, setMenuInfo] = useState<MenuInfo | null>(null)
  const [events, setEvents] = useState<RaceFeedEvent[]>([])
  const [results, setResults] = useState<RaceResults | null>(null)
  const [resultMeta, setResultMeta] = useState<ResultMeta>({ isNewPB: false, standings: null, roundLabel: null, careerComplete: false })
  const [paused, setPaused] = useState(false)
  const [photo, setPhoto] = useState(false)
  const [muted, setMuted] = useState(false)
  const [isTouch, setIsTouch] = useState(false)
  const [isFullscreen, setIsFullscreen] = useState(false)
  const [bootError, setBootError] = useState<string | null>(null)
  const [boot, setBoot] = useState({ progress: 3, step: 'Initialising' })
  const [intro, setIntro] = useState(false)
  const [setup, setSetup] = useState<RaceSetup>(() => loadSetup())
  const [settings, setSettings] = useState<GameSettings>(DEFAULT_SETTINGS)
  const [career, setCareer] = useState<CareerState>({ ...DEFAULT_CAREER, points: {} })
  const [careerRound, setCareerRound] = useState<number | null>(null)
  const [pbs, setPbs] = useState<Record<string, number>>({})
  const [cameraMode, setCameraMode] = useState<CameraMode>('CHASE')
  const [racePbBefore, setRacePbBefore] = useState<number | null>(null)

  const pausedRef = useRef(false)
  const photoRef = useRef(false)
  const mutedRef = useRef(false)
  const phaseRef = useRef<RacePhase>('loading')
  const screenRef = useRef<Screen>('menu')
  const setupRef = useRef<RaceSetup>(setup)
  const settingsRef = useRef<GameSettings>(settings)
  const careerRef = useRef<CareerState>(career)
  const careerRoundRef = useRef<number | null>(null)
  const pbBeforeRef = useRef<number | null>(null)
  const pendingStartRef = useRef<RaceSetup | null>(null)
  const garageOriginRef = useRef<Screen>('menu')
  const tracksOriginRef = useRef<Screen>('menu')
  const timersRef = useRef<number[]>([])
  const localEventId = useRef(-1)
  const actionsRef = useRef<{ startRace: (s: RaceSetup) => void; pushEvent: (e: RaceFeedEvent) => void }>({
    startRace: () => {},
    pushEvent: () => {},
  })
  const navRef = useRef<{ back: () => void; setScreen: (s: Screen) => void }>({ back: () => {}, setScreen: () => {} })

  const setScreenNow = useCallback((s: Screen) => {
    screenRef.current = s
    setScreen(s)
  }, [])

  const pushEvent = useCallback((ev: RaceFeedEvent) => {
    setEvents((prev) => [...prev.slice(-2), ev])
    const id = window.setTimeout(() => {
      setEvents((prev) => prev.filter((e) => e.id !== ev.id))
    }, 3500)
    timersRef.current.push(id)
  }, [])

  actionsRef.current.pushEvent = pushEvent

  /* ---------------- load persisted settings / career / PBs ---------------- */
  useEffect(() => {
    const loaded = loadSettings()
    const coarse = window.matchMedia('(pointer: coarse)').matches
    const cores = navigator.hardwareConcurrency ?? 8
    let stored = false
    let migrated = false
    try {
      stored = !!window.localStorage.getItem('apex.settings.v1')
      migrated = !!window.localStorage.getItem('apex.graphics.v3')
      if (!migrated) window.localStorage.setItem('apex.graphics.v3', '1')
    } catch {
      stored = false
    }
    // First run (or an older build that pinned a fixed preset) starts on Auto: the device's
    // starting tier plus live resolution scaling. Explicit picks are respected afterwards.
    if (!stored || !migrated) {
      loaded.graphics = resolveAutoGraphics({ coarse, cores })
    }
    settingsRef.current = loaded
    setSettings(loaded)
    const c = loadCareer()
    careerRef.current = c
    setCareer(c)
    setPbs(loadPersonalBests())

    const currentSetup = setupRef.current
    const initialSetup = { ...currentSetup, assists: { ...currentSetup.assists, ...loaded.driving } }
    setupRef.current = initialSetup
    setSetup(initialSetup)
    setCameraMode(initialSetup.camera)
  }, [])

  /* ---------------- boot the engine per circuit ---------------- */
  const worldTrackId = setup.trackId

  useEffect(() => {
    let cancelled = false
    const canvas = canvasRef.current
    if (!canvas) return

    setPhase('loading')
    setBootError(null)
    setMenuInfo(null)
    setBoot({ progress: 4, step: 'Loading engine module' })

    void (async () => {
      try {
        const mod = await import('@/lib/game/RaceGame')
        if (cancelled) return
        setBoot({ progress: 15, step: 'Building circuit geometry' })
        await new Promise<void>((resolve) => {
          requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
        })
        if (cancelled) return
        setBoot({ progress: 24, step: 'Generating scenery and grid' })
        await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))
        if (cancelled) return
        const game = new mod.RaceGame(
          canvas,
          {
            onPhase: (p) => {
              if (cancelled) return
              setPhase(p)
              if (p === 'menu' || p === 'countdown' || p === 'racing' || p === 'finished') {
                pausedRef.current = false
                setPaused(false)
              }
              if (p === 'menu') {
                photoRef.current = false
                setPhoto(false)
                setCameraMode(game.getCameraMode())
              }
              if (p === 'countdown') {
                setEvents([])
                setResults(null)
                photoRef.current = false
                setPhoto(false)
              }
            },
            onEvent: (ev) => {
              if (cancelled) return
              actionsRef.current.pushEvent(ev)
            },
            onResults: (res) => {
              if (cancelled) return
              setResults(res)
              const prevPB = pbBeforeRef.current
              const recorded = recordTrackBest(res.trackId, res.bestLap)
              setPbs(loadPersonalBests())
              const isNewPB = res.bestLap != null && (prevPB == null || res.bestLap < prevPB - 0.0005)
              void recorded
              if (res.mode === 'career' && careerRoundRef.current != null) {
                const roundIdx = careerRoundRef.current
                const updated = applyCareerResult(careerRef.current, roundIdx, res.rows)
                careerRef.current = updated
                setCareer(updated)
                saveCareer(updated)
                setResultMeta({
                  isNewPB,
                  standings: careerStandings(updated),
                  roundLabel: CAREER_ROUNDS[roundIdx]?.name ?? null,
                  careerComplete: updated.completed.length >= CAREER_ROUNDS.length,
                })
              } else {
                setResultMeta({ isNewPB, standings: null, roundLabel: null, careerComplete: false })
              }
            },
            onPause: (p) => {
              pausedRef.current = p
              setPaused(p)
            },
            onLap: (_lap, time) => {
              if (cancelled) return
              const prev = getTrackBest(setupRef.current.trackId)
              if (prev == null || time < prev) {
                recordTrackBest(setupRef.current.trackId, time)
                setPbs(loadPersonalBests())
                actionsRef.current.pushEvent({
                  id: localEventId.current--,
                  kind: 'pb',
                  title: prev == null ? 'BENCHMARK LAP' : 'PERSONAL BEST',
                  subtitle: prev != null ? `${formatTime(time)} · -${(prev - time).toFixed(3)}` : formatTime(time),
                  tone: 'good',
                })
              }
            },
          },
          { trackId: worldTrackId },
        )
        if (cancelled) {
          game.dispose()
          return
        }
        gameRef.current = game
        if (process.env.NODE_ENV !== 'production') {
          ;(window as unknown as { __apexGame?: RaceGame }).__apexGame = game
        }
        game.applySettings(settingsRef.current)
        game.setShowcaseCar(setupRef.current.carId, setupRef.current.paintId, setupRef.current.custom)
        game.setAtmosphere(setupRef.current.weather, setupRef.current.timeOfDay)
        game.setMuted(mutedRef.current)

        // Shader compilation + first full frame: async, so the loader shows real progress here.
        setBoot({ progress: 58, step: 'Compiling shaders' })
        await game.warmUp((f) => {
          if (cancelled) return
          const step = f < 0.55 ? 'Compiling shaders' : f < 0.85 ? 'Warming track surfaces' : 'Preparing the grid'
          setBoot({ progress: Math.round(58 + f * 36), step })
        })
        if (cancelled) return

        setBoot({ progress: 100, step: 'Ready on the grid' })
        await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))
        if (cancelled) return
        setMenuInfo(game.getMenuInfo())
        setPhase('menu')

        // Opening sequence: first visit of the session (force with ?intro=1, skip with ?skipintro=1).
        const params = new URLSearchParams(window.location.search)
        let seen = false
        try {
          seen = window.sessionStorage.getItem('apex.introSeen') === '1'
        } catch {
          seen = false
        }
        if (params.get('intro') === '1' || (!seen && params.get('skipintro') !== '1' && !pendingStartRef.current)) {
          try {
            window.sessionStorage.setItem('apex.introSeen', '1')
          } catch {
            /* storage unavailable — the intro simply plays again next reload */
          }
          setIntro(true)
        }

        const pending = pendingStartRef.current
        if (pending) {
          pendingStartRef.current = null
          actionsRef.current.startRace(pending)
        }
      } catch (err) {
        console.error('[v0] APEX Racing failed to initialise', err)
        if (!cancelled) {
          setBootError(
            'WebGL could not be initialised in this browser. Enable hardware acceleration or try a recent desktop or mobile browser.',
          )
        }
      }
    })()

    const ro = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect
      if (rect && gameRef.current) gameRef.current.resize(rect.width, rect.height)
    })
    if (wrapRef.current) ro.observe(wrapRef.current)
    const onResize = () => {
      if (gameRef.current && canvas) gameRef.current.resize(canvas.clientWidth, canvas.clientHeight)
    }
    window.addEventListener('resize', onResize)
    window.addEventListener('orientationchange', onResize)

    return () => {
      cancelled = true
      ro.disconnect()
      window.removeEventListener('resize', onResize)
      window.removeEventListener('orientationchange', onResize)
      timersRef.current.forEach((id) => window.clearTimeout(id))
      timersRef.current = []
      if (gameRef.current) {
        gameRef.current.dispose()
        gameRef.current = null
      }
    }
  }, [worldTrackId])

  /* ---------------- pause menu world behind full-screen overlays ---------------- */
  useEffect(() => {
    gameRef.current?.setBackgroundPaused(screen === 'garage')
    return () => {
      gameRef.current?.setBackgroundPaused(false)
    }
  }, [screen, phase])

  /* ---------------- touch + fullscreen ---------------- */
  useEffect(() => {
    const mq = window.matchMedia('(pointer: coarse)')
    // ?touch=1 forces the on-screen controls (hybrid laptops, tablets, QA)
    const forced = new URLSearchParams(window.location.search).get('touch') === '1'
    const update = () => setIsTouch(forced || mq.matches || (navigator.maxTouchPoints > 0 && window.innerWidth < 1100))
    update()
    mq.addEventListener('change', update)
    window.addEventListener('resize', update)
    return () => {
      mq.removeEventListener('change', update)
      window.removeEventListener('resize', update)
    }
  }, [])

  useEffect(() => {
    const onChange = () => setIsFullscreen(!!document.fullscreenElement)
    document.addEventListener('fullscreenchange', onChange)
    return () => document.removeEventListener('fullscreenchange', onChange)
  }, [])

  /* ---------------- settings persistence & live application ---------------- */
  useEffect(() => {
    // settingsRef is updated together with setSettings (and by hydration), so a mismatch means
    // this render still holds pre-hydration defaults — never persist those over saved data.
    if (settings !== settingsRef.current) return
    saveSettings(settings)
    const game = gameRef.current
    if (game) game.applySettings(settings)
  }, [settings])

  useEffect(() => {
    phaseRef.current = phase
  }, [phase])

  /* ---------------- setup persistence + showcase sync ---------------- */
  useEffect(() => {
    setupRef.current = setup
    try {
      const toSave = { ...setup, mode: setup.mode === 'career' ? 'race' : setup.mode }
      window.localStorage.setItem(SETUP_KEY, JSON.stringify(toSave))
    } catch {
      /* ignore */
    }
    const game = gameRef.current
    if (!game || phaseRef.current !== 'menu') return
    game.setShowcaseCar(setup.carId, setup.paintId, setup.custom)
    game.setAtmosphere(setup.weather, setup.timeOfDay)
  }, [setup])

  /* ---------------- state helpers ---------------- */
  const changeSetup = useCallback((patch: Partial<RaceSetup>) => {
    setSetup((prev) => {
      const next = { ...prev, ...patch }
      // switching into a quick race from a championship round restores the pole default
      if (patch.mode === 'race' && next.gridPosition === 'qualifying') next.gridPosition = 'pole'
      setupRef.current = next
      return next
    })
    if (patch.camera) {
      setCameraMode(patch.camera)
      gameRef.current?.setCameraMode(patch.camera)
    }
  }, [])

  const changeAssists = useCallback((patch: Partial<RaceAssists>) => {
    setSetup((prev) => {
      const next = { ...prev, assists: { ...prev.assists, ...patch } }
      setupRef.current = next
      return next
    })
    const game = gameRef.current
    if (game) {
      game.applyDriving({ ...settingsRef.current.driving, ...patch })
    }
  }, [])

  const changeSettings = useCallback((next: GameSettings) => {
    settingsRef.current = next
    setSettings(next)
    setSetup((prev) => {
      const merged = { ...prev, assists: { ...prev.assists, ...next.driving } }
      setupRef.current = merged
      return merged
    })
    gameRef.current?.applyDriving(next.driving)
    gameRef.current?.setMirrorEnabled(next.ui.rearViewMirror)
  }, [])

  const cycleHud = useCallback(() => {
    const order: HudMode[] = ['minimal', 'telemetry', 'hidden']
    const cur = settingsRef.current.ui.hudMode
    const next = order[(order.indexOf(cur) + 1) % order.length]
    changeSettings({ ...settingsRef.current, ui: { ...settingsRef.current.ui, hudMode: next } })
  }, [changeSettings])

  const toggleMute = useCallback(() => {
    const next = !mutedRef.current
    mutedRef.current = next
    setMuted(next)
    gameRef.current?.setMuted(next)
    gameRef.current?.enableAudio()
  }, [])

  const toggleFullscreen = useCallback(() => {
    if (document.fullscreenElement) void document.exitFullscreen()
    else void document.documentElement.requestFullscreen().catch(() => {})
  }, [])

  /* ---------------- cinematic opening sequence ---------------- */
  const introIgnition = useCallback(() => gameRef.current?.ignition() ?? false, [])
  const introHeadlights = useCallback((level: number) => gameRef.current?.setHeadlightLevel(level), [])
  const finishIntro = useCallback(() => {
    setIntro(false)
    gameRef.current?.setIntroShot(false)
  }, [])

  useEffect(() => {
    if (phase !== 'menu' || !intro) return
    const game = gameRef.current
    game?.setIntroShot(true)
    game?.setHeadlightLevel(0)
    return () => {
      game?.setIntroShot(false)
    }
  }, [phase, intro])

  /* ---------------- subtle interaction tick on every button ---------------- */
  useEffect(() => {
    const el = wrapRef.current
    if (!el) return
    const onDown = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null
      const btn = target?.closest('button')
      if (!btn || (btn as HTMLButtonElement).disabled) return
      gameRef.current?.enableAudio()
      gameRef.current?.uiClick()
    }
    el.addEventListener('pointerdown', onDown, true)
    return () => el.removeEventListener('pointerdown', onDown, true)
  }, [])

  /* ---------------- race flow ---------------- */

  // iOS only shows the motion prompt inside a tap. Asking here means the gyro is already
  // authorised when the race controls mount; the pending request is shared with them.
  const primeGyroPermission = useCallback(() => {
    if (settingsRef.current.touch.gyroEnabled === false) return
    if (!tiltSupported() || !tiltNeedsPermission()) return
    void requestTiltPermission().then((result) => tiltEngine.notePermission(result))
  }, [])

  const startRaceInternal = useCallback((next: RaceSetup) => {
    const game = gameRef.current
    if (!game) return
    // Every race auto-zeros straight-ahead to the player's current grip.
    tiltEngine.invalidateCalibration()
    if (next.trackId !== setupRef.current.trackId) {
      pendingStartRef.current = next
      setupRef.current = next
      setSetup(next)
      return
    }
    setupRef.current = next
    setSetup(next)
    setEvents([])
    setResults(null)
    setPaused(false)
    pausedRef.current = false
    setPhoto(false)
    photoRef.current = false
    setCameraMode(next.camera)
    const pb = getTrackBest(next.trackId)
    pbBeforeRef.current = pb
    setRacePbBefore(pb)
    game.startRace(next)
  }, [])

  actionsRef.current.startRace = startRaceInternal

  const syncPause = useCallback((next: boolean) => {
    pausedRef.current = next
    setPaused(next)
    if (next) {
      const cam = gameRef.current?.getCameraMode()
      if (cam) setCameraMode(cam)
    }
    gameRef.current?.setPaused(next)
    if (next) {
      ;(['left', 'right', 'throttle', 'brake', 'handbrake', 'nitro'] as const).forEach((k) => gameRef.current?.setTouch(k, false))
    }
  }, [])

  const enterPhoto = useCallback(() => {
    const p = phaseRef.current
    if (p !== 'racing' && p !== 'countdown') return
    if (pausedRef.current) syncPause(false)
    photoRef.current = true
    setPhoto(true)
    gameRef.current?.setPhotoMode(true)
  }, [syncPause])

  const exitPhoto = useCallback(() => {
    photoRef.current = false
    setPhoto(false)
    gameRef.current?.setPhotoMode(false)
  }, [])

  const abandonTo = useCallback((dest: Screen) => {
    setResults(null)
    setEvents([])
    setPaused(false)
    pausedRef.current = false
    setPhoto(false)
    photoRef.current = false
    setCameraMode('CHASE')
    setScreenNow(dest)
    gameRef.current?.quitToMenu()
  }, [setScreenNow])

  const openGarage = useCallback(
    (origin: Screen) => {
      garageOriginRef.current = origin
      if (origin === 'menu' && setupRef.current.mode === 'career') {
        careerRoundRef.current = null
        setCareerRound(null)
        changeSetup({ mode: 'race' })
      }
      setScreenNow('garage')
    },
    [changeSetup, setScreenNow],
  )

  const openTracks = useCallback(
    (origin: Screen) => {
      tracksOriginRef.current = origin
      if (origin === 'menu' && setupRef.current.mode === 'career') {
        careerRoundRef.current = null
        setCareerRound(null)
        changeSetup({ mode: 'race' })
      }
      setScreenNow('tracks')
    },
    [changeSetup, setScreenNow],
  )

  const prepBack = useCallback(() => {
    careerRoundRef.current = null
    setCareerRound(null)
    if (setupRef.current.mode === 'career') changeSetup({ mode: 'race' })
    setScreenNow('menu')
  }, [changeSetup, setScreenNow])

  const garageBack = useCallback(() => {
    if (garageOriginRef.current === 'prep') setScreenNow('prep')
    else setScreenNow('menu')
  }, [setScreenNow])

  const tracksBack = useCallback(() => {
    if (tracksOriginRef.current === 'prep') setScreenNow('prep')
    else setScreenNow('menu')
  }, [setScreenNow])

  const handleMenuSelect = useCallback(
    (dest: MainDestination, mode?: RaceMode) => {
      gameRef.current?.enableAudio()
      if (dest === 'prep') {
        if (mode) changeSetup({ mode })
        setScreenNow('prep')
      } else if (dest === 'quick') {
        // One-tap grid launch with the current car, circuit and conditions.
        const next: RaceSetup = { ...setupRef.current, mode: 'race' }
        if (next.gridPosition === 'qualifying') next.gridPosition = 'pole'
        careerRoundRef.current = null
        setCareerRound(null)
        setupRef.current = next
        setSetup(next)
        primeGyroPermission()
        startRaceInternal(next)
      } else if (dest === 'settings') {
        setSettingsTab('graphics')
        setScreenNow('settings')
      } else if (dest === 'controls') {
        setSettingsTab('controls')
        setScreenNow('settings')
      } else if (dest === 'garage') {
        openGarage('menu')
      } else if (dest === 'tracks') {
        openTracks('menu')
      } else {
        setScreenNow(dest)
      }
    },
    [changeSetup, openGarage, openTracks, primeGyroPermission, setScreenNow, startRaceInternal],
  )

  const handleStart = useCallback(() => {
    primeGyroPermission()
    startRaceInternal(setupRef.current)
  }, [primeGyroPermission, startRaceInternal])

  const handleRestart = useCallback(() => {
    const game = gameRef.current
    if (!game) return
    primeGyroPermission()
    tiltEngine.invalidateCalibration()
    setResults(null)
    setEvents([])
    setPaused(false)
    pausedRef.current = false
    setPhoto(false)
    photoRef.current = false
    const pb = getTrackBest(setupRef.current.trackId)
    pbBeforeRef.current = pb
    setRacePbBefore(pb)
    game.restartRace()
  }, [primeGyroPermission])

  const launchRace = useCallback(
    (next: RaceSetup) => {
      setResults(null)
      setResultMeta({ isNewPB: false, standings: null, roundLabel: null, careerComplete: false })
      setScreenNow('menu')
      if (next.trackId !== setupRef.current.trackId) {
        pendingStartRef.current = next
        setupRef.current = next
        setSetup(next)
      } else {
        startRaceInternal(next)
      }
    },
    [setScreenNow, startRaceInternal],
  )

  const handleNextRace = useCallback(() => {
    if (!results) return
    if (results.mode === 'career' && careerRound != null) {
      if (resultMeta.careerComplete) {
        abandonTo('career')
        return
      }
      const nextIdx = careerRound + 1
      const round = CAREER_ROUNDS[nextIdx]
      if (!round) {
        abandonTo('career')
        return
      }
      careerRoundRef.current = nextIdx
      setCareerRound(nextIdx)
      launchRace({
        ...setupRef.current,
        mode: 'career',
        gridPosition: 'qualifying',
        trackId: round.trackId,
        laps: round.laps,
        difficulty: round.difficulty,
        weather: round.weather,
        timeOfDay: round.timeOfDay,
      })
      return
    }
    launchRace({ ...setupRef.current, mode: results.mode, trackId: nextTrackId(results.trackId) })
  }, [abandonTo, careerRound, launchRace, resultMeta.careerComplete, results])

  const handleResultsGarage = useCallback(() => {
    abandonTo('menu')
    garageOriginRef.current = 'menu'
    careerRoundRef.current = null
    setCareerRound(null)
    changeSetup({ mode: 'race' })
    setScreenNow('garage')
  }, [abandonTo, changeSetup, setScreenNow])

  const handleResultsMenu = useCallback(() => {
    abandonTo('menu')
  }, [abandonTo])

  const handlePauseRestart = useCallback(() => {
    setPaused(false)
    pausedRef.current = false
    handleRestart()
  }, [handleRestart])

  const handlePauseChangeCar = useCallback(() => {
    abandonTo('menu')
    garageOriginRef.current = 'menu'
    careerRoundRef.current = null
    setCareerRound(null)
    changeSetup({ mode: 'race' })
    setScreenNow('garage')
  }, [abandonTo, changeSetup, setScreenNow])

  const handlePauseChangeTrack = useCallback(() => {
    abandonTo('menu')
    tracksOriginRef.current = 'menu'
    careerRoundRef.current = null
    setCareerRound(null)
    changeSetup({ mode: 'race' })
    setScreenNow('tracks')
  }, [abandonTo, changeSetup, setScreenNow])

  const handlePauseQuit = useCallback(() => {
    abandonTo('menu')
  }, [abandonTo])

  const handleStartCareerRound = useCallback(
    (index: number) => {
      const round = CAREER_ROUNDS[index]
      if (!round) return
      careerRoundRef.current = index
      setCareerRound(index)
      const next: RaceSetup = {
        ...setupRef.current,
        mode: 'career',
        gridPosition: 'qualifying',
        trackId: round.trackId,
        laps: round.laps,
        difficulty: round.difficulty,
        weather: round.weather,
        timeOfDay: round.timeOfDay,
      }
      setupRef.current = next
      setSetup(next)
      setScreenNow('prep')
    },
    [setScreenNow],
  )

  const handleResetCareer = useCallback(() => {
    const fresh = resetCareer()
    careerRef.current = fresh
    setCareer(fresh)
  }, [])

  /* ---------------- menu navigation helper for keyboard ---------------- */
  navRef.current.back = () => {
    const s = screenRef.current
    if (s === 'prep') prepBack()
    else if (s === 'garage') garageBack()
    else if (s === 'tracks') tracksBack()
    else if (s !== 'menu') setScreenNow('menu')
  }

  /* ---------------- global shortcuts ---------------- */
  const resumeRef = useRef(() => {})
  resumeRef.current = () => syncPause(false)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null
      const tag = el?.tagName
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return
      if (e.defaultPrevented) return
      const s = settingsRef.current
      const b = s.controls.bindings
      const p = phaseRef.current
      const inRaceNow = p === 'racing' || p === 'countdown' || p === 'finished'

      if (e.code === 'KeyM') {
        e.preventDefault()
        toggleMute()
        return
      }

      if (photoRef.current) {
        if (e.code === 'Escape' || e.code === b.pause) {
          e.preventDefault()
          exitPhoto()
        }
        return
      }

      if (inRaceNow) {
        if (p === 'countdown' && e.code === 'Enter') {
          e.preventDefault()
          gameRef.current?.skipCountdown()
          return
        }
        if (e.code === b.pause || e.code === 'Escape') {
          if (pausedRef.current) {
            e.preventDefault()
            resumeRef.current()
          } else if (p !== 'finished' && e.code === b.pause) {
            e.preventDefault()
            syncPause(true)
          }
          return
        }
        if (e.code === b.hudMode && !pausedRef.current) {
          e.preventDefault()
          cycleHud()
          return
        }
        if (e.code === b.photoMode && !pausedRef.current && p !== 'finished') {
          e.preventDefault()
          enterPhoto()
        }
        return
      }

      if (e.code === 'Escape' && screenRef.current !== 'menu') {
        e.preventDefault()
        navRef.current.back()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [cycleHud, enterPhoto, exitPhoto, syncPause, toggleMute])

  /* ---------------- derived render flags ---------------- */
  const inRace = phase === 'countdown' || phase === 'racing' || phase === 'finished'
  const showPause = paused && (phase === 'countdown' || phase === 'racing')
  const showTouch = isTouch && (phase === 'countdown' || phase === 'racing') && !paused && !results && !photo
  const currentTrack = getTrack(setup.trackId)
  const trackGeometry = useMemo(() => getTrackGeometry(currentTrack), [currentTrack])
  const currentCar = getCar(setup.carId)
  const currentCarStats = getCarStats(currentCar)
  const personalBest = pbs[setup.trackId] ?? null
  const nextLabel = results?.mode === 'career' ? (resultMeta.careerComplete ? 'VIEW CHAMPIONSHIP' : 'NEXT ROUND') : 'NEXT RACE'

  return (
    <div ref={wrapRef} className={`race-root${isTouch ? ' race-root--touch' : ''}`}>
      <canvas key={setup.trackId} ref={canvasRef} className="race-canvas" aria-label="APEX Racing 3D view" />

      {phase === 'loading' ? (
        <LoadingScreen
          progress={boot.progress}
          step={boot.step}
          error={bootError}
          trackId={currentTrack.id}
          trackName={currentTrack.name}
          trackLocation={currentTrack.location}
          trackMap={trackGeometry.mapPoints}
          trackLengthKm={trackGeometry.lengthKm}
          trackCorners={trackGeometry.corners}
          carName={currentCar.name}
          carClass={currentCar.carClass}
          carHp={currentCarStats.hp}
          carTopSpeed={currentCarStats.topSpeedKmh}
          carZeroToHundred={currentCarStats.zeroToHundred}
          onReload={() => window.location.reload()}
        />
      ) : null}

      {phase === 'menu' && screen === 'menu' && intro ? (
        <IntroScreen
          carManufacturer={currentCar.manufacturer}
          carName={currentCar.name}
          carHp={currentCarStats.hp}
          carTopSpeed={currentCarStats.topSpeedKmh}
          carZeroToHundred={currentCarStats.zeroToHundred}
          trackName={currentTrack.name}
          trackLocation={currentTrack.location}
          onIgnition={introIgnition}
          onHeadlights={introHeadlights}
          onDone={finishIntro}
        />
      ) : null}

      {phase === 'menu' && screen === 'menu' && !intro ? (
        <MainMenu
          info={menuInfo}
          setup={setup}
          muted={muted}
          isFullscreen={isFullscreen}
          isTouch={isTouch}
          bestLap={personalBest}
          onToggleMute={toggleMute}
          onToggleFullscreen={toggleFullscreen}
          onSelect={handleMenuSelect}
        />
      ) : null}

      {phase === 'menu' && screen === 'garage' ? (
        <GarageScreen
          carId={setup.carId}
          paintId={setup.paintId}
          custom={setup.custom}
          onSelect={(carId, paintId, custom) => changeSetup({ carId, paintId, custom })}
          onBack={garageBack}
          onRace={() => setScreenNow('prep')}
        />
      ) : null}

      {phase === 'menu' && screen === 'tracks' ? (
        <TrackScreen
          setup={setup}
          personalBests={pbs}
          onChange={changeSetup}
          onBack={tracksBack}
          onContinue={() => setScreenNow('prep')}
        />
      ) : null}

      {phase === 'menu' && screen === 'prep' ? (
        <RacePrepScreen
          setup={setup}
          info={menuInfo}
          personalBest={personalBest}
          careerRound={careerRound != null ? CAREER_ROUNDS[careerRound] : null}
          onChange={changeSetup}
          onAssistChange={changeAssists}
          onBack={prepBack}
          onStart={handleStart}
          onGoGarage={() => openGarage('prep')}
          onGoTracks={() => openTracks('prep')}
        />
      ) : null}

      {phase === 'menu' && screen === 'career' ? (
        <CareerScreen career={career} onStartRound={handleStartCareerRound} onBack={() => setScreenNow('menu')} onReset={handleResetCareer} />
      ) : null}

      {phase === 'menu' && screen === 'settings' ? (
        <SettingsScreen key={settingsTab} settings={settings} initialTab={settingsTab} onChange={changeSettings} onBack={() => setScreenNow('menu')} />
      ) : null}

      {phase === 'menu' && screen === 'credits' ? <CreditsScreen onBack={() => setScreenNow('menu')} /> : null}

      {inRace && !photo && !results && !showPause ? (
        <Hud
          gameRef={gameRef}
          phase={phase}
          events={events}
          menuInfo={menuInfo}
          hudMode={settings.ui.hudMode}
          mirror={settings.ui.rearViewMirror}
          setup={setup}
          personalBest={racePbBefore}
          isTouch={isTouch}
          onPause={() => syncPause(true)}
        />
      ) : null}

      {showTouch ? <TouchControls gameRef={gameRef} touch={settings.touch} /> : null}

      {showPause ? (
        <PauseMenu
          setup={setup}
          settings={settings}
          currentCamera={cameraMode}
          onResume={() => syncPause(false)}
          onRestart={handlePauseRestart}
          onChangeCar={handlePauseChangeCar}
          onChangeTrack={handlePauseChangeTrack}
          onQuit={handlePauseQuit}
          onSettingsChange={changeSettings}
          onCameraChange={(mode) => {
            changeSetup({ camera: mode })
          }}
          onPhotoMode={enterPhoto}
        />
      ) : null}

      {photo ? <PhotoOverlay gameRef={gameRef} setup={setup} onExit={exitPhoto} /> : null}

      {results && !photo ? (
        <ResultsScreen
          results={results}
          personalBest={pbs[results.trackId] ?? null}
          isNewPersonalBest={resultMeta.isNewPB}
          careerStandings={resultMeta.standings}
          careerRoundLabel={resultMeta.roundLabel}
          careerComplete={resultMeta.careerComplete}
          hasNextRace
          nextLabel={nextLabel}
          onRestart={handleRestart}
          onNextRace={handleNextRace}
          onGarage={handleResultsGarage}
          onMenu={handleResultsMenu}
        />
      ) : null}
    </div>
  )
}
