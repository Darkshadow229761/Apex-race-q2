'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Camera, RotateCcw, Zap } from 'lucide-react'
import type { RaceGame } from '@/lib/game/RaceGame'
import type { TouchSettings } from '@/lib/game/settings'
import { requestTiltPermission, tiltEngine, tiltNeedsPermission, tiltSupported } from '@/lib/game/tilt'

type PedalKey = 'throttle' | 'brake' | 'handbrake' | 'nitro'
type HoldButton = 'left' | 'right'
type TiltState = 'off' | 'checking' | 'ready' | 'needs-permission' | 'denied' | 'unsupported'

interface TouchControlsProps {
  gameRef: React.RefObject<RaceGame | null>
  touch: TouchSettings
}

const FULL_LOCK_DRAG_PX = 82
/** Time constant for handing steering back from a manual drag to the live gyro command. */
const OVERRIDE_RELEASE_TAU_S = 0.11
/** Exponential recentre rate for the manual wheel when gyro is not driving. */
const MANUAL_RECENTER_RATE = 18
const MANUAL_EPSILON = 0.012
/** Wheel rotation at full lock, matching the rotor artwork. */
const WHEEL_MAX_ROTATION_DEG = 150

function clamp1(v: number) {
  return Math.min(1, Math.max(-1, v))
}

interface ManualSteer {
  active: boolean
  pointerId: number | null
  lastX: number
  value: number
}

