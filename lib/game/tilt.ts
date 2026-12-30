/**
 * Tilt steering for phones and tablets.
 *
 * The steering angle comes from the gravity vector expressed in the *current screen frame*,
 * so "tilt right = steer right" holds in portrait, both landscape directions and upside-down,
 * and can never invert when the device rotates. Gravity is an absolute reference: it does not
 * drift, so holding the device still holds a steady steering angle, and returning it to level
 * straightens the wheels again with no drift-correction state to go stale.
 *
 * Pipeline:
 *   deviceorientation (beta/gamma → gravity → roll in screen frame)
 *     → One Euro filter (jitter rejection at rest, low lag while tilting)
 *     → auto-zero neutral captured by a short hold at start / recalibration / rotation
 *     → dead zone → progressive response curve scaled by sensitivity
 *     → slew-limited output smoothing (once per animation frame)
 *
 * Platform orientation streams are already gyroscope-stabilised by the OS, so raw gyro rates
 * are intentionally not integrated on top — doing so double-counts fast movement and was the
 * source of the old overshoot and shakiness.
 */

const DEG = Math.PI / 180

/** Tilt that reaches full lock at the factory sensitivity (tiltSensitivity = 0.7). */
export const TILT_FULL_LOCK_DEG = 40
/** Factory sensitivity multiplier; the slider scales around this point. */
export const TILT_DEFAULT_SENSITIVITY = 0.7
/** Tilt inside this dead zone reads as centre. */
export const TILT_DEADZONE_DEG = 4
export const MIN_TILT_SENSITIVITY = 0.4
export const MAX_TILT_SENSITIVITY = 1.5

/** One Euro filter tuning for the roll signal (degrees). */
const ROLL_MIN_CUTOFF_HZ = 1.1
const ROLL_SPEED_COEFFICIENT = 0.45
const ROLL_RATE_CUTOFF_HZ = 1.0

/** Auto-zero hold length. */
const CALIBRATION_MS = 360
const CALIBRATION_MIN_SAMPLES = 5
const CALIBRATION_MAX_WAIT_MS = 1400

/** Output low-pass and slew limit (full scale per second). */
const OUTPUT_TAU_S = 0.055
const OUTPUT_MAX_SLEW = 5
const OUTPUT_EPSILON = 1e-4

/** Sensor liveness windows. */
const SENSOR_START_TIMEOUT_MS = 1600
const SENSOR_STALE_MS = 1600
/** A pause longer than this means the grip may have changed, so neutral is re-captured. */
const RESUME_RECALIBRATE_MS = 8000

export type TiltPermission = 'unknown' | 'granted' | 'denied' | 'unsupported'
export type TiltSensorState = 'idle' | 'waiting' | 'calibrating' | 'active' | 'unavailable'

export interface TiltSnapshot {
  state: TiltSensorState
  permission: TiltPermission
  /** Roll relative to the calibrated neutral, in degrees; positive = right side of the screen is down. */
  tiltDeg: number
  /** Steering command in the vehicle convention: -1..1, positive steers left. */
  steer: number
  /** Roll (degrees, right-positive) treated as straight ahead. */
  neutralDeg: number
  /** Tilt in degrees that reaches full lock at the current sensitivity. */
  fullLockDeg: number
  /** 0..1 progress of the auto-zero hold. */
  calibration: number
}

export function clampTiltSensitivity(value: number): number {
  return Math.min(MAX_TILT_SENSITIVITY, Math.max(MIN_TILT_SENSITIVITY, Number.isFinite(value) ? value : TILT_DEFAULT_SENSITIVITY))
}

/** Tilt needed for full lock at the given sensitivity; 40° at the factory 0.7×. */
export function fullLockDegFor(sensitivity: number): number {
  return TILT_FULL_LOCK_DEG / (clampTiltSensitivity(sensitivity) / TILT_DEFAULT_SENSITIVITY)
}

/* ------------------------------------------------------------------ */
/* Capability & permission                                             */
/* ------------------------------------------------------------------ */

interface PermissionGate {
  requestPermission?: () => Promise<string>
}

