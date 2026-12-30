import { clamp } from './config'
import { DEFAULT_BINDINGS, type KeyBindings } from './settings'

export type DriveAction = 'camera' | 'reset' | 'shiftUp' | 'shiftDown'
export type TouchKey = 'left' | 'right' | 'throttle' | 'brake' | 'handbrake' | 'nitro'

export interface InputSample {
  throttle: number
  brake: number
  /** -1..1, positive steers left: the sign follows the vehicle's positive-yaw-rate (anticlockwise) convention. */
  steer: number
  handbrake: number
  nitro: number
}

/** Arrow keys always mirror the primary drive bindings, on top of any custom keys the player picks. */
const ALT_KEYS: Partial<Record<keyof KeyBindings, string[]>> = {
  throttle: ['ArrowUp'],
  brake: ['ArrowDown'],
  steerLeft: ['ArrowLeft'],
  steerRight: ['ArrowRight'],
  nitro: ['ShiftRight'],
}

const PREVENT_DEFAULT = new Set(['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'])
const PAD_DEADZONE = 0.08

/**
 * Single low-latency input source for the car. Keyboard, gamepad, touch pedals and
 * analog touch/tilt steering are merged here once per frame, with no smoothing:
 * the simulator receives the raw command immediately and models steering inertia itself.
 */
export class InputManager {
  private keys = new Set<string>()
  private bindings: KeyBindings = { ...DEFAULT_BINDINGS }
  private gamepadEnabled = true
  private suspended = true
  private padPrev: boolean[] = []
  private touch = { left: false, right: false, throttle: false, brake: false, handbrake: false, nitro: false }
  private touchSteer: number | null = null
  private tiltSteer: number | null = null
  private readonly onAction: (action: DriveAction) => void

  constructor(onAction: (action: DriveAction) => void) {
    this.onAction = onAction
    window.addEventListener('keydown', this.onKeyDown, { passive: false })
    window.addEventListener('keyup', this.onKeyUp)
    window.addEventListener('blur', this.onBlur)
    window.addEventListener('pagehide', this.onBlur)
    document.addEventListener('visibilitychange', this.onVisibility)
  }

  dispose() {
    window.removeEventListener('keydown', this.onKeyDown)
    window.removeEventListener('keyup', this.onKeyUp)
    window.removeEventListener('blur', this.onBlur)
    window.removeEventListener('pagehide', this.onBlur)
    document.removeEventListener('visibilitychange', this.onVisibility)
  }

  setBindings(bindings: KeyBindings) {
    this.bindings = { ...bindings }
  }

  setGamepadEnabled(enabled: boolean) {
    this.gamepadEnabled = enabled
    if (!enabled) this.padPrev = []
  }

  setSuspended(suspended: boolean) {
    this.suspended = suspended
    if (suspended) this.clear()
  }

  setTouchSteer(value: number | null) {
    this.touchSteer = value == null ? null : clamp(value, -1, 1)
  }

  setTiltSteer(value: number | null) {
    this.tiltSteer = value == null ? null : clamp(value, -1, 1)
  }

  setTouch(key: TouchKey, pressed: boolean) {
    this.touch[key] = pressed
  }

  /** Drops every held input so nothing stays latched after pause, blur or a lost pointer. */
  clear(resetTilt = true) {
    this.keys.clear()
    this.touch = { left: false, right: false, throttle: false, brake: false, handbrake: false, nitro: false }
    this.touchSteer = null
    if (resetTilt) this.tiltSteer = null
    this.padPrev = []
    window.dispatchEvent(new Event('apex:input-reset'))
  }

