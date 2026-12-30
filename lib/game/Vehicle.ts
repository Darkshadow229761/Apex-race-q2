import * as THREE from 'three'
import { ROAD_HALF, clamp, lerp, mod } from './config'
import type { CarVisual } from './CarModel'
import type { DriverConfig } from './config'
import type { Track, TrackProjection } from './Track'

export interface VehicleInput {
  throttle: number
  brake: number
  steer: number
  handbrake: number
  nitro: number
}

export interface VehicleTuning {
  engineAccel: number
  maxSpeed: number
  maxKmh: number
  gripScale: number
  brakeScale: number
  steerRate: number
  reverseMax: number
}

export interface StepResult {
  wallImpact: number
  wallSide: number
}

const WHEELBASE = 2.76
const DRAG = 0.00033
const ROLL = 0.32

export interface VehicleAssists {
  abs: boolean
  tractionControl: boolean
  stabilityControl: boolean
  transmission: 'auto' | 'manual'
}

export class Vehicle {
  config: DriverConfig
  visual: CarVisual
  readonly isPlayer: boolean
  readonly id: string
  readonly name: string

  assists: VehicleAssists = { abs: true, tractionControl: true, stabilityControl: true, transmission: 'auto' }
  private manualGear = 1

  tuning: VehicleTuning = {
    engineAccel: 14.2,
    maxSpeed: 87,
    maxKmh: 313,
    gripScale: 1.0,
    brakeScale: 1.0,
    steerRate: 4.4,
    reverseMax: 11,
  }

  input: VehicleInput = { throttle: 0, brake: 0, steer: 0, handbrake: 0, nitro: 0 }
  prevThrottle = 0
  prevBrake = 0

  /** Nitro reserve 0..1, drained while boosting and slowly regenerated otherwise. */
  nitro = 1
  nitroActive = false
  /** Smoothed 0..1 boost envelope, used for thrust, camera and exhaust effects. */
  boost = 0
  private nitroDelay = 0

  pos = new THREE.Vector3()
  yaw = 0
  vx = 0
  vz = 0
  yawRate = 0
  steer = 0
  vLong = 0
  vLat = 0
  speed = 0
  latAccel = 0
  longAccel = 0
  slip = 0
  burn = 0
  lock = 0
  handbrakeAmt = 0
  gear = 1
  rpm = 1200
  offTrack = false
  surface: 'tarmac' | 'kerb' | 'edge' | 'gravel' | 'grass' = 'tarmac'
  bump = 0

  // track progress
  hint = -1
  projection: TrackProjection = {
    index: 0,
    fi: 0,
    s: 0,
    lateral: 0,
    y: 0,
    fwdX: 0,
    fwdZ: 1,
    rx: 1,
    rz: 0,
    curvature: 0,
  }
  s = 0
  prevS = 0
  lateral = 0
  totalDist = 0
  lap = 0
  lapStart = 0
  lastLap: number | null = null
  bestLap: number | null = null
  lapTimes: number[] = []
  finished = false
  finishTime: number | null = null
  finishPosition = 0
  position = 1
  topSpeed = 0
  /** 0..2 — sectors completed in the current lap */
  sector = 0
  sectorStart = 0
  lastSectors: (number | null)[] = [null, null, null]
  bestSectors: (number | null)[] = [null, null, null]
  cleanLap = true
  wrongWayTimer = 0
  resetCooldown = 0
  gridSlot = 0
  /** Player steering-rack speed multiplier from the settings (0.5 = lazy, 2 = razor sharp). */
  steerResponse = 1
  wallCooldown = 0
  lastWallImpact = 0
  lastWallSide = 0

  // racing line usage (used by AI; player may use for reference)
  laneOffset = 0
  drafting = 0

  constructor(config: DriverConfig, visual: CarVisual, isPlayer: boolean) {
    this.config = config
    this.visual = visual
    this.isPlayer = isPlayer
    this.id = config.id
    this.name = config.isPlayer ? 'YOU' : config.driver
  }