type WindowSensors = {
  DeviceOrientationEvent?: PermissionGate
  DeviceMotionEvent?: PermissionGate
}

export function tiltSupported(): boolean {
  return typeof window !== 'undefined' && typeof window.DeviceOrientationEvent !== 'undefined'
}

/** iOS 13+ gates motion sensors behind an explicit, gesture-bound permission request. */
export function tiltNeedsPermission(): boolean {
  if (typeof window === 'undefined') return false
  const gate = (window as unknown as WindowSensors).DeviceOrientationEvent
  return typeof gate?.requestPermission === 'function'
}

let permissionGranted = false
let pendingPermission: Promise<TiltPermission> | null = null

/**
 * Requests motion sensor access. MUST be called synchronously from a user gesture
 * (tap/click) — iOS rejects calls that happen after an await or a state update.
 * Concurrent callers share one in-flight request so a second call made outside the
 * gesture can never reject a prompt that is already showing.
 */
export function requestTiltPermission(): Promise<TiltPermission> {
  if (typeof window === 'undefined') return Promise.resolve('unsupported')
  const win = window as unknown as WindowSensors
  const orientation = win.DeviceOrientationEvent
  const motion = win.DeviceMotionEvent
  if (!orientation) return Promise.resolve('unsupported')
  if (permissionGranted) return Promise.resolve('granted')
  if (pendingPermission) return pendingPermission

  // Both prompts are kicked off synchronously inside the same gesture: iOS drops the second
  // request when it is only issued after awaiting the first.
  const orientationReq =
    typeof orientation.requestPermission === 'function' ? orientation.requestPermission() : Promise.resolve('granted')
  const motionReq = typeof motion?.requestPermission === 'function' ? motion.requestPermission() : Promise.resolve('granted')
  pendingPermission = Promise.all([orientationReq.catch(() => 'denied'), motionReq.catch(() => 'denied')])
    .then(([orientationResult]): TiltPermission => {
      if (orientationResult === 'granted') {
        permissionGranted = true
        return 'granted'
      }
      return 'denied'
    })
    .catch((): TiltPermission => 'denied')
    .finally(() => {
      pendingPermission = null
    })
  return pendingPermission
}

/* ------------------------------------------------------------------ */
/* Orientation maths                                                   */
/* ------------------------------------------------------------------ */

/** Screen rotation in degrees (0 / 90 / 180 / 270), matching the content compensation angle. */
export function screenAngle(): number {
  if (typeof window === 'undefined') return 0
  const modern = (screen as unknown as { orientation?: { angle?: number } }).orientation
  const legacy = (window as unknown as { orientation?: number }).orientation
  const raw = typeof modern?.angle === 'number' ? modern.angle : typeof legacy === 'number' ? legacy : 0
  return (((Math.round(raw / 90) * 90) % 360) + 360) % 360
}

/**
 * Roll (degrees) around the screen normal for a device orientation sample, expressed in the
 * current screen frame. Positive rolls the right-hand edge of the screen down.
 *
 * The gravity vector in device coordinates follows from the W3C rotation matrix as
 * g = (cosβ·sinγ, −sinβ, −cosβ·cosγ) and is then projected onto the screen's right/up axes.
 * Working from gravity (rather than raw beta/gamma) removes the gimbal ambiguity that makes
 * beta and gamma swap roles and flip sign between landscape-left and landscape-right.
 *
 * Returns NaN when the screen is nearly horizontal, where roll is undefined.
 */
export function tiltRollFromOrientation(betaDeg: number, gammaDeg: number, angle: number): number {
  const b = betaDeg * DEG
  const g = gammaDeg * DEG
  const gx = Math.cos(b) * Math.sin(g)
  const gy = -Math.sin(b)
  let right: number
  let up: number
  switch (angle) {
    case 90:
      // device rotated 90° CCW: the portrait right edge (device +X) is the top of the screen
      right = -gy
      up = gx
      break
    case 180:
      right = -gx
      up = -gy
      break
    case 270:
      right = gy
      up = -gx
      break
    default:
      right = gx
      up = gy
  }
  if (Math.hypot(right, up) < 0.25) return Number.NaN
  // At rest gravity points straight down the screen (up = -1, right = 0) → 0°
  return Math.atan2(right, -up) / DEG
}

