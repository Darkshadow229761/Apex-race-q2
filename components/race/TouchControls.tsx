'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Camera, RotateCcw, Zap } from 'lucide-react'
import type { RaceGame } from '@/lib/game/RaceGame'
import type { TouchSettings } from '@/lib/game/settings'
import { requestTiltPermission, tiltEngine, tiltNeedsPermission, tiltSupported } from '@/lib/game/tilt'
import { TiltMeter, type TiltMeterHandle } from './TiltMeter'

type PedalKey = 'throttle' | 'brake' | 'handbrake' | 'nitro'
type HoldButton = 'left' | 'right'
type TiltState = 'off' | 'checking' | 'ready' | 'needs-permission' | 'denied' | 'unsupported'

interface TouchControlsProps {
  gameRef: React.RefObject<RaceGame | null>
  touch: TouchSettings
}

const FULL_LOCK_DRAG_PX = 82

function clamp1(v: number) {
  return Math.min(1, Math.max(-1, v))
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

  const wheelRef = useRef<HTMLDivElement>(null)
  const padRef = useRef<HTMLDivElement>(null)
  const steerRef = useRef(0)
  const steerPointerRef = useRef<number | null>(null)
  const steerLastXRef = useRef(0)
  const recenterRafRef = useRef(0)
  const tiltMeterRef = useRef<TiltMeterHandle>(null)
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

  /* ---------------- analog steering ---------------- */

  const paintSteer = useCallback((value: number) => {
    const v = clamp1(value)
    steerRef.current = v
    // positive steer is a left turn, i.e. anticlockwise on the wheel
    if (wheelRef.current) wheelRef.current.style.transform = `rotate(${(-v * 150).toFixed(1)}deg)`
    if (padRef.current) padRef.current.style.setProperty('--steer', v.toFixed(3))
  }, [])

  const commitSteer = useCallback(
    (value: number | null) => {
      gameRef.current?.setTouchSteer(value)
      if (value == null) paintSteer(0)
      else paintSteer(value)
    },
    [gameRef, paintSteer],
  )

  const cancelRecenter = () => {
    if (recenterRafRef.current) {
      cancelAnimationFrame(recenterRafRef.current)
      recenterRafRef.current = 0
    }
  }

  // Steering returns to centre quickly on release (exponential, ~90% in 0.12s)
  const recenter = useCallback(() => {
    cancelRecenter()
    let last = performance.now()
    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000)
      last = now
      const next = steerRef.current * Math.exp(-dt * 18)
      if (Math.abs(next) < 0.012) {
        recenterRafRef.current = 0
        commitSteer(null)
        return
      }
      commitSteer(next)
      recenterRafRef.current = requestAnimationFrame(tick)
    }
    recenterRafRef.current = requestAnimationFrame(tick)
  }, [commitSteer])

  const onSteerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (touchRef.current.steerMode === 'buttons') return
    e.preventDefault()
    if (steerPointerRef.current !== null) return
    cancelRecenter()
    try {
      e.currentTarget.setPointerCapture(e.pointerId)
    } catch {
      /* pointer already released */
    }
    steerPointerRef.current = e.pointerId
    steerLastXRef.current = e.clientX
    setDragging(true)
    // re-grab continues from the wheel's current angle
    commitSteer(steerRef.current)
  }

  const onSteerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (steerPointerRef.current !== e.pointerId) return
    e.preventDefault()
    const dx = e.clientX - steerLastXRef.current
    steerLastXRef.current = e.clientX
    const sens = touchRef.current.sensitivity
    commitSteer(steerRef.current - (dx / FULL_LOCK_DRAG_PX) * sens)
  }

  const onSteerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (steerPointerRef.current !== e.pointerId) return
    steerPointerRef.current = null
    setDragging(false)
    recenter()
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

  /* ---------------- tilt steering (device motion) ---------------- */

  const stopTiltSession = useCallback(() => {
    tiltSessionRef.current += 1
    tiltUnsubRef.current?.()
    tiltUnsubRef.current = null
    tiltEngine.stop()
    gameRef.current?.setTiltSteer(null)
    tiltMeterRef.current?.update(null)
  }, [gameRef])

  const startTiltSession = useCallback(() => {
    stopTiltSession()
    const session = tiltSessionRef.current
    tiltEngine.setSensitivity(touchRef.current.tiltSensitivity)
    tiltEngine.start()
    tiltUnsubRef.current = tiltEngine.subscribe((snapshot) => {
      if (tiltSessionRef.current !== session) return
      if (snapshot.state === 'unavailable') {
        // No sensor stream on this device after all — drop back to the selected manual mode.
        setTiltState('unsupported')
        stopTiltSession()
        return
      }
      gameRef.current?.setTiltSteer(snapshot.steer)
      tiltMeterRef.current?.update(snapshot)
    })
    setTiltState('ready')
  }, [gameRef, stopTiltSession])

  useEffect(() => {
    if (!gyroRequested) {
      stopTiltSession()
      setTiltState('off')
      return
    }
    if (!tiltSupported()) {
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
    cancelRecenter()
    steerPointerRef.current = null
    const game = gameRef.current
    if (!game) return
    ;(['left', 'right', 'throttle', 'brake', 'handbrake', 'nitro'] as const).forEach((k) => game.setTouch(k, false))
    game.setTouchSteer(null)
    game.setTiltSteer(null)
    paintSteer(0)
  }, [gameRef, paintSteer])

  // A keyboard or gamepad command always wins immediately over a steering recentre animation
  useEffect(() => {
    const onKey = () => {
      if (steerPointerRef.current === null && recenterRafRef.current) {
        cancelRecenter()
        commitSteer(null)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
      cancelRecenter()
    }
  }, [commitSteer])

  useEffect(() => {
    const onReset = () => {
      cancelRecenter()
      steerPointerRef.current = null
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

  // Gyro wins whenever it is enabled and the device has a working sensor; otherwise fall back
  // to the manual steering mode the player picked (virtual wheel or touch arrows).
  const gyroActive = gyroRequested && tiltState !== 'off' && tiltState !== 'unsupported'
  const manualMode: 'wheel' | 'buttons' = touch.steerMode === 'buttons' ? 'buttons' : 'wheel'
  const mode: 'wheel' | 'buttons' | 'tilt' = gyroActive ? 'tilt' : manualMode
  const layoutClass = touch.layout === 'mirrored' ? ' touch--mirrored' : ''
  const steeringInteractive = mode === 'wheel'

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
        ) : mode === 'tilt' ? (
          <div className="touch-tilt">
            <TiltMeter ref={tiltMeterRef} variant="hud" />
            {tiltState === 'needs-permission' || tiltState === 'denied' ? (
              <button
                type="button"
                className="touch-tilt__enable"
                onPointerDown={enableTilt}
                onClick={enableTilt}
                onContextMenu={(e) => e.preventDefault()}
              >
                {tiltState === 'denied' ? 'ALLOW MOTION ACCESS' : 'ENABLE GYRO'}
              </button>
            ) : null}
            {tiltState === 'denied' ? (
              <p className="touch-tilt__note">
                Motion access is blocked. Allow Motion &amp; Orientation in your browser&apos;s site settings, then reload. Or turn off
                Gyroscope Steering in Settings → Controls to use manual steering.
              </p>
            ) : null}
          </div>
        ) : (
          <div
            ref={padRef}
            className={`touch-wheel${dragging ? ' is-dragging' : ''}`}
            aria-label="Analog steering — drag left or right"
            onPointerDown={steeringInteractive ? onSteerDown : undefined}
            onPointerMove={steeringInteractive ? onSteerMove : undefined}
            onPointerUp={steeringInteractive ? onSteerUp : undefined}
            onPointerCancel={steeringInteractive ? onSteerUp : undefined}
            onLostPointerCapture={steeringInteractive ? onSteerUp : undefined}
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
            <span className="touch-wheel__hint">DRAG TO STEER</span>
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