  resetAt(track: Track, slot: number) {
    const gs = track.gridSlot(slot)
    this.gridSlot = slot
    this.pos.set(gs.x, gs.y + 0.04, gs.z)
    this.yaw = gs.yaw
    this.vx = this.vz = 0
    this.yawRate = 0
    this.steer = 0
    this.vLong = this.vLat = 0
    this.speed = 0
    this.latAccel = 0
    this.longAccel = 0
    this.slip = 0
    this.lock = 0
    this.burn = 0
    this.offTrack = false
    this.surface = 'tarmac'
    this.gear = 1
    this.manualGear = 1
    this.rpm = 1200
    this.nitro = 1
    this.nitroActive = false
    this.boost = 0
    this.nitroDelay = 0
    this.input = { throttle: 0, brake: 0, steer: 0, handbrake: 0, nitro: 0 }
    this.prevThrottle = 0
    this.prevBrake = 0
    this.hint = -1
    const proj = track.nearest(this.pos.x, this.pos.z, -1, this.projection)
    this.hint = proj.index
    this.s = proj.s
    this.prevS = proj.s
    this.lateral = proj.lateral
    this.totalDist = proj.s - track.length
    this.lap = 0
    this.lapStart = 0
    this.lastLap = null
    this.bestLap = null
    this.lapTimes = []
    this.finished = false
    this.finishTime = null
    this.finishPosition = 0
    this.position = slot + 1
    this.topSpeed = 0
    this.sector = 0
    this.sectorStart = 0
    this.lastSectors = [null, null, null]
    this.bestSectors = [null, null, null]
    this.cleanLap = true
    this.wrongWayTimer = 0
    this.resetCooldown = 0
    this.wallCooldown = 0
    this.lastWallImpact = 0
    this.laneOffset = 0
    this.drafting = 0
    this.syncVisual(0, 0)
  }

  resetToTrack(track: Track) {
    if (this.resetCooldown > 0) return
    const proj = track.nearest(this.pos.x, this.pos.z, this.hint, this.projection)
    const s = proj.s
    const p = track.pointAt(s, 0)
    this.pos.set(p.x, p.y + 0.045, p.z)
    this.yaw = Math.atan2(p.fwdX, p.fwdZ)
    this.vx = this.vz = this.yawRate = 0
    this.vLong = this.vLat = 0
    this.speed = 0
    this.steer = 0
    this.s = s
    this.prevS = s
    this.lateral = 0
    this.hint = Math.floor((s / track.length) * track.N) % track.N
    this.cleanLap = false
    this.resetCooldown = 4
  }

  /** Grip-limited lateral acceleration (m/s²) available on the current surface. */
  lateralLimit(surfaceGrip: number) {
    const vRatio = clamp(Math.abs(this.vLong) / this.tuning.maxSpeed, 0, 1)
    const downforce = 1 + 0.32 * vRatio * vRatio + 0.08 * this.boost
    return 1.52 * 9.81 * this.tuning.gripScale * surfaceGrip * downforce
  }

