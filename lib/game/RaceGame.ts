import * as THREE from 'three'
import { AIDriver } from './AIDriver'
import { RaceAudio } from './Audio'
import { CameraRig, type RigState } from './CameraRig'
import { createCarVisual } from './CarModel'
import {
  AI_DRIVERS,
  COUNTDOWN_DURATION,
  DIFFICULTY_META,
  DRIVERS,
  GO_FLASH_DURATION,
  clamp,
  countdownNumber,
  formatTime,
  gridSlotFor,
  lerp,
  type CameraMode,
  type DriverConfig,
  type GridPosition,
} from './config'
import {
  DEFAULT_CAR_ID,
  PLAYER_BASE_TUNING,
  getCar,
  getPaint,
  getPlayerConfig,
  getTrack,
  type CarCustomization,
  type TrackSpec,
} from './catalog'
import {
  GRAPHICS_PRESETS,
  type AudioSettings,
  type DrivingSettings,
  type GameSettings,
  type GraphicsSettings,
  type KeyBindings,
} from './settings'
import { InputManager, type DriveAction, type TouchKey } from './InputManager'
import { Environment } from './Environment'
import { ParticleSystem, type EmitOptions } from './Particles'
import { PostFX, detectSoftwareRenderer } from './PostFX'
import { ReflectionProbe } from './ReflectionProbe'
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
const AUTO_DRIVER_TUNING = { engineAccel: 14.25, maxSpeed: 87, maxKmh: 313, gripScale: 1.0, brakeScale: 1.0, steerRate: 4.5, reverseMax: 11 }

