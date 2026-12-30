/**
 * Motion-based steering for phones and tablets.
 *
 * The steering angle is derived from the gravity vector expressed in the *current screen
 * frame*, so "tilt right = steer right" holds identically in portrait, both landscape
 * directions and upside-down, and can never invert when the device rotates.
 *
 * Pipeline:
 *   deviceorientation (beta/gamma → gravity → roll) ──► One Euro filter ─┐
 *                                                                         ├─► complementary fusion ─► curve → slew-limited steer
 *   devicemotion (rotationRate.alpha → gyro rate) ───────────────────────┘
 *
 * The gyroscope carries fast rotations between (or in place of) slow orientation events, and
 * is only trusted once its sign has been confirmed against the gravity signal. A short
 * auto-zero hold at start-up, on recalibration and on screen rotation captures the player's
 * natural grip as neutral. A tiny bias trim inside the steering dead zone absorbs sensor
 * drift without ever erasing an intentional input.
 */

const DEG = Math.PI / 180
const STORAGE_KEY = 'apex.tilt.v1'

/** Tilt needed for full lock at 1.0× sensitivity. */
export const TILT_FULL_LOCK_DEG = 22
/** Tilt inside this dead zone is centre. */
const DEADZONE_DEG = 1.5
/** Length of the auto-zero hold that averages the resting grip pose. */
const CALIBRATION_MS = 420
/** Bias trim only acts inside the dead zone so a held corner is never straightened out. */
const REST_BAND_DEG = 2.2
const REST_TRIM_DEG_S = 0.9
const GRAVITY_STALE_MS = 600
const MOTION_STALE_MS = 220
const GYRO_LIMIT_DEG_S = 720
const OUT_TAU_S = 0.04
const OUT_MAX_SLEW = 10
const MIN_SENSITIVITY = 0.4
const MAX_SENSITIVITY = 2.5

export type TiltPermission = 'unknown' | 'granted' | 'denied' | 'unsupported'
export type TiltSensorState = 'idle' | 'waiting' | 'calibrating' | 'active' | 'unavailable'

export interface TiltSnapshot {
  state: TiltSensorState
  permission: TiltPermission
  /** Fused roll relative to the calibrated neutral, in degrees; positive = right side of the screen is down. */
  tiltDeg: number
  /** Steering command in the vehicle convention: -1..1, positive steers left. */
  steer: number
  /** Roll (degrees, right-positive) treated as straight ahead. */
  neutralDeg: number
  /** True while the gyroscope is contributing to the fused angle. */
  gyro: boolean
  /** Tilt in degrees that reaches full lock at the current sensitivity. */
  fullLockDeg: number
  /** 0..1 progress of the auto-zero hold. */
  calibration: number
}

function clamp(v: number, min: number, max: number) {
  return Math.min(max, Math.max(min, v))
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
  return (
    typeof window !== 'undefined' &&
    (typeof window.DeviceOrientationEvent !== 'undefined' || typeof window.DeviceMotionEvent !== 'undefined')
  )
}

/** iOS 13+ gates motion sensors behind an explicit, gesture-bound permission request. */
export function tiltNeedsPermission(): boolean {
  if (typeof window === 'undefined') return false
  const gate = (window as unknown as WindowSensors).DeviceOrientationEvent
  return typeof gate?.requestPermission === 'function'
}

/**
 * Requests motion sensor access. MUST be called synchronously from a user gesture
 * (tap/click) — iOS rejects calls that happen after an await or a state update.
 */
