'use client'

import { useEffect, useRef, useState } from 'react'
import { RotateCcw } from 'lucide-react'
import { Brand } from './Brand'

const TIPS = [
  'Brake in a straight line, then release as you turn in. Trail-braking rotates the car on the apex.',
  'Nitro refills fastest while you hold a clean line — save it for the straight after the hairpin.',
  'Wet tarmac stretches your braking zone. Release the throttle gently to keep the rear planted.',
  'Short-shift in the rain: lower revs mean the rears can put power down without spinning up.',
  'Lift and coast through fast sweepers — a stable exit is worth more than a brave entry.',
  'Tilt steering full lock is reached around 40°. Small, early inputs keep the car settled.',
  'The kerbs are quick but the grass is not. Use one wheel over the apex, never two.',
]

export interface LoadingScreenProps {
  /** Real boot progress, 0–100, derived from completed engine stages. */
  progress: number
  /** What the engine is doing right now. */
  step: string
  error: string | null
  trackId: string
  trackName: string
  trackLocation: string
  trackMap: [number, number][]
  trackLengthKm: number
  trackCorners: number
  carName: string
  carClass: string
  carHp: number
  carTopSpeed: number
  carZeroToHundred: number
  onReload: () => void
}

export function LoadingScreen({
  progress,
  step,
  error,
  trackId,
  trackName,
  trackLocation,
  trackMap,
  trackLengthKm,
  trackCorners,
  carName,
  carClass,
  carHp,
  carTopSpeed,
  carZeroToHundred,
  onReload,
}: LoadingScreenProps) {
  const [tipIdx, setTipIdx] = useState(0)
  const tipTimer = useRef(0)

  useEffect(() => {
    tipTimer.current = window.setInterval(() => setTipIdx((i) => (i + 1) % TIPS.length), 3400)
    return () => window.clearInterval(tipTimer.current)
  }, [])

  const pct = Math.max(0, Math.min(100, Math.round(progress)))
  const polyline = trackMap.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ')
  const start = trackMap[0]

  if (error) {
    return (
      <div className="loading" role="alert">
        <div className="loading__bg" aria-hidden="true" />
        <div className="loading__veil" aria-hidden="true" />
        <header className="loading__top">
          <Brand />
        </header>
        <div className="loading__error">
          <p className="kicker">SYSTEM FAULT</p>
          <h1 className="loading__error-title">
            Engine <em>offline</em>
          </h1>
          <p className="loading__error-text">{error}</p>
          <button type="button" className="btn btn--primary" onClick={onReload}>
            <RotateCcw aria-hidden="true" size={16} />
            RELOAD
          </button>
        </div>
      </div>
    )
  }

  return (
    <div className="loading" role="status" aria-live="polite" aria-label={`Loading ${trackName}, ${pct} percent`}>
      <div className="loading__bg" aria-hidden="true" />
      <div className="loading__veil" aria-hidden="true" />

      <header className="loading__top">
        <Brand />
        <div className="loading__top-meta">
          <span className="kicker">GT SERIES · SEASON 01</span>
          <span>{trackLocation}</span>
        </div>
      </header>

      <div className="loading__main">
        <div className="loading__panel loading__panel--live">
          <div className="loading__bar-head">
            <span className="loading__step">{step}</span>
            <span className="loading__pct tnum" aria-hidden="true">
              {String(pct).padStart(2, '0')}
              <i>%</i>
            </span>
          </div>
          <div
            className="loading__bar"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={pct}
            aria-label="Loading progress"
          >
            <span style={{ transform: `scaleX(${pct / 100})` }} />
          </div>
          <div className="loading__tip" key={tipIdx}>
            <span className="loading__tip-label">RACING TIP</span>
            <p>{TIPS[tipIdx]}</p>
          </div>
        </div>

        <div className="loading__panel loading__panel--track">
          <div className="loading__map-wrap">
            <svg className="loading__map" viewBox="-4 -4 108 108" aria-hidden="true">
              <polyline
                points={polyline}
                fill="none"
                stroke="rgba(244,245,246,0.12)"
                strokeWidth="5"
                strokeLinejoin="round"
                strokeLinecap="round"
              />
              <polyline
                key={trackId}
                className="loading__map-line"
                points={polyline}
                fill="none"
                stroke="var(--fg)"
                strokeWidth="1.9"
                strokeLinejoin="round"
                strokeLinecap="round"
                pathLength={1}
              />
              {start ? <circle cx={start[0]} cy={start[1]} r="2.1" fill="var(--accent-hot)" /> : null}
            </svg>
          </div>
          <div className="loading__track-info">
            <span className="kicker">CIRCUIT</span>
            <strong>{trackName}</strong>
            <span className="loading__track-loc">{trackLocation}</span>
            <span className="loading__track-stats tnum">
              <b>{trackLengthKm.toFixed(2)}</b> KM
              <i />
              <b>{trackCorners}</b> TURNS
            </span>
          </div>
        </div>

        <div className="loading__panel loading__panel--car">
          <span className="kicker">SELECTED CAR</span>
          <strong className="loading__car-name">{carName}</strong>
          <span className="loading__car-class">{carClass}</span>
          <span className="loading__car-stats tnum">
            <b>{carHp}</b> HP
            <i />
            <b>{carTopSpeed}</b> KM/H
            <i />
            <b>{carZeroToHundred.toFixed(1)}</b> S · 0–100
          </span>
        </div>
      </div>

      <footer className="loading__foot">
        <span>APEX — Created by Aayushmaan Shah</span>
        <span className="loading__foot-hint">Preparing the grid</span>
      </footer>
    </div>
  )
}
