'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Camera, RotateCcw } from 'lucide-react'
import type { RaceGame } from '@/lib/game/RaceGame'
import type { TouchSettings } from '@/lib/game/settings'

type PedalKey = 'throttle' | 'brake' | 'handbrake'
type HoldButton = 'left' | 'right'

interface TouchControlsProps {
  gameRef: React.RefObject<RaceGame | null>
  touch: TouchSettings
}

const FULL_LOCK_DRAG_PX = 82
const TILT_FULL_LOCK_DEG = 20
const TILT_DEADZONE_DEG = 1.6

function clamp1(v: number) {
  return Math.min(1, Math.max(-1, v))
}

function supportsTilt() {
  return typeof window !== 'undefined' && typeof window.DeviceOrientationEvent !== 'undefined'
}

export function TouchControls({ gameRef, touch }: TouchControlsProps) {
  const [pedals, setPedals] = useState<Record<PedalKey, boolean>>({ throttle: false, brake: false, handbrake: false })
  const [holds, setHolds] = useState<Record<HoldButton, boolean>>({ left: false, right: false })
  const [dragging, setDragging] = useState(false)
  const [tiltEnabled, setTiltEnabled] = useState(false)
  const [tiltNeedsPermission, setTiltNeedsPermission] = useState(false)

  const wheelRef = useRef<HTMLDivElement>(null)
  const padRef = useRef<HTMLDivElement>(null)
  const steerRef = useRef(0)
  const steerPointerRef = useRef<number | null>(null)
  const steerLastXRef = useRef(0)
  const recenterRafRef = useRef(0)
  const spinRef = useRef(0)
  const tiltBaseRef = useRef<number | null>(null)
  const tiltPointerRef = useRef(false)
  const touchRef = useRef(touch)
  touchRef.current = touch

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
    tiltPointerRef.current = true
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
    tiltPointerRef.current = false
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

  /* ---------------- tilt steering (optional) ---------------- */

  useEffect(() => {
    if (touch.steerMode !== 'tilt' || !supportsTilt()) {
      setTiltNeedsPermission(false)
      return
    }
    const ctor = window.DeviceOrientationEvent as unknown as { requestPermission?: () => Promise<'granted' | 'denied'> }
    if (typeof ctor.requestPermission === 'function') {
      // iOS requires an explicit user gesture before sensor events are delivered
      setTiltNeedsPermission(true)
    } else {
      setTiltEnabled(true)
    }
  }, [touch.steerMode])

  useEffect(() => {
    if (touch.steerMode !== 'tilt' || !tiltEnabled) return
    tiltBaseRef.current = null
    const readAngle = (ev: DeviceOrientationEvent) => {
      const legacy = (window as unknown as { orientation?: number }).orientation ?? 0
      const angle = screen.orientation?.angle || legacy || 0
      const gamma = ev.gamma ?? 0
      const beta = ev.beta ?? 0
      if (angle === 90) return -beta
      if (angle === -90 || angle === 270) return beta
      if (angle === 180) return -gamma
      return gamma
    }
    const onOrientation = (ev: DeviceOrientationEvent) => {
      const raw = readAngle(ev)
      if (tiltBaseRef.current == null) tiltBaseRef.current = raw
      if (tiltPointerRef.current) return
      const delta = raw - tiltBaseRef.current
      const mag = Math.abs(delta)
      // readAngle tilts positive to the right; positive steer is a left turn
      const value = mag < TILT_DEADZONE_DEG ? 0 : -clamp1((delta / TILT_FULL_LOCK_DEG) * touchRef.current.sensitivity)
      gameRef.current?.setTiltSteer(value)
      if (wheelRef.current) wheelRef.current.style.transform = `rotate(${(-value * 150).toFixed(1)}deg)`
    }
    window.addEventListener('deviceorientation', onOrientation)
    return () => {
      window.removeEventListener('deviceorientation', onOrientation)
      gameRef.current?.setTiltSteer(null)
    }
  }, [gameRef, tiltEnabled, touch.steerMode])

  const enableTilt = async () => {
    try {
      const ctor = window.DeviceOrientationEvent as unknown as { requestPermission?: () => Promise<'granted' | 'denied'> }
      const result = typeof ctor.requestPermission === 'function' ? await ctor.requestPermission() : 'granted'
      if (result === 'granted') {
        setTiltEnabled(true)
        setTiltNeedsPermission(false)
      }
    } catch {
      /* permission dismissed */
    }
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
    tiltPointerRef.current = false
    const game = gameRef.current
    if (!game) return
    ;(['left', 'right', 'throttle', 'brake', 'handbrake'] as const).forEach((k) => game.setTouch(k, false))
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
      tiltPointerRef.current = false
      paintSteer(0)
      setPedals({ throttle: false, brake: false, handbrake: false })
      setHolds({ left: false, right: false })
      setDragging(false)
    }
    window.addEventListener('apex:input-reset', onReset)
    return () => {
      window.removeEventListener('apex:input-reset', onReset)
      releaseAll()
    }
  }, [paintSteer, releaseAll])

  const mode = touch.steerMode
  const layoutClass = touch.layout === 'mirrored' ? ' touch--mirrored' : ''
  const steeringInteractive = mode !== 'buttons'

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
          <div
            ref={padRef}
            className={`touch-wheel${dragging ? ' is-dragging' : ''}${mode === 'tilt' ? ' touch-wheel--tilt' : ''}`}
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
            <span className="touch-wheel__hint">
              {mode === 'tilt' ? 'TILT MODE' : 'DRAG TO STEER'}
            </span>
            {mode === 'tilt' && tiltNeedsPermission ? (
              <button
                type="button"
                className="touch-wheel__permit"
                onPointerDown={(e) => {
                  e.preventDefault()
                  e.stopPropagation()
                  void enableTilt()
                }}
              >
                ENABLE TILT
              </button>
            ) : null}
          </div>
        )}
      </div>

      <div className="touch__pedal-zone">
        <div className="touch__utility">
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