/* ------------------------------------------------------------------ */
/* Steering response                                                   */
/* ------------------------------------------------------------------ */

/**
 * Maps a tilt angle (degrees from neutral, right-positive) to a steering command in the
 * vehicle convention (-1..1, positive = left). Smooth and continuous at the dead zone edge,
 * gentle around centre and progressively stronger toward full lock.
 */
export function steerFromTilt(tiltDeg: number, sensitivity: number = TILT_DEFAULT_SENSITIVITY): number {
  const magnitude = Math.abs(tiltDeg)
  if (magnitude <= TILT_DEADZONE_DEG) return 0
  const fullLock = Math.max(TILT_DEADZONE_DEG + 6, fullLockDegFor(sensitivity))
  const u = Math.min(1, (magnitude - TILT_DEADZONE_DEG) / (fullLock - TILT_DEADZONE_DEG))
  // Progressive rack: fine control around centre, full authority at the stop.
  const shaped = u * (0.6 + 0.4 * u)
  // The vehicle treats positive steer as a left turn; right tilt must steer right.
  return -Math.sign(tiltDeg) * shaped
}

/* ------------------------------------------------------------------ */
/* Signal processing                                                   */
/* ------------------------------------------------------------------ */

function smoothingAlpha(cutoffHz: number, dt: number) {
  const tau = 1 / (2 * Math.PI * cutoffHz)
  return 1 / (1 + tau / dt)
}

class LowPass {
  private y: number | null = null
  next(x: number, alpha: number) {
    this.y = this.y == null ? x : this.y + alpha * (x - this.y)
    return this.y
  }
  reset() {
    this.y = null
  }
}

/** One Euro filter: strong jitter rejection at rest, low lag during fast tilts. */
class OneEuroFilter {
  private value = new LowPass()
  private rate = new LowPass()
  private prev: number | null = null
  private minCutoffHz: number
  private speedCoefficient: number
  private rateCutoffHz: number

  constructor(minCutoffHz: number, speedCoefficient: number, rateCutoffHz: number) {
    this.minCutoffHz = minCutoffHz
    this.speedCoefficient = speedCoefficient
    this.rateCutoffHz = rateCutoffHz
  }

  next(x: number, dt: number) {
    const step = Math.max(0.001, dt)
    const dx = this.prev == null ? 0 : (x - this.prev) / step
    this.prev = x
    const rate = this.rate.next(dx, smoothingAlpha(this.rateCutoffHz, step))
    const cutoff = this.minCutoffHz + this.speedCoefficient * Math.abs(rate)
    return this.value.next(x, smoothingAlpha(cutoff, step))
  }

  reset() {
    this.value.reset()
    this.rate.reset()
    this.prev = null
  }
}

/**
 * Pure numerical core of tilt steering: filters the roll stream and shapes the smoothed
 * steering output. Kept free of DOM dependencies so the behaviour can be exercised in tests.
 */
export class TiltSteeringCore {
  private rollFilter = new OneEuroFilter(ROLL_MIN_CUTOFF_HZ, ROLL_SPEED_COEFFICIENT, ROLL_RATE_CUTOFF_HZ)
  private rollValue: number | null = null
  private steerValue = 0
  sensitivity = TILT_DEFAULT_SENSITIVITY

  /** Latest filtered roll in degrees (null until the first sample). */
  get filteredRoll(): number | null {
    return this.rollValue
  }

  get output(): number {
    return this.steerValue
  }

  reset() {
    this.rollFilter.reset()
    this.rollValue = null
    this.steerValue = 0
  }

  resetOutput() {
    this.steerValue = 0
  }

  /** Feed a raw gravity roll sample (degrees); dt is the time since the previous sample. */
  pushRoll(rollDeg: number, dt: number) {
    this.rollValue = this.rollFilter.next(rollDeg, dt)
  }