  step(dt: number, track: Track, frozen: boolean): StepResult {
    this.lastWallImpact = 0
    this.lastWallSide = 0
    const inp = this.input
    const assists = this.assists
    let throttle = clamp(inp.throttle, 0, 1)
    const brake = clamp(inp.brake, 0, 1)
    const steerIn = clamp(inp.steer, -1, 1)
    const handbrake = clamp(inp.handbrake, 0, 1)
    this.handbrakeAmt = handbrake

    // --- nitro boost -------------------------------------------------------
    // Only fires under throttle on a moving car; drains ~4s of full tank, refills after a short delay.
    const nitroHeld = inp.nitro > 0.5
    this.nitroActive = !frozen && nitroHeld && throttle > 0.05 && !this.finished && this.nitro > 0.005
    if (this.nitroActive) {
      this.nitro = Math.max(0, this.nitro - dt * 0.24)
      this.nitroDelay = 1.1
    } else if (this.nitroDelay > 0) {
      this.nitroDelay = Math.max(0, this.nitroDelay - dt)
    } else {
      this.nitro = Math.min(1, this.nitro + dt * 0.085)
    }
    this.boost = lerp(this.boost, this.nitroActive ? 1 : 0, 1 - Math.exp(-dt * (this.nitroActive ? 7 : 3.4)))

    if (assists.tractionControl) {
      // cut torque when the rear is already sliding under power
      const cut = clamp((this.slip - 0.4) * 1.5, 0, 0.55)
      throttle *= 1 - cut
    }
    if (assists.transmission === 'manual' && this.rpm > 8050) {
      // soft rev limiter in manual mode
      throttle *= 0.45
    }

    // steering actuation: the player gets a fast, direct rack that snaps to the input
    // (full lock in ~0.11s, centre return faster, direction changes faster still) while
    // keeping a touch of steering inertia so the wheel never teleports. AI keeps its own pace.
    const baseSteerRate = this.isPlayer
      ? Math.max(this.tuning.steerRate * 2.0, 8.5) * this.steerResponse
      : this.tuning.steerRate
    const reversing = Math.abs(this.steer) > 0.04 && Math.abs(steerIn) > 0.04 && Math.sign(steerIn) !== Math.sign(this.steer)
    const sRate =
      steerIn === 0
        ? baseSteerRate * 1.9
        : reversing
          ? baseSteerRate * 1.6
          : baseSteerRate * (this.isPlayer ? 1.15 : 1)
    const maxStep = sRate * dt
    this.steer += clamp(steerIn - this.steer, -maxStep, maxStep)

    if (this.resetCooldown > 0) this.resetCooldown = Math.max(0, this.resetCooldown - dt)
    if (this.wallCooldown > 0) this.wallCooldown = Math.max(0, this.wallCooldown - dt)

    if (frozen) {
      this.vx = this.vz = 0
      this.yawRate = 0
      this.vLong = this.vLat = 0
      this.speed = 0
      this.rpm = lerp(this.rpm, 1200 + throttle * 5600, 1 - Math.exp(-dt * 4))
      this.longAccel = 0
      this.latAccel = 0
      this.slip = 0
      this.lock = 0
      // steering angle for the visuals and launch revs
      const maxSteerStatic = 0.55
      this.visual.setSteer(this.steer * maxSteerStatic)
      this.visual.setBrake(brake)
      this.syncVisual(0, 0)
      return { wallImpact: 0, wallSide: 0 }
    }

    let fx = Math.sin(this.yaw)
    let fz = Math.cos(this.yaw)
    let rxv = Math.cos(this.yaw)
    let rzv = -Math.sin(this.yaw)

    // momentum decomposed in the current (pre-steer) car frame
    const vLong0 = this.vx * fx + this.vz * fz
    const vLat0 = this.vx * rxv + this.vz * rzv
    const prevVLong = vLong0

    const surface = track.surfaceAt(this.s, this.lateral)
    const surfaceGrip = surface.grip
    this.surface = surface.type
    this.offTrack = surface.type === 'gravel' || surface.type === 'grass'

    // --- steering geometry ------------------------------------------------
    const maxSteer =
      lerp(0.56, 0.075, clamp(Math.abs(vLong0) / this.tuning.maxSpeed, 0, 1) ** 0.72) *
      (this.isPlayer ? 1.0 : 0.97)
    const steerAngle = this.steer * maxSteer

    // --- engine / brakes / drag -------------------------------------------
    const speedRatio = clamp(vLong0 / this.tuning.maxSpeed, 0, 1)
    const powerCurve = Math.max(0, 1 - speedRatio ** 3)
    const rawLaunch = 1 - 0.24 * Math.exp(-Math.abs(vLong0) / 7.5)
    const launchTraction = assists.tractionControl ? Math.max(0.9, rawLaunch) : rawLaunch
    const offRoadTraction = this.offTrack ? 0.72 : 1
    let aLong = 0

    if (throttle > 0.001) {
      if (vLong0 < -0.4) {
        aLong += this.tuning.engineAccel * 1.5 * throttle * surfaceGrip
      } else {
        aLong +=
          this.tuning.engineAccel *
          throttle *
          powerCurve *
          launchTraction *
          offRoadTraction *
          (0.55 + 0.45 * surfaceGrip)
      }
    }
    if (this.boost > 0.001 && vLong0 > 0.5) {
      // Smooth boost thrust tapering toward a raised ceiling — powerful, but the chassis still grips and steers as normal.
      const boostCeiling = this.tuning.maxSpeed * 1.16
      const boostCurve = Math.max(0, 1 - clamp(vLong0 / boostCeiling, 0, 1) ** 2.2)
      aLong += this.tuning.engineAccel * 0.95 * this.boost * boostCurve * (0.6 + 0.4 * surfaceGrip)
    }
    if (brake > 0.001) {
      const brakeForce = assists.abs ? 25 : brake > 0.86 ? 20.5 : 23.5
      if (vLong0 > 0.4) {
        aLong -= brakeForce * this.tuning.brakeScale * brake * surfaceGrip
      } else if (vLong0 > -this.tuning.reverseMax) {
        aLong -= 6.4 * brake * (1 - clamp(-vLong0 / this.tuning.reverseMax, 0, 1)) * (0.5 + 0.5 * surfaceGrip)
      }
    }
    if (handbrake > 0.001) {
      aLong -= Math.sign(vLong0) * 9.5 * handbrake * clamp(Math.abs(vLong0) / 3, 0, 1)
    }

    aLong -= DRAG * 1.12 * vLong0 * Math.abs(vLong0) + ROLL * vLong0
    if (this.offTrack) {
      const offDrag = surface.type === 'gravel' ? 3.8 : 3.0
      aLong -= offDrag * clamp(vLong0 / 5, -1, 1)
    } else if (surface.type === 'kerb' || surface.type === 'edge') {
      aLong -= 0.35 * clamp(vLong0 / 5, -1, 1)
    }
    const effMax = this.tuning.maxSpeed * (1 + 0.13 * this.boost)
    if (Math.abs(vLong0) > effMax * 1.03) {
      aLong -= Math.sign(vLong0) * 12 * (Math.abs(vLong0) - effMax * 1.03)
    }

    // --- yaw dynamics ------------------------------------------------------
    const latLimitBase = this.lateralLimit(surfaceGrip)
    const handbrakeSlide = handbrake > 0.2
    const latLimit = latLimitBase * (handbrakeSlide ? 0.66 : 1)
    const speedAbs = Math.abs(vLong0)
    let rawYaw = 0
    if (speedAbs > 0.35) {
      rawYaw = (vLong0 / WHEELBASE) * Math.tan(steerAngle)
      if (handbrakeSlide) rawYaw *= 1.3
    }
    const maxYaw = speedAbs > 0.35 ? latLimit / Math.max(speedAbs, 2.5) : 0
    const targetYawRate = clamp(rawYaw, -maxYaw, maxYaw)
    const yawResponse = (handbrakeSlide ? 6.5 : this.isPlayer ? 17 : 10.5) * (this.offTrack ? 0.8 : 1)
    this.yawRate += (targetYawRate - this.yawRate) * (1 - Math.exp(-dt * yawResponse))
    this.yawRate *= Math.exp(-dt * (handbrakeSlide ? 0.5 : 0.85))
    this.yaw += this.yawRate * dt

    // new frame after rotating the chassis
    fx = Math.sin(this.yaw)
    fz = Math.cos(this.yaw)
    rxv = Math.cos(this.yaw)
    rzv = -Math.sin(this.yaw)
    // world momentum projected onto the new frame + this step's acceleration
    let finalLong = this.vx * fx + this.vz * fz + aLong * dt
    let finalLat = this.vx * rxv + this.vz * rzv

    // lateral grip removes sideways velocity, capped by the friction circle
    const latRate =
      (handbrakeSlide ? 2.8 : this.isPlayer ? 12 : 9.2) *
      (0.6 + 0.4 * surfaceGrip) *
      (this.offTrack ? 0.62 : 1) *
      (assists.stabilityControl ? 1.1 : 1)
    const maxDrop = latLimit * dt
    let drop = finalLat * (1 - Math.exp(-dt * latRate))
    if (Math.abs(drop) > maxDrop) drop = Math.sign(drop) * maxDrop
    finalLat -= drop

    if (assists.stabilityControl) {
      // stability control trims yaw when the car gets sideways
      const latch = Math.abs(finalLat) / (5.5 + Math.abs(finalLong) * 0.12)
      this.yawRate *= 1 - clamp(latch - 0.55, 0, 0.6) * 0.85
    }

    // power oversteer: a bootful throttle mid-corner nudges the rear loose
    if (
      !assists.stabilityControl &&
      !handbrakeSlide &&
      throttle > 0.85 &&
      Math.abs(this.steer) > 0.55 &&
      speedAbs > 12 &&
      speedAbs < 55
    ) {
      this.yawRate += Math.sign(steerAngle) * dt * 0.35 * (1 - surfaceGrip + 0.15)
    }

    this.vx = fx * finalLong + rxv * finalLat
    this.vz = fz * finalLong + rzv * finalLat
    this.vLong = finalLong
    this.vLat = finalLat

    // clamp extreme speeds
    const sp = Math.hypot(this.vx, this.vz)
    if (sp > 108) {
      const k = 108 / sp
      this.vx *= k
      this.vz *= k
    }
    this.speed = Math.hypot(this.vx, this.vz)

    // --- integrate position ----------------------------------------------
    this.pos.x += this.vx * dt
    this.pos.z += this.vz * dt

    // --- project to track and resolve barrier collisions ------------------
    const proj = track.nearest(this.pos.x, this.pos.z, this.hint, this.projection)
    this.hint = proj.index
    this.lateral = proj.lateral
    const L = track.length
    let dS = proj.s - this.prevS
    if (dS > L / 2) dS -= L
    if (dS < -L / 2) dS += L
    if (Math.abs(dS) < 25) this.totalDist += dS
    this.prevS = proj.s
    this.s = proj.s

    const limit = track.limitAt(proj.s, proj.lateral)
    if (Math.abs(proj.lateral) > limit) {
      const side = Math.sign(proj.lateral)
      const overshoot = Math.abs(proj.lateral) - limit
      this.pos.x -= proj.rx * side * overshoot
      this.pos.z -= proj.rz * side * overshoot
      this.lateral = side * limit
      this.projection.lateral = this.lateral
      const vOut = this.vx * proj.rx + this.vz * proj.rz
      if (vOut * side > 0) {
        const impact = Math.abs(vOut)
        this.vx -= proj.rx * vOut * 1.28
        this.vz -= proj.rz * vOut * 1.28
        this.vx *= 0.965
        this.vz *= 0.965
        this.lastWallImpact = impact
        this.lastWallSide = side
        if (impact > 2.0 && this.wallCooldown <= 0) {
          this.wallCooldown = 0.35
          this.cleanLap = false
        }
        // scrape along the wall: gently align the car with the circuit
        const trackYaw = Math.atan2(proj.fwdX, proj.fwdZ)
        let diff = trackYaw - this.yaw
        while (diff > Math.PI) diff -= Math.PI * 2
        while (diff < -Math.PI) diff += Math.PI * 2
        this.yaw += clamp(diff, -0.7, 0.7) * dt * 2.2
        this.yawRate *= 0.85
      }
    }

    // vertical placement (crown, kerbs, run-off)
    let targetY = proj.y + 0.046 - 0.032 * clamp(Math.abs(this.lateral) / ROAD_HALF, 0, 1) ** 2
    if (surface.type === 'kerb') targetY = proj.y + 0.1
    else if (this.offTrack) targetY = proj.y - 0.07
    else if (surface.type === 'edge') targetY = proj.y + 0.015
    this.pos.y = lerp(this.pos.y, targetY, 1 - Math.exp(-dt * 18))

    // --- telemetry --------------------------------------------------------
    this.latAccel = this.yawRate * finalLong
    this.longAccel = lerp(this.longAccel, (finalLong - prevVLong) / dt, 1 - Math.exp(-dt * 9))
    const slipRatio = Math.abs(finalLat) / (1.6 + Math.abs(finalLong) * 0.032)
    const burnAmt = clamp((throttle - 0.55) * 2.2, 0, 1) * clamp(1 - Math.abs(finalLong) / 14, 0, 1)
    const lockAmt = brake > 0.82 && Math.abs(finalLong) > 12 ? 0.55 : 0
    this.burn = lerp(this.burn, burnAmt, 1 - Math.exp(-dt * 12))
    this.lock = lerp(this.lock, lockAmt, 1 - Math.exp(-dt * 14))
    const cornerSlip = clamp((slipRatio - 0.55) * 1.4, 0, 1)
    this.slip = clamp(cornerSlip * 0.9 + handbrake * clamp(Math.abs(finalLong) / 9, 0, 1) * 0.9 + this.burn * 0.55 + this.lock * 0.4, 0, 1.25)

    // kerb rumble
    const kerbRumble = surface.type === 'kerb' ? 1 : surface.type === 'edge' ? 0.35 : 0
    this.bump = lerp(this.bump, kerbRumble * clamp(Math.abs(finalLong) / 25, 0, 1), 1 - Math.exp(-dt * 16))

    this.topSpeed = Math.max(this.topSpeed, Math.abs(finalLong) * 3.6)

    // wrong-way detection (used for HUD warning)
    const fwdDot = fx * proj.fwdX + fz * proj.fwdZ
    if (fwdDot < -0.35 && Math.abs(finalLong) > 3) this.wrongWayTimer += dt
    else this.wrongWayTimer = Math.max(0, this.wrongWayTimer - dt * 2)

    // --- gearbox / rpm (for HUD and audio) --------------------------------
    this.updateGearbox(dt, throttle, brake)

    // --- visuals -----------------------------------------------------------
    const lockVisual = this.lock > 0.2 ? 1 : 0
    this.visual.spinWheels(finalLong * dt, lockVisual)
    this.visual.setSteer(steerAngle * 1.05)
    this.visual.setBrake(brake)
    this.syncVisual(dt, throttle)

    return { wallImpact: this.lastWallImpact, wallSide: this.lastWallSide }
  }