export async function requestTiltPermission(): Promise<TiltPermission> {
  if (typeof window === 'undefined') return 'unsupported'
  const win = window as unknown as WindowSensors
  const orientation = win.DeviceOrientationEvent
  const motion = win.DeviceMotionEvent
  if (!orientation && !motion) return 'unsupported'
  try {
    // Both prompts are kicked off inside the same gesture: iOS drops the second request
    // when it is only issued after awaiting the first.
    const orientationReq =
      typeof orientation?.requestPermission === 'function' ? orientation.requestPermission() : Promise.resolve('granted')
    const motionReq = typeof motion?.requestPermission === 'function' ? motion.requestPermission() : Promise.resolve('granted')
    const [orientationResult] = await Promise.all([
      orientationReq.catch(() => 'denied'),
      motionReq.catch(() => 'denied'),
    ])
    return orientationResult === 'granted' ? 'granted' : 'denied'
  } catch {
    return 'denied'
  }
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
/* Filters                                                             */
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
  constructor(
    private minCutoffHz: number,
    private speedCoefficient: number,
    private rateCutoffHz = 1.4,
  ) {}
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

/* ------------------------------------------------------------------ */
/* Engine                                                              */
/* ------------------------------------------------------------------ */

class TiltEngine {
  private started = false
  private startedAt = 0
  private frameAt = 0
  private raf = 0
  private listeners = new Set<(snapshot: TiltSnapshot) => void>()

  private sensitivity = 1
  private permission: TiltPermission = 'unknown'
  private angle = 0

  // sensor fusion
  private gravityFilter = new OneEuroFilter(0.9, 0.075, 1.4)
  private roll: number | null = null
  private rawGravityRoll: number | null = null
  private lastOrientationAt = 0
  private lastMotionAt = 0
  private gyroRawRight = 0
  private gyroRate = 0
  private gyroSign = 1
  private gyroTrusted = false
  private gyroEvidence = 0
  private gyroEvidenceCount = 0

  // calibration
  private neutral = 0
  private calibrating = false
  private calibrationStartedAt = 0
  private calibrationSum = 0
  private calibrationCount = 0
  private restTime = 0

  // output
  private steer = 0

  /* ---------------- lifecycle ---------------- */

  start() {
    if (typeof window === 'undefined' || this.started) return
    const now = performance.now()
    this.started = true
    this.startedAt = now
    this.frameAt = now
    this.angle = screenAngle()
    this.resetFusion()
    this.readStoredNeutral()
    this.beginCalibration(now)
    window.addEventListener('deviceorientation', this.onOrientation)
    window.addEventListener('devicemotion', this.onMotion)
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
    window.removeEventListener('devicemotion', this.onMotion)
    window.removeEventListener('orientationchange', this.onLayoutChange)
    screen.orientation?.removeEventListener?.('change', this.onLayoutChange)
    document.removeEventListener('visibilitychange', this.onVisibility)
    this.roll = null
    this.calibrating = false
    this.steer = 0
  }

  setSensitivity(value: number) {
    this.sensitivity = clamp(Number.isFinite(value) ? value : 1, MIN_SENSITIVITY, MAX_SENSITIVITY)
  }

  /** Records the outcome of a permission request so snapshots can report it. */
  notePermission(permission: TiltPermission) {
    this.permission = permission
  }

  /** Re-zeroes straight-ahead to the pose the device is being held in right now. */
  recalibrate() {
    if (!this.started) return
    this.beginCalibration(performance.now())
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
      if (this.roll == null) state = now - this.startedAt > 1500 ? 'unavailable' : 'waiting'
      else if (this.calibrating) state = 'calibrating'
      else state = 'active'
    }
    return {
      state,
      permission: this.permission,
      tiltDeg: this.roll == null ? 0 : this.roll - this.neutral,
      steer: this.steer,
      neutralDeg: this.neutral,
      gyro: this.gyroTrusted && this.hasFreshGyro(now),
      fullLockDeg: TILT_FULL_LOCK_DEG / this.sensitivity,
      calibration: this.calibrating
        ? clamp((now - this.calibrationStartedAt) / CALIBRATION_MS, 0, 1)
        : 1,
    }
  }

  /* ---------------- calibration ---------------- */

  private readStoredNeutral() {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY)
      if (!raw) return
      const parsed = JSON.parse(raw) as { neutral?: unknown }
      if (typeof parsed.neutral === 'number' && Number.isFinite(parsed.neutral) && Math.abs(parsed.neutral) <= 90) {
        this.neutral = parsed.neutral
      }
    } catch {
      /* storage unavailable — neutral stays at its last known value */
    }
  }

  private saveNeutral() {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ neutral: this.neutral }))
    } catch {
      /* storage unavailable — calibration still applies for this session */
    }
  }

  private beginCalibration(now: number) {
    this.calibrating = true
    this.calibrationStartedAt = now
    this.calibrationSum = 0
    this.calibrationCount = 0
    this.restTime = 0
  }

  private resetFusion() {
    this.gravityFilter.reset()
    this.roll = null
    this.rawGravityRoll = null
    this.lastOrientationAt = 0
    this.lastMotionAt = 0
    this.gyroRawRight = 0
    this.gyroRate = 0
    this.gyroSign = 1
    this.gyroTrusted = false
    this.gyroEvidence = 0
    this.gyroEvidenceCount = 0
    this.restTime = 0
    this.steer = 0
  }

  /* ---------------- sensor handlers ---------------- */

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
      this.gravityFilter.reset()
      this.roll = null
      this.rawGravityRoll = null
      this.beginCalibration(now)
    }

    const gravityRoll = tiltRollFromOrientation(beta, gamma, angle)
    if (Number.isNaN(gravityRoll)) {
      this.rawGravityRoll = null
      return
    }
    this.permission = 'granted'

    const dt = this.lastOrientationAt ? clamp((now - this.lastOrientationAt) / 1000, 0.004, 0.1) : 1 / 60
    this.lastOrientationAt = now
    const smoothed = this.gravityFilter.next(gravityRoll, dt)

    if (this.roll == null) {
      this.roll = smoothed
    } else if (this.gyroTrusted && this.hasFreshGyro(now)) {
      // Complementary filter: the gyroscope carries fast motion, gravity removes its drift.
      const k = 1 - Math.exp(-dt / 0.16)
      this.roll += (smoothed - this.roll) * k
    } else {
      this.roll = smoothed
    }

    this.verifyGyroSign(gravityRoll, dt, now)
    this.rawGravityRoll = gravityRoll
  }

  /**
   * Confirms that the gyroscope turns the same way as the gravity measurement before its
   * rate is allowed to drive the fused angle — a platform with an inverted gyro axis must
   * never be able to steer the car the wrong way.
   */
  private verifyGyroSign(gravityRoll: number, dt: number, now: number) {
    if (this.gyroTrusted || this.rawGravityRoll == null || !this.hasFreshGyro(now)) return
    const gravityRate = (gravityRoll - this.rawGravityRoll) / dt
    if (Math.abs(this.gyroRawRight) < 25 || Math.abs(gravityRate) < 18) return
    const product = gravityRate * this.gyroRawRight
    this.gyroEvidence += (product - this.gyroEvidence) * 0.12
    this.gyroEvidenceCount++
    if (this.gyroEvidenceCount < 6) return
    if (this.gyroEvidence < -900) {
      this.gyroSign *= -1
      this.gyroRate = 0
      this.gyroTrusted = true
    } else if (this.gyroEvidence > 900) {
      this.gyroTrusted = true
    }
    this.gyroEvidence = 0
    this.gyroEvidenceCount = 0
  }

  private onMotion = (ev: DeviceMotionEvent) => {
    if (!this.started) return
    const alpha = ev.rotationRate?.alpha
    if (alpha == null || Number.isNaN(alpha)) return
    const now = performance.now()
    const dt = this.lastMotionAt ? clamp((now - this.lastMotionAt) / 1000, 0.002, 0.05) : 0
    this.lastMotionAt = now
    // +Z points out of the screen, so a clockwise roll (right side down) reports negative alpha.
    this.gyroRawRight = clamp(-alpha, -GYRO_LIMIT_DEG_S, GYRO_LIMIT_DEG_S)
    if (!dt || !this.gyroTrusted || this.roll == null) return
    if (this.lastOrientationAt === 0 || now - this.lastOrientationAt > GRAVITY_STALE_MS) return
    const smooth = 1 - Math.exp(-dt / 0.016)
    this.gyroRate += (this.gyroRawRight * this.gyroSign - this.gyroRate) * smooth
    this.roll += this.gyroRate * dt
  }

  private onLayoutChange = () => {
    if (!this.started) return
    const angle = screenAngle()
    if (angle === this.angle) return
    this.angle = angle
    this.gravityFilter.reset()
    this.roll = null
    this.rawGravityRoll = null
    this.gyroRate = 0
    this.beginCalibration(performance.now())
  }

  private onVisibility = () => {
    if (!this.started || !document.hidden) return
    // Sensor streams pause while hidden; start clean when the page returns.
    this.roll = null
    this.rawGravityRoll = null
    this.gyroRate = 0
    this.lastOrientationAt = 0
    this.lastMotionAt = 0
    this.beginCalibration(performance.now())
  }

  private hasFreshGyro(now: number) {
    return this.lastMotionAt > 0 && now - this.lastMotionAt < MOTION_STALE_MS
  }

  /* ---------------- steering output ---------------- */

  private steerFor(tiltDeg: number): number {
    const magnitude = Math.abs(tiltDeg)
    if (magnitude <= DEADZONE_DEG) return 0
    const fullLock = Math.max(DEADZONE_DEG + 2, TILT_FULL_LOCK_DEG / this.sensitivity)
    const u = clamp((magnitude - DEADZONE_DEG) / (fullLock - DEADZONE_DEG), 0, 1)
    // Progressive rack: fine control around centre, full authority at lock.
    const shaped = u * (0.68 + 0.32 * u)
    const steerRight = Math.sign(tiltDeg) * shaped
    // The vehicle treats positive steer as a left turn.
    return -steerRight
  }

  private frame = (now: number) => {
    if (!this.started) return
    this.raf = requestAnimationFrame(this.frame)
    const dt = clamp((now - this.frameAt) / 1000, 0.001, 0.05)
    this.frameAt = now

    if (this.calibrating && this.roll != null) {
      this.calibrationSum += this.roll
      this.calibrationCount++
      const elapsed = now - this.calibrationStartedAt
      if ((elapsed >= CALIBRATION_MS && this.calibrationCount >= 4) || (elapsed >= 1500 && this.calibrationCount > 0)) {
        this.neutral = this.calibrationSum / this.calibrationCount
        this.calibrating = false
        this.restTime = 0
        this.saveNeutral()
      }
    }

    // Absorbs slow sensor bias while the device rests inside the dead zone; never touches a
    // deliberate steering tilt because it only runs within rest-band of neutral.
    if (!this.calibrating && this.roll != null && Math.abs(this.gyroRate) < 6) {
      const delta = this.roll - this.neutral
      if (Math.abs(delta) < REST_BAND_DEG) {
        this.restTime += dt
        if (this.restTime > 0.4) {
          this.neutral += clamp(delta * dt * 0.8, -REST_TRIM_DEG_S * dt, REST_TRIM_DEG_S * dt)
        }
      } else {
        this.restTime = 0
      }
    } else {
      this.restTime = 0
    }

    const target = this.calibrating || this.roll == null ? 0 : this.steerFor(this.roll - this.neutral)
    const alpha = 1 - Math.exp(-dt / OUT_TAU_S)
    const maxStep = OUT_MAX_SLEW * dt
    this.steer = clamp(this.steer + clamp((target - this.steer) * alpha, -maxStep, maxStep), -1, 1)

    if (this.listeners.size > 0) {
      const snapshot = this.getSnapshot(now)
      for (const listener of this.listeners) listener(snapshot)
    }
  }
}

/** App-wide singleton: one sensor session shared by the HUD controls and the settings preview. */
export const tiltEngine = new TiltEngine()