export function TouchControls({ gameRef, touch }: TouchControlsProps) {
  const [pedals, setPedals] = useState<Record<PedalKey, boolean>>({ throttle: false, brake: false, handbrake: false, nitro: false })
  const [holds, setHolds] = useState<Record<HoldButton, boolean>>({ left: false, right: false })
  const [dragging, setDragging] = useState(false)
  // Gyro steering is the default on supported touch devices; manual steering is the fallback.
  const gyroRequested = touch.gyroEnabled !== false
  const [tiltState, setTiltState] = useState<TiltState>(() =>
    gyroRequested ? (tiltSupported() ? 'checking' : 'unsupported') : 'off',
  )
  // True only while the sensor is actually streaming and has steering authority.
  const [gyroLive, setGyroLive] = useState(false)

  const wheelRef = useRef<HTMLDivElement>(null)
  const padRef = useRef<HTMLDivElement>(null)
  /** Last steering command painted on the wheel and sent to the game (-1..1, positive = left). */
  const steerRef = useRef(0)
  const manualRef = useRef<ManualSteer>({ active: false, pointerId: null, lastX: 0, value: 0 })
  /** 1 while manual input owns steering, decays to 0 to hand control back to the gyro. */
  const overrideRef = useRef(0)
  const gyroSteerRef = useRef(0)
  /** True while the tilt sensor has steering authority (including its calibration hold). */
  const gyroLiveRef = useRef(false)
  const tiltSessionRef = useRef(0)
  const tiltUnsubRef = useRef<(() => void) | null>(null)
  const enableLockRef = useRef(0)
  const aliveRef = useRef(true)
  const touchRef = useRef(touch)
  touchRef.current = touch

  useEffect(() => {
    aliveRef.current = true
    return () => {
      aliveRef.current = false
    }
  }, [])

  /* ---------------- wheel rendering ---------------- */

  const paintSteer = useCallback((value: number) => {
    const v = clamp1(value)
    steerRef.current = v
    // positive steer is a left turn, i.e. anticlockwise on the wheel
    if (wheelRef.current) wheelRef.current.style.transform = `rotate(${(-v * WHEEL_MAX_ROTATION_DEG).toFixed(1)}deg)`
    if (padRef.current) padRef.current.style.setProperty('--steer', v.toFixed(3))
  }, [])

  /* ---------------- steering arbitration (one rAF loop) ---------------- */

  useEffect(() => {
    let raf = 0
    let last = performance.now()

    const tick = (now: number) => {
      raf = requestAnimationFrame(tick)
      const dt = Math.min(0.05, Math.max(0.001, (now - last) / 1000))
      last = now
      const game = gameRef.current
      if (!game) return
      const manual = manualRef.current

      if (gyroLiveRef.current) {
        // Gyro steering drives the wheel; a manual drag temporarily takes over, and after
        // release the command blends smoothly back to the live gyro angle.
        if (manual.active) {
          overrideRef.current = 1
          paintSteer(manual.value)
          game.setTouchSteer(manual.value)
          return
        }
        let weight = overrideRef.current
        if (weight > 0) {
          weight *= Math.exp(-dt / OVERRIDE_RELEASE_TAU_S)
          if (weight < 0.01) weight = 0
          overrideRef.current = weight
        }
        const gyro = gyroSteerRef.current
        if (weight === 0) {
          // Keep the manual anchor on the live wheel angle so the next grab starts there.
          manual.value = gyro
          paintSteer(gyro)
          game.setTouchSteer(gyro)
        } else {
          const blended = gyro + (manual.value - gyro) * weight
          paintSteer(blended)
          game.setTouchSteer(blended)
        }
        return
      }

      // Gyro is off, unavailable or not permitted yet: manual steering owns the wheel.
      if (touchRef.current.steerMode === 'buttons') {
        manual.active = false
        manual.pointerId = null
        manual.value = 0
        overrideRef.current = 0
        gyroSteerRef.current = 0
        paintSteer(0)
        game.setTouchSteer(null)
        return
      }
      if (manual.active) {
        paintSteer(manual.value)
        game.setTouchSteer(manual.value)
        return
      }
      if (manual.value !== 0) {
        const next = manual.value * Math.exp(-dt * MANUAL_RECENTER_RATE)
        if (Math.abs(next) < MANUAL_EPSILON) {
          manual.value = 0
          paintSteer(0)
          game.setTouchSteer(null)
        } else {
          manual.value = next
          paintSteer(next)
          game.setTouchSteer(next)
        }
        return
      }
      // Released and centred: drop the analog command so keyboard/gamepad steering is untouched.
      game.setTouchSteer(null)
    }

    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [gameRef, paintSteer])

  /* ---------------- wheel drag (manual override) ---------------- */

  const onSteerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const manual = manualRef.current
    if (manual.pointerId !== null) return
    e.preventDefault()
    try {
      e.currentTarget.setPointerCapture(e.pointerId)
    } catch {
      /* pointer already released */
    }
    manual.pointerId = e.pointerId
    manual.active = true
    manual.lastX = e.clientX
    // Continue from the wheel's current angle (which the gyro may be holding).
    manual.value = steerRef.current
    if (gyroLiveRef.current) overrideRef.current = 1
    setDragging(true)
  }

  const onSteerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const manual = manualRef.current
    if (manual.pointerId !== e.pointerId) return
    e.preventDefault()
    const dx = e.clientX - manual.lastX
    manual.lastX = e.clientX
    const sens = touchRef.current.sensitivity
    manual.value = clamp1(manual.value - (dx / FULL_LOCK_DRAG_PX) * sens)
    if (manual.active) {
      paintSteer(manual.value)
      gameRef.current?.setTouchSteer(manual.value)
    }
  }

  const onSteerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const manual = manualRef.current
    if (manual.pointerId !== e.pointerId) return
    manual.pointerId = null
    manual.active = false
    setDragging(false)
    // The rAF loop blends back to the gyro when live, or recentres the manual wheel otherwise.
  }

  /* ---------------- buttons-mode steering (instant press/release) ---------------- */

  const setHold = (key: HoldButton, pressed: boolean) => {
    gameRef.current?.setTouch(key, pressed)
    setHolds((prev) => (prev[key] === pressed ? prev : { ...prev, [key]: pressed }))
  }

  const holdHandlers = (key: HoldButton) => ({
    onPointerDown: (e: React.PointerEvent<HTMLButtonElement>) => {
      e.preventDefault()
      try {
        e.currentTarget.setPointerCapture(e.pointerId)
      } catch {
        /* pointer already released */
      }
      setHold(key, true)
    },
    onPointerUp: (e: React.PointerEvent<HTMLButtonElement>) => {
      e.preventDefault()
      setHold(key, false)
    },
    onPointerCancel: () => setHold(key, false),
    onLostPointerCapture: () => setHold(key, false),
    onContextMenu: (e: React.MouseEvent) => e.preventDefault(),
  })

  /* ---------------- pedals & handbrake ---------------- */

  const setPedal = (key: PedalKey, pressed: boolean) => {
    gameRef.current?.setTouch(key, pressed)
    setPedals((prev) => (prev[key] === pressed ? prev : { ...prev, [key]: pressed }))
  }

  const pedalHandlers = (key: PedalKey) => ({
    onPointerDown: (e: React.PointerEvent<HTMLButtonElement>) => {
      e.preventDefault()
      try {
        e.currentTarget.setPointerCapture(e.pointerId)
      } catch {
        /* pointer already released */
      }
      setPedal(key, true)
    },
    onPointerUp: (e: React.PointerEvent<HTMLButtonElement>) => {
      e.preventDefault()
      setPedal(key, false)
    },
    onPointerCancel: () => setPedal(key, false),
    onLostPointerCapture: () => setPedal(key, false),
    onContextMenu: (e: React.MouseEvent) => e.preventDefault(),
  })

  /* ---------------- tilt steering session ---------------- */

  const setGyroAuthority = useCallback((live: boolean) => {
    if (gyroLiveRef.current === live) return
    gyroLiveRef.current = live
    // If the wheel was being held manually while the sensor came online, ease that angle
    // into the gyro command instead of snapping.
    if (live) overrideRef.current = 1
    if (aliveRef.current) setGyroLive(live)
  }, [])

  const stopTiltSession = useCallback(() => {
    tiltSessionRef.current += 1
    tiltUnsubRef.current?.()
    tiltUnsubRef.current = null
    setGyroAuthority(false)
    gyroSteerRef.current = 0
    tiltEngine.stop()
  }, [setGyroAuthority])

  const startTiltSession = useCallback(() => {
    stopTiltSession()
    const session = tiltSessionRef.current
    tiltEngine.setSensitivity(touchRef.current.tiltSensitivity)
    tiltEngine.start()
    // The sensor only takes steering authority once samples are actually arriving; until
    // then (or after a stream stall) the manual wheel stays in control, and the session
    // keeps listening so it can take over again when samples resume.
    tiltUnsubRef.current = tiltEngine.subscribe((snapshot) => {
      if (tiltSessionRef.current !== session) return
      const live = snapshot.state === 'calibrating' || snapshot.state === 'active'
      setGyroAuthority(live)
      gyroSteerRef.current = live ? snapshot.steer : 0
    })
    setTiltState('ready')
  }, [setGyroAuthority, stopTiltSession])

  useEffect(() => {
    if (!gyroRequested) {
      stopTiltSession()
      setTiltState('off')
      return
    }
    if (!tiltSupported()) {
      stopTiltSession()
      setTiltState('unsupported')
      return
    }
    let cancelled = false
    setTiltState('checking')
    const arm = async () => {
      if (tiltNeedsPermission()) {
        // Safari remembers an earlier grant, so this resolves silently in later races;
        // before the first grant it rejects outside a tap and we fall back to the button.
        const result = await requestTiltPermission()
        if (cancelled) return
        tiltEngine.notePermission(result)
        if (result === 'unsupported') {
          setTiltState('unsupported')
          return
        }
        if (result !== 'granted') {
          setTiltState('needs-permission')
          return
        }
      }
      if (cancelled) return
      startTiltSession()
    }
    void arm()
    return () => {
      cancelled = true
      stopTiltSession()
    }
  }, [gyroRequested, startTiltSession, stopTiltSession])

  useEffect(() => {
    tiltEngine.setSensitivity(touch.tiltSensitivity)
  }, [touch.tiltSensitivity])

  const enableTilt = (e: React.SyntheticEvent) => {
    e.preventDefault()
    e.stopPropagation()
    const now = performance.now()
    if (now - enableLockRef.current < 600) return
    enableLockRef.current = now
    setTiltState('checking')
    void requestTiltPermission().then((result) => {
      if (!aliveRef.current) return
      tiltEngine.notePermission(result)
      if (result === 'granted') startTiltSession()
      else if (result === 'unsupported') setTiltState('unsupported')
      else setTiltState('denied')
    })
  }

  // Pointer-down gives instant response while click keeps the chip keyboard-accessible;
  // the timestamp stops both paths from cycling the camera twice for one tap.
  const lastCamRef = useRef(0)
  const cycleCam = () => {
    const now = performance.now()
    if (now - lastCamRef.current < 350) return
    lastCamRef.current = now
    gameRef.current?.cycleCamera()
  }

  /* ---------------- lifecycle: release everything cleanly ---------------- */

  const releaseAll = useCallback(() => {
    const manual = manualRef.current
    manual.pointerId = null
    manual.active = false
    manual.value = 0
    overrideRef.current = 0
    gyroSteerRef.current = 0
    paintSteer(0)
    const game = gameRef.current
    if (!game) return
    ;(['left', 'right', 'throttle', 'brake', 'handbrake', 'nitro'] as const).forEach((k) => game.setTouch(k, false))
    game.setTouchSteer(null)
  }, [gameRef, paintSteer])

  useEffect(() => {
    const onReset = () => {
      const manual = manualRef.current
      manual.pointerId = null
      manual.active = false
      manual.value = 0
      overrideRef.current = 0
      paintSteer(0)
      setPedals({ throttle: false, brake: false, handbrake: false, nitro: false })
      setHolds({ left: false, right: false })
      setDragging(false)
    }
    window.addEventListener('apex:input-reset', onReset)
    return () => {
      window.removeEventListener('apex:input-reset', onReset)
      releaseAll()
    }
  }, [paintSteer, releaseAll])

  /* ---------------- render ---------------- */

  // The circular wheel is the one steering control on screen, manual or gyro-driven.
  const mode: 'wheel' | 'buttons' = gyroLive || touch.steerMode !== 'buttons' ? 'wheel' : 'buttons'
  const showGyroEnable = gyroRequested && !gyroLive && (tiltState === 'needs-permission' || tiltState === 'denied')
  const layoutClass = touch.layout === 'mirrored' ? ' touch--mirrored' : ''

  return (
    <div
      className={`touch touch--${mode}${layoutClass}`}
      aria-label="Touch driving controls"
      onContextMenu={(e) => e.preventDefault()}
      onPointerDown={(e) => e.preventDefault()}
    >
      <div className="touch__steer-zone">
        {mode === 'buttons' ? (
          <div className="touch__steer-buttons">
            <button
              type="button"
              className={`touch-steer-btn${holds.left ? ' is-down' : ''}`}
              aria-label="Steer left"
              aria-pressed={holds.left}
              {...holdHandlers('left')}
            >
              <ArrowLeft aria-hidden="true" strokeWidth={2.2} size={26} />
            </button>
            <button
              type="button"
              className={`touch-steer-btn${holds.right ? ' is-down' : ''}`}
              aria-label="Steer right"
              aria-pressed={holds.right}
              {...holdHandlers('right')}
            >
              <ArrowRight aria-hidden="true" strokeWidth={2.2} size={26} />
            </button>
          </div>
        ) : (
          <div className="touch__wheel-stack">
            {showGyroEnable ? (
              <>
                <button
                  type="button"
                  className="touch-gyro-enable"
                  onPointerDown={enableTilt}
                  onClick={enableTilt}
                  onContextMenu={(e) => e.preventDefault()}
                >
                  {tiltState === 'denied' ? 'ALLOW MOTION ACCESS' : 'ENABLE GYRO'}
                </button>
                {tiltState === 'denied' ? (
                  <p className="touch-gyro-note">
                    Motion access is blocked. Allow Motion &amp; Orientation in your browser&apos;s site settings, then reload. Or turn off
                    Gyroscope Steering in Settings → Controls to use manual steering.
                  </p>
                ) : null}
              </>
            ) : null}
            <div
              ref={padRef}
              className={`touch-wheel${dragging ? ' is-dragging' : ''}`}
              aria-label={gyroLive ? 'Steering wheel — tilt the device or drag left and right to override' : 'Analog steering — drag left or right'}
              onPointerDown={onSteerDown}
              onPointerMove={onSteerMove}
              onPointerUp={onSteerUp}
              onPointerCancel={onSteerUp}
              onLostPointerCapture={onSteerUp}
            >
              <div className="touch-wheel__ring">
                <div className="touch-wheel__rotor" ref={wheelRef}>
                  <svg viewBox="0 0 120 120" aria-hidden="true">
                    <circle cx="60" cy="60" r="50" fill="none" stroke="currentColor" strokeWidth="9" />
                    <circle cx="60" cy="60" r="50" fill="none" stroke="rgba(255,255,255,0.22)" strokeWidth="1.5" />
                    <path d="M16 62 H52 M68 62 H104" stroke="currentColor" strokeWidth="8" strokeLinecap="round" />
                    <path d="M60 64 V106" stroke="currentColor" strokeWidth="7" strokeLinecap="round" />
                    <circle cx="60" cy="60" r="17" fill="rgba(10,11,13,0.85)" stroke="currentColor" strokeWidth="4" />
                    <rect x="58" y="10" width="4" height="12" rx="2" fill="var(--accent-hot, #e10600)" />
                  </svg>
                </div>
              </div>
              <span className="touch-wheel__hint">{gyroLive ? 'TILT OR DRAG' : 'DRAG TO STEER'}</span>
            </div>
          </div>
        )}
      </div>

      <div className="touch__pedal-zone">
        <div className="touch__utility">
          <button
            type="button"
            className={`touch-chip touch-chip--nitro${pedals.nitro ? ' is-down' : ''}`}
            aria-label="Nitro boost"
            aria-pressed={pedals.nitro}
            {...pedalHandlers('nitro')}
          >
            <Zap aria-hidden="true" size={13} />
            NITRO
          </button>
          <button
            type="button"
            className={`touch-chip${pedals.handbrake ? ' is-down' : ''}`}
            aria-label="Handbrake"
            aria-pressed={pedals.handbrake}
            {...pedalHandlers('handbrake')}
          >
            DRIFT
          </button>
          <button
            type="button"
            className="touch-chip"
            aria-label="Reset car to the track"
            onPointerDown={(e) => {
              e.preventDefault()
              e.stopPropagation()
              gameRef.current?.resetPlayer()
            }}
            onClick={() => gameRef.current?.resetPlayer()}
            onContextMenu={(e) => e.preventDefault()}
          >
            <RotateCcw aria-hidden="true" size={13} />
            RESET
          </button>
          <button
            type="button"
            className="touch-chip"
            aria-label="Change camera"
            onPointerDown={(e) => {
              e.preventDefault()
              e.stopPropagation()
              cycleCam()
            }}
            onClick={cycleCam}
            onContextMenu={(e) => e.preventDefault()}
          >
            <Camera aria-hidden="true" size={13} />
            CAM
          </button>
        </div>
        <div className="touch__pedals">
          <button
            type="button"
            className={`touch-pedal touch-pedal--brake${pedals.brake ? ' is-down' : ''}`}
            aria-label="Brake"
            aria-pressed={pedals.brake}
            {...pedalHandlers('brake')}
          >
            <ArrowDown aria-hidden="true" strokeWidth={2.2} size={20} />
            <span>BRAKE</span>
          </button>
          <button
            type="button"
            className={`touch-pedal touch-pedal--throttle${pedals.throttle ? ' is-down' : ''}`}
            aria-label="Throttle"
            aria-pressed={pedals.throttle}
            {...pedalHandlers('throttle')}
          >
            <ArrowUp aria-hidden="true" strokeWidth={2.4} size={22} />
            <span>GAS</span>
          </button>
        </div>
      </div>
    </div>
  )
}