  /** Manual sequential shift request (+1 up, -1 down). */
  shift(dir: number) {
    if (this.assists.transmission !== 'manual') return
    this.manualGear = clamp(this.manualGear + dir, 1, 7)
    this.gear = this.manualGear
  }

  private updateGearbox(dt: number, throttle: number, brake: number) {
    const kmh = Math.max(0, this.vLong * 3.6)
    const ratio = clamp(this.tuning.maxSpeed / 87, 0.75, 1.15)
    const bounds = [0, 56, 96, 136, 176, 216, 256, 330].map((v) => v * ratio)
    let g = 1
    if (this.assists.transmission === 'manual') {
      g = clamp(this.manualGear, 1, 7)
      this.gear = g
      if (kmh < 4 && this.manualGear !== 1 && brake > 0.5) {
        // coming to a stop in manual mode settles back on first gear
        this.manualGear = 1
        g = 1
        this.gear = 1
      }
    } else {
      while (g < 7 && kmh > bounds[g]) g++
      this.gear = g
      this.manualGear = g
    }
    const lo = bounds[g - 1]
    const hi = bounds[g]
    const frac = clamp((kmh - lo) / Math.max(1, hi - lo), 0, 1)
    let targetRpm: number
    if (kmh < 3) {
      targetRpm = 1200 + throttle * 5600 * (1 - brake * 1.0)
    } else {
      targetRpm = 1800 + frac * 5900 + throttle * 320 - (brake > 0.2 ? 500 * brake * (1 - frac) : 0)
    }
    targetRpm = clamp(targetRpm, 950, 8300)
    const rpmRate = targetRpm < this.rpm ? 16 : 11
    this.rpm = lerp(this.rpm, targetRpm, 1 - Math.exp(-dt * rpmRate))
    if (this.finished) this.rpm = Math.min(this.rpm, 6000 + throttle * 1400)
  }

