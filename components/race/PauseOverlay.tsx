'use client'

import { useEffect, useRef } from 'react'
import { Play, RotateCcw, X } from 'lucide-react'
import type { RaceSetup } from '@/lib/game/types'

export interface VolumeState {
  master: number
  engine: number
  fx: number
}

interface PauseOverlayProps {
  setup: RaceSetup
  volumes: VolumeState
  onResume: () => void
  onRestart: () => void
  onQuit: () => void
  onVolumeChange: (key: keyof VolumeState, value: number) => void
}

const SLIDERS: { key: keyof VolumeState; label: string }[] = [
  { key: 'master', label: 'Master' },
  { key: 'engine', label: 'Engine' },
  { key: 'fx', label: 'Effects' },
]

export function PauseOverlay({ setup, volumes, onResume, onRestart, onQuit, onVolumeChange }: PauseOverlayProps) {
  const resumeRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    resumeRef.current?.focus()
  }, [])

  return (
    <div className="overlay" role="presentation">
      <div className="cut pause" role="dialog" aria-modal="true" aria-labelledby="pause-title">
        <div className="cut__in pause__in">
          <p className="kicker kicker--muted">Session paused</p>
          <h2 className="pause__title" id="pause-title">
            Pit Wall
          </h2>
          <p className="pause__sub">
            Race frozen. Take a breath, tune your audio, then get back on the throttle. Setup:{' '}
            <strong>{setup.laps} laps</strong> · <strong style={{ textTransform: 'uppercase' }}>{setup.difficulty}</strong>.
          </p>

          <div className="pause__actions">
            <button type="button" className="btn-primary" onClick={onResume} ref={resumeRef}>
              <Play aria-hidden="true" size={20} fill="currentColor" />
              Resume Race
            </button>
            <button type="button" className="btn-ghost" onClick={onRestart}>
              <RotateCcw aria-hidden="true" size={18} />
              Restart Race
            </button>
            <button type="button" className="btn-ghost" onClick={onQuit}>
              <X aria-hidden="true" size={18} />
              Quit to Menu
            </button>
          </div>

          <div className="sliders">
            {SLIDERS.map((s) => (
              <label className="slider" key={s.key}>
                <span>{s.label}</span>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={volumes[s.key]}
                  onChange={(e) => onVolumeChange(s.key, Number(e.target.value))}
                  aria-label={`${s.label} volume`}
                />
                <output>{Math.round(volumes[s.key] * 100)}%</output>
              </label>
            ))}
          </div>

          <div className="pause__keys" aria-label="Controls reminder">
            <div>
              <kbd className="key">W</kbd>
              <kbd className="key">S</kbd> Throttle / brake
            </div>
            <div>
              <kbd className="key">A</kbd>
              <kbd className="key">D</kbd> Steer
            </div>
            <div>
              <kbd className="key">Space</kbd> Handbrake
            </div>
            <div>
              <kbd className="key">C</kbd> Camera
            </div>
            <div>
              <kbd className="key">R</kbd> Repair vehicle
            </div>
            <div>
              <kbd className="key">T</kbd> Reset to track
            </div>
            <div>
              <kbd className="key">Esc</kbd> Pause
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
