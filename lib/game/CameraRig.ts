import * as THREE from 'three'
import { CAMERA_MODES, clamp, lerp, smoothstep, type CameraMode } from './config'
import type { Vehicle } from './Vehicle'

export type RigState = 'menu' | 'countdown' | 'racing' | 'finished'

const UP = new THREE.Vector3(0, 1, 0)

function lerpAngle(a: number, b: number, t: number) {
  let d = b - a
  while (d > Math.PI) d -= Math.PI * 2
  while (d < -Math.PI) d += Math.PI * 2
  return a + d * t
}

export class CameraRig {
  readonly camera: THREE.PerspectiveCamera
  mode: CameraMode = 'CHASE'
  /** User tracking-sensitivity multiplier: higher snaps the chase view to the car faster. */
  cameraSensitivity = 1
  private camPos = new THREE.Vector3(0, 6, -20)
  private lookAt = new THREE.Vector3()
  private smoothYaw = 0
  private fov = 56
  private shake = new THREE.Vector3()
  private kick = new THREE.Vector3()
  private kickDecay = 4.5
  private time = 0
  private menuBlend = 0
  private lastState: RigState = 'menu'
  private modeBlend = 1
  private modeFrom = new THREE.Vector3()
  private cdFromPos = new THREE.Vector3()
  private cdFromLook = new THREE.Vector3()
  private cdBlend = 1
  private introOn = false
  private introBlend = 1
  private introClock = 0
  private tempQ = new THREE.Quaternion()
  private tempE = new THREE.Euler()

  /* Photo mode free-orbit camera */
  photoMode = false
  photoYaw = 0.65
  photoPitch = 0.2
  photoDist = 7.4

  setPhotoMode(on: boolean) {
    this.photoMode = on
    if (on) {
      this.photoYaw = 0.65
      this.photoPitch = 0.2
      this.photoDist = 7.4
    }
  }

  /** Turns the slow opening-shot sweep around the showcase car on or off. */
  setIntroShot(on: boolean) {
    if (on === this.introOn) return
    this.introOn = on
    if (on) {
      this.introClock = 0
      this.introBlend = 0
    }
  }

  orbitPhoto(dYaw: number, dPitch: number) {
    this.photoYaw += dYaw
    this.photoPitch = clamp(this.photoPitch + dPitch, -0.06, 1.25)
  }

  zoomPhoto(delta: number) {
    this.photoDist = clamp(this.photoDist + delta, 2.6, 18)
  }

  constructor(aspect: number) {
    this.camera = new THREE.PerspectiveCamera(55, aspect, 0.1, 6200)
    this.camera.position.set(0, 8, -25)
  }

  setAspect(aspect: number) {
    this.camera.aspect = aspect
    this.camera.updateProjectionMatrix()
  }

  cycleMode() {
    const idx = CAMERA_MODES.indexOf(this.mode)
    this.mode = CAMERA_MODES[(idx + 1) % CAMERA_MODES.length]
    this.modeFrom.copy(this.camPos)
    this.modeBlend = 0
    return this.mode
  }

  setMode(mode: CameraMode) {
    if (this.mode === mode) return
    this.mode = mode
    this.modeFrom.copy(this.camPos)
    this.modeBlend = 0
  }

  /** collision / impact camera kick */
  impact(strength: number) {
    const a = Math.random() * Math.PI * 2
    const s = clamp(strength / 18, 0.1, 1.4)
    this.kick.x += Math.cos(a) * s * 0.9
    this.kick.y += (Math.random() * 0.7 + 0.2) * s
    this.kick.z += Math.sin(a) * s * 0.9
  }

  /** Hand the camera over from the menu showcase to the race chase view. */
  beginCountdown() {
    this.cdFromPos.copy(this.camPos)
    this.cdFromLook.copy(this.lookAt)
    this.cdBlend = 0
    this.mode = 'CHASE'
    this.modeBlend = 1
  }

