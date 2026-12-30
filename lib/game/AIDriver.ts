import { DIFFICULTY_META, ROAD_HALF, clamp, lerp, makeRng, mod, type Difficulty, type DriverConfig } from './config'
import { buildSpeedProfile, type Track } from './Track'
import type { Vehicle } from './Vehicle'

export interface AIContext {
  player: Vehicle
  vehicles: Vehicle[]
  raceTime: number
  greenTime: number
}

/**
 * Each opponent runs its own pure-pursuit controller with a unique speed profile,
 * racing-line bias, reaction time, overtake logic, defensive behaviour, mistakes and pace rhythm.
 */
export class AIDriver {
  readonly vehicle: Vehicle
  readonly config: DriverConfig
  readonly track: Track
  difficulty: Difficulty
  profile: number[] = []
  rng: () => number

  phase: number
  reaction: number
  greenHold = 0
  launched = false
  launchRamp = 0
  targetOffset = 0
  overtakeOffset = 0
  overtakeTimer = 0
  overtakeCooldown = 0
  passSide = 0
  stuckTime = 0
  wrongWayTime = 0
  mistakeTimer = 12
  mistakeTime = 0
  rhythm = 1
  startBoost = 0
  cruise = false
  lastThrottle = 0
  lastBrake = 0
  startDelay = 0
  aggressionNow = 0

  constructor(vehicle: Vehicle, config: DriverConfig, track: Track, difficulty: Difficulty) {
    this.vehicle = vehicle
    this.config = config
    this.track = track
    this.difficulty = difficulty
    this.rng = makeRng(4801 + config.number.charCodeAt(0) * 97 + config.number.charCodeAt(1) * 31)
    this.phase = this.rng() * Math.PI * 2
    this.reaction = 0
    this.profile = []
  }

  prepareRace(difficulty: Difficulty, seed: number) {
    this.difficulty = difficulty
    this.rng = makeRng(seed + 7919 * (1 + parseInt(this.config.number, 10)))
    this.phase = this.rng() * Math.PI * 2
    this.targetOffset = this.config.ai.laneBias
    this.overtakeOffset = 0
    this.overtakeTimer = 0
    this.overtakeCooldown = 0
    this.passSide = 0
    this.stuckTime = 0
    this.wrongWayTime = 0
    this.mistakeTimer = 7 + this.rng() * 10
    this.mistakeTime = 0
    this.launched = false
    this.launchRamp = 0
    this.cruise = false
    this.rhythm = 1
    this.reaction = DIFFICULTY_META[difficulty].reaction * (0.55 + this.rng() * 0.75) * (1.25 - this.config.ai.startSkill * 0.45)
    this.startDelay = 0
    this.startBoost = 0

    const ai = this.config.ai
    const wet = this.track.wetness
    const cornerGrip = 1.52 * 1.13 * this.vehicle.tuning.gripScale * (1 - 0.13 * wet)
    const brakeAccel = 23.5 * this.vehicle.tuning.brakeScale * (1 - 0.1 * wet)
    const base = buildSpeedProfile(this.track, cornerGrip, brakeAccel)
    const ds = this.track.spacing
    const N = this.track.N
    // forward pass: limit how quickly speed can build out of corners
    const accelRef = this.vehicle.tuning.engineAccel * 0.58
    const prof = base.map((v) => Math.min(v, this.vehicle.tuning.maxSpeed * 0.992))
    for (let pass = 0; pass < 2; pass++) {
      for (let i = 0; i < N; i++) {
        const prev = prof[mod(i - 1, N)]
        const reach = Math.sqrt(prev * prev + 2 * accelRef * ds)
        if (prof[i] > reach) prof[i] = reach
      }
    }
    // subtle per-driver cornering signature: brave in fast corners, cautious in slow ones
    for (let i = 0; i < N; i++) {
      const k = Math.abs(this.track.curvature[i])
      const fastCorner = clamp(1 - k * 60, 0, 1)
      prof[i] *= 0.975 + 0.035 * ai.cornerTrait * fastCorner + 0.012 * (ai.brakeTrait - 1)
    }
    this.profile = prof
  }

