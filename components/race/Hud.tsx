'use client'

import { useEffect, useRef } from 'react'
import { Camera, Pause, Volume2, VolumeX, Zap } from 'lucide-react'
import { formatTime, clamp } from '@/lib/game/config'
import type { RaceGame } from '@/lib/game/RaceGame'
import type { MenuInfo, RaceEvent as RaceFeedEvent, RacePhase } from '@/lib/game/types'
import { DamageHud } from './DamageHud'

interface HudProps {
  gameRef: React.RefObject<RaceGame | null>
  phase: RacePhase
  events: RaceFeedEvent[]
  menuInfo: MenuInfo | null
  muted: boolean
  isTouch: boolean
  onToggleMute: () => void
  onPause: () => void
  onCamera: () => void
}

const RPM_SEGMENTS = 18

export function Hud({ gameRef, phase, events, menuInfo, muted, isTouch, onToggleMute, onPause, onCamera }: HudProps) {
  const posRef = useRef<HTMLSpanElement>(null)
  const lapRef = useRef<HTMLSpanElement>(null)
  const lapsRef = useRef<HTMLSpanElement>(null)
  const raceTimeRef = useRef<HTMLDivElement>(null)
  const lapTimeRef = useRef<HTMLSpanElement>(null)
  const bestRef = useRef<HTMLSpanElement>(null)
  const lastLapRef = useRef<HTMLElement>(null)
  const bestLapRef = useRef<HTMLElement>(null)
  const sessionRef = useRef<HTMLElement>(null)
  const speedRef = useRef<HTMLSpanElement>(null)
  const gearRef = useRef<HTMLSpanElement>(null)
  const gearBoxRef = useRef<HTMLDivElement>(null)
  const throttleRef = useRef<HTMLDivElement>(null)
  const brakeRef = useRef<HTMLDivElement>(null)
  const flagRef = useRef<HTMLSpanElement>(null)
  const camRef = useRef<HTMLSpanElement>(null)
  const miniLapRef = useRef<HTMLSpanElement>(null)
  const rpmRefs = useRef<(HTMLSpanElement | null)[]>([])
  const mapRefs = useRef<(SVGCircleElement | null)[]>([])
  const playerHaloRef = useRef<SVGCircleElement>(null)
  const bigRef = useRef<HTMLDivElement>(null)
  const bigKickerRef = useRef<HTMLDivElement>(null)
  const bigTextRef = useRef<HTMLDivElement>(null)
  const wrongRef = useRef<HTMLDivElement>(null)
  const hintRef = useRef<HTMLDivElement>(null)
  const hintTextRef = useRef<HTMLSpanElement>(null)
  const nitroWrapRef = useRef<HTMLDivElement>(null)
  const nitroFillRef = useRef<HTMLDivElement>(null)
  const nitroTextRef = useRef<HTMLSpanElement>(null)

  const mapPoints = menuInfo?.mapPoints ?? []
  const polyline = mapPoints.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ')
  const startPoint = mapPoints[0]

  // initial lap count marker
  useEffect(() => {
    if (lapsRef.current) lapsRef.current.textContent = String(gameRef.current?.getTelemetry().laps ?? 3)
  }, [gameRef, phase])

  useEffect(() => {
    let raf = 0
    let lastCount = -1
    let lastGo = false
    let lastFlag = ''
    let lastPop = 0

    const restartPop = (el: HTMLElement | null) => {
      if (!el) return
      el.classList.remove('pop')
      void el.offsetWidth
      el.classList.add('pop')
    }

    const tick = () => {
      raf = requestAnimationFrame(tick)
      const game = gameRef.current
      if (!game) return
      const t = game.getTelemetry()

      if (posRef.current) posRef.current.textContent = String(t.position)
      if (lapRef.current) lapRef.current.textContent = String(t.lap)
      if (lapsRef.current) lapsRef.current.textContent = String(t.laps)
      if (miniLapRef.current) miniLapRef.current.textContent = `LAP ${Math.min(t.lap, t.laps)}/${t.laps}`
      if (raceTimeRef.current) raceTimeRef.current.textContent = formatTime(t.raceTime)
      if (lapTimeRef.current) lapTimeRef.current.textContent = formatTime(t.lapTime)
      if (bestRef.current) bestRef.current.textContent = t.bestLap != null ? formatTime(t.bestLap) : '–:––.–––'
      if (lastLapRef.current) lastLapRef.current.textContent = t.lastLap != null ? formatTime(t.lastLap) : '–:––.–––'
      if (bestLapRef.current) bestLapRef.current.textContent = t.bestLap != null ? formatTime(t.bestLap) : '–:––.–––'
      if (sessionRef.current) sessionRef.current.textContent = t.sessionBest != null ? formatTime(t.sessionBest) : '–:––.–––'

      if (speedRef.current) speedRef.current.textContent = String(Math.round(t.speedKmh))
      if (gearRef.current) gearRef.current.textContent = String(t.gear)

      const norm = clamp((t.rpm - 1000) / (t.redline - 1000), 0, 1.05)
      const lit = Math.round(clamp(norm, 0, 1) * RPM_SEGMENTS)
      for (let i = 0; i < RPM_SEGMENTS; i++) {
        const seg = rpmRefs.current[i]
        if (!seg) continue
        seg.classList.toggle('is-on', i < lit)
      }
      const redline = t.rpm > 7450
      if (gearBoxRef.current) gearBoxRef.current.classList.toggle('is-red', redline)

      if (throttleRef.current) throttleRef.current.style.transform = `scaleX(${clamp(t.throttle, 0, 1)})`
      if (brakeRef.current) brakeRef.current.style.transform = `scaleX(${clamp(t.brake, 0, 1)})`

      // minimap markers
      for (let i = 0; i < t.mapCars.length; i++) {
        const el = mapRefs.current[i]
        if (!el) continue
        el.setAttribute('cx', t.mapCars[i].x.toFixed(2))
        el.setAttribute('cy', t.mapCars[i].y.toFixed(2))
        if (t.mapCars[i].isPlayer && playerHaloRef.current) {
          playerHaloRef.current.setAttribute('cx', t.mapCars[i].x.toFixed(2))
          playerHaloRef.current.setAttribute('cy', t.mapCars[i].y.toFixed(2))
        }
      }

      // session flag chip
      const flag = t.offTrack ? 'OFF TRACK' : t.wrongWay ? 'WRONG WAY' : t.slip > 0.62 ? 'SLIDING' : t.finalLap ? 'FINAL LAP' : 'GRIP OK'
      if (flagRef.current && flag !== lastFlag) {
        flagRef.current.textContent = flag
        flagRef.current.classList.toggle('is-warn', flag !== 'GRIP OK')
        lastFlag = flag
      }
      if (camRef.current) camRef.current.textContent = `CAM · ${t.cameraMode}`

      // nitro meter
      if (nitroFillRef.current) nitroFillRef.current.style.transform = `scaleX(${clamp(t.nitro, 0, 1).toFixed(3)})`
      if (nitroWrapRef.current) {
        nitroWrapRef.current.classList.toggle('is-boost', t.nitroActive)
        nitroWrapRef.current.classList.toggle('is-low', !t.nitroActive && t.nitro < 0.22)
      }
      if (nitroTextRef.current) {
        const nitroLabel = t.nitroActive
          ? 'NITRO SHOCKWAVE'
          : t.nitro < 0.22
            ? 'RECHARGING'
            : t.nitro >= 0.999
              ? 'NITRO READY'
              : 'CHARGING'
        if (nitroTextRef.current.textContent !== nitroLabel) nitroTextRef.current.textContent = nitroLabel
      }

      // big centre overlay: countdown numbers and GO
      const showCount = t.phase === 'countdown' && t.countdown > 0
      const showGo = t.goFlash
      const big = bigRef.current
      if (big && bigTextRef.current) {
        if (showCount) {
          big.classList.add('is-on')
          big.classList.remove('is-go')
          if (bigKickerRef.current) bigKickerRef.current.textContent = 'GET READY'
          bigTextRef.current.textContent = String(t.countdown)
          if (lastCount !== t.countdown) {
            lastCount = t.countdown
            restartPop(bigTextRef.current)
            lastPop = performance.now()
          }
        } else if (showGo) {
          big.classList.add('is-on', 'is-go')
          if (bigKickerRef.current) bigKickerRef.current.textContent = 'LIGHTS OUT'
          bigTextRef.current.textContent = 'GO'
          if (!lastGo) {
            lastGo = true
            lastCount = -1
            restartPop(bigTextRef.current)
            lastPop = performance.now()
          }
        } else {
          big.classList.remove('is-on', 'is-go')
          lastGo = false
          lastCount = -1
        }
      }
      void lastPop

      if (wrongRef.current) wrongRef.current.classList.toggle('is-on', t.phase === 'racing' && t.wrongWay)

      const off = t.phase === 'racing' && (t.offTrack || t.wrongWay)
      if (hintRef.current) hintRef.current.classList.toggle('is-on', off)
      if (hintTextRef.current && off) {
        const text = t.wrongWay ? 'Wrong way' : t.offTrack ? 'Off track' : ''
        const next = isTouch ? `${text} · use RESET` : `${text} · reset to track`
        if (hintTextRef.current.textContent !== next) hintTextRef.current.textContent = next
      }
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [gameRef, isTouch])

  const mapCars = gameRef.current?.getTelemetry().mapCars ?? []
  const playerCar = mapCars.find((c) => c.isPlayer)
  const aiCars = mapCars.map((c, i) => ({ c, i })).filter(({ c }) => !c.isPlayer)

  return (
    <div className="hud" role="region" aria-label="Race telemetry">
      <div className="hud__top">
        <div className="cut hud-tower">
          <div className="cut__in hud-tower__in">
            <div className="hud-cell">
              <div className="hud-label">Position</div>
              <div className="hud-big-row">
                <span className="hud-pos__p">P</span>
                <span className="hud-pos__num tnum" ref={posRef}>
                  7
                </span>
                <span className="hud-pos__of tnum">/7</span>
              </div>
            </div>
            <div className="hud-cell">
              <div className="hud-label">Lap</div>
              <div className="hud-big-row">
                <span className="hud-lap__num tnum" ref={lapRef}>
                  1
                </span>
                <span className="hud-lap__of tnum">
                  /<span ref={lapsRef}>3</span>
                </span>
              </div>
            </div>
          </div>
        </div>
        <span className="hud-mini-lap tnum" ref={miniLapRef}>
          LAP 1/3
        </span>

        <div className="cut hud-timing">
          <div className="cut__in hud-timing__in">
            <div className="hud-label">Race Time</div>
            <div className="hud-timing__time tnum" ref={raceTimeRef}>
              0:00.000
            </div>
            <div className="hud-timing__sub tnum">
              <span>
                LAP<b ref={lapTimeRef}>0:00.000</b>
              </span>
              <span className="is-gold">
                BEST<b ref={bestRef}>–:––.–––</b>
              </span>
            </div>
          </div>
        </div>

        <div className="hud-right">
          <div className="hud-utils">
            <button type="button" className="icon-btn" onClick={onCamera} aria-label="Change camera view" title="Camera (C)">
              <Camera aria-hidden="true" />
            </button>
            <button
              type="button"
              className="icon-btn"
              onClick={onToggleMute}
              aria-label={muted ? 'Unmute audio' : 'Mute audio'}
              aria-pressed={muted}
              title="Mute (M)"
            >
              {muted ? <VolumeX aria-hidden="true" /> : <Volume2 aria-hidden="true" />}
            </button>
            {phase !== 'finished' ? (
              <button type="button" className="icon-btn" onClick={onPause} aria-label="Pause race" title="Pause (Esc)">
                <Pause aria-hidden="true" />
              </button>
            ) : null}
          </div>
          <div className="cut hud-map" aria-hidden="true">
            <div className="cut__in hud-map__in">
              <svg viewBox="-3 -3 106 106">
                <polyline
                  points={polyline}
                  fill="none"
                  stroke="rgba(242,239,233,0.16)"
                  strokeWidth="4.6"
                  strokeLinejoin="round"
                  strokeLinecap="round"
                />
                <polyline
                  points={polyline}
                  fill="none"
                  stroke="rgba(242,239,233,0.6)"
                  strokeWidth="1.05"
                  strokeLinejoin="round"
                  strokeLinecap="round"
                />
                {startPoint ? <circle cx={startPoint[0]} cy={startPoint[1]} r="1.5" fill="var(--fg)" /> : null}
                {aiCars.map(({ c, i }) => (
                  <circle
                    key={c.id}
                    ref={(el) => {
                      mapRefs.current[i] = el
                    }}
                    r="1.95"
                    fill="var(--fg)"
                    stroke="rgba(7,8,10,0.9)"
                    strokeWidth="0.7"
                  />
                ))}
                {playerCar ? (
                  <>
                    <circle ref={playerHaloRef} cx={playerCar.x} cy={playerCar.y} r="5.2" fill="none" stroke="rgba(255,74,28,0.4)" strokeWidth="0.7" />
                    <circle
                      ref={(el) => {
                        for (let i = 0; i < mapCars.length; i++) if (mapCars[i].isPlayer) mapRefs.current[i] = el
                      }}
                      cx={playerCar.x}
                      cy={playerCar.y}
                      r="2.9"
                      fill="var(--accent)"
                      stroke="rgba(7,8,10,0.95)"
                      strokeWidth="0.9"
                    />
                  </>
                ) : null}
              </svg>
              <div className="hud-map__foot">
                <span>Vale Circuit</span>
                <span ref={camRef}>CAM · CHASE</span>
              </div>
            </div>
          </div>
        </div>
      </div>

      <div className="hud-nitro" ref={nitroWrapRef} aria-hidden="true">
        <div className="hud-nitro__head">
          <span className="hud-nitro__label">
            <Zap size={11} fill="currentColor" />
            Nitro
          </span>
          <span className="hud-nitro__state" ref={nitroTextRef}>
            NITRO READY
          </span>
        </div>
        <div className="hud-nitro__track">
          <div className="hud-nitro__fill" ref={nitroFillRef} />
          <div className="hud-nitro__gloss" />
        </div>
        {!isTouch ? (
          <div className="hud-nitro__key">
            Hold <kbd className="key">Shift</kbd>
          </div>
        ) : null}
      </div>

      <div className="hud-events" aria-live="polite">
        {events.slice(-2).map((ev) => (
          <div className={`cut hud-event hud-event--${ev.kind}${ev.tone ? ` hud-event--${ev.tone}` : ''}`} key={ev.id}>
            <div className="cut__in hud-event__in">
              <span className="hud-event__title">{ev.title}</span>
              {ev.subtitle ? <span className="hud-event__sub">{ev.subtitle}</span> : null}
            </div>
          </div>
        ))}
      </div>

      <div className="hud-big" ref={bigRef} aria-hidden="true">
        <div className="hud-big__kicker" ref={bigKickerRef}>
          GET READY
        </div>
        <div className="hud-big__text" ref={bigTextRef}>
          3
        </div>
      </div>

      <div className="hud-wrong" ref={wrongRef} role="status">
        Wrong way
      </div>

      <div className="hud-lapboard cut" aria-hidden="true">
        <div className="cut__in hud-lapboard__in">
          <div className="lap-row">
            <span>Last lap</span>
            <b ref={lastLapRef}>–:––.–––</b>
          </div>
          <div className="lap-row lap-row--best">
            <span>Personal best</span>
            <b ref={bestLapRef}>–:––.–––</b>
          </div>
          <div className="lap-board__sep" />
          <div className="lap-row">
            <span>Session best</span>
            <b ref={sessionRef}>–:––.–––</b>
          </div>
        </div>
      </div>

      <div className="hud-hint" ref={hintRef}>
        {!isTouch ? <kbd className="key">T</kbd> : null}
        <span ref={hintTextRef}>Reset to track</span>
      </div>

      <DamageHud gameRef={gameRef} />

      <div className="cut hud-speed" aria-hidden="true">
        <div className="cut__in hud-speed__in">
          <div className="rpm">
            {Array.from({ length: RPM_SEGMENTS }).map((_, i) => (
              <span
                key={i}
                ref={(el) => {
                  rpmRefs.current[i] = el
                }}
                className={`rpm__seg${i >= RPM_SEGMENTS - 4 ? ' is-red' : ''}`}
              />
            ))}
          </div>
          <div className="hud-speed__main">
            <div className="hud-speed__gear">
              <div className="gear-box" ref={gearBoxRef}>
                <span className="tnum" ref={gearRef}>
                  1
                </span>
              </div>
              <span className="hud-label">Gear</span>
            </div>
            <div className="hud-speed__digits">
              <span className="hud-speed__num tnum" ref={speedRef}>
                0
              </span>
              <span className="hud-speed__unit">
                <b>KM/H</b>
                speed
              </span>
            </div>
          </div>
          <div className="hud-speed__inputs">
            <div className="pedal">
              <div className="pedal__head">
                <span>Throttle</span>
                <span>W</span>
              </div>
              <div className="pedal__track">
                <div className="pedal__fill" ref={throttleRef} />
              </div>
            </div>
            <div className="pedal pedal--brake">
              <div className="pedal__head">
                <span>Brake</span>
                <span>S</span>
              </div>
              <div className="pedal__track">
                <div className="pedal__fill" ref={brakeRef} />
              </div>
            </div>
            <span className="hud-speed__flag" ref={flagRef}>
              GRIP OK
            </span>
          </div>
        </div>
      </div>
    </div>
  )
}