  snapBehind(v: Vehicle) {
    this.smoothYaw = v.yaw
    const back = 7.8
    this.camPos.set(v.pos.x - Math.sin(v.yaw) * back, v.pos.y + 3.0, v.pos.z - Math.cos(v.yaw) * back)
    this.lookAt.set(v.pos.x + Math.sin(v.yaw) * 4, v.pos.y + 1.1, v.pos.z + Math.cos(v.yaw) * 4)
    this.fov = 56
    this.modeBlend = 1
  }

  update(
    dt: number,
    state: RigState,
    player: Vehicle,
    opts: { countdownElapsed?: number; speedNorm?: number; time?: number; showcase?: boolean; boost?: number },
  ) {
    this.time += dt
    const t = this.time
    const speedNorm = clamp(opts.speedNorm ?? Math.abs(player.vLong) / player.tuning.maxSpeed, 0, 1)
    // Smoothed nitro envelope: widens the lens and eases the camera back slightly under boost.
    const boost = clamp(opts.boost ?? 0, 0, 1)
    const carPos = player.pos
    const carYaw = player.yaw
    const fx = Math.sin(carYaw)
    const fz = Math.cos(carYaw)
    const rx = Math.cos(carYaw)
    const rz = -Math.sin(carYaw)

    // kick decay
    this.kick.multiplyScalar(Math.exp(-dt * this.kickDecay))

    if (this.photoMode) {
      const r = Math.cos(this.photoPitch) * this.photoDist
      const ang = carYaw + Math.PI + this.photoYaw
      const tx = carPos.x + Math.sin(ang) * r
      const tz = carPos.z + Math.cos(ang) * r
      const ty = carPos.y + 0.72 + Math.sin(this.photoPitch) * this.photoDist
      this.camPos.lerp(new THREE.Vector3(tx, ty, tz), 1 - Math.exp(-dt * 8))
      this.lookAt.lerp(new THREE.Vector3(carPos.x, carPos.y + 0.62, carPos.z), 1 - Math.exp(-dt * 10))
      this.camera.position.copy(this.camPos)
      this.camera.up.set(0, 1, 0)
      this.camera.lookAt(this.lookAt)
      this.fov = lerp(this.fov, 38, 1 - Math.exp(-dt * 4))
      this.applyFov(dt)
      this.lastState = state
      return
    }

    if (state === 'menu' || (state === 'finished' && opts.showcase)) {
      // 0 on landscape screens, 1 on tall/narrow ones where the menu UI fills the lower half
      const aspect = Math.max(0.3, this.camera.aspect)
      const portrait = 1 - smoothstep(0.9, 1.3, aspect)
      // portrait: wider lens + raised camera so the whole car fits and stays above trackside walls
      const baseFov = state === 'menu' ? 41 : 44
      const fovTarget = lerp(baseFov, 60, portrait)
      const tanHalf = Math.tan(THREE.MathUtils.degToRad(fovTarget) / 2)
      const fitRadius = clamp(3.3 / (tanHalf * aspect), 5.7, 11.5)
      const baseRadius = state === 'menu' ? 5.7 : 5.2
      // slow cinematic showcase orbit
      const angle = (state === 'menu' ? 0.72 : 0.9) + Math.sin(t * 0.115) * 0.46 + (state === 'finished' ? (t % 100) * 0.05 : 0)
      const radius = lerp(baseRadius, Math.max(baseRadius, fitRadius), portrait) + Math.sin(t * 0.07) * 0.35
      const height = lerp(state === 'menu' ? 1.32 : 1.15, 3.6, portrait) + Math.sin(t * 0.09) * 0.14
      const tx = carPos.x + Math.sin(carYaw + angle) * radius
      const tz = carPos.z + Math.cos(carYaw + angle) * radius
      const ty = carPos.y + height
      // wide screens: look to the car's left so it renders right of centre for the menu column.
      // portrait screens: centre the car and look below it so it sits above the menu panels.
      const lookLeft = state === 'menu' ? 1.75 * (1 - portrait) : 0.0
      const lift = portrait * radius * tanHalf * (state === 'menu' ? 0.34 : 0.16)
      const target = new THREE.Vector3(
        carPos.x - rx * lookLeft + fx * 0.2,
        carPos.y + 0.62 - lift,
        carPos.z - rz * lookLeft + fz * 0.2,
      )
      let px = tx
      let py = ty
      let pz = tz
      let fovGoal = fovTarget

      // Opening shot: a low, long-lens sweep around the front quarter of the car. Once the
      // intro ends, introBlend eases the rig back onto the regular showcase orbit.
      if (state === 'menu') {
        if (this.introOn) this.introClock += dt
        else if (this.introBlend < 1) this.introBlend = Math.min(1, this.introBlend + dt / 1.6)
        if (this.introOn || this.introBlend < 1) {
          const p = clamp(this.introClock / 11, 0, 1)
          const e = 1 - Math.pow(1 - p, 1.7)
          const iAngle = lerp(0.08, 1.4, e)
          const iRadius = lerp(4.05, 6.05, e)
          const iHeight = lerp(0.46, 1.1, e)
          const ix = carPos.x + Math.sin(carYaw + iAngle) * iRadius
          const iz = carPos.z + Math.cos(carYaw + iAngle) * iRadius
          const iy = carPos.y + iHeight
          const k = smoothstep(0, 1, this.introBlend)
          px = lerp(ix, tx, k)
          py = lerp(iy, ty, k)
          pz = lerp(iz, tz, k)
          target.set(
            lerp(carPos.x + fx * 0.1, target.x, k),
            lerp(carPos.y + 0.56, target.y, k),
            lerp(carPos.z + fz * 0.1, target.z, k),
          )
          fovGoal = lerp(32, fovTarget, k)
        }
      }

      const rate = 1 - Math.exp(-dt * (this.introOn ? 5 : 2.4))
      this.camPos.x = lerp(this.camPos.x, px, rate)
      this.camPos.y = lerp(this.camPos.y, py, rate)
      this.camPos.z = lerp(this.camPos.z, pz, rate)
      this.lookAt.lerp(target, rate)
      this.fov = lerp(this.fov, fovGoal, 1 - Math.exp(-dt * (this.introOn ? 4 : 2)))
      this.camera.position.copy(this.camPos)
      this.camera.up.set(0, 1, 0)
      this.camera.lookAt(this.lookAt)
      if (Math.abs(this.camera.fov - this.fov) > 0.01) {
        this.camera.fov = this.fov
        this.camera.updateProjectionMatrix()
      }
      this.lastState = state
      return
    }

    if (state === 'countdown') {
      const ct = opts.countdownElapsed ?? 0
      // Pre-race sequence: glide from the showcase orbit onto a low front-quarter hero shot,
      // hold it while the starting lights build, then sweep behind the car into the chase
      // position so the green flag needs no camera cut.
      const a = smoothstep(0, 0.5, ct)
      const b = smoothstep(1.42, 2.3, ct)
      const chasePos = new THREE.Vector3(carPos.x - fx * 7.7, carPos.y + 2.95, carPos.z - fz * 7.7)
      const chaseLook = new THREE.Vector3(carPos.x + fx * 3.4, carPos.y + 0.95, carPos.z + fz * 3.4)
      const hAng = -0.92 + ct * 0.13
      const hRad = 5.35 - ct * 0.2
      const heroX = carPos.x + Math.sin(carYaw + hAng) * hRad
      const heroZ = carPos.z + Math.cos(carYaw + hAng) * hRad
      const heroY = carPos.y + 0.68 + ct * 0.08
      const heroLookX = carPos.x + fx * 0.2
      const heroLookY = carPos.y + 0.56
      const heroLookZ = carPos.z + fz * 0.2
      this.camPos.set(
        lerp(lerp(this.cdFromPos.x, heroX, a), chasePos.x, b),
        lerp(lerp(this.cdFromPos.y, heroY, a), chasePos.y, b),
        lerp(lerp(this.cdFromPos.z, heroZ, a), chasePos.z, b),
      )
      this.lookAt.set(
        lerp(lerp(this.cdFromLook.x, heroLookX, a), chaseLook.x, b),
        lerp(lerp(this.cdFromLook.y, heroLookY, a), chaseLook.y, b),
        lerp(lerp(this.cdFromLook.z, heroLookZ, a), chaseLook.z, b),
      )
      this.smoothYaw = carYaw
      this.fov = lerp(lerp(34, 43, a), 56, b)
      this.camera.position.copy(this.camPos)
      this.camera.up.set(0, 1, 0)
      this.camera.lookAt(this.lookAt)
      this.applyFov(dt)
      this.modeBlend = 1
      this.lastState = state
      this.cdBlend = 1
      return
    }

    // racing — chase, close, hood, bumper
    this.modeBlend = Math.min(1, this.modeBlend + dt * 6)
    const slipAngle = Math.atan2(player.vLat, Math.abs(player.vLong) + 4)
    // Camera yaw tracks the chassis tightly: enough damping to stay calm, fast enough
    // that steering input reads as instant on screen.
    const targetCamYaw = carYaw + slipAngle * 0.14
    const yawRate = (state === 'racing' ? lerp(15, 11, speedNorm) : 6) * this.cameraSensitivity
    this.smoothYaw = lerpAngle(this.smoothYaw, targetCamYaw, 1 - Math.exp(-dt * yawRate))
    const sfx = Math.sin(this.smoothYaw)
    const sfz = Math.cos(this.smoothYaw)
    const srx = Math.cos(this.smoothYaw)
    const srz = -Math.sin(this.smoothYaw)

    // shake amount from surface, kerbs and speed
    const rumble = (player.offTrack ? 1 : 0) * (0.022 + speedNorm * 0.06) + player.bump * 0.024 + speedNorm * speedNorm * 0.0028
    this.shake.set(
      Math.sin(t * 41.7) * rumble + Math.sin(t * 73.1) * rumble * 0.4,
      Math.sin(t * 57.3 + 1.3) * rumble * 0.85,
      Math.sin(t * 36.9 + 0.4) * rumble * 0.5,
    )

    if (this.mode === 'CHASE' || this.mode === 'CLOSE' || this.mode === 'CINEMATIC') {
      const close = this.mode === 'CLOSE'
      const cinematic = this.mode === 'CINEMATIC'
      const accelKick = clamp(player.longAccel / 14, -1, 1)
      const baseDist = cinematic ? 10.4 : close ? 5.6 : 7.7
      const dist = baseDist + speedNorm * (close ? 1.9 : cinematic ? 2.4 : 3.1) - accelKick * 0.42 + boost * 0.3
      const height = (cinematic ? 1.5 + Math.sin(t * 0.33) * 0.85 : close ? 2.15 : 2.95) + speedNorm * 0.32 - boost * 0.08
      const sway = cinematic ? Math.sin(t * 0.21) * 2.9 : 0
      const lateralLean = -player.steer * (close ? 0.42 : 0.28) * (0.35 + speedNorm * 0.65) + sway

      const desired = new THREE.Vector3(
        carPos.x - sfx * dist + srx * lateralLean,
        carPos.y + height,
        carPos.z - sfz * dist + srz * lateralLean,
      )
      // tight follow so the car never lags behind the steering input; accel adds a small
      // pull-away while the position spring itself stays crisp
      const followRate = (cinematic ? 2.4 : lerp(11, 14, speedNorm) * this.cameraSensitivity) - Math.max(0, accelKick) * 1.2
      const r = 1 - Math.exp(-dt * Math.max(0.8, followRate))
      this.camPos.lerp(desired, r)
      this.camPos.x += this.shake.x + this.kick.x
      this.camPos.y += this.shake.y * 0.7 + this.kick.y
      this.camPos.z += this.shake.z + this.kick.z

      const lookAhead = cinematic ? 2.6 : 3.4 + speedNorm * (close ? 3.6 : 4.8)
      const lookTarget = new THREE.Vector3(
        carPos.x + fx * lookAhead + player.vx * 0.07,
        carPos.y + (cinematic ? 0.8 : 0.95) + speedNorm * 0.1,
        carPos.z + fz * lookAhead + player.vz * 0.07,
      )
      this.lookAt.lerp(lookTarget, 1 - Math.exp(-dt * (cinematic ? 3.2 : (11 + speedNorm * 4) * this.cameraSensitivity)))

      // blend from another camera mode smoothly for the first fraction of a second
      const renderPos = this.modeBlend < 1 ? this.modeFrom.clone().lerp(this.camPos, smoothstep(0, 1, this.modeBlend)) : this.camPos
      this.camera.position.copy(renderPos)
      this.camera.up.set(0, 1, 0)
      this.camera.lookAt(this.lookAt)
      const targetFov =
        (cinematic ? 42 : close ? 50 : 55) +
        speedNorm * (cinematic ? 9 : close ? 11 : 16) +
        Math.max(0, accelKick) * 2.4 +
        Math.min(0, accelKick) * -1.2 +
        boost * 5.5
      this.fov = lerp(this.fov, clamp(targetFov, 40, 82), 1 - Math.exp(-dt * 5.5))
      // subtle roll into the corner
      const roll = -player.steer * speedNorm * (close ? 0.04 : 0.032) - clamp(player.vLat / 22, -1, 1) * 0.02
      this.camera.rotateZ(roll)
      this.applyFov(dt)
    } else {
      // on-board cameras locked to the chassis
      const hood = this.mode === 'HOOD'
      const cockpit = this.mode === 'COCKPIT'
      // Eye points come from the car model so every body shape gets its own
      // driver eye-line, bonnet mount and bumper height.
      const eye = cockpit ? player.visual.cockpitEye : hood ? player.visual.hoodEye : player.visual.bumperEye
      const lx = cockpit ? eye.x : 0
      const ly = eye.y
      const lz = eye.z
      const pos = player.localToWorld(lx, ly, lz)
      const amp = ((player.offTrack ? 0.011 + speedNorm * 0.02 : 0) + player.bump * 0.013 + speedNorm * speedNorm * 0.0022) * (cockpit ? 0.7 : 1)
      const sx = Math.sin(t * 67.3) * amp + Math.sin(t * 31.1) * amp * 0.6
      const sy = Math.sin(t * 53.7 + 0.9) * amp * 0.9 + this.kick.y * 0.01
      pos.x += rx * sx + fx * this.kick.z * 0.02
      pos.y += sy
      pos.z += rz * sx + fz * this.kick.z * 0.02
      this.camera.position.copy(pos)
      this.camPos.copy(pos)

      const pitch = -clamp(player.longAccel / 32, -1, 1) * 0.028 + sy * 0.55
      const roll = clamp(player.latAccel / 34, -1, 1) * 0.024 + sx * 0.35
      this.tempE.set(pitch, Math.PI, roll, 'YXZ')
      this.tempQ.setFromEuler(this.tempE)
      this.camera.quaternion.copy(player.visual.root.quaternion).multiply(this.tempQ)
      const baseFov = cockpit ? 60 : hood ? 63 : 65
      this.fov = lerp(this.fov, baseFov + speedNorm * (cockpit ? 12 : hood ? 13 : 15) + boost * 6, 1 - Math.exp(-dt * 3.5))
      this.applyFov(dt)
    }
    void UP
    void rx
    void rz
    this.lastState = state
  }

  /** Vertical FOV after the narrow-screen floor, so portrait viewports keep a usable horizontal view. */
  private effectiveFov(fov: number) {
    const aspect = Math.max(0.3, this.camera.aspect)
    const minHalfHeight = Math.tan(THREE.MathUtils.degToRad(58) / 2)
    const needed = THREE.MathUtils.radToDeg(2 * Math.atan(minHalfHeight / aspect))
    return clamp(Math.max(fov, needed), 20, 78)
  }

  private applyFov(dt: number) {
    void dt
    const target = this.effectiveFov(this.fov)
    if (Math.abs(this.camera.fov - target) > 0.01) {
      this.camera.fov = target
      this.camera.updateProjectionMatrix()
    }
  }
}