  sample(opts: { steeringSensitivity: number; brakeSensitivity: number }): InputSample {
    if (this.suspended) return { throttle: 0, brake: 0, steer: 0, handbrake: 0, nitro: 0 }
    const held = (action: keyof KeyBindings) => {
      if (this.keys.has(this.bindings[action])) return true
      const alts = ALT_KEYS[action]
      if (alts) for (const code of alts) if (this.keys.has(code)) return true
      return false
    }

    let throttle = held('throttle') || this.touch.throttle ? 1 : 0
    let brake = held('brake') || this.touch.brake ? 1 : 0
    let handbrake = held('handbrake') || this.touch.handbrake ? 1 : 0
    const digitalSteer = clamp(
      (held('steerLeft') ? 1 : 0) - (held('steerRight') ? 1 : 0) + (this.touch.left ? 1 : 0) - (this.touch.right ? 1 : 0),
      -1,
      1,
    )

    const pad = this.readGamepad()
    let digital = digitalSteer
    if (pad) {
      throttle = Math.max(throttle, pad.throttle)
      brake = Math.max(brake, pad.brake)
      if (pad.handbrake) handbrake = 1
      digital = clamp(digital + pad.steer, -1, 1)
    }

    const scaledDigital = clamp(digital * opts.steeringSensitivity, -1, 1)
    // analog touch/tilt steering takes over whenever it is held; a keyboard/gamepad command blends on top
    const analog = this.touchSteer ?? this.tiltSteer
    let steer: number
    if (analog != null) steer = Math.abs(digital) > 0.25 ? clamp(analog + scaledDigital, -1, 1) : analog
    else steer = scaledDigital

    return {
      throttle: clamp(throttle, 0, 1),
      brake: clamp(brake * opts.brakeSensitivity, 0, 1),
      steer: clamp(steer, -1, 1),
      handbrake: clamp(handbrake, 0, 1),
      nitro: held('nitro') || this.touch.nitro ? 1 : 0,
    }
  }

  private isTypingTarget(e: KeyboardEvent) {
    const el = e.target as HTMLElement | null
    const tag = el?.tagName
    return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el?.isContentEditable === true
  }

  private onKeyDown = (e: KeyboardEvent) => {
    if (this.isTypingTarget(e)) return
    if (e.metaKey || e.ctrlKey || e.altKey) return
    if (PREVENT_DEFAULT.has(e.code)) e.preventDefault()
    if (this.suspended) return
    this.keys.add(e.code)
    if (e.repeat) return
    const b = this.bindings
    if (e.code === b.camera) this.onAction('camera')
    else if (e.code === b.reset) this.onAction('reset')
    else if (e.code === b.shiftUp) this.onAction('shiftUp')
    else if (e.code === b.shiftDown) this.onAction('shiftDown')
  }

  private onKeyUp = (e: KeyboardEvent) => {
    this.keys.delete(e.code)
  }

  private onBlur = () => {
    this.clear()
  }

  private onVisibility = () => {
    if (document.hidden) this.clear()
  }

  private readGamepad() {
    if (!this.gamepadEnabled || typeof navigator === 'undefined' || !navigator.getGamepads) return null
    let pad: Gamepad | null = null
    for (const p of navigator.getGamepads()) {
      if (p && p.connected) {
        pad = p
        break
      }
    }
    if (!pad) {
      this.padPrev = []
      return null
    }
    const edge = (i: number) => {
      const cur = !!pad!.buttons[i]?.pressed
      const prev = this.padPrev[i] ?? false
      this.padPrev[i] = cur
      return cur && !prev
    }
    if (edge(1)) this.onAction('camera')
    if (edge(2)) this.onAction('reset')
    if (edge(5)) this.onAction('shiftUp')
    if (edge(4)) this.onAction('shiftDown')
    const axis = pad.axes[0] ?? 0
    return {
      // stick left reports a negative axis value; positive steer is a left turn
      steer: Math.abs(axis) > PAD_DEADZONE ? -axis : 0,
      throttle: pad.buttons[7]?.value ?? 0,
      brake: pad.buttons[6]?.value ?? 0,
      handbrake: !!pad.buttons[0]?.pressed,
    }
  }
}
