'use client'

import { forwardRef, useImperativeHandle, useRef } from 'react'
import type { TiltSensorState, TiltSnapshot } from '@/lib/game/tilt'

export interface TiltMeterHandle {
  /** Paints the gauge imperatively; call once per animation frame instead of through React state. */
  update(snapshot: TiltSnapshot | null): void
}

interface TiltMeterProps {
  variant?: 'hud' | 'panel'
  title?: string
  className?: string
}

const STATUS_TEXT: Record<TiltSensorState, string> = {
  idle: 'TILT OFFLINE',
  waiting: 'SYNCING SENSOR',
  calibrating: 'HOLD STEADY',
  active: 'TILT ACTIVE',
  unavailable: 'NO SENSOR',
}

/** Percentage of the track the thumb travels either side of centre. */
const TRAVEL = 43

export const TiltMeter = forwardRef<TiltMeterHandle, TiltMeterProps>(function TiltMeter(
  { variant = 'hud', title = 'Tilt Steering', className },
  ref,
) {
  const rootRef = useRef<HTMLDivElement>(null)
  const thumbRef = useRef<HTMLSpanElement>(null)
  const fillRef = useRef<HTMLSpanElement>(null)
  const degRef = useRef<HTMLSpanElement>(null)
  const statusRef = useRef<HTMLSpanElement>(null)

  useImperativeHandle(ref, () => ({
    update(snapshot) {
      const root = rootRef.current
      if (!root) return
      const state = snapshot?.state ?? 'idle'
      const live = state === 'active' || state === 'calibrating'
      // Snapshot steer is positive to the left; the gauge reads left-to-right.
      const right = snapshot && live ? Math.max(-1, Math.min(1, -snapshot.steer)) : 0
      const travel = Math.abs(right) * TRAVEL

      if (thumbRef.current) thumbRef.current.style.left = `${50 + right * TRAVEL}%`
      if (fillRef.current) {
        fillRef.current.style.left = `${right >= 0 ? 50 : 50 - travel}%`
        fillRef.current.style.width = `${travel}%`
      }
      if (degRef.current) {
        const deg = snapshot ? snapshot.tiltDeg : 0
        degRef.current.textContent =
          Math.abs(deg) < 0.5 || !live ? '0°' : `${Math.abs(Math.round(deg))}° ${deg > 0 ? 'R' : 'L'}`
      }
      if (statusRef.current) {
        statusRef.current.textContent = state === 'active' && snapshot?.gyro ? 'GYRO + TILT' : STATUS_TEXT[state]
      }
      if (root.dataset.state !== state) root.dataset.state = state
      root.setAttribute('aria-valuenow', right.toFixed(2))
    },
  }))

  return (
    <div
      ref={rootRef}
      className={`tilt-meter tilt-meter--${variant}${className ? ` ${className}` : ''}`}
      data-state="idle"
      role="meter"
      aria-label="Tilt steering position"
      aria-valuemin={-1}
      aria-valuemax={1}
      aria-valuenow={0}
    >
      <div className="tilt-meter__head">
        <span className="tilt-meter__title">{title}</span>
        <span className="tilt-meter__deg tnum" ref={degRef}>
          0°
        </span>
      </div>
      <div className="tilt-meter__track">
        <span className="tilt-meter__fill" ref={fillRef} />
        <span className="tilt-meter__center" />
        <span className="tilt-meter__thumb" ref={thumbRef} />
      </div>
      <div className="tilt-meter__foot">
        <span className="tilt-meter__side">L</span>
        <span className="tilt-meter__status" ref={statusRef}>
          TILT OFFLINE
        </span>
        <span className="tilt-meter__side">R</span>
      </div>
    </div>
  )
})