  private syncVisual(dt: number, throttle: number) {
    const v = this.visual
    v.root.position.copy(this.pos)
    v.root.rotation.y = this.yaw
    v.updateCluster(this.kmh, this.rpm, this.gear)
    // body roll, pitch and heave from the actual accelerations the chassis is generating
    const rollTarget = clamp(this.latAccel / 22, -1, 1) * 0.062
    const pitchTarget = clamp(this.longAccel / 26, -1, 1) * 0.042 - this.burn * 0.014 * (throttle > 0.4 ? 1 : 0)
    const k = dt > 0 ? 1 - Math.exp(-dt * 13) : 1
    v.lean.rotation.z = lerp(v.lean.rotation.z, rollTarget, k)
    v.lean.rotation.x = lerp(v.lean.rotation.x, pitchTarget, k)
    // suspension travel: squat under power, dive under braking, jiggle over kerbs / off-road
    const now = performance.now()
    const heave = clamp(-this.longAccel / 34, -1, 1) * 0.018
    const kerbJiggle = this.bump > 0 ? this.bump * 0.016 * Math.sin(now * 0.031) : 0
    v.lean.position.y = lerp(v.lean.position.y, heave + kerbJiggle, k)
    v.lean.position.x = lerp(v.lean.position.x, -this.latAccel * 0.0009, k)
  }

  get kmh() {
    return Math.max(0, this.vLong * 3.6)
  }

  get displayPosition() {
    return this.position
  }

  /** World position of a local point on the car. */
  localToWorld(x: number, y: number, z: number, out = new THREE.Vector3()) {
    const c = Math.cos(this.yaw)
    const s = Math.sin(this.yaw)
    out.set(this.pos.x + x * c + z * s, this.pos.y + y, this.pos.z - x * s + z * c)
    return out
  }

  /** Steering input that points the car at a world-space target (used by AI). */
  steerToPoint(tx: number, tz: number, gain = 2.1) {
    const dx = tx - this.pos.x
    const dz = tz - this.pos.z
    const desired = Math.atan2(dx, dz)
    let err = desired - this.yaw
    while (err > Math.PI) err -= Math.PI * 2
    while (err < -Math.PI) err += Math.PI * 2
    return clamp(err * gain, -1, 1)
  }

  get lateralSpeed() {
    return this.vLat
  }

  get wrappedLapTime() {
    return mod(this.totalDist, 1)
  }
}
