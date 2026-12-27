import * as THREE from 'three'
import { AIDriver } from './AIDriver'
import { RaceAudio } from './Audio'
import { CameraRig, type RigState } from './CameraRig'
import { createCarVisual } from './CarModel'
import {
  AI_DRIVERS,
  DIFFICULTY_META,
  DRIVERS,
  PLAYER_DRIVER,
  clamp,
  formatTime,
  lerp,
  smoothstep,
  type CameraMode,
  type DriverConfig,
} from './config'
import { DAMAGE_LABELS, DAMAGE_ZONES, damageLevel, type DamageMap, type DamageZone } from './Damage'
import { Environment } from './Environment'
import { ParticleSystem, type EmitOptions } from './Particles'
import { PostFX } from './PostFX'
import { SkidMarks } from './SkidMarks'
import { Track } from './Track'
import { buildTrackScenery, type TrackSceneryHandles } from './TrackScenery'
import type {
  LiveStanding,
  MenuInfo,
  RaceCallbacks,
  RaceEvent,
  RaceEventKind,
  RacePhase,
  RaceResultRow,
  RaceResults,
  RaceSetup,
  Telemetry,
} from './types'
import { Vehicle, type StepResult } from './Vehicle'
import type { AudioState } from './Audio'

const FIXED_DT = 1 / 120
const COUNTDOWN_DURATION = 4.4
/** Instant repair window, in seconds. */
const REPAIR_DURATION = 0.57
const AUTO_DRIVER_TUNING = { engineAccel: 14.25, maxSpeed: 87, maxKmh: 313, gripScale: 1.0, brakeScale: 1.0, steerRate: 4.5, reverseMax: 11 }

interface FxAccumulator {
  smoke: number
  dust: number
  launch: number
  exhaust: number
  nitro: number
  engineSmoke: number
}

type TouchKey = 'left' | 'right' | 'throttle' | 'brake' | 'handbrake' | 'nitro'

function circlePositions(v: Vehicle, out: THREE.Vector3[]) {
  const fx = Math.sin(v.yaw)
  const fz = Math.cos(v.yaw)
  const cy = v.pos.y + 0.42
  out[0].set(v.pos.x + fx * 1.08, cy, v.pos.z + fz * 1.08)
  out[1].set(v.pos.x - fx * 1.08, cy, v.pos.z - fz * 1.08)
}

export class RaceGame {
  readonly renderer: THREE.WebGLRenderer
  readonly scene: THREE.Scene
  readonly track: Track
  readonly rig: CameraRig
  readonly player: Vehicle
  readonly vehicles: Vehicle[] = []
  readonly ais: { driver: AIDriver; vehicle: Vehicle }[] = []

  private readonly canvas: HTMLCanvasElement
  private readonly callbacks: RaceCallbacks
  private readonly env: Environment
  private readonly scenery: TrackSceneryHandles
  private readonly postfx: PostFX
  private readonly audio = new RaceAudio()
  private readonly skid: SkidMarks
  private readonly smoke: ParticleSystem
  private readonly dust: ParticleSystem
  private readonly sparks: ParticleSystem
  private readonly debris: ParticleSystem
  private readonly flame: ParticleSystem

  setup: RaceSetup = { difficulty: 'pro', laps: 3 }
  phase: RacePhase = 'menu'
  paused = false
  private phaseTime = 0
  private raceTime = 0
  private aiClock = 0
  private accumulator = 0
  private raceCounter = 0
  private finishPending = false
  private results: RaceResults | null = null
  private resultsShown = false
  private eventSeq = 0

  private sessionBest: number | null = null
  private sessionBestVehicle: Vehicle | null = null
  private order: Vehicle[] = []
  private lastOrderIds: string[] = []
  private lastPlayerPosition = 7
  private lastLightStage = -1
  private lastCountNumber = 0
  private lastFrameTime = 0
  private raf = 0
  private running = true

  private keys = new Set<string>()
  private touch: Record<TouchKey, boolean> = { left: false, right: false, throttle: false, brake: false, handbrake: false, nitro: false }
  private fxAcc: FxAccumulator[] = []
  private lastGear = new Map<string, number>()
  private lastWallFx = new Map<string, number>()
  private collisionCooldown = 0
  private debugAi: AIDriver | null = null

  private repairTimer = 0
  private repairFrom: DamageMap | null = null
  private damageHitSeq = 0
  private damageHitStrength = 0
  private lastCrashEventAt = -10

  private qualityHigh: boolean
  private pixelRatio = 1
  private resizeW = 1
  private resizeH = 1
  private adaptiveTimer = 0
  private frameTimeAcc = 0
  private frameCount = 0
  private adaptiveStep = 0

  private telemetry: Telemetry
  private mapT = { minX: 0, minZ: 0, scale: 1, ox: 0, oy: 0 }

  private smokeColor = new THREE.Color(0.42, 0.4, 0.38)
  private dustGravel = new THREE.Color(0.5, 0.4, 0.27)
  private dustGrass = new THREE.Color(0.29, 0.29, 0.17)
  private gravelBit = new THREE.Color(0.32, 0.27, 0.2)
  private sparkHot = new THREE.Color(1.0, 0.62, 0.18)
  private sparkWhite = new THREE.Color(1.0, 0.9, 0.62)
  private flameOrange = new THREE.Color(1.0, 0.36, 0.07)
  private flameBlue = new THREE.Color(0.22, 0.42, 1.0)
  private flameViolet = new THREE.Color(0.62, 0.24, 1.0)
  private flameCyan = new THREE.Color(0.3, 0.72, 1.0)
  private nitroWasActive = false
  private exhaustSmoke = new THREE.Color(0.2, 0.2, 0.21)
  private damageSmoke = new THREE.Color(0.055, 0.055, 0.065)

  private tmpA = new THREE.Vector3()
  private tmpB = new THREE.Vector3()
  private tmpC = new THREE.Vector3()
  private circleA: THREE.Vector3[] = [new THREE.Vector3(), new THREE.Vector3()]
  private circleB: THREE.Vector3[] = [new THREE.Vector3(), new THREE.Vector3()]