  /**
   * Advances the output smoothing by one animation frame. `tiltDeg` is the filtered roll
   * relative to neutral (null while calibrating or without sensor data → target centre).
   */
  step(tiltDeg: number | null, dt: number): number {
    const target = tiltDeg == null ? 0 : steerFromTilt(tiltDeg, this.sensitivity)
    const alpha = 1 - Math.exp(-dt / OUTPUT_TAU_S)
    const maxStep = OUTPUT_MAX_SLEW * dt
    const next = this.steerValue + Math.min(maxStep, Math.max(-maxStep, (target - this.steerValue) * alpha))
    this.steerValue = Math.min(1, Math.max(-1, next))
    if (Math.abs(this.steerValue) < OUTPUT_EPSILON) this.steerValue = 0
    return this.steerValue
  }
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b)
  return sorted[Math.floor(sorted.length / 2)]
}

/* ------------------------------------------------------------------ */
/* Engine                                                              */
/* ------------------------------------------------------------------ */

export class TiltEngine {
  private started = false
  private startedAt = 0
  private lastFrameAt = 0
  private raf = 0
  private listeners = new Set<(snapshot: TiltSnapshot) => void>()
  private stoppedAt = -Infinity

  private sensitivity = TILT_DEFAULT_SENSITIVITY
  private permission: TiltPermission = 'unknown'
  private angle = 0

  private core = new TiltSteeringCore()
  private hasSample = false
  private lastSampleAt = 0
  private lastOrientationAt = 0

  private neutral = 0
  private calibrated = false
  private calibratedAngle = 0
  private calibrating = false
  private calibrationStartedAt = 0
  private calibrationSamples: number[] = []

  /* ---------------- lifecycle ---------------- */

  start() {
    if (typeof window === 'undefined' || this.started) return
    const now = performance.now()
    this.started = true
    this.startedAt = now
    this.lastFrameAt = now
    this.angle = screenAngle()
    this.core.reset()
    this.hasSample = false
    this.lastSampleAt = 0
    this.lastOrientationAt = 0

    const gripIsStale = !this.calibrated || this.calibratedAngle !== this.angle || now - this.stoppedAt > RESUME_RECALIBRATE_MS
    if (gripIsStale) this.beginCalibration(now)

    window.addEventListener('deviceorientation', this.onOrientation)
    window.addEventListener('orientationchange', this.onLayoutChange)
    screen.orientation?.addEventListener?.('change', this.onLayoutChange)
    document.addEventListener('visibilitychange', this.onVisibility)
    this.raf = requestAnimationFrame(this.frame)
  }

  stop() {
    if (!this.started) return
    this.started = false
    cancelAnimationFrame(this.raf)
    this.raf = 0
    window.removeEventListener('deviceorientation', this.onOrientation)
    window.removeEventListener('orientationchange', this.onLayoutChange)
    screen.orientation?.removeEventListener?.('change', this.onLayoutChange)
    document.removeEventListener('visibilitychange', this.onVisibility)
    this.core.reset()
    this.hasSample = false
    this.calibrating = false
    this.calibrationSamples = []
    this.stoppedAt = performance.now()
  }

  setSensitivity(value: number) {
    this.sensitivity = clampTiltSensitivity(value)
    this.core.sensitivity = this.sensitivity
  }

  /** Records the outcome of a permission request so snapshots can report it. */
  notePermission(permission: TiltPermission) {
    this.permission = permission
  }

  /** Re-zeroes straight-ahead to the pose the device is being held in right now. */
  recalibrate() {
    if (!this.started) {
      this.calibrated = false
      return
    }
    this.beginCalibration(performance.now())
  }

  /** Forces the next active session to capture a fresh neutral (used when a new race starts). */
  invalidateCalibration() {
    this.calibrated = false
    if (this.started) this.beginCalibration(performance.now())
  }