  update(dt: number, ctx: AIContext) {
    const v = this.vehicle
    const ai = this.config.ai
    const track = this.track
    const L = track.length
    const N = track.N
    const raceTime = ctx.raceTime
    const inp = v.input
    inp.handbrake = 0

    // --- pre-race / launch -------------------------------------------------
    if (raceTime < ctx.greenTime) {
      inp.throttle = 0
      inp.brake = 1
      inp.steer = 0
      return
    }
    const sinceGreen = raceTime - ctx.greenTime
    if (!this.launched) {
      if (sinceGreen >= this.reaction) {
        this.launched = true
        this.launchRamp = 0
      } else {
        inp.throttle = 0
        inp.brake = 1
        inp.steer = 0
        return
      }
    }
    this.launchRamp = Math.min(1, this.launchRamp + dt * 2.6)
    if (this.vehicle.finished) this.cruise = true

    const speed = Math.abs(v.vLong)
    const fi = mod(v.s / track.spacing, N)
    const i0 = Math.floor(fi) % N

    // --- periodic rhythm + mistakes ---------------------------------------
    this.rhythm = 1 + 0.011 * Math.sin(raceTime * 0.23 + this.phase) + 0.007 * Math.sin(raceTime * 0.081 + this.phase * 2.3)
    this.mistakeTimer -= dt
    if (this.mistakeTimer <= 0 && this.mistakeTime <= 0) {
      const chance = 0.25 + (1 - ai.consistency) * 0.9
      if (this.rng() < chance && !this.cruise) {
        this.mistakeTime = 0.22 + this.rng() * 0.32
      }
      this.mistakeTimer = 8 + this.rng() * 12
    }
    if (this.mistakeTime > 0) this.mistakeTime -= dt

    // --- traffic awareness ------------------------------------------------
    const fx = Math.sin(v.yaw)
    const fz = Math.cos(v.yaw)
    let passTarget = 0
    let havePass = false
    let blockedSpeed = 1
    let avoid = 0
    let alongside = false
    let rivalBehind = false

    // Overtaking / awareness distances scale with the widened asphalt so AI still uses the extra room.
    const widthScale = ROAD_HALF / 8
    const laneGap = 2.55 * widthScale
    const passOffset = 2.95 * widthScale
    const alongsideDist = 2.5 * widthScale
    const defendDist = 2.2 * widthScale

    for (const o of ctx.vehicles) {
      if (o === v) continue
      const dx = o.pos.x - v.pos.x
      const dz = o.pos.z - v.pos.z
      const along = dx * fx + dz * fz
      const sideDist = dx * Math.cos(v.yaw) - dz * Math.sin(v.yaw)
      const closing = v.vLong - o.vLong
      const gapLimit = 12 + speed * 0.34

      if (along > 1.2 && along < gapLimit) {
        // car ahead
        const lateralGap = o.lateral - v.lateral
        if (Math.abs(lateralGap) < laneGap) {
          // decide which side to pass
          let side: number
          if (o.lateral > 0.8) side = -1
          else if (o.lateral < -0.8) side = 1
          else side = ai.laneBias >= 0 ? 1 : -1
          // choose the roomier side when the preferred one is cramped
          const prefLat = o.lateral + side * passOffset
          if (Math.abs(prefLat) > ROAD_HALF - 1.3) {
            const alt = -side
            const altLat = o.lateral + alt * passOffset
            if (Math.abs(altLat) < Math.abs(prefLat) || Math.abs(altLat) < ROAD_HALF - 1.3) side = alt
          }
          const passLat = clamp(o.lateral + side * passOffset, -(ROAD_HALF - 1.3), ROAD_HALF - 1.3)
          if (closing > -1.5 || along < 7) {
            passTarget = passLat
            havePass = true
          }
          // if we are clearly faster but cannot get by, back out a touch to avoid a punt
          if (along < 5.5 && closing > 2.5) {
            blockedSpeed = Math.min(blockedSpeed, 0.955 - (1 - ai.aggression) * 0.03)
          }
        }
      } else if (along > -8 && along <= 1.2) {
        // alongside or just behind
        const lateralAbs = Math.abs(sideDist)
        if (lateralAbs < alongsideDist) {
          alongside = true
          avoid += sideDist >= 0 ? -1 : 1
        }
      } else if (along < -1.5 && along > -15) {
        // car behind — defend the inside if we are a defender
        if (ai.defense > 0.55 && Math.abs(o.lateral - v.lateral) < defendDist && o.vLong > v.vLong - 1) {
          rivalBehind = true
        }
      }
    }

    // overtaking offset blending
    this.overtakeCooldown = Math.max(0, this.overtakeCooldown - dt)
    if (havePass && !this.cruise) {
      if (this.passSide === 0) {
        this.passSide = Math.sign(passTarget - v.lateral) || 1
        this.overtakeCooldown = 0.8
      }
      const aggressionBlend = 0.6 + ai.aggression * 0.4
      this.overtakeOffset = lerp(this.overtakeOffset, passTarget - (track.racingLine[i0] * ai.lineUse + ai.laneBias), 1 - Math.exp(-dt * 3.2 * aggressionBlend))
      this.overtakeTimer = 0.5
    } else {
      this.overtakeTimer -= dt
      if (this.overtakeTimer <= 0) {
        this.overtakeOffset = lerp(this.overtakeOffset, 0, 1 - Math.exp(-dt * 2.2))
        this.passSide = 0
      }
    }
    this.aggressionNow = lerp(this.aggressionNow, havePass ? ai.aggression : 0, 1 - Math.exp(-dt * 3))

    // baseline lane bias + occasional drift for personality
    const wander = (0.55 * Math.sin(raceTime * 0.19 + this.phase) + 0.25 * Math.sin(raceTime * 0.47 + this.phase * 1.7)) * ai.noise
    let targetOffset = ai.laneBias + this.overtakeOffset + wander
    if (rivalBehind && !this.cruise) {
      // cover the inside of the next corner
      const kAhead = track.curvature[mod(i0 + Math.round((8 + speed * 0.25) / track.spacing), N)]
      const inside = Math.sign(kAhead) * 2.55
      targetOffset = lerp(targetOffset, inside, 0.55 * ai.defense)
    }
    if (alongside) targetOffset += avoid * 1.1
    this.targetOffset = lerp(this.targetOffset, targetOffset, 1 - Math.exp(-dt * 2.4))

    // --- pure pursuit steering -------------------------------------------
    const lookMeters = clamp(6.5 + speed * 0.44, 11, 38)
    const fiTarget = mod(v.s + lookMeters, L) / L
    const targetLat =
      lerp(track.racingLine[Math.floor(fiTarget * N) % N], track.racingLine[i0], 0.28) * ai.lineUse + this.targetOffset
    const clampedLat = clamp(targetLat, -(ROAD_HALF - 1.4), ROAD_HALF - 1.4)
    const tp = track.pointAt(v.s + lookMeters, clampedLat)
    let steerCmd = v.steerToPoint(tp.x, tp.z, lerp(2.9, 1.95, clamp(speed / 75, 0, 1)))
    // driver-specific steering noise: real hands are never perfectly still
    steerCmd += Math.sin(raceTime * 1.37 + this.phase * 3.1) * 0.028 * ai.noise + Math.sin(raceTime * 3.3 + this.phase) * 0.012 * ai.noise
    // little opposite lock when sliding
    const slide = v.vLat
    if (Math.abs(slide) > 2.8) steerCmd -= clamp(slide / 12, -0.35, 0.35)
    if (alongside) steerCmd += avoid * 0.05
    inp.steer = clamp(steerCmd, -1, 1)

    // --- speed control ----------------------------------------------------
    const profHere = this.profile[i0]
    let targetSpeed = profHere * this.rhythm

    // rubber band against the player, scaled by difficulty
    const gap = v.totalDist - ctx.player.totalDist
    const rubber = DIFFICULTY_META[this.difficulty].rubber
    if (!this.cruise) {
      if (gap < -14) targetSpeed *= 1 + clamp((-gap - 14) / 110, 0, 1) * 0.04 * rubber
      if (gap > 18) targetSpeed *= 1 - clamp((gap - 18) / 140, 0, 1) * 0.035 * rubber
    }
    // off-line / side-by-side penalties
    const offsetFromLine = Math.abs(clampedLat - track.racingLine[i0] * ai.lineUse)
    targetSpeed *= 1 - clamp(offsetFromLine / 8, 0, 1) * 0.07
    if (havePass) targetSpeed *= 1 - (1 - ai.aggression) * 0.035
    if (alongside) targetSpeed *= 0.985
    targetSpeed *= blockedSpeed
    if (v.offTrack) targetSpeed *= 0.82
    if (this.mistakeTime > 0) targetSpeed *= 0.9
    if (this.cruise) {
      targetSpeed = Math.min(targetSpeed, v.tuning.maxSpeed * 0.55)
      if (v.offTrack) targetSpeed *= 0.75
    }

    // launch limiter: avoid looping the rears on cold tyres
    let launchThrottle = 1
    if (this.launchRamp < 1) {
      launchThrottle = 0.62 + this.launchRamp * 0.38 * ai.startSkill
      targetSpeed *= 0.88 + this.launchRamp * 0.12
    }

    const err = targetSpeed - v.vLong
    let throttle = 0
    let brake = 0
    if (err > 0.25) {
      throttle = clamp(0.55 + err * 0.28, 0, 1) * launchThrottle
    } else if (err < -0.25) {
      throttle = 0
      brake = clamp((-err - 0.2) * 0.2, 0, 1)
      // threshold braking modulated by driver's brake trait
      if (-err > 5) brake = Math.min(1, brake * (0.82 + ai.brakeTrait * 0.2))
    } else {
      throttle = clamp(0.18 + (err + 0.25) * 0.8, 0, 0.5) * launchThrottle
    }
    if (this.mistakeTime > 0) {
      throttle *= 0.62
    }
    // limit wheelspin on corner exit
    if (speed < 16 && throttle > 0.8 && Math.abs(inp.steer) > 0.25) throttle = Math.max(0.68, throttle * 0.86)

    inp.throttle = clamp(throttle, 0, 1)
    inp.brake = clamp(brake, 0, 1)

    // --- stuck / wrong-way recovery --------------------------------------
    const fwdDot = fx * v.projection.fwdX + fz * v.projection.fwdZ
    if (v.speed < 2.2 && inp.throttle > 0.25 && this.launched) this.stuckTime += dt
    else this.stuckTime = Math.max(0, this.stuckTime - dt * 1.5)
    if (fwdDot < -0.25 && v.speed > 2) this.wrongWayTime += dt
    else this.wrongWayTime = Math.max(0, this.wrongWayTime - dt * 3)

    if (this.stuckTime > 2.8 || this.wrongWayTime > 1.6) {
      if (v.resetCooldown <= 0) {
        v.resetToTrack(track)
        this.stuckTime = 0
        this.wrongWayTime = 0
        this.targetOffset = ai.laneBias
        this.overtakeOffset = 0
      }
    }
  }
}
