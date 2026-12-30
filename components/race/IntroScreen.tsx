'use client'

import { useCallback, useEffect, useRef, useState } from 'react'

export interface IntroScreenProps {
  carManufacturer: string
  carName: string
  carHp: number
  carTopSpeed: number
  carZeroToHundred: number
  trackName: string
  trackLocation: string
  /** Fire the starter + throttle blip. Returns false while the audio graph is still locked. */
  onIgnition: () => boolean
  /** Headlight brightness ramp, 0 (off) → 1 (full). */
  onHeadlights: (level: number) => void
  onDone: () => void
}

type IntroPhase = 'ignite' | 'logo' | 'capture' | 'tag'

const PHASE_AT: [number, IntroPhase][] = [
  [420, 'logo'],
  [3000, 'capture'],
  [5450, 'tag'],
]
const IGNITION_AT = 120
const AUTO_END_AT = 7900
const HEADLIGHT_START = 500
const HEADLIGHT_FULL = 4300

const easeInOut = (t: number) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2)

export function IntroScreen({
  carManufacturer,
  carName,
  carHp,
  carTopSpeed,
  carZeroToHundred,
  trackName,
  trackLocation,
  onIgnition,
  onHeadlights,
  onDone,
}: IntroScreenProps) {
  const [phase, setPhase] = useState<IntroPhase>('ignite')
  const [leaving, setLeaving] = useState(false)
  const [lightsOn, setLightsOn] = useState(false)
  const finishedRef = useRef(false)
  const ignitedRef = useRef(false)
  const igniteRef = useRef(onIgnition)
  const lightsRef = useRef(onHeadlights)
  const doneRef = useRef(onDone)
  igniteRef.current = onIgnition
  lightsRef.current = onHeadlights
  doneRef.current = onDone

  const finish = useCallback(() => {
    if (finishedRef.current) return
    finishedRef.current = true
    setLeaving(true)
    window.setTimeout(() => doneRef.current(), 480)
  }, [])

  useEffect(() => {
    const timers: number[] = []
    for (const [at, next] of PHASE_AT) timers.push(window.setTimeout(() => setPhase(next), at))
    timers.push(window.setTimeout(finish, AUTO_END_AT))

    const t0 = performance.now()
    let raf = 0
    const tick = () => {
      const el = performance.now() - t0
      const raw = (el - HEADLIGHT_START) / (HEADLIGHT_FULL - HEADLIGHT_START)
      const level = easeInOut(Math.max(0, Math.min(1, raw)))
      lightsRef.current(level)
      if (level > 0.05) setLightsOn(true)
      if (raw < 1) raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)

    // WebAudio needs a gesture: retry the ignition on the first interaction if it was blocked.
    const tryIgnite = () => {
      if (ignitedRef.current) return
      ignitedRef.current = igniteRef.current()
    }
    timers.push(window.setTimeout(tryIgnite, IGNITION_AT))
    window.addEventListener('pointerdown', tryIgnite)
    window.addEventListener('keydown', tryIgnite)

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' || e.key === 'Enter' || e.key === ' ') {
        e.preventDefault()
        finish()
      }
    }
    window.addEventListener('keydown', onKey)

    return () => {
      timers.forEach((id) => window.clearTimeout(id))
      cancelAnimationFrame(raf)
      window.removeEventListener('pointerdown', tryIgnite)
      window.removeEventListener('keydown', tryIgnite)
      window.removeEventListener('keydown', onKey)
    }
  }, [finish])

  const step = (['ignite', 'logo', 'capture', 'tag'] as IntroPhase[]).indexOf(phase)

  return (
    <section
      className={`intro intro--${phase}${lightsOn ? ' is-lit' : ''}${leaving ? ' is-leaving' : ''}`}
      onClick={finish}
      aria-label="APEX opening sequence"
      role="dialog"
      aria-modal="true"
    >
      <div className="intro__bars" aria-hidden="true">
        <i />
        <i />
      </div>
      <div className="intro__vignette" aria-hidden="true" />

      <button
        type="button"
        className="intro__skip"
        onClick={(e) => {
          e.stopPropagation()
          finish()
        }}
      >
        SKIP INTRO
        <kbd>ESC</kbd>
      </button>

      <div className="intro__brand">
        <p className="intro__eyebrow">A NEW STANDARD OF VIRTUAL GT RACING</p>
        <h1 className="intro__logo" aria-label="APEX Racing">
          <span className="intro__logo-apex" aria-hidden="true">
            <b>A</b>
            <b>P</b>
            <b>E</b>
            <b>X</b>
          </span>
          <span className="intro__logo-slash" aria-hidden="true">
            //
          </span>
          <span className="intro__logo-sub">RACING</span>
        </h1>
        <p className="intro__credit">APEX — Created by Aayushmaan Shah</p>
      </div>

      <div className="intro__caption" aria-live="polite">
        {phase === 'capture' ? (
          <div className="intro__card" key="capture">
            <span className="intro__card-kicker">{carManufacturer} · GT-R</span>
            <strong className="intro__card-title">{carName}</strong>
            <span className="intro__card-stats tnum">
              {carHp} HP · {carTopSpeed} KM/H · {carZeroToHundred.toFixed(1)} S · 0–100
            </span>
          </div>
        ) : null}
        {phase === 'tag' ? (
          <div className="intro__card" key="tag">
            <span className="intro__card-kicker">{trackLocation}</span>
            <strong className="intro__card-title">{trackName}</strong>
            <span className="intro__card-stats">The grid is waiting</span>
          </div>
        ) : null}
      </div>

      <div className="intro__meter" aria-hidden="true">
        {[0, 1, 2, 3].map((i) => (
          <span key={i} className={i <= step ? 'is-on' : ''} />
        ))}
      </div>
    </section>
  )
}