interface FxAccumulator {
  smoke: number
  dust: number
  launch: number
  exhaust: number
  spray: number
}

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
  private readonly probe: ReflectionProbe
  private probeEnabled = false
  private readonly probeFocus = new THREE.Vector3()
  private readonly audio = new RaceAudio()
  private readonly skid: SkidMarks
  private readonly smoke: ParticleSystem
  private readonly dust: ParticleSystem
  private readonly sparks: ParticleSystem
  private readonly debris: ParticleSystem
  private readonly flame: ParticleSystem
  private readonly spray: ParticleSystem

  setup!: RaceSetup
  phase: RacePhase = 'menu'
  paused = false
  private trackSpec: TrackSpec
  private playerCarId = DEFAULT_CAR_ID
  private playerPaintId = ''
  private playerCustom: CarCustomization = {}
  private playerCustomKey = ''
  private aiActive = true
  private readonly input = new InputManager((action) => this.handleDriveAction(action))
  private driving: DrivingSettings = {
    transmission: 'auto',
    abs: true,
    tractionControl: true,
    stabilityControl: true,
    steeringSensitivity: 1,
    steeringResponse: 1,
    brakeSensitivity: 1,
  }
  private gfx: GraphicsSettings = { ...GRAPHICS_PRESETS.high, preset: 'auto' }
  private autoQuality = true
  private fpsLimit = 0
  private fpsAcc = 0
  private aniso = 4
  private photoMode = false
  private mirrorEnabled = false
  private rearCam = new THREE.PerspectiveCamera(46, 2.6, 0.3, 700)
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
  private lastCountNumber = 0
  private clock = new THREE.Clock()
  private raf = 0
  private running = true

  private fxAcc: FxAccumulator[] = []
  private lastGear = new Map<string, number>()
  private lastWallFx = new Map<string, number>()
  private collisionCooldown = 0

  private qualityHigh: boolean
  private softwareGL: boolean
  private backgroundPaused = false
  private introShot = false
  private damage = 0
  private pixelRatio = 1
  private resizeW = 1
  private resizeH = 1
  private adaptiveTimer = 0
  private frameTimeAcc = 0
  private frameCount = 0
  private adaptiveStep = 0
  private adaptiveCooldown = 0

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
  private exhaustSmoke = new THREE.Color(0.2, 0.2, 0.21)
  private sprayMist = new THREE.Color(0.8, 0.86, 0.95)

  private tmpA = new THREE.Vector3()
  private tmpB = new THREE.Vector3()
  private tmpC = new THREE.Vector3()
  private circleA: THREE.Vector3[] = [new THREE.Vector3(), new THREE.Vector3()]
  private circleB: THREE.Vector3[] = [new THREE.Vector3(), new THREE.Vector3()]

  constructor(canvas: HTMLCanvasElement, callbacks: RaceCallbacks, options?: { trackId?: string }) {
    this.canvas = canvas
    this.callbacks = callbacks
    this.trackSpec = getTrack(options?.trackId)
    this.setup = {
      difficulty: 'pro',
      laps: 3,
      mode: 'race',
      carId: DEFAULT_CAR_ID,
      paintId: getCar(DEFAULT_CAR_ID).paints[0].id,
      custom: {},
      trackId: this.trackSpec.id,
      weather: 'clear',
      timeOfDay: 'golden',
      camera: 'CHASE',
      gridPosition: 'pole',
      assists: {
        transmission: 'auto',
        abs: true,
        tractionControl: true,
        stabilityControl: true,
        steeringSensitivity: 1,
        steeringResponse: 1,
        brakeSensitivity: 1,
      },
    }
    this.playerCarId = this.setup.carId
    this.playerPaintId = this.setup.paintId

    const coarse = typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches
    const cores = navigator.hardwareConcurrency ?? 8

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance',
      stencil: false,
    })
    this.softwareGL = detectSoftwareRenderer(this.renderer)
    // quality follows the GPU, not the window size — narrow desktop panes still get full detail
    this.qualityHigh = !this.softwareGL && (coarse ? cores >= 8 : cores >= 4)
    this.aniso = this.qualityHigh ? 8 : 4
    this.renderer.outputColorSpace = THREE.SRGBColorSpace
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping
    this.renderer.toneMappingExposure = 0.92

    this.scene = new THREE.Scene()
    this.track = new Track(this.trackSpec.points, this.trackSpec.scale)

    this.env = new Environment(this.scene, this.renderer, this.track, {
      high: this.qualityHigh,
      shadowSize: this.qualityHigh ? 2048 : 1024,
      treeBudget: this.qualityHigh ? 960 : 520,
    })
    this.scenery = buildTrackScenery(this.track, this.scene, this.qualityHigh ? 8 : 4)
    this.env.attachScenery(this.scenery)
    this.rig = new CameraRig(window.innerWidth / Math.max(1, window.innerHeight))

    // ---- create the player first, then six independent opponents ----
    const playerConfig = getPlayerConfig(this.playerCarId, this.playerPaintId, this.playerCustom)
    const playerVisual = createCarVisual(playerConfig, 8, { detail: 'full' })
    this.scene.add(playerVisual.root)
    this.player = new Vehicle(playerConfig, playerVisual, true)
    this.player.tuning = { ...AUTO_DRIVER_TUNING }
    this.vehicles.push(this.player)

    AI_DRIVERS.forEach((cfg, i) => {
      const visual = createCarVisual(cfg, this.qualityHigh ? 8 : 4, { detail: 'lite' })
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
    this.flame = new ParticleSystem(this.scene, 180, true, 1.1)
    this.spray = new ParticleSystem(this.scene, 460, false, 1.9)
    this.skid = new SkidMarks(this.scene, 1300)

    this.postfx = new PostFX(this.renderer, this.scene, this.rig.camera, this.qualityHigh)
    this.probe = new ReflectionProbe(this.qualityHigh ? 128 : 64, 0.35, this.rig.camera.far)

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
      raceMode: 'race',
      speedKmh: 0,
      gear: 1,
      rpm: 1100,
      redline: 8000,
      throttle: 0,
      brake: 0,
      nitro: 1,
      nitroActive: false,
      damage: 0,
      steerInput: 0,
      handbrake: 0,
      lap: 1,
      laps: this.setup.laps,
      completedLaps: 0,
      position: this.player.position,
      totalCars: this.vehicles.length,
      raceTime: 0,
      lapTime: 0,
      lastLap: null,
      bestLap: null,
      sessionBest: null,
      countdown: 0,
      goFlash: false,
      sector: 1,
      lastSector: null,
      bestSector: null,
      cameraMode: 'CHASE',
      offTrack: false,
      slip: 0,
      wrongWay: false,
      gapAheadSec: null,
      gapBehindSec: null,
      topSpeed: 0,
      resetCooldown: 0,
      finalLap: false,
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
    window.addEventListener('blur', this.onWindowBlur)
    document.addEventListener('visibilitychange', this.onVisibility)

    this.clock.start()
    this.raf = requestAnimationFrame(this.frame)
  }

  /* ================================================================ */
  /* Public controls                                                  */
  /* ================================================================ */

  getMenuInfo(): MenuInfo {
    return {
      trackId: this.trackSpec.id,
      trackName: this.trackSpec.name,
      trackSubtitle: this.trackSpec.subtitle,
      location: this.trackSpec.location,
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

  getTrackSpec(): TrackSpec {
    return this.trackSpec
  }

  getCameraMode(): CameraMode {
    return this.rig.mode
  }

  setCameraMode(mode: CameraMode) {
    this.rig.setMode(mode)
    this.telemetry.cameraMode = mode
  }

  enableAudio() {
    this.audio.unlock()
  }

  /** Subtle metallic tick for menu and button presses. */
  uiClick() {
    this.audio.uiClick()
  }

  /**
   * Plays the starter-motor + throttle-blip for the opening sequence. Returns false while the
   * audio graph is still locked by the browser's autoplay policy, so the caller can retry on
   * the first user gesture.
   */
  ignition(): boolean {
    this.audio.unlock()
    if (!this.audio.running) return false
    this.audio.ignition()
    return true
  }

  /** Drives the cinematic intro camera around the showcase car while the title sequence plays. */
  setIntroShot(on: boolean) {
    this.introShot = on
    this.rig.setIntroShot(on)
  }

  /** Ramps the showcase car's LED headlights, 0 = off, 1 = full brightness. */
  setHeadlightLevel(level: number) {
    const l = clamp(level, 0, 1)
    this.player.visual.setHeadlights(l * 1.9)
  }

  /**
   * Compiles shaders and draws the first full frame in async slices so the loading screen can
   * report genuine progress instead of a timer. Resolves when the first frame is on screen.
   */
  async warmUp(onProgress?: (fraction: number) => void) {
    const report = (f: number) => onProgress?.(clamp(f, 0, 1))
    const nextFrame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))
    report(0.08)
    await nextFrame()
    try {
      await this.renderer.compileAsync(this.scene, this.rig.camera)
    } catch {
      this.renderer.compile(this.scene, this.rig.camera)
    }
    report(0.55)
    await nextFrame()
    this.postfx.render(0.016, this.rig.camera)
    report(0.82)
    await nextFrame()
    this.update(0.016)
    this.postfx.render(0.016, this.rig.camera)
    report(1)
  }

  /* ---------------- car & showcase ---------------- */

  private applyPlayerCar(carId: string, paintId: string, custom?: CarCustomization): boolean {
    const car = getCar(carId)
    const paint = getPaint(car, paintId)
    const nextCustom = custom ?? {}
    const nextKey = JSON.stringify(nextCustom)
    if (this.playerCarId === car.id && this.playerPaintId === paint.id && this.playerCustomKey === nextKey) return false
    this.playerCarId = car.id
    this.playerPaintId = paint.id
    this.playerCustom = nextCustom
    this.playerCustomKey = nextKey
    const cfg = getPlayerConfig(car.id, paint.id, nextCustom)
    this.scene.remove(this.player.visual.root)
    this.player.visual = createCarVisual(cfg, this.aniso, { detail: 'full' })
    this.player.config = cfg
    this.scene.add(this.player.visual.root)
    this.applyProbeToVisual(this.player.visual.reflective)
    this.applyTunings(this.setup.difficulty)
    if (this.phase !== 'menu') this.player.visual.root.visible = true
    return true
  }

  /** Update the car displayed in the menu showcase (and the player car for the next race). */
  setShowcaseCar(carId: string, paintId: string, custom?: CarCustomization) {
    if (!this.applyPlayerCar(carId, paintId, custom)) return
    if (this.phase === 'menu') this.placeOnGrid()
  }

  /** Live atmosphere preview while browsing track / weather / time options. */
  setAtmosphere(weather: string, timeOfDay: string) {
    this.env.applyAtmosphere(timeOfDay, weather)
  }

  /* ---------------- settings application ---------------- */

  applySettings(s: GameSettings) {
    this.applyGraphics(s.graphics)
    this.applyDriving(s.driving)
    this.rig.cameraSensitivity = clamp(s.camera?.sensitivity ?? 1, 0.5, 2)
    this.setAudioVolumes(s.audio)
    this.setBindings(s.controls.bindings)
    this.input.setGamepadEnabled(s.controls.gamepadEnabled)
    this.mirrorEnabled = s.ui.rearViewMirror
  }

  applyGraphics(g: GraphicsSettings) {
    this.gfx = { ...g }
    this.autoQuality = g.preset === 'auto'
    this.adaptiveStep = 0
    this.adaptiveCooldown = 0
    this.fpsLimit = Math.max(0, g.fpsLimit)
    this.env.setReflections(g.reflections)
    this.env.setDrawDistance(g.drawDistance)
    this.syncPostFx()
    this.env.setExposureScale(g.exposure ?? 1)
    this.postfx.setBrightness(g.brightness ?? 1)
    this.postfx.setBloomScale(g.bloomIntensity ?? 1)
    this.syncProbe()
    const aniso = g.textureQuality === 'low' ? 1 : this.qualityHigh ? 8 : 4
    if (aniso !== this.aniso) {
      this.aniso = aniso
      this.scene.traverse((obj) => {
        const mesh = obj as THREE.Mesh
        if (!mesh.isMesh || !mesh.material) return
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
        for (const mat of mats) {
          for (const key of Object.keys(mat)) {
            const val = (mat as unknown as Record<string, unknown>)[key]
            if (val instanceof THREE.Texture) val.anisotropy = aniso
          }
          mat.needsUpdate = true
        }
      })
    }
    this.rig.camera.far = 1500 + 4700 * clamp(g.drawDistance, 0.4, 1.4)
    this.rig.camera.updateProjectionMatrix()
    this.probe.setFar(this.rig.camera.far)
    this.resize(this.resizeW, this.resizeH)
  }

  applyDriving(d: DrivingSettings) {
    this.driving = { ...d }
    this.player.steerResponse = clamp(d.steeringResponse ?? 1, 0.4, 2.5)
    this.player.assists = {
      abs: d.abs,
      tractionControl: d.tractionControl,
      stabilityControl: d.stabilityControl,
      transmission: d.transmission,
    }
  }

  setAudioVolumes(a: AudioSettings) {
    this.audio.setVolumes({
      master: a.master,
      engine: a.engine,
      fx: 1,
      ambient: a.ambient,
      tires: a.tires,
      collisions: a.collisions,
      music: a.music,
      musicMuted: a.musicMuted ?? false,
    })
  }

  setBindings(b: KeyBindings) {
    this.input.setBindings(b)
  }

  setMirrorEnabled(enabled: boolean) {
    this.mirrorEnabled = enabled
  }

  /* ---------------- photo mode ---------------- */

  setPhotoMode(on: boolean) {
    this.photoMode = on
    this.rig.setPhotoMode(on)
    this.audio.setPaused(on || this.paused)
    this.input.setSuspended(on || this.paused)
  }

  orbitPhoto(dYaw: number, dPitch: number) {
    this.rig.orbitPhoto(dYaw, dPitch)
  }

  zoomPhoto(delta: number) {
    this.rig.zoomPhoto(delta)
  }

  capturePhoto(): string | null {
    if (!this.photoMode) return null
    this.rig.update(0.016, 'racing', this.player, { speedNorm: 0 })
    this.env.update(0, this.phaseTime, this.player.pos, this.rig.camera)
    this.postfx.setMotionBlur(0)
    this.postfx.render(0, this.rig.camera)
    try {
      return this.renderer.domElement.toDataURL('image/png')
    } catch {
      return null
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
    this.audio.setMusicScene('race')
    this.photoMode = false
    this.rig.setPhotoMode(false)
    this.rig.photoMode = false
    this.setup = { ...setup, assists: { ...setup.assists } }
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
    this.lastCountNumber = 0
    this.collisionCooldown = 0
    this.damage = 0
    this.player.visual.setHeadlights(1.35)
    this.lastGear.clear()
    this.lastWallFx.clear()
    this.input.clear()
    this.input.setSuspended(false)

    this.aiActive = setup.mode === 'race' || setup.mode === 'career'
    if (!this.aiActive) this.setup.laps = 99
    this.applyPlayerCar(setup.carId, setup.paintId, setup.custom)
    this.applyDriving(setup.assists)
    this.env.applyAtmosphere(setup.timeOfDay, setup.weather)
    this.rig.setMode(setup.camera)
    this.telemetry.cameraMode = setup.camera
    this.applyTunings(setup.difficulty)
    this.placeOnGrid()

    for (const { vehicle } of this.ais) vehicle.visual.root.visible = this.aiActive
    if (this.aiActive) {
      // grid slots already assign every car its starting position (player slot from setup.gridPosition)
      this.ais.forEach(({ driver }, i) => {
        driver.prepareRace(setup.difficulty, 7001 + this.raceCounter * 131 + i * 977)
      })
    } else {
      // solo sessions start from pole with the grid hidden
      this.player.resetAt(this.track, 0)
      this.player.position = 1
    }
    this.scenery.setStartLights(0)
    this.skid.clear()
    this.lastOrderIds = this.computeOrder().map((v) => v.id)
    this.lastPlayerPosition = this.player.position
    this.rig.beginCountdown()
    this.rig.setMode(setup.camera)
    this.callbacks.onPhase('countdown')
  }

  restartRace() {
    this.startRace(this.setup)
  }

  quitToMenu() {
    this.paused = false
    this.photoMode = false
    this.rig.setPhotoMode(false)
    this.audio.setPaused(false)
    this.audio.setMusicScene('menu')
    this.callbacks.onPause?.(false)
    this.phase = 'menu'
    this.phaseTime = 0
    this.raceTime = 0
    this.results = null
    this.resultsShown = false
    this.scenery.setStartLights(0)
    this.skid.clear()
    this.input.setSuspended(true)
    for (const { vehicle } of this.ais) vehicle.visual.root.visible = true
    this.aiActive = true
    this.placeOnGrid()
    this.rig.setMode('CHASE')
    this.callbacks.onPhase('menu')
  }

  setPaused(paused: boolean) {
    if (this.phase !== 'racing' && this.phase !== 'countdown' && this.phase !== 'finished') return
    if (paused && this.phase === 'finished') return
    if (this.paused === paused) return
    if (paused && this.photoMode) {
      this.photoMode = false
      this.rig.setPhotoMode(false)
    }
    this.paused = paused
    this.audio.setPaused(paused)
    this.callbacks.onPause?.(paused)
    this.input.setSuspended(paused || this.photoMode)
    if (!paused) this.clock.getDelta()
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
    this.input.setTouch(key, pressed)
  }

  /** Analog steering from the steering wheel (touch drag or tilt, -1..1, null = released). */
  setTouchSteer(value: number | null) {
    this.input.setTouchSteer(value)
  }

  /** Skip the remaining countdown straight to green. */
  skipCountdown() {
    if (this.phase !== 'countdown' || this.paused) return
    this.dropGreen()
  }

  resize(width: number, height: number) {
    const w = Math.max(1, Math.floor(width))
    const h = Math.max(1, Math.floor(height))
    this.resizeW = w
    this.resizeH = h
    // 1.3× DPR keeps high-DPI displays crisp while capping the pixel count the post chain has to push
    const cap = this.qualityHigh ? 1.3 : 1.0
    const base = Math.min(window.devicePixelRatio || 1, cap)
    const dpr = Math.max(0.5, base * this.resolutionScale())
    this.pixelRatio = dpr
    this.renderer.setPixelRatio(dpr)
    this.renderer.setSize(w, h, false)
    this.postfx.setSize(w, h, dpr)
    this.rig.setAspect(w / h)
  }

  private resolutionScale() {
    const adaptive = this.autoQuality ? [1, 0.88, 0.78, 0.68, 0.56][Math.min(this.adaptiveStep, 4)] : 1
    const scale = adaptive * clamp(this.gfx.resolutionScale, 0.4, 1)
    return this.softwareGL ? Math.min(0.7, scale) : scale
  }

  dispose() {
    this.running = false
    cancelAnimationFrame(this.raf)
    window.removeEventListener('blur', this.onWindowBlur)
    document.removeEventListener('visibilitychange', this.onVisibility)
    this.input.dispose()
    this.audio.dispose()
    this.probe.dispose()
    // Do not force-lose the context: React may re-use the same canvas element on remount
    // (StrictMode double effects, track switches), and a lost context cannot render again.
    this.renderer.dispose()
  }

  /* ================================================================ */
  /* Setup helpers                                                    */
  /* ================================================================ */

  private applyTunings(difficulty: RaceSetup['difficulty']) {
    const d = DIFFICULTY_META[difficulty]
    const car = getCar(this.playerCarId)
    this.player.tuning = {
      engineAccel: PLAYER_BASE_TUNING.engineAccel * car.tuning.accel,
      maxSpeed: PLAYER_BASE_TUNING.maxSpeed * car.tuning.speed,
      maxKmh: PLAYER_BASE_TUNING.maxSpeed * car.tuning.speed * 3.6,
      gripScale: PLAYER_BASE_TUNING.gripScale * car.tuning.grip,
      brakeScale: PLAYER_BASE_TUNING.brakeScale * car.tuning.brake,
      steerRate: PLAYER_BASE_TUNING.steerRate * car.tuning.steer,
      reverseMax: 11,
    }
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

  /** Grid slot the player should take for the current session, honouring the chosen starting position. */
  private resolvePlayerSlot(): number {
    const total = this.vehicles.length
    // Championship rounds always run a qualification-based grid; other sessions use the selected slot.
    const pos: GridPosition = this.setup.mode === 'career' ? 'qualifying' : (this.setup.gridPosition ?? 'pole')
    return gridSlotFor(pos, total)
  }

  private placeOnGrid() {
    // the menu showcases only the selected car — rivals would block the camera when it pulls back
    const showcase = this.phase === 'menu'
    const total = this.vehicles.length
    const playerSlot = this.aiActive ? this.resolvePlayerSlot() : 0
    const aiSlots: number[] = []
    for (let slot = 0; slot < total; slot++) if (slot !== playerSlot) aiSlots.push(slot)
    this.ais.forEach(({ vehicle }, i) => {
      vehicle.resetAt(this.track, aiSlots[i] ?? Math.min(total - 1, i + 1))
      vehicle.visual.root.visible = !showcase
    })
    this.player.resetAt(this.track, playerSlot)
    this.order = this.computeOrder()
    this.order.forEach((v, i) => (v.position = i + 1))
    this.lastPlayerPosition = this.player.position
    this.lastOrderIds = this.order.map((v) => v.id)
    this.fxAcc = this.vehicles.map(() => ({ smoke: 0, dust: 0, launch: 0, exhaust: 0, spray: 0 }))
  }

  /* ---------------- dynamic reflection probe ---------------- */

  private applyProbeToVisual(materials: THREE.MeshStandardMaterial[]) {
    const tex = this.probeEnabled ? this.probe.texture : null
    for (const mat of materials) {
      if (mat.envMap === tex) continue
      mat.envMap = tex
      mat.needsUpdate = true
    }
  }

  /** Current auto-quality level: 0 = full, higher = progressively lighter post FX, shadows, then resolution. */
  private get adaptiveLevel() {
    return this.autoQuality ? this.adaptiveStep : 0
  }

  /**
   * Applies the effect chain for the current quality level. Under Auto, sustained low frame
   * rates step down the expensive passes (probe → AO → shadows → bloom/SMAA → resolution) in a
   * fixed order so the frame rate recovers without flickering passes on and off.
   */
  private syncPostFx() {
    const level = this.adaptiveLevel
    this.postfx.setOptions({
      ambientOcclusion: this.gfx.ambientOcclusion && level < 2,
      bloom: this.gfx.bloom && level < 3,
      antiAliasing: this.gfx.antiAliasing && level < 3,
    })
    const shadow: GraphicsSettings['shadowQuality'] =
      this.gfx.shadowQuality === 'high' && level >= 2 ? 'low' : this.gfx.shadowQuality
    this.env.setShadowQuality(shadow)
    this.syncProbe()
  }

  /** Switches the live cube probe on only when the GPU and quality tier can afford six extra faces. */
  private syncProbe() {
    const on = !this.softwareGL && this.qualityHigh && this.gfx.reflections === 'high' && this.adaptiveLevel < 1
    if (on === this.probeEnabled) return
    this.probeEnabled = on
    for (const v of this.vehicles) this.applyProbeToVisual(v.visual.reflective)
    // Puddles share the live cube probe so they reflect the stands, lights and cars around them.
    this.scenery.setPuddleEnvMap(on ? this.probe.texture : null)
    if (on) this.probe.markDirty()
  }

  private updateProbe(dt: number) {
    if (!this.probeEnabled) return
    const moving = this.phase === 'racing' && Math.abs(this.player.vLong) > 8
    this.probe.setInterval(moving ? 0.24 : 0.5)
    this.probeFocus.copy(this.player.pos)
    this.probeFocus.y += 1.15
    this.probe.update(dt, this.renderer, this.scene, this.probeFocus, [this.player.visual.root])
  }

  /* ================================================================ */
  /* Input                                                            */
  /* ================================================================ */

  private handleDriveAction(action: DriveAction) {
    if (this.paused || this.photoMode) return
    if (action === 'camera') {
      if (this.phase === 'racing' || this.phase === 'countdown' || this.phase === 'finished') this.cycleCamera()
    } else if (action === 'reset') {
      if (this.phase === 'racing') this.resetPlayer()
    } else if (action === 'shiftUp') {
      if (this.phase === 'racing' || this.phase === 'countdown') this.player.shift(1)
    } else if (action === 'shiftDown') {
      if (this.phase === 'racing' || this.phase === 'countdown') this.player.shift(-1)
    }
  }

  resetPlayer() {
    if (this.phase !== 'racing' || this.paused) return
    this.player.resetToTrack(this.track)
    this.emitEvent('reset', 'RETURNED TO TRACK', 'Stay on the black stuff', 'neutral')
  }

  private onWindowBlur = () => {
    this.input.clear()
  }

  private onVisibility = () => {
    if (document.hidden) {
      this.input.clear()
      if ((this.phase === 'racing' || this.phase === 'countdown') && !this.paused) {
        this.setPaused(true)
      }
    }
  }

  private readPlayerInput() {
    const s = this.input.sample({
      steeringSensitivity: this.driving.steeringSensitivity,
      brakeSensitivity: this.driving.brakeSensitivity,
    })
    this.player.input.throttle = s.throttle
    this.player.input.brake = s.brake
    this.player.input.steer = s.steer
    this.player.input.handbrake = this.phase === 'racing' ? s.handbrake : 0
    this.player.input.nitro = this.phase === 'racing' ? s.nitro : 0
  }

  /* ================================================================ */
  /* Frame loop                                                       */
  /* ================================================================ */

  /** Stops rendering the menu world while a full-screen overlay (garage viewer) covers the canvas. */
  setBackgroundPaused(paused: boolean) {
    this.backgroundPaused = paused
  }

  private frame = () => {
    if (!this.running) return
    this.raf = requestAnimationFrame(this.frame)
    const rawDt = this.clock.getDelta()
    if (this.backgroundPaused && this.phase === 'menu') return
    let dt = Math.min(0.05, Math.max(0.0001, rawDt))
    if (this.fpsLimit > 0) {
      this.fpsAcc += rawDt
      if (this.fpsAcc < 1 / this.fpsLimit - 0.0005) return
      dt = Math.min(0.05, Math.max(0.001, this.fpsAcc))
      this.fpsAcc = 0
    }
    if (this.paused) {
      this.postfx.setBoost(0)
      this.postfx.render(0, this.rig.camera)
      return
    }
    if (this.photoMode) {
      this.rig.update(dt, this.phase === 'finished' ? 'finished' : 'racing', this.player, { speedNorm: 0 })
      this.env.update(dt, this.phaseTime, this.player.pos, this.rig.camera)
      this.updateParticles(dt)
      this.postfx.setMotionBlur(0)
      this.postfx.setBoost(0)
      this.postfx.setRain(this.env.rainAmount)
      this.postfx.render(dt, this.rig.camera)
      return
    }
    this.update(dt)
    this.updateProbe(dt)
    const speedNorm = clamp(Math.abs(this.player.vLong) / this.player.tuning.maxSpeed, 0, 1)
    const blurStrength = clamp(this.gfx.motionBlurStrength ?? 1, 0, 1.5)
    // Subtle radial speed blur while boosting, even when the optional high-speed blur is off.
    const boostBlur = this.phase === 'racing' ? this.player.boost * 0.16 : 0
    this.postfx.setMotionBlur(
      this.phase === 'racing'
        ? Math.max(this.gfx.motionBlur ? speedNorm * speedNorm * 0.95 * blurStrength : 0, boostBlur)
        : 0,
    )
    this.postfx.setBoost(this.phase === 'racing' || this.phase === 'countdown' ? this.player.boost : 0)
    this.postfx.setRain(this.env.rainAmount)
    this.postfx.render(dt, this.rig.camera)
    if (this.mirrorEnabled && (this.phase === 'racing' || this.phase === 'countdown')) this.renderMirror()
    this.trackPerformance(rawDt)
  }

  /** Optional rear-view mirror, drawn as a scissored pass on the main canvas. */
  private renderMirror() {
    const r = this.renderer
    const cw = this.canvas.clientWidth
    const ch = this.canvas.clientHeight
    if (cw < 40 || ch < 40) return
    const mw = Math.round(cw * (cw < 720 ? 0.36 : 0.2))
    const mh = Math.round(mw / 2.6)
    const mx = Math.round((cw - mw) / 2)
    const topPx = Math.round(ch * 0.026)
    const my = ch - mh - topPx
    const p = this.player
    p.localToWorld(0, 1.06, -0.35, this.tmpA)
    this.rearCam.position.copy(this.tmpA)
    this.rearCam.up.set(0, 1, 0)
    p.localToWorld(0, 0.85, -16, this.tmpB)
    this.rearCam.lookAt(this.tmpB)
    this.rearCam.aspect = mw / mh
    this.rearCam.updateProjectionMatrix()
    r.setScissorTest(true)
    r.setViewport(mx, my, mw, mh)
    r.setScissor(mx, my, mw, mh)
    r.clearDepth()
    r.render(this.scene, this.rearCam)
    r.setScissorTest(false)
    r.setViewport(0, 0, cw, ch)
  }

  private trackPerformance(rawDt: number) {
    if (this.adaptiveCooldown > 0) this.adaptiveCooldown = Math.max(0, this.adaptiveCooldown - rawDt)
    if (this.phase !== 'racing' || !this.autoQuality) {
      this.adaptiveTimer = 0
      this.frameTimeAcc = 0
      this.frameCount = 0
      return
    }
    this.frameTimeAcc += rawDt
    this.frameCount++
    this.adaptiveTimer += rawDt
    if (this.adaptiveTimer > 2.2) {
      const avg = this.frameTimeAcc / Math.max(1, this.frameCount)
      if (avg > 1 / 46 && this.adaptiveStep < 4) {
        // step down in a fixed order: probe → AO → shadow detail → bloom/SMAA → resolution
        this.adaptiveStep++
        this.adaptiveCooldown = 5
        this.syncPostFx()
        this.resize(this.resizeW, this.resizeH)
      } else if (avg < 1 / 61 && this.adaptiveStep > 0 && this.adaptiveCooldown <= 0) {
        // only climb back when there is real headroom, so quality stays steady on borderline GPUs
        this.adaptiveStep--
        this.adaptiveCooldown = 10
        this.syncPostFx()
        this.resize(this.resizeW, this.resizeH)
      }
      this.adaptiveTimer = 0
      this.frameTimeAcc = 0
      this.frameCount = 0
    }
  }

  private update(dt: number) {
    this.audio.setRain(this.env.rainAmount)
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
    this.audio.setMusicScene('menu')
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
    if (this.aiActive) {
      this.ais.forEach(({ vehicle }) => {
        vehicle.input.throttle = 0
        vehicle.input.brake = 1
        vehicle.input.steer = 0
        vehicle.input.handbrake = 1
      })
    }
    for (const v of this.vehicles) {
      if (v.isPlayer || this.aiActive) v.step(dt, this.track, true)
    }

    // short 3 · 2 · 1 countdown straight to green — no lights-out ceremony
    const countNum = countdownNumber(t)
    if (countNum !== this.lastCountNumber) {
      this.lastCountNumber = countNum
      if (countNum > 0) this.audio.beep(countNum === 1 ? 620 : 520, 0.12, 0.17)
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
    this.audio.beep(880, 0.36, 0.24, 'triangle')
    this.audio.chime([660, 880], 0.05, 0.1)
    for (const v of this.vehicles) {
      v.lapStart = 0
      v.sector = 0
      v.sectorStart = 0
      v.input.handbrake = 0
    }
    this.accumulator = 0
    this.lastOrderIds = this.computeOrder().map((v) => v.id)
    this.lastPlayerPosition = this.player.position
    this.clock.getDelta()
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
      if (this.aiActive) {
        const ctx = { player: this.player, vehicles: this.vehicles, raceTime: this.aiClock, greenTime: 0 }
        for (const ai of this.ais) ai.driver.update(step, ctx)
      }
      if (this.phase === 'finished') this.finishedAutopilot(step)

      for (const v of this.vehicles) {
        if (!v.isPlayer && !this.aiActive) continue
        const res = v.step(step, this.track, false)
        if (res.wallImpact > 2.6) this.onWallImpact(v, res)
      }
      if (this.aiActive) this.resolveCarCollisions()
      if (this.phase === 'racing') {
        this.processLapLogic()
        this.processSectors()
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
      boost: this.player.boost,
    })
    this.env.update(dt, this.phaseTime, this.player.pos, this.rig.camera)
    this.updateParticles(dt)
    this.updateAudio(dt)
    this.updateMapAndHud(dt)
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
        v.sectorStart = this.raceTime
        v.sector = 0
        v.lap += 1
        v.lastLap = lapTime
        v.lapTimes.push(lapTime)
        const prevBest = v.bestLap
        if (prevBest == null || lapTime < prevBest) v.bestLap = lapTime
        if (v === this.player) this.callbacks.onLap?.(v.lap, lapTime, prevBest == null || lapTime < prevBest)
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

  /** Three timing sectors per lap; splits are stored per car and surfaced in telemetry/HUD. */
  private processSectors() {
    const L = this.track.length
    const sectorLen = L / 3
    for (const v of this.vehicles) {
      if (v.finished) continue
      const lapDist = v.totalDist - v.lap * L
      if (lapDist <= 0) continue
      const idx = Math.min(2, Math.floor(lapDist / sectorLen))
      while (v.sector < idx) {
        const sIdx = v.sector
        const split = Math.max(0, this.raceTime - v.sectorStart)
        v.lastSectors[sIdx] = split
        const prevBest = v.bestSectors[sIdx]
        const isBest = prevBest == null || split < prevBest
        if (isBest) v.bestSectors[sIdx] = split
        v.sectorStart = this.raceTime
        v.sector = sIdx + 1
        // S3 lands with the lap time, so only S1/S2 get a live pop-up
        if (v === this.player && sIdx < 2 && this.raceTime > 3 && split > 1) {
          this.emitEvent(
            'sector',
            `S${sIdx + 1} · ${formatTime(split)}`,
            prevBest != null && isBest ? 'PERSONAL BEST SECTOR' : undefined,
            prevBest != null && isBest ? 'good' : 'neutral',
          )
        }
      }
    }
  }

  private computeOrder() {
    if (!this.aiActive) return [this.player]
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
        this.audio.crowdCheer(0.6 + Math.min(0.5, gained * 0.2))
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
    this.results = this.computeResults(order)
    this.audio.finishFanfare()
    this.audio.crowdCheer(1.25)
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
    const car = getCar(this.playerCarId)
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
      setup: { ...this.setup, assists: { ...this.setup.assists } },
      playerLaps: [...this.player.lapTimes],
      trackId: this.trackSpec.id,
      trackName: this.trackSpec.name,
      trackLocation: this.trackSpec.location,
      mode: this.setup.mode,
      carName: car.name,
      carManufacturer: car.manufacturer,
      totalCars: rows.length,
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

  private onCarImpact(a: Vehicle, b: Vehicle, approach: number, cx: number, cz: number) {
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
        this.damage = clamp(this.damage + approach * 0.018, 0, 1)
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
      this.damage = clamp(this.damage + res.wallImpact * 0.011, 0, 1)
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
      if (!v.isPlayer && !this.aiActive) continue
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

      // rain: rooster tail of mist thrown off the rear tyres on the wet surface
      const rainWet = this.env.rainAmount
      if (rainWet > 0.05 && speed > 8 && !v.offTrack) {
        acc.spray += clamp(speed * 1.8, 6, 70) * rainWet * dt
        while (acc.spray >= 1) {
          acc.spray -= 1
          const side = Math.random() < 0.5 ? -1 : 1
          v.localToWorld(side * (0.78 + Math.random() * 0.14), 0.12, -1.5, this.tmpA)
          this.spray.emit({
            x: this.tmpA.x,
            y: this.tmpA.y,
            z: this.tmpA.z,
            vx: v.vx * 0.34 + (Math.random() - 0.5) * 1.3 - Math.cos(v.yaw) * side * 0.4,
            vy: 0.5 + Math.random() * 1.1,
            vz: v.vz * 0.34 + (Math.random() - 0.5) * 1.3 + Math.sin(v.yaw) * side * 0.4,
            size: 0.26 + Math.random() * 0.26,
            growth: 2.5 + Math.random() * 0.6,
            life: 0.3 + Math.random() * 0.42,
            color: this.sprayMist,
            alpha: 0.13 + Math.random() * 0.14,
            gravity: 0.3,
            drag: 1.15,
            fadeIn: 0.14,
          })
        }
      } else if (acc.spray > 0) {
        acc.spray = 0
      }

      // exhaust pops on upshifts
      const prevGear = this.lastGear.get(v.id)
      if (prevGear != null && v.gear > prevGear && v.input.throttle > 0.45 && speed > 4) {
        this.emitExhaustPop(v, 1)
      }
      this.lastGear.set(v.id, v.gear)

      // nitro boost flames: twin blue-orange afterburner plume plus heat haze
      if (v.isPlayer && v.boost > 0.04) {
        acc.exhaust += dt * 58 * v.boost
        while (acc.exhaust >= 1) {
          acc.exhaust -= 1
          for (let k = 0; k < 2; k++) {
            const side = k === 0 ? -1 : 1
            v.localToWorld(side * 0.22, 0.4, -2.48, this.tmpA)
            const core = Math.random() < 0.45
            this.flame.emit({
              x: this.tmpA.x,
              y: this.tmpA.y,
              z: this.tmpA.z,
              vx: v.vx * 0.5 - Math.sin(v.yaw) * (4.2 + Math.random() * 4.5) + (Math.random() - 0.5) * 0.7,
              vy: 0.2 + Math.random() * 0.5,
              vz: v.vz * 0.5 - Math.cos(v.yaw) * (4.2 + Math.random() * 4.5) + (Math.random() - 0.5) * 0.7,
              size: (core ? 0.16 : 0.13) + Math.random() * 0.1,
              growth: 1.9,
              life: 0.07 + Math.random() * 0.09,
              color: core ? this.flameBlue : this.flameOrange,
              alpha: (0.7 + Math.random() * 0.25) * v.boost,
              gravity: 0.5,
              drag: 4.0,
              fadeIn: 0.01,
            })
          }
          if (Math.random() < 0.35) {
            const side = Math.random() < 0.5 ? -1 : 1
            v.localToWorld(side * 0.22, 0.42, -2.65, this.tmpA)
            this.smoke.emit({
              x: this.tmpA.x,
              y: this.tmpA.y,
              z: this.tmpA.z,
              vx: v.vx * 0.32 - Math.sin(v.yaw) * 2.4 + (Math.random() - 0.5) * 0.8,
              vy: 0.35 + Math.random() * 0.5,
              vz: v.vz * 0.32 - Math.cos(v.yaw) * 2.4 + (Math.random() - 0.5) * 0.8,
              size: 0.22 + Math.random() * 0.16,
              growth: 2.4,
              life: 0.32 + Math.random() * 0.3,
              color: this.exhaustSmoke,
              alpha: 0.16 + Math.random() * 0.08,
              gravity: 0.35,
              drag: 1.8,
              fadeIn: 0.06,
            })
          }
        }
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
    this.spray.update(dt, camera, h)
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
    const laps = this.aiActive ? this.setup.laps : 0
    const order = this.order.length ? this.order : this.computeOrder()
    const idx = order.indexOf(p)
    const ahead = idx > 0 ? order[idx - 1] : null
    const behind = idx >= 0 && idx < order.length - 1 ? order[idx + 1] : null

    t.phase = this.phase
    t.raceMode = this.setup.mode
    t.speedKmh = Math.max(0, p.kmh)
    t.gear = p.gear
    t.rpm = p.rpm
    t.throttle = p.input.throttle
    t.brake = p.input.brake
    t.nitro = p.nitro
    t.nitroActive = p.nitroActive
    t.damage = this.damage
    t.steerInput = p.input.steer
    t.handbrake = p.handbrakeAmt
    t.lap = laps > 0 ? Math.min(laps, p.lap + 1) : p.lap + 1
    t.laps = laps
    t.completedLaps = p.lap
    t.position = p.position
    t.totalCars = this.aiActive ? this.vehicles.length : 1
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
    t.finalLap = this.aiActive && this.phase === 'racing' && p.lap === laps - 1
    t.goFlash = this.phase === 'racing' && this.raceTime < GO_FLASH_DURATION
    t.countdown = this.phase === 'countdown' ? countdownNumber(this.phaseTime) : 0
    const curSector = Math.min(2, p.sector)
    t.sector = curSector + 1
    t.lastSector = curSector > 0 ? p.lastSectors[curSector - 1] : null
    t.bestSector = curSector > 0 ? p.bestSectors[curSector - 1] : null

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
        steer: this.player.steer,
        yawRate: this.player.yawRate,
        input: { ...this.player.input },
        sector: this.player.sector,
        lastSectors: [...this.player.lastSectors],
      },
      camera: {
        pos: this.rig.camera.position.toArray(),
        fov: this.rig.camera.fov,
      },
      adaptiveStep: this.adaptiveStep,
      autoQuality: this.autoQuality,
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