  subscribe(listener: (snapshot: TiltSnapshot) => void) {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  getSnapshot(now = performance.now()): TiltSnapshot {
    let state: TiltSensorState = 'idle'
    if (this.started) {
      if (!this.hasSample) state = now - this.startedAt > SENSOR_START_TIMEOUT_MS ? 'unavailable' : 'waiting'
      else if (now - this.lastSampleAt > SENSOR_STALE_MS) state = 'unavailable'
      else if (this.calibrating) state = 'calibrating'
      else state = 'active'
    }
    const filtered = this.core.filteredRoll
    return {
      state,
      permission: this.permission,
      tiltDeg: filtered == null ? 0 : filtered - this.neutral,
      steer: this.core.output,
      neutralDeg: this.neutral,
      fullLockDeg: fullLockDegFor(this.sensitivity),
      calibration: this.calibrating
        ? Math.min(1, (now - this.calibrationStartedAt) / CALIBRATION_MS)
        : 1,
    }
  }

  /* ---------------- calibration ---------------- */

  private beginCalibration(now: number) {
    this.calibrating = true
    this.calibrationStartedAt = now
    this.calibrationSamples = []
  }

  private finishCalibration() {
    if (this.calibrationSamples.length === 0) return
    this.neutral = median(this.calibrationSamples)
    this.calibrated = true
    this.calibratedAngle = this.angle
    this.calibrating = false
    this.calibrationSamples = []
  }

  /* ---------------- sensor handlers ---------------- */

  private resetStream(now: number) {
    this.calibrated = false
    this.core.reset()
    this.hasSample = false
    this.lastSampleAt = 0
    this.lastOrientationAt = 0
    this.beginCalibration(now)
  }

  private onOrientation = (ev: DeviceOrientationEvent) => {
    if (!this.started) return
    const beta = ev.beta
    const gamma = ev.gamma
    if (beta == null || gamma == null || Number.isNaN(beta) || Number.isNaN(gamma)) return
    const now = performance.now()

    const angle = screenAngle()
    if (angle !== this.angle) {
      // The screen rotated under us: the roll axis moved, so restart from the new frame.
      this.angle = angle
      this.calibrated = false
      this.resetStream(now)
    }

    const rawRoll = tiltRollFromOrientation(beta, gamma, angle)
    if (Number.isNaN(rawRoll)) return
    this.permission = 'granted'

    const dt = this.lastOrientationAt ? Math.min(0.1, Math.max(0.004, (now - this.lastOrientationAt) / 1000)) : 1 / 60
    this.lastOrientationAt = now
    this.lastSampleAt = now
    this.hasSample = true

    this.core.pushRoll(rawRoll, dt)
    if (this.calibrating) {
      this.calibrationSamples.push(rawRoll)
      if (this.calibrationSamples.length > 240) this.calibrationSamples.shift()
    }
  }

  private onLayoutChange = () => {
    if (!this.started) return
    const angle = screenAngle()
    if (angle === this.angle) return
    this.angle = angle
    this.calibrated = false
    this.resetStream(performance.now())
  }

  private onVisibility = () => {
    if (!this.started || document.hidden) return
    // Returning from the background: sensor streams restart and the grip may have moved.
    this.resetStream(performance.now())
  }

  /* ---------------- frame loop ---------------- */

  private frame = (now: number) => {
    if (!this.started) return
    this.raf = requestAnimationFrame(this.frame)
    const dt = Math.min(0.05, Math.max(0.001, (now - this.lastFrameAt) / 1000))
    this.lastFrameAt = now

    if (this.calibrating) {
      const elapsed = now - this.calibrationStartedAt
      const enoughSamples = this.calibrationSamples.length >= CALIBRATION_MIN_SAMPLES
      if ((elapsed >= CALIBRATION_MS && enoughSamples) || (elapsed >= CALIBRATION_MAX_WAIT_MS && this.calibrationSamples.length > 0)) {
        this.finishCalibration()
      }
    }

    const filtered = this.core.filteredRoll
    const tilt = !this.calibrating && this.calibrated && this.hasSample && filtered != null ? filtered - this.neutral : null
    this.core.step(tilt, dt)

    if (this.listeners.size > 0) {
      const snapshot = this.getSnapshot(now)
      for (const listener of this.listeners) listener(snapshot)
    }
  }
}

/** App-wide singleton: one sensor session shared by the in-race controls and the settings preview. */
export const tiltEngine = new TiltEngine()