  constructor(canvas: HTMLCanvasElement, callbacks: RaceCallbacks) {
    this.canvas = canvas
    this.callbacks = callbacks

    const coarse = typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches
    const small = typeof window !== 'undefined' && window.innerWidth < 860
    this.qualityHigh = !coarse && !small && (navigator.hardwareConcurrency ?? 8) >= 4

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance',
      stencil: false,
    })
    this.renderer.outputColorSpace = THREE.SRGBColorSpace
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping
    this.renderer.toneMappingExposure = 0.92

    this.scene = new THREE.Scene()
    this.track = new Track()

    this.env = new Environment(this.scene, this.renderer, this.track, {
      high: this.qualityHigh,
      shadowSize: this.qualityHigh ? 2048 : 1024,
      treeBudget: this.qualityHigh ? 1150 : 560,
    })
    this.scenery = buildTrackScenery(this.track, this.scene, this.qualityHigh ? 8 : 4)
    this.rig = new CameraRig(window.innerWidth / Math.max(1, window.innerHeight))

    // ---- create the player first, then six independent opponents ----
    const playerVisual = createCarVisual(PLAYER_DRIVER, 8)
    this.scene.add(playerVisual.root)
    this.player = new Vehicle(PLAYER_DRIVER, playerVisual, true)
    this.player.tuning = { ...AUTO_DRIVER_TUNING }
    this.vehicles.push(this.player)

    AI_DRIVERS.forEach((cfg, i) => {
      const visual = createCarVisual(cfg, this.qualityHigh ? 8 : 4)
      this.scene.add(visual.root)
      const v = new Vehicle(cfg, visual, false)
      this.vehicles.push(v)
      const ai = new AIDriver(v, cfg, this.track, this.setup.difficulty)
      this.ais.push({ driver: ai, vehicle: v })
    })

    this.placeOnGrid()
    this.applyTunings(this.setup.difficulty)

    // ---- particles, skid marks ----
    this.smoke = new ParticleSystem(this.scene, 520, false, 1.55)
    this.dust = new ParticleSystem(this.scene, 400, false, 1.25)
    this.sparks = new ParticleSystem(this.scene, 240, true, 0.75)
    this.debris = new ParticleSystem(this.scene, 180, false, 0.55)
    this.flame = new ParticleSystem(this.scene, 420, true, 1.1)
    this.skid = new SkidMarks(this.scene, 1300)

    this.postfx = new PostFX(this.renderer, this.scene, this.rig.camera, this.qualityHigh)

    // minimap transform (matches Track.mapPoints)
    {
      const b = this.track.bounds
      const pad = 6
      const spanX = Math.max(1, b.maxX - b.minX)
      const spanZ = Math.max(1, b.maxZ - b.minZ)
      const w = 100 - pad * 2
      const h = 100 - pad * 2
      const scale = Math.min(w / spanX, h / spanZ)
      this.mapT = {
        minX: b.minX,
        minZ: b.minZ,
        scale,
        ox: pad + (w - spanX * scale) / 2,
        oy: pad + (h - spanZ * scale) / 2,
      }
    }

    this.telemetry = {
      phase: 'menu',
      speedKmh: 0,
      gear: 1,
      rpm: 1100,
      redline: 8000,
      throttle: 0,
      brake: 0,
      steerInput: 0,
      handbrake: 0,
      nitro: 1,
      nitroActive: false,
      lap: 1,
      laps: this.setup.laps,
      completedLaps: 0,
      position: 7,
      totalCars: this.vehicles.length,
      raceTime: 0,
      lapTime: 0,
      lastLap: null,
      bestLap: null,
      sessionBest: null,
      countdown: 0,
      goFlash: false,
      cameraMode: 'CHASE',
      offTrack: false,
      slip: 0,
      wrongWay: false,
      gapAheadSec: null,
      gapBehindSec: null,
      topSpeed: 0,
      resetCooldown: 0,
      finalLap: false,
      damage: {
        zones: { ...this.player.damage.zones },
        overall: 0,
        repairing: false,
        repairProgress: 0,
        hitSeq: 0,
        hitStrength: 0,
      },
      mapCars: this.vehicles.map((v) => ({
        x: 0,
        y: 0,
        id: v.id,
        number: v.config.number,
        color: '#' + new THREE.Color(v.config.livery.primary).getHexString(),
        isPlayer: v.isPlayer,
        finished: false,
      })),
    }

    // let the menu showcase camera settle before first paint
    for (let i = 0; i < 70; i++) {
      this.rig.update(0.05, 'menu', this.player, { speedNorm: 0 })
      this.env.update(0.05, i * 0.05, this.player.pos, this.rig.camera)
    }

    // ---- resize + input ----
    this.resize(canvas.clientWidth || window.innerWidth, canvas.clientHeight || window.innerHeight)
    window.addEventListener('keydown', this.onKeyDown, { passive: false })
    window.addEventListener('keyup', this.onKeyUp)
    window.addEventListener('blur', this.onBlur)
    document.addEventListener('visibilitychange', this.onVisibility)

    this.lastFrameTime = performance.now()
    this.raf = requestAnimationFrame(this.frame)
  }

  /* ================================================================ */
  /* Public controls                                                  */
  /* ================================================================ */

  getMenuInfo(): MenuInfo {
    return {
      trackName: 'VALE CIRCUIT',
      location: 'LIGURIA · ITALIA',
      lengthKm: this.track.length / 1000,
      corners: this.track.cornerCount,
      mapPoints: this.track.mapPoints,
      drivers: DRIVERS.map((d) => ({
        id: d.id,
        number: d.number,
        driver: d.isPlayer ? 'YOU' : d.driver,
        team: d.team,
        color: '#' + new THREE.Color(d.livery.primary).getHexString(),
        isPlayer: !!d.isPlayer,
      })),
    }
  }

  getTelemetry(): Telemetry {
    return this.telemetry
  }

  getStandings(): LiveStanding[] {
    const order = this.computeOrder()
    return order.map((v, i) => ({
      position: i + 1,
      id: v.id,
      number: v.config.number,
      driver: v.isPlayer ? 'YOU' : v.config.driver,
      team: v.config.team,
      shortTeam: v.config.shortTeam,
      color: '#' + new THREE.Color(v.config.livery.primary).getHexString(),
      isPlayer: v.isPlayer,
      lap: Math.min(this.setup.laps, v.lap + 1),
      gapDist: i === 0 ? null : order[0].totalDist - v.totalDist,
      bestLap: v.bestLap,
      finished: v.finished,
    }))
  }

  startRace(setup: RaceSetup) {
    this.audio.unlock()
    this.setup = { difficulty: setup.difficulty, laps: setup.laps }
    this.raceCounter++
    this.paused = false
    this.audio.setPaused(false)
    this.callbacks.onPause?.(false)
    this.phase = 'countdown'
    this.phaseTime = 0
    this.raceTime = 0
    this.aiClock = 0
    this.accumulator = 0
    this.finishPending = false
    this.results = null
    this.resultsShown = false
    this.sessionBest = null
    this.sessionBestVehicle = null
    this.lastLightStage = -1
    this.lastCountNumber = 0
    this.collisionCooldown = 0
    this.repairFrom = null
    this.repairTimer = 0
    this.damageHitStrength = 0
    this.lastCrashEventAt = -10
    this.lastGear.clear()
    this.lastWallFx.clear()
    this.keys.clear()
    this.touch = { left: false, right: false, throttle: false, brake: false, handbrake: false, nitro: false }

    this.applyTunings(setup.difficulty)
    this.placeOnGrid()
    this.ais.forEach(({ driver, vehicle }, i) => {
      driver.prepareRace(setup.difficulty, 7001 + this.raceCounter * 131 + i * 977)
      vehicle.position = i + 1
    })
    this.player.position = this.vehicles.length
    this.scenery.setStartLights(0)
    this.skid.clear()
    this.lastOrderIds = this.computeOrder().map((v) => v.id)
    this.lastPlayerPosition = this.player.position
    this.rig.beginCountdown()
    this.callbacks.onPhase('countdown')
  }

  restartRace() {
    this.startRace(this.setup)
  }

  quitToMenu() {
    this.paused = false
    this.audio.setPaused(false)
    this.callbacks.onPause?.(false)
    this.phase = 'menu'
    this.phaseTime = 0
    this.raceTime = 0
    this.results = null
    this.resultsShown = false
    this.scenery.setStartLights(0)
    this.skid.clear()
    this.keys.clear()
    this.touch = { left: false, right: false, throttle: false, brake: false, handbrake: false, nitro: false }
    this.placeOnGrid()
    this.player.position = 7
    this.callbacks.onPhase('menu')
  }

  setPaused(paused: boolean) {
    if (this.phase !== 'racing' && this.phase !== 'countdown' && this.phase !== 'finished') return
    if (paused && this.phase === 'finished') return
    if (this.paused === paused) return
    this.paused = paused
    this.audio.setPaused(paused)
    this.callbacks.onPause?.(paused)
    if (paused) {
      this.keys.clear()
      this.touch = { left: false, right: false, throttle: false, brake: false, handbrake: false, nitro: false }
    } else {
      this.lastFrameTime = performance.now()
    }
  }

  cycleCamera(): CameraMode {
    if (this.phase === 'racing' || this.phase === 'countdown') return this.rig.cycleMode()
    return this.rig.mode
  }

  setMuted(muted: boolean) {
    this.audio.setMuted(muted)
  }

  setVolumes(v: { master?: number; engine?: number; fx?: number }) {
    this.audio.setVolumes(v)
  }

  setTouch(key: TouchKey, pressed: boolean) {
    this.touch[key] = pressed
  }

  resize(width: number, height: number) {
    const w = Math.max(1, Math.floor(width))
    const h = Math.max(1, Math.floor(height))
    this.resizeW = w
    this.resizeH = h
    const cap = this.qualityHigh ? 1.35 : 1.0
    const base = Math.min(window.devicePixelRatio || 1, cap)
    const dpr = Math.max(0.7, base * this.resolutionScale())
    this.pixelRatio = dpr
    this.renderer.setPixelRatio(dpr)
    this.renderer.setSize(w, h, false)
    this.postfx.setSize(w, h, dpr)
    this.rig.setAspect(w / h)
  }

  private resolutionScale() {
    return [1, 0.86, 0.74, 0.64][Math.min(this.adaptiveStep, 3)]
  }

  dispose() {
    this.running = false
    cancelAnimationFrame(this.raf)
    window.removeEventListener('keydown', this.onKeyDown)
    window.removeEventListener('keyup', this.onKeyUp)
    window.removeEventListener('blur', this.onBlur)
    document.removeEventListener('visibilitychange', this.onVisibility)
    this.audio.dispose()
    this.renderer.dispose()
    try {
      this.renderer.forceContextLoss()
    } catch {
      /* noop */
    }
  }

  /* ================================================================ */
  /* Setup helpers                                                    */
  /* ================================================================ */

  private applyTunings(difficulty: RaceSetup['difficulty']) {
    const d = DIFFICULTY_META[difficulty]
    this.player.tuning = { ...AUTO_DRIVER_TUNING }
    for (const { vehicle } of this.ais) {
      const cfg = vehicle.config.ai
      vehicle.tuning = {
        engineAccel: 14.25 * (0.935 + 0.065 * d.pace) * (0.965 + cfg.paceTrait * 0.035),
        maxSpeed: 87 * d.pace * cfg.paceTrait,
        maxKmh: 87 * d.pace * cfg.paceTrait * 3.6,
        gripScale: d.corner * cfg.cornerTrait,
        brakeScale: d.brake * cfg.brakeTrait,
        steerRate: 4.2 + 0.25 * cfg.smoothness,
        reverseMax: 10,
      }
    }
  }

  private placeOnGrid() {
    this.ais.forEach(({ vehicle }, i) => vehicle.resetAt(this.track, i))
    this.player.resetAt(this.track, this.ais.length)
    this.order = this.computeOrder()
    this.order.forEach((v, i) => (v.position = i + 1))
    this.lastPlayerPosition = this.player.position
    this.lastOrderIds = this.order.map((v) => v.id)
    this.fxAcc = this.vehicles.map(() => ({ smoke: 0, dust: 0, launch: 0, exhaust: 0, nitro: 0, engineSmoke: 0 }))
    this.nitroWasActive = false
    // grid placement is called from the constructor before telemetry exists
    const t = this.telemetry as Telemetry | undefined
    if (t) {
      t.damage.overall = 0
      t.damage.repairing = false
      t.damage.repairProgress = 0
      t.damage.hitStrength = 0
      for (const zone of DAMAGE_ZONES) t.damage.zones[zone] = 0
    }
  }

  /* ================================================================ */
  /* Input                                                            */
  /* ================================================================ */

  private onKeyDown = (e: KeyboardEvent) => {
    const el = e.target as HTMLElement | null
    const tag = el?.tagName
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return
    if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault()
    if (e.repeat) {
      this.keys.add(e.code)
      return
    }
    this.keys.add(e.code)
    if (this.paused) return
    if (e.code === 'KeyC') this.cycleCamera()
    if (e.code === 'KeyR' && this.phase === 'racing') this.repairPlayer()
    if (e.code === 'KeyT' && this.phase === 'racing') this.resetPlayer()
  }

  /** Instant repair: restores every component over 0.57s with animated progress. */
  repairPlayer(): boolean {
    if (this.phase !== 'racing' || this.paused) return false
    if (this.repairFrom) return false
    if (this.player.damage.overall < 0.5) return false
    this.repairFrom = { ...this.player.damage.zones }
    this.repairTimer = 0
    this.audio.repair()
    return true
  }

  resetPlayer() {
    if (this.phase !== 'racing' || this.paused) return
    this.player.resetToTrack(this.track)
    this.emitEvent('reset', 'RETURNED TO TRACK', 'Stay on the black stuff', 'neutral')
  }

  private onKeyUp = (e: KeyboardEvent) => {
    this.keys.delete(e.code)
  }

  private onBlur = () => {
    this.keys.clear()
    this.touch = { left: false, right: false, throttle: false, brake: false, handbrake: false, nitro: false }
  }

  private onVisibility = () => {
    if (document.hidden) {
      this.keys.clear()
      if ((this.phase === 'racing' || this.phase === 'countdown') && !this.paused) {
        this.setPaused(true)
      }
    }
  }

  private readPlayerInput() {
    const k = this.keys
    const t = this.touch
    // Positive steering rotates the chassis toward +X, which is screen-left for the chase camera.
    const steer = (k.has('KeyA') || k.has('ArrowLeft') || t.left ? 1 : 0) - (k.has('KeyD') || k.has('ArrowRight') || t.right ? 1 : 0)
    const throttle = k.has('KeyW') || k.has('ArrowUp') || t.throttle ? 1 : 0
    const brake = k.has('KeyS') || k.has('ArrowDown') || t.brake ? 1 : 0
    const handbrake = k.has('Space') || t.handbrake ? 1 : 0
    const nitro = k.has('ShiftLeft') || k.has('ShiftRight') || t.nitro
    this.player.input.throttle = throttle
    this.player.input.brake = brake
    this.player.input.steer = steer
    this.player.input.handbrake = this.phase === 'racing' ? handbrake : 0
    this.player.nitroInput = nitro && this.phase === 'racing'
  }

  /* ================================================================ */
  /* Frame loop                                                       */
  /* ================================================================ */

  private frame = () => {
    if (!this.running) return
    this.raf = requestAnimationFrame(this.frame)
    const now = performance.now()
    const rawDt = (now - this.lastFrameTime) / 1000
    this.lastFrameTime = now
    const dt = Math.min(0.05, Math.max(0.0001, rawDt))
    if (this.paused) {
      this.postfx.render(0, this.rig.camera)
      return
    }
    this.update(dt)
    this.postfx.render(dt, this.rig.camera)
    this.trackPerformance(rawDt)
  }

  private trackPerformance(rawDt: number) {
    if (this.phase !== 'racing') {
      this.adaptiveTimer = 0
      this.frameTimeAcc = 0
      this.frameCount = 0
      return
    }
    this.frameTimeAcc += rawDt
    this.frameCount++
    this.adaptiveTimer += rawDt
    if (this.adaptiveTimer > 2.5) {
      const avg = this.frameTimeAcc / Math.max(1, this.frameCount)
      if (avg > 1 / 42 && this.adaptiveStep < 3) {
        this.adaptiveStep++
        this.resize(this.resizeW, this.resizeH)
      }
      this.adaptiveTimer = 0
      this.frameTimeAcc = 0
      this.frameCount = 0
    }
  }

  private update(dt: number) {
    switch (this.phase) {
      case 'menu':
        this.updateMenu(dt)
        break
      case 'countdown':
        this.updateCountdown(dt)
        break
      case 'racing':
      case 'finished':
        this.updateRace(dt)
        break
      default:
        break
    }
  }

  private updateMenu(dt: number) {
    this.phaseTime += dt
    this.readPlayerInput()
    this.player.input.throttle = 0
    this.player.input.brake = 0
    this.player.input.steer = 0
    this.player.input.handbrake = 0
    this.rig.update(dt, 'menu', this.player, { speedNorm: 0 })
    this.env.update(dt, this.phaseTime, this.player.pos, this.rig.camera)
    if (this.audio.ready) {
      this.audio.update(dt, {
        rpm: 1100,
        throttle: 0,
        brake: 0,
        speedKmh: 0,
        slip: 0,
        offTrack: false,
        gear: 1,
        running: false,
      })
    }
    this.updateMapAndHud(0)
  }

  private updateCountdown(dt: number) {
    this.phaseTime += dt
    const t = this.phaseTime
    this.readPlayerInput()

    // rev the engine, car stays clamped on the grid
    this.ais.forEach(({ vehicle }) => {
      vehicle.input.throttle = 0
      vehicle.input.brake = 1
      vehicle.input.steer = 0
      vehicle.input.handbrake = 1
    })
    for (const v of this.vehicles) v.step(dt, this.track, true)

    // F1-style light pods fill up one by one, then hold before lights out
    const stage = t < 0.55 ? 0 : Math.min(5, Math.floor((t - 0.55) / 0.56) + 1)
    if (stage !== this.lastLightStage) {
      this.lastLightStage = stage
      this.scenery.setStartLights(stage, 1)
      if (stage > 0) this.audio.beep(250 + stage * 22, 0.055, 0.09, 'square')
    }
    const countNum = t < 1.65 ? 3 : t < 2.75 ? 2 : t < 3.85 ? 1 : 0
    if (countNum !== this.lastCountNumber) {
      this.lastCountNumber = countNum
      if (countNum > 0) this.audio.beep(countNum === 1 ? 560 : 470, 0.13, 0.17)
    }

    this.rig.update(dt, 'countdown', this.player, { countdownElapsed: t, speedNorm: 0 })
    this.env.update(dt, t, this.player.pos, this.rig.camera)
    this.audio.update(dt, {
      rpm: this.player.rpm,
      throttle: this.player.input.throttle,
      brake: this.player.input.brake,
      speedKmh: 0,
      slip: 0.12,
      offTrack: false,
      gear: 1,
      running: true,
    })
    this.updateParticles(dt)
    this.updateMapAndHud(0)

    if (t >= COUNTDOWN_DURATION) this.dropGreen()
  }

  private dropGreen() {
    this.phase = 'racing'
    this.phaseTime = 0
    this.raceTime = 0
    this.aiClock = 0
    this.accumulator = 0
    this.scenery.setStartLights(0)
    this.audio.beep(880, 0.42, 0.26, 'triangle')
    this.audio.chime([660, 880], 0.05, 0.1)
    for (const v of this.vehicles) {
      v.lapStart = 0
      v.input.handbrake = 0
    }
    this.lastOrderIds = this.computeOrder().map((v) => v.id)
    this.lastPlayerPosition = this.player.position
    this.lastFrameTime = performance.now()
    this.callbacks.onPhase('racing')
  }

  private updateRace(dt: number) {
    if (this.phase === 'finished') {
      this.phaseTime += dt
      if (!this.resultsShown && this.results && this.phaseTime > 1.85) {
        this.resultsShown = true
        this.callbacks.onResults(this.results)
      }
    }
    this.readPlayerInput()
    if (this.collisionCooldown > 0) this.collisionCooldown = Math.max(0, this.collisionCooldown - dt)

    this.accumulator += dt
    let steps = 0
    while (this.accumulator >= FIXED_DT && steps < 10) {
      const step = FIXED_DT
      if (this.phase === 'racing') {
        this.raceTime += step
      }
      this.aiClock += step
      const ctx = { player: this.player, vehicles: this.vehicles, raceTime: this.aiClock, greenTime: 0 }
      for (const ai of this.ais) ai.driver.update(step, ctx)
      if (this.debugAi && this.phase === 'racing') this.debugAi.update(step, ctx)
      else if (this.phase === 'finished') this.finishedAutopilot(step)

      for (const v of this.vehicles) {
        const res = v.step(step, this.track, false)
        if (res.wallImpact > 2.6) this.onWallImpact(v, res)
      }
      this.resolveCarCollisions()
      if (this.phase === 'racing') {
        this.updateRepair(step)
        this.processLapLogic()
      }
      this.accumulator -= step
      steps++
      if (this.finishPending) break
    }
    if (this.accumulator > FIXED_DT * 6) this.accumulator = 0
    if (this.finishPending) {
      this.finishPending = false
      this.finishRace()
    }

    this.updatePositions()
    this.updateEffects(dt)
    const state: RigState = this.phase === 'finished' ? 'finished' : 'racing'
    const showcase = this.phase === 'finished' && this.phaseTime > 0.65
    this.rig.update(dt, state, this.player, {
      speedNorm: clamp(Math.abs(this.player.vLong) / this.player.tuning.maxSpeed, 0, 1),
      showcase,
      boost: this.player.nitroAmt,
    })
    this.env.update(dt, this.phaseTime, this.player.pos, this.rig.camera)
    this.updateParticles(dt)
    this.postfx.setBoost(this.player.nitroAmt)
    if (this.player.nitroActive && !this.nitroWasActive) this.audio.nitroBlast()
    this.nitroWasActive = this.player.nitroActive
    this.updateAudio(dt)
    this.updateMapAndHud(dt)
  }

  private updateRepair(dt: number) {
    if (!this.repairFrom) return
    this.repairTimer += dt
    const progress = clamp(this.repairTimer / REPAIR_DURATION, 0, 1)
    if (progress >= 1) {
      this.player.damage.reset()
      this.repairFrom = null
      this.repairTimer = 0
      this.emitEvent('repair', 'VEHICLE REPAIRED', 'All systems nominal', 'good')
      this.audio.chime([659.25, 987.77], 0.06, 0.1)
      return
    }
    const healed = progress * progress * (3 - 2 * progress)
    this.player.damage.setScaled(this.repairFrom, 1 - healed)
  }

  private finishedAutopilot(step: number) {
    const v = this.player
    const target = this.track.pointAt(v.s + 18, 0)
    v.input.throttle = 0
    v.input.brake = v.vLong > 6 ? 0.32 : 0.12
    v.input.steer = v.steerToPoint(target.x, target.z, 1.5)
    v.input.handbrake = 0
    void step
  }

  /* ================================================================ */
  /* Lap logic, positions, results                                    */
  /* ================================================================ */

  private processLapLogic() {
    const L = this.track.length
    const laps = this.setup.laps
    for (const v of this.vehicles) {
      if (v.finished) continue
      const completed = Math.floor((v.totalDist + 0.0001) / L)
      while (v.lap < completed && v.lap < laps) {
        const lapTime = this.raceTime - v.lapStart
        v.lapStart = this.raceTime
        v.lap += 1
        v.lastLap = lapTime
        v.lapTimes.push(lapTime)
        const prevBest = v.bestLap
        if (prevBest == null || lapTime < prevBest) v.bestLap = lapTime
        const prevSession = this.sessionBest
        if (this.sessionBest == null || lapTime < this.sessionBest) {
          this.sessionBest = lapTime
          this.sessionBestVehicle = v
        }
        if (v.lap >= laps) {
          v.finished = true
          v.finishTime = this.raceTime
          if (v === this.player) {
            this.finishPending = true
            break
          }
        } else if (v === this.player) {
          if (v.lap === laps - 1) {
            this.emitEvent('final-lap', 'FINAL LAP', `${formatTime(this.sessionBest)} · Keep it clean`, 'warn')
            this.audio.chime([523.25, 659.25], 0.1, 0.11)
          } else if (v.lap >= 2 && prevSession != null && lapTime < prevSession) {
            this.emitEvent('fastest', 'FASTEST LAP', formatTime(lapTime), 'good')
            this.audio.chime([659.25, 880], 0.09, 0.11)
          } else if (prevBest != null && lapTime < prevBest) {
            this.emitEvent('info', 'PERSONAL BEST', formatTime(lapTime), 'good')
          }
        }
      }
      if (this.finishPending) break
    }
  }

  private computeOrder() {
    return [...this.vehicles].sort((a, b) => {
      if (a.finished !== b.finished) return a.finished ? -1 : 1
      if (a.finished && b.finished) {
        return (a.finishTime ?? Infinity) - (b.finishTime ?? Infinity)
      }
      if (Math.abs(b.totalDist - a.totalDist) > 0.0001) return b.totalDist - a.totalDist
      return a.gridSlot - b.gridSlot
    })
  }

  private updatePositions() {
    const prevIds = this.lastOrderIds
    const prevPos = this.player.position
    const order = this.computeOrder()
    order.forEach((v, i) => (v.position = i + 1))
    this.order = order
    if (this.phase === 'racing' && this.raceTime > 2.2 && this.player.position !== prevPos && prevIds.length === order.length) {
      const newPos = this.player.position
      const playerIdx = newPos - 1
      if (newPos < prevPos) {
        const gained = prevPos - newPos
        const passedId = prevIds[playerIdx]
        const passed = this.vehicles.find((v) => v.id === passedId)
        const subtitle = gained === 1 && passed ? `Passed ${passed.config.driver}` : `Gained ${gained} places`
        this.emitEvent('overtake', `P${newPos} · OVERTAKE`, subtitle, 'good')
        this.audio.whoosh()
      } else {
        const lost = newPos - prevPos
        const passedId = prevIds[playerIdx]
        const passed = this.vehicles.find((v) => v.id === passedId)
        const subtitle = lost === 1 && passed ? `${passed.config.driver} got through` : `Lost ${lost} places`
        this.emitEvent('lost', `P${newPos} · PASSED`, subtitle, 'bad')
      }
      this.lastPlayerPosition = newPos
    }
    this.lastOrderIds = order.map((v) => v.id)
  }

  private finishRace() {
    const order = this.computeOrder()
    order.forEach((v, i) => (v.position = i + 1))
    this.order = order
    this.phase = 'finished'
    this.phaseTime = 0
    this.resultsShown = false
    this.repairFrom = null
    this.repairTimer = 0
    this.results = this.computeResults(order)
    this.audio.finishFanfare()
    const pos = this.results.playerPosition
    this.emitEvent(
      'finish',
      pos === 1 ? 'VICTORY' : 'CHEQUERED FLAG',
      `P${pos} · ${formatTime(this.results.playerTime)}`,
      pos <= 3 ? 'good' : 'neutral',
    )
    this.callbacks.onPhase('finished')
  }

  private computeResults(order: Vehicle[]): RaceResults {
    const L = this.track.length
    const laps = this.setup.laps
    const now = this.raceTime
    const entries = order.map((v) => {
      let time: number
      let estimated = false
      if (v.finished && v.finishTime != null) {
        time = v.finishTime
      } else {
        estimated = true
        const remaining = Math.max(0, laps * L - v.totalDist)
        const avg = clamp(v.totalDist / Math.max(1, now), 20, 70)
        time = now + remaining / Math.max(24, avg * 0.97) + 0.25
      }
      return { v, time, estimated }
    })
    entries.sort((a, b) => a.time - b.time || a.v.gridSlot - b.v.gridSlot)
    const winner = entries[0]?.time ?? now
    let fastest: RaceResults['fastestLap'] = null
    for (const v of this.vehicles) {
      if (v.bestLap != null && (!fastest || v.bestLap < fastest.time)) {
        fastest = {
          driver: v.isPlayer ? 'YOU' : v.config.driver,
          team: v.config.team,
          time: v.bestLap,
          isPlayer: v.isPlayer,
        }
      }
    }
    const rows: RaceResultRow[] = entries.map((e, i) => ({
      position: i + 1,
      id: e.v.id,
      number: e.v.config.number,
      driver: e.v.isPlayer ? 'YOU' : e.v.config.driver,
      team: e.v.config.team,
      color: '#' + new THREE.Color(e.v.config.livery.primary).getHexString(),
      isPlayer: e.v.isPlayer,
      totalTime: e.time,
      gap: e.time - winner,
      bestLap: e.v.bestLap,
      topSpeed: Math.round(e.v.topSpeed),
      status: e.estimated ? 'CLASSIFIED' : 'FINISHED',
    }))
    const playerRow = rows.find((r) => r.isPlayer)!
    return {
      rows,
      playerPosition: playerRow.position,
      playerTime: playerRow.totalTime,
      bestLap: this.player.bestLap,
      laps,
      difficulty: this.setup.difficulty,
      fastestLap: fastest,
      topSpeed: Math.round(this.player.topSpeed),
      gapToWinner: playerRow.gap,
      setup: { ...this.setup },
    }
  }

  /* ================================================================ */
  /* Collisions                                                       */
  /* ================================================================ */

  private resolveCarCollisions() {
    const R = 1.02
    const cars = this.vehicles
    for (let i = 0; i < cars.length; i++) {
      const a = cars[i]
      for (let j = i + 1; j < cars.length; j++) {
        const b = cars[j]
        if (Math.abs(a.pos.x - b.pos.x) > 5.2 || Math.abs(a.pos.z - b.pos.z) > 5.2) continue
        circlePositions(a, this.circleA)
        circlePositions(b, this.circleB)
        let bestPen = 0
        let bestNx = 0
        let bestNz = 0
        let bestAx = 0
        let bestAz = 0
        let bestBx = 0
        let bestBz = 0
        let bestCx = 0
        let bestCz = 0
        for (let ca = 0; ca < 2; ca++) {
          for (let cb = 0; cb < 2; cb++) {
            const dx = this.circleA[ca].x - this.circleB[cb].x
            const dz = this.circleA[ca].z - this.circleB[cb].z
            const d2 = dx * dx + dz * dz
            if (d2 >= R * 2 * R * 2) continue
            const d = Math.sqrt(d2) || 0.0001
            const pen = R * 2 - d
            if (pen > bestPen) {
              bestPen = pen
              bestNx = dx / d
              bestNz = dz / d
              bestAx = this.circleA[ca].x - a.pos.x
              bestAz = this.circleA[ca].z - a.pos.z
              bestBx = this.circleB[cb].x - b.pos.x
              bestBz = this.circleB[cb].z - b.pos.z
              bestCx = (this.circleA[ca].x + this.circleB[cb].x) * 0.5
              bestCz = (this.circleA[ca].z + this.circleB[cb].z) * 0.5
            }
          }
        }
        if (bestPen <= 0) continue
        // push apart
        a.pos.x += bestNx * bestPen * 0.5
        a.pos.z += bestNz * bestPen * 0.5
        b.pos.x -= bestNx * bestPen * 0.5
        b.pos.z -= bestNz * bestPen * 0.5
        const rvx = a.vx - b.vx
        const rvz = a.vz - b.vz
        const vn = rvx * bestNx + rvz * bestNz
        if (vn < 0) {
          const approach = -vn
          const impulse = -(1 + 0.28) * vn * 0.5
          a.vx += bestNx * impulse
          a.vz += bestNz * impulse
          b.vx -= bestNx * impulse
          b.vz -= bestNz * impulse
          // tangential scrub
          a.vx *= 0.995
          a.vz *= 0.995
          b.vx *= 0.995
          b.vz *= 0.995
          // yaw response from off-centre contact
          const torqueA = bestAz * bestNx - bestAx * bestNz
          const torqueB = bestBz * -bestNx - bestBx * -bestNz
          a.yawRate = clamp(a.yawRate + torqueA * impulse * 0.1, -2.6, 2.6)
          b.yawRate = clamp(b.yawRate + torqueB * impulse * 0.1, -2.6, 2.6)
          if (approach > 2.4) {
            this.onCarImpact(a, b, approach, bestCx, bestCz)
          }
        }
        a.visual.root.position.copy(a.pos)
        b.visual.root.position.copy(b.pos)
      }
    }
  }

  /** Applies component damage, flashes the HUD and surfaces heavy hits in the race feed. */
  private applyVehicleDamage(v: Vehicle, parts: Partial<DamageMap>, force: number) {
    const beforeOverall = v.damage.overall
    const beforeLevel = damageLevel(beforeOverall)
    const res = v.damage.apply(parts)
    if (res.added <= 0.02 || !v.isPlayer) return

    this.damageHitSeq++
    this.damageHitStrength = clamp(force / 14, 0.15, 1)

    const afterLevel = damageLevel(v.damage.overall)
    const crossed = afterLevel > beforeLevel
    if (!crossed && res.added < 6) return
    const now = this.aiClock
    if (now - this.lastCrashEventAt < 2.4) return
    this.lastCrashEventAt = now
    const title =
      afterLevel === 3 && beforeLevel < 3
        ? 'VEHICLE CRITICAL'
        : afterLevel === 2 && beforeLevel < 2
          ? 'HEAVY DAMAGE'
          : crossed
            ? 'DAMAGE WORSENING'
            : 'HEAVY IMPACT'
    const part = res.worst ? DAMAGE_LABELS[res.worst] : 'Chassis'
    this.emitEvent('crash', title, `${part} · +${Math.round(res.added)}% damage`, 'bad')
  }

  /** Maps a contact point on the car to the panels that take the hit. */
  private collisionDamageParts(v: Vehicle, cx: number, cz: number, force: number): Partial<DamageMap> {
    const dx = cx - v.pos.x
    const dz = cz - v.pos.z
    const c = Math.cos(v.yaw)
    const s = Math.sin(v.yaw)
    const lx = dx * c - dz * s
    const lz = dx * s + dz * c
    if (Math.abs(lz) >= Math.abs(lx) * 1.1) {
      if (lz >= 0) {
        return {
          frontBumper: Math.min(28, force * 1.85),
          engine: Math.min(14, force * 0.6),
          steering: Math.min(11, force * 0.34),
          suspension: Math.min(11, force * 0.32),
          windshield: Math.min(9, force * 0.26),
          tires: Math.min(5, force * 0.08),
        }
      }
      return {
        rearBumper: Math.min(28, force * 1.7),
        transmission: Math.min(14, force * 0.55),
        engine: Math.min(8, force * 0.18),
        suspension: Math.min(10, force * 0.26),
        tires: Math.min(6, force * 0.1),
      }
    }
    const sideZone: DamageZone = lx >= 0 ? 'rightPanel' : 'leftPanel'
    const endZone: DamageZone = lz >= 0 ? 'frontBumper' : 'rearBumper'
    return {
      [sideZone]: Math.min(26, force * 1.6),
      suspension: Math.min(12, force * 0.42),
      tires: Math.min(12, force * 0.34),
      steering: force > 8 ? Math.min(9, force * 0.16) : 0,
      [endZone]: Math.min(12, force * 0.35),
    }
  }

  private onCarImpact(a: Vehicle, b: Vehicle, approach: number, cx: number, cz: number) {
    const force = Math.max(0, approach - 2.4) * 0.9
    if (force > 0.3) {
      this.applyVehicleDamage(a, this.collisionDamageParts(a, cx, cz, force), force)
      this.applyVehicleDamage(b, this.collisionDamageParts(b, cx, cz, force), force)
    }
    const cy = Math.max(a.pos.y, b.pos.y) + 0.52
    const count = Math.round(clamp(approach * 0.9, 3, 14))
    for (let k = 0; k < count; k++) {
      this.sparks.emit({
        x: cx + (Math.random() - 0.5) * 0.4,
        y: cy + (Math.random() - 0.5) * 0.25,
        z: cz + (Math.random() - 0.5) * 0.4,
        vx: (a.vx + b.vx) * 0.25 + (Math.random() - 0.5) * 5.5,
        vy: 1.2 + Math.random() * 3.8,
        vz: (a.vz + b.vz) * 0.25 + (Math.random() - 0.5) * 5.5,
        size: 0.05 + Math.random() * 0.06,
        growth: 0.4,
        life: 0.3 + Math.random() * 0.4,
        color: Math.random() > 0.4 ? this.sparkHot : this.sparkWhite,
        alpha: 1,
        gravity: -15,
        drag: 0.9,
        fadeIn: 0.01,
      })
    }
    const playerInvolved = a.isPlayer || b.isPlayer
    if (playerInvolved) {
      if (approach > 4.5) this.player.cleanLap = false
      if (this.collisionCooldown <= 0) {
        this.collisionCooldown = 0.22
        this.audio.collision(approach)
        this.rig.impact(approach * 0.55)
      }
    }
  }

  private onWallImpact(v: Vehicle, res: StepResult) {
    const now = this.aiClock
    const last = this.lastWallFx.get(v.id) ?? -10
    if (now - last < 0.16) return
    this.lastWallFx.set(v.id, now)
    const side = res.wallSide
    const rx = v.projection.rx
    const rz = v.projection.rz
    // contact point sits on the barrier plane at the current track sample
    const pt = v.projection
    const wall = side > 0 ? this.track.wallRight[pt.index] : this.track.wallLeft[pt.index]
    const center = this.track.points[pt.index]
    const px = center.x + this.track.rx[pt.index] * side * (wall - 0.06)
    const pz = center.z + this.track.rz[pt.index] * side * (wall - 0.06)
    const py = center.y + 0.55

    const force = Math.max(0, res.wallImpact - 2.0)
    if (force > 0.2) {
      const speed = Math.max(1, Math.hypot(v.vx, v.vz))
      const forwardBias = v.vLong / speed
      const rightDot = rx * Math.cos(v.yaw) - rz * Math.sin(v.yaw)
      const wallZone: DamageZone = rightDot * side > 0 ? 'rightPanel' : 'leftPanel'
      let parts: Partial<DamageMap>
      if (forwardBias > 0.42) {
        // nose-first into the barrier
        parts = {
          frontBumper: Math.min(44, force * 2.2),
          engine: Math.min(24, force * 0.8),
          steering: Math.min(16, force * 0.42),
          suspension: Math.min(16, force * 0.42),
          windshield: Math.min(12, force * 0.32),
          tires: Math.min(6, force * 0.1),
        }
      } else if (forwardBias < -0.42) {
        // reversing into the barrier
        parts = {
          rearBumper: Math.min(42, force * 2.05),
          transmission: Math.min(22, force * 0.7),
          engine: Math.min(10, force * 0.2),
          suspension: Math.min(14, force * 0.34),
          tires: Math.min(8, force * 0.16),
        }
      } else {
        // sideways scrape along the wall
        parts = {
          [wallZone]: Math.min(36, force * 1.8),
          suspension: Math.min(15, force * 0.46),
          tires: Math.min(14, force * 0.38),
          steering: force > 6 ? Math.min(11, force * 0.2) : 0,
          [forwardBias > 0 ? 'frontBumper' : 'rearBumper']: Math.min(16, force * 0.48),
        }
      }
      this.applyVehicleDamage(v, parts, force)
    }

    const count = Math.round(clamp(res.wallImpact * 1.1, 4, 18))
    for (let k = 0; k < count; k++) {
      this.sparks.emit({
        x: px + (Math.random() - 0.5) * 0.5,
        y: py + (Math.random() - 0.5) * 0.5,
        z: pz + (Math.random() - 0.5) * 0.5,
        vx: v.vx * 0.45 - rx * side * (0.5 + Math.random() * 2.2) + (Math.random() - 0.5) * 3.4,
        vy: 0.8 + Math.random() * 3.4,
        vz: v.vz * 0.45 - rz * side * (0.5 + Math.random() * 2.2) + (Math.random() - 0.5) * 3.4,
        size: 0.045 + Math.random() * 0.065,
        growth: 0.3,
        life: 0.28 + Math.random() * 0.42,
        color: Math.random() > 0.35 ? this.sparkHot : this.sparkWhite,
        alpha: 1,
        gravity: -15,
        drag: 0.8,
        fadeIn: 0.01,
      })
    }
    for (let k = 0; k < 3; k++) {
      this.smoke.emit({
        x: px + (Math.random() - 0.5) * 0.4,
        y: py + 0.1,
        z: pz + (Math.random() - 0.5) * 0.4,
        vx: (Math.random() - 0.5) * 1.2 + v.vx * 0.15,
        vy: 0.4 + Math.random() * 0.8,
        vz: (Math.random() - 0.5) * 1.2 + v.vz * 0.15,
        size: 0.45 + Math.random() * 0.3,
        growth: 2.2,
        life: 0.5 + Math.random() * 0.4,
        color: this.smokeColor,
        alpha: 0.22,
        gravity: 0.3,
        drag: 1.4,
      })
    }
    if (v.isPlayer) {
      this.audio.collision(res.wallImpact)
      this.rig.impact(res.wallImpact * 0.5)
      this.collisionCooldown = 0.2
    } else if (v.pos.distanceTo(this.player.pos) < 22 && res.wallImpact > 6) {
      this.audio.collision(res.wallImpact * 0.35)
    }
  }

  /* ================================================================ */
  /* Visual effects                                                   */
  /* ================================================================ */

  private updateEffects(dt: number) {
    const p = this.player.pos
    for (let vi = 0; vi < this.vehicles.length; vi++) {
      const v = this.vehicles[vi]
      const acc = this.fxAcc[vi]
      const near = v.pos.distanceToSquared(p) < 105 * 105
      const speed = Math.abs(v.vLong)
      if (!near) {
        for (let w = 0; w < 4; w++) this.skid.add(vi * 4 + w, v.pos.x, v.pos.y, v.pos.z, 0.27, false)
        continue
      }

      const skidActive = speed > 2.4 && v.slip > 0.34 && !v.offTrack && v.surface !== 'kerb'
      for (let w = 0; w < 4; w++) {
        const side = w % 2 === 0 ? -1 : 1
        const front = w < 2
        const isRear = !front
        v.localToWorld(side * 0.82, 0.04, front ? 1.38 : -1.38, this.tmpA)
        const active = skidActive && isRear && v.surface === 'tarmac'
        this.skid.add(vi * 4 + w, this.tmpA.x, this.tmpA.y, this.tmpA.z, 0.27, active)
      }

      // tyre smoke on slide / wheelspin / lock-up
      const smokeRate = speed > 2 ? clamp((v.slip - 0.26) * 85, 0, 78) : 0
      acc.smoke += smokeRate * dt
      while (acc.smoke >= 1) {
        acc.smoke -= 1
        const side = Math.random() < 0.5 ? -1 : 1
        v.localToWorld(side * (0.72 + Math.random() * 0.16), 0.12, -1.42 + Math.random() * 0.2, this.tmpA)
        const emit: EmitOptions = {
          x: this.tmpA.x,
          y: this.tmpA.y,
          z: this.tmpA.z,
          vx: v.vx * 0.22 + (Math.random() - 0.5) * 1.5 - Math.cos(v.yaw) * side * 0.5,
          vy: 0.35 + Math.random() * 0.85,
          vz: v.vz * 0.22 + (Math.random() - 0.5) * 1.5 + Math.sin(v.yaw) * side * 0.5,
          size: 0.42 + Math.random() * 0.38,
          growth: 2.5 + Math.random() * 0.7,
          life: 0.7 + Math.random() * 0.65,
          color: this.smokeColor,
          alpha: 0.2 + Math.random() * 0.16 + Math.min(0.12, v.slip * 0.08),
          gravity: 0.42,
          drag: 1.15,
          fadeIn: 0.16,
        }
        this.smoke.emit(emit)
      }

      // dust, gravel and grass spray when off the tarmac
      if (v.offTrack && speed > 4) {
        const gravel = v.surface === 'gravel'
        acc.dust += clamp(speed * (gravel ? 1.4 : 0.9), 8, 54) * dt
        while (acc.dust >= 1) {
          acc.dust -= 1
          const side = Math.random() < 0.5 ? -1 : 1
          const front = Math.random() < 0.4
          v.localToWorld(side * (0.72 + Math.random() * 0.2), 0.1, front ? 1.38 : -1.38, this.tmpA)
          this.dust.emit({
            x: this.tmpA.x,
            y: this.tmpA.y + Math.random() * 0.2,
            z: this.tmpA.z,
            vx: v.vx * 0.25 + (Math.random() - 0.5) * 1.8,
            vy: 0.45 + Math.random() * 1.0,
            vz: v.vz * 0.25 + (Math.random() - 0.5) * 1.8,
            size: 0.5 + Math.random() * 0.4,
            growth: 2.8 + Math.random() * 0.6,
            life: 0.85 + Math.random() * 0.7,
            color: gravel ? this.dustGravel : this.dustGrass,
            alpha: 0.22 + Math.random() * 0.15,
            gravity: 0.18,
            drag: 0.85,
            fadeIn: 0.14,
          })
          if (gravel && Math.random() < 0.45) {
            for (let b = 0; b < 2; b++) {
              this.debris.emit({
                x: this.tmpA.x,
                y: this.tmpA.y + 0.1,
                z: this.tmpA.z,
                vx: v.vx * 0.35 + (Math.random() - 0.5) * 5.2,
                vy: 1.6 + Math.random() * 3.6,
                vz: v.vz * 0.35 + (Math.random() - 0.5) * 5.2,
                size: 0.06 + Math.random() * 0.08,
                growth: 0,
                life: 0.45 + Math.random() * 0.5,
                color: this.gravelBit,
                alpha: 0.95,
                gravity: -15,
                drag: 0.35,
                fadeIn: 0.02,
              })
            }
          }
        }
      }

      // exhaust pops on upshifts
      const prevGear = this.lastGear.get(v.id)
      if (prevGear != null && v.gear > prevGear && v.input.throttle > 0.45 && speed > 4) {
        this.emitExhaustPop(v, 1)
      }
      this.lastGear.set(v.id, v.gear)

      // nitro afterburner: twin violet jets with a cyan-hot core blasting out of the exhausts
      if (v.nitroActive) {
        acc.nitro += 230 * dt
        while (acc.nitro >= 1) {
          acc.nitro -= 1
          const side = Math.random() < 0.5 ? -1 : 1
          v.localToWorld(side * 0.24 + (Math.random() - 0.5) * 0.08, 0.42 + (Math.random() - 0.5) * 0.06, -2.5, this.tmpA)
          const back = 5 + Math.random() * 4
          const core = Math.random() < 0.38
          this.flame.emit({
            x: this.tmpA.x,
            y: this.tmpA.y,
            z: this.tmpA.z,
            vx: v.vx * 0.9 - Math.sin(v.yaw) * back + (Math.random() - 0.5) * 1.5,
            vy: 0.15 + Math.random() * 0.9,
            vz: v.vz * 0.9 - Math.cos(v.yaw) * back + (Math.random() - 0.5) * 1.5,
            size: (core ? 0.22 : 0.32) + Math.random() * 0.18,
            growth: 2.8,
            life: 0.11 + Math.random() * 0.15,
            color: core ? this.flameCyan : this.flameViolet,
            alpha: core ? 0.95 : 0.7,
            gravity: 0.4,
            drag: 2.4,
            fadeIn: 0.02,
          })
        }
      } else {
        acc.nitro = 0
      }

      // cooked engine: dark smoke pours out of the bonnet once it is badly damaged
      const engineWear = v.damage.zones.engine / 100
      if (engineWear > 0.28 && (speed > 2 || v.input.throttle > 0.3 || v.nitroActive)) {
        acc.engineSmoke += (engineWear - 0.24) * 52 * dt
        while (acc.engineSmoke >= 1) {
          acc.engineSmoke -= 1
          v.localToWorld((Math.random() - 0.5) * 0.55, 0.9, 0.78 + Math.random() * 0.4, this.tmpA)
          this.smoke.emit({
            x: this.tmpA.x,
            y: this.tmpA.y,
            z: this.tmpA.z,
            vx: v.vx * 0.32 - Math.sin(v.yaw) * (1.8 + Math.random() * 1.6) + (Math.random() - 0.5) * 0.9,
            vy: 0.65 + Math.random() * 0.95,
            vz: v.vz * 0.32 - Math.cos(v.yaw) * (1.8 + Math.random() * 1.6) + (Math.random() - 0.5) * 0.9,
            size: 0.24 + Math.random() * 0.18,
            growth: 2.7 + Math.random() * 0.8,
            life: 0.65 + Math.random() * 0.55,
            color: this.damageSmoke,
            alpha: 0.24 + engineWear * 0.24,
            gravity: 0.55,
            drag: 1.5,
            fadeIn: 0.14,
          })
        }
      } else {
        acc.engineSmoke = 0
      }

      // launch / idle exhaust haze for the player
      if (v.isPlayer && speed < 26 && v.input.throttle > 0.35) {
        acc.launch += dt * (v.burn * 34 + 5)
        while (acc.launch >= 1) {
          acc.launch -= 1
          const side = Math.random() < 0.5 ? -1 : 1
          v.localToWorld(side * 0.22, 0.4, -2.5, this.tmpA)
          this.smoke.emit({
            x: this.tmpA.x,
            y: this.tmpA.y,
            z: this.tmpA.z,
            vx: v.vx * 0.2 - Math.sin(v.yaw) * (1.2 + Math.random()) + (Math.random() - 0.5) * 0.6,
            vy: 0.25 + Math.random() * 0.45,
            vz: v.vz * 0.2 - Math.cos(v.yaw) * (1.2 + Math.random()) + (Math.random() - 0.5) * 0.6,
            size: 0.2 + Math.random() * 0.2,
            growth: 3.0,
            life: 0.45 + Math.random() * 0.45,
            color: this.exhaustSmoke,
            alpha: 0.16,
            gravity: 0.35,
            drag: 1.6,
            fadeIn: 0.15,
          })
        }
      }
    }
    this.skid.update()
  }

  private emitExhaustPop(v: Vehicle, power: number) {
    for (let k = 0; k < 5; k++) {
      const side = k % 2 === 0 ? -1 : 1
      v.localToWorld(side * 0.22, 0.4, -2.46, this.tmpA)
      const blue = k === 4
      this.flame.emit({
        x: this.tmpA.x,
        y: this.tmpA.y,
        z: this.tmpA.z,
        vx: v.vx * 0.55 - Math.sin(v.yaw) * (3.5 + Math.random() * 3) + (Math.random() - 0.5) * 0.8,
        vy: 0.25 + Math.random() * 0.5,
        vz: v.vz * 0.55 - Math.cos(v.yaw) * (3.5 + Math.random() * 3) + (Math.random() - 0.5) * 0.8,
        size: (blue ? 0.12 : 0.1) + Math.random() * 0.08,
        growth: 1.8,
        life: 0.06 + Math.random() * 0.07,
        color: blue ? this.flameBlue : this.flameOrange,
        alpha: 0.85 * power,
        gravity: 0.5,
        drag: 4.2,
        fadeIn: 0.01,
      })
    }
    v.localToWorld(-Math.sin(v.yaw) * 0.3, 0.45, -2.55, this.tmpA)
    for (let k = 0; k < 2; k++) {
      this.smoke.emit({
        x: this.tmpA.x + (Math.random() - 0.5) * 0.4,
        y: this.tmpA.y,
        z: this.tmpA.z + (Math.random() - 0.5) * 0.4,
        vx: v.vx * 0.3 - Math.sin(v.yaw) * 2 + (Math.random() - 0.5),
        vy: 0.4 + Math.random() * 0.4,
        vz: v.vz * 0.3 - Math.cos(v.yaw) * 2 + (Math.random() - 0.5),
        size: 0.2,
        growth: 2.6,
        life: 0.35 + Math.random() * 0.3,
        color: this.exhaustSmoke,
        alpha: 0.22,
        gravity: 0.4,
        drag: 1.8,
        fadeIn: 0.05,
      })
    }
  }

  private updateParticles(dt: number) {
    const camera = this.rig.camera
    const h = this.renderer.domElement.height
    this.smoke.update(dt, camera, h)
    this.dust.update(dt, camera, h)
    this.sparks.update(dt, camera, h)
    this.debris.update(dt, camera, h)
    this.flame.update(dt, camera, h)
  }

  private updateAudio(dt: number) {
    const p = this.player
    const running = this.phase === 'racing' || (this.phase === 'finished' && this.phaseTime < 2.2)
    const state: AudioState = {
      rpm: p.rpm,
      throttle: p.input.throttle,
      brake: p.input.brake,
      speedKmh: p.kmh,
      slip: p.slip,
      offTrack: p.offTrack,
      gear: p.gear,
      running,
    }
    this.audio.update(dt, state)
  }

  /* ================================================================ */
  /* Telemetry                                                        */
  /* ================================================================ */

  private emitEvent(kind: RaceEventKind, title: string, subtitle?: string, tone: RaceEvent['tone'] = 'neutral') {
    this.callbacks.onEvent({ id: ++this.eventSeq, kind, title, subtitle, tone })
  }

  private mapXY(x: number, z: number): [number, number] {
    const m = this.mapT
    return [m.ox + (x - m.minX) * m.scale, 100 - (m.oy + (z - m.minZ) * m.scale)]
  }

  private updateMapAndHud(dt: number) {
    const t = this.telemetry
    const p = this.player
    const L = this.track.length
    const laps = this.setup.laps
    const order = this.order.length ? this.order : this.computeOrder()
    const idx = order.indexOf(p)
    const ahead = idx > 0 ? order[idx - 1] : null
    const behind = idx >= 0 && idx < order.length - 1 ? order[idx + 1] : null

    t.phase = this.phase
    t.speedKmh = Math.max(0, p.kmh)
    t.gear = p.gear
    t.rpm = p.rpm
    t.throttle = p.input.throttle
    t.brake = p.input.brake
    t.steerInput = p.input.steer
    t.handbrake = p.handbrakeAmt
    t.nitro = p.nitro
    t.nitroActive = p.nitroActive
    t.lap = Math.min(laps, p.lap + 1)
    t.laps = laps
    t.completedLaps = p.lap
    t.position = p.position
    t.totalCars = this.vehicles.length
    t.raceTime = this.raceTime
    t.lapTime = this.phase === 'racing' ? Math.max(0, this.raceTime - p.lapStart) : 0
    t.lastLap = p.lastLap
    t.bestLap = p.bestLap
    t.sessionBest = this.sessionBest
    t.cameraMode = this.rig.mode
    t.offTrack = p.offTrack
    t.slip = p.slip
    t.wrongWay = this.phase === 'racing' && p.wrongWayTimer > 1.0
    t.topSpeed = p.topSpeed
    t.resetCooldown = p.resetCooldown
    t.damage.overall = p.damage.overall
    t.damage.repairing = this.repairFrom != null
    t.damage.repairProgress = this.repairFrom ? clamp(this.repairTimer / REPAIR_DURATION, 0, 1) : 0
    t.damage.hitSeq = this.damageHitSeq
    t.damage.hitStrength = this.damageHitStrength
    for (const zone of DAMAGE_ZONES) t.damage.zones[zone] = p.damage.zones[zone]
    t.finalLap = this.phase === 'racing' && p.lap === laps - 1
    t.goFlash = this.phase === 'racing' && this.raceTime < 0.95
    t.countdown = this.phase === 'countdown' ? (this.phaseTime < 1.65 ? 3 : this.phaseTime < 2.75 ? 2 : this.phaseTime < 3.85 ? 1 : 0) : 0

    if (ahead) {
      const gapM = ahead.totalDist - p.totalDist
      t.gapAheadSec = gapM / Math.max(18, Math.abs(p.vLong) * 0.9 + 8)
    } else {
      t.gapAheadSec = null
    }
    if (behind) {
      const gapM = p.totalDist - behind.totalDist
      t.gapBehindSec = gapM / Math.max(18, Math.abs(behind.vLong) * 0.9 + 8)
    } else {
      t.gapBehindSec = null
    }

    for (let i = 0; i < this.vehicles.length; i++) {
      const v = this.vehicles[i]
      const mc = t.mapCars[i]
      const [mx, my] = this.mapXY(v.pos.x, v.pos.z)
      mc.x = mx
      mc.y = my
      mc.finished = v.finished
      mc.isPlayer = v.isPlayer
    }
  }

  /* ================================================================ */
  /* Debug / testing helpers                                          */
  /* ================================================================ */

  /** QA helper: let an AI racecraft controller drive the player's car. */
  debugEnableAutopilot(sourceId = 'veloce') {
    const source = AI_DRIVERS.find((d) => d.id === sourceId) ?? AI_DRIVERS[0]
    const cfg: DriverConfig = { ...source, id: 'apex-auto', isPlayer: true, number: this.player.config.number }
    this.debugAi = new AIDriver(this.player, cfg, this.track, 'ace')
    this.debugAi.prepareRace('ace', 424242)
  }

  debugDisableAutopilot() {
    this.debugAi = null
  }

  /** Advance the simulation without waiting on render frames (used by automated QA and tuning). */
  debugAdvance(seconds: number, dt = 1 / 60) {
    const steps = Math.max(1, Math.round(seconds / dt))
    for (let i = 0; i < steps; i++) this.update(dt)
    return this.debugState()
  }

  /** Render a single composed frame after debugAdvance(). */
  debugRender(dt = 1 / 60) {
    this.postfx.render(dt, this.rig.camera)
  }

  /** Exposed for automated QA and tuning. */
  debugState() {
    return {
      phase: this.phase,
      paused: this.paused,
      raceTime: this.raceTime,
      phaseTime: this.phaseTime,
      player: {
        pos: this.player.pos.toArray(),
        s: this.player.s,
        lateral: this.player.lateral,
        speed: this.player.vLong,
        yaw: this.player.yaw,
        lap: this.player.lap,
        totalDist: this.player.totalDist,
        position: this.player.position,
        offTrack: this.player.offTrack,
        surface: this.player.surface,
        slip: this.player.slip,
        gear: this.player.gear,
        rpm: this.player.rpm,
        nitro: this.player.nitro,
        nitroActive: this.player.nitroActive,
        damage: { ...this.player.damage.zones },
        damageOverall: this.player.damage.overall,
        repairing: this.repairFrom != null,
        repairProgress: this.repairFrom ? clamp(this.repairTimer / REPAIR_DURATION, 0, 1) : 0,
      },
      cars: this.vehicles.map((v) => ({
        id: v.id,
        pos: v.pos.toArray(),
        speed: v.vLong,
        lap: v.lap,
        totalDist: v.totalDist,
        position: v.position,
        finished: v.finished,
        finishTime: v.finishTime,
        bestLap: v.bestLap,
        lateral: v.lateral,
        s: v.s,
      })),
      order: this.order.map((v) => v.id),
      qualityHigh: this.qualityHigh,
      pixelRatio: this.pixelRatio,
      drawCalls: this.renderer.info.render.calls,
      triangles: this.renderer.info.render.triangles,
    }
  }
}
