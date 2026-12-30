'use client'

import { useEffect, useRef } from 'react'
import { Pause } from 'lucide-react'
import { clamp, formatTime } from '@/lib/game/config'
import type { RaceGame } from '@/lib/game/RaceGame'
import type { HudMode } from '@/lib/game/settings'
import type { MenuInfo, RaceEvent as RaceFeedEvent, RacePhase, RaceSetup } from '@/lib/game/types'

interface HudProps {
  gameRef: React.RefObject<RaceGame | null>
  phase: RacePhase
  events: RaceFeedEvent[]
  menuInfo: MenuInfo | null
  hudMode: HudMode
  mirror: boolean
  setup: RaceSetup
  personalBest: number | null
  isTouch: boolean
  onPause: () => void
}

const RPM_SEGMENTS = 20

export function Hud({
  gameRef,
  phase,
  events,
  menuInfo,
  hudMode,
  mirror,
  setup,
  personalBest,
  isTouch,
  onPause,
}: HudProps) {
  const posRef = useRef<HTMLSpanElement>(null)
  const posOfRef = useRef<HTMLSpanElement>(null)
  const lapRef = useRef<HTMLSpanElement>(null)
  const lapsRef = useRef<HTMLSpanElement>(null)
  const lapBoxRef = useRef<HTMLDivElement>(null)
  const posBoxRef = useRef<HTMLDivElement>(null)
  const raceTimeRef = useRef<HTMLDivElement>(null)
  const lapTimeRef = useRef<HTMLSpanElement>(null)
  const bestRef = useRef<HTMLSpanElement>(null)
  const bestLabelRef = useRef<HTMLSpanElement>(null)
  const lastLapRef = useRef<HTMLSpanElement>(null)
  const sessionRef = useRef<HTMLSpanElement>(null)
  const sectorRef = useRef<HTMLSpanElement>(null)
  const sectorSplitRef = useRef<HTMLSpanElement>(null)
  const speedRef = useRef<HTMLSpanElement>(null)
  const gearRef = useRef<HTMLSpanElement>(null)
  const gearBoxRef = useRef<HTMLDivElement>(null)
  const nitroBarRef = useRef<HTMLDivElement>(null)
  const nitroFillRef = useRef<HTMLDivElement>(null)
  const throttleRef = useRef<HTMLDivElement>(null)
  const brakeRef = useRef<HTMLDivElement>(null)
  const slipRef = useRef<HTMLDivElement>(null)
  const steerRef = useRef<HTMLDivElement>(null)
  const gapAheadRef = useRef<HTMLSpanElement>(null)
  const gapBehindRef = useRef<HTMLSpanElement>(null)
  const gapBoxRef = useRef<HTMLDivElement>(null)
  const camRef = useRef<HTMLSpanElement>(null)
  const modeRef = useRef<HTMLSpanElement>(null)
  const warnRef = useRef<HTMLDivElement>(null)
  const warnTextRef = useRef<HTMLSpanElement>(null)
  const bigRef = useRef<HTMLDivElement>(null)
  const bigKickerRef = useRef<HTMLDivElement>(null)
  const bigTextRef = useRef<HTMLDivElement>(null)
  const lampRefs = useRef<(HTMLSpanElement | null)[]>([])
  const countStartRef = useRef<number | null>(null)
  const damageBoxRef = useRef<HTMLDivElement>(null)
  const damageFillRef = useRef<HTMLDivElement>(null)
  const damageTextRef = useRef<HTMLSpanElement>(null)
  const rpmRefs = useRef<(HTMLSpanElement | null)[]>([])
  const mapRefs = useRef<(SVGCircleElement | null)[]>([])
  const playerHaloRef = useRef<SVGCircleElement>(null)
  const pbChipRef = useRef<HTMLSpanElement>(null)
  const goTimerRef = useRef(0)

  const mapPoints = menuInfo?.mapPoints ?? []
  const polyline = mapPoints.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ')
  const startPoint = mapPoints[0]

  useEffect(() => {
    if (lapsRef.current) lapsRef.current.textContent = String(gameRef.current?.getTelemetry().laps || '')
  }, [gameRef, phase])

  useEffect(() => {
    let raf = 0
    let lastCount = -1
    let lastGo = false
    let lastFlag = ''
    let lastGear = 0
    let lastLapShown = ''

    const pop = (el: HTMLElement | null) => {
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
      if (posOfRef.current) posOfRef.current.textContent = `/${t.totalCars}`
      if (lapRef.current) lapRef.current.textContent = String(t.lap)
      if (lapsRef.current) lapsRef.current.textContent = t.laps > 0 ? String(t.laps) : ''
      if (raceTimeRef.current) raceTimeRef.current.textContent = formatTime(t.raceTime)
      if (lapTimeRef.current) lapTimeRef.current.textContent = formatTime(t.lapTime)
      if (bestRef.current) {
        const best = t.bestLap ?? personalBest
        bestRef.current.textContent = best != null ? formatTime(best) : '–:––.–––'
      }
      if (lastLapRef.current) lastLapRef.current.textContent = t.lastLap != null ? formatTime(t.lastLap) : '–:––.–––'
      if (sessionRef.current) sessionRef.current.textContent = t.sessionBest != null ? formatTime(t.sessionBest) : '–:––.–––'
      if (sectorRef.current) sectorRef.current.textContent = `${t.sector} / 3`
      if (sectorSplitRef.current) sectorSplitRef.current.textContent = t.lastSector != null ? formatTime(t.lastSector) : '–:––.–––'

      const isRace = t.raceMode === 'race' || t.raceMode === 'career'
      if (posBoxRef.current) posBoxRef.current.style.display = isRace ? '' : 'none'
      if (lapBoxRef.current) lapBoxRef.current.style.display = t.laps > 0 ? '' : 'none'
      if (gapBoxRef.current) gapBoxRef.current.style.display = isRace ? '' : 'none'

      if (speedRef.current) speedRef.current.textContent = String(Math.round(t.speedKmh))
      if (gearRef.current) {
        gearRef.current.textContent = String(t.gear)
        if (t.gear !== lastGear) {
          if (lastGear !== 0) pop(gearBoxRef.current)
          lastGear = t.gear
        }
      }

      const norm = clamp((t.rpm - 1000) / (t.redline - 1000), 0, 1.05)
      const lit = Math.round(clamp(norm, 0, 1) * RPM_SEGMENTS)
      for (let i = 0; i < RPM_SEGMENTS; i++) {
        const seg = rpmRefs.current[i]
        if (seg) seg.classList.toggle('is-on', i < lit)
      }
      if (gearBoxRef.current) {
        gearBoxRef.current.classList.toggle('is-red', t.rpm > 7450)
        gearBoxRef.current.style.setProperty('--rpm', String(clamp(norm, 0, 1)))
      }

      const integrity = clamp(1 - t.damage, 0, 1)
      if (damageFillRef.current) damageFillRef.current.style.transform = `scaleX(${integrity})`
      if (damageTextRef.current) {
        const label = `${Math.round(integrity * 100)}%`
        if (damageTextRef.current.textContent !== label) damageTextRef.current.textContent = label
      }
      if (damageBoxRef.current) {
        damageBoxRef.current.classList.toggle('is-warn', t.damage > 0.25 && t.damage <= 0.55)
        damageBoxRef.current.classList.toggle('is-critical', t.damage > 0.55)
      }

      if (nitroFillRef.current) nitroFillRef.current.style.transform = `scaleX(${clamp(t.nitro, 0, 1)})`
      if (nitroBarRef.current) {
        nitroBarRef.current.classList.toggle('is-active', t.nitroActive)
        nitroBarRef.current.classList.toggle('is-low', t.nitro < 0.16)
        nitroBarRef.current.classList.toggle('is-full', t.nitro > 0.995)
      }

      if (throttleRef.current) throttleRef.current.style.transform = `scaleY(${clamp(t.throttle, 0, 1)})`
      if (brakeRef.current) brakeRef.current.style.transform = `scaleY(${clamp(t.brake, 0, 1)})`
      if (slipRef.current) slipRef.current.style.transform = `scaleX(${clamp(t.slip, 0, 1)})`
      // positive steer input is a left turn, so it moves the marker left of centre
      if (steerRef.current) steerRef.current.style.left = `${50 - clamp(t.steerInput, -1, 1) * 46}%`

      if (gapAheadRef.current) {
        gapAheadRef.current.textContent = t.gapAheadSec != null ? `+${t.gapAheadSec.toFixed(3)}` : '—'
      }
      if (gapBehindRef.current) {
        gapBehindRef.current.textContent = t.gapBehindSec != null ? `+${t.gapBehindSec.toFixed(3)}` : '—'
      }
      if (camRef.current) camRef.current.textContent = t.cameraMode
      if (modeRef.current) {
        const label =
          t.raceMode === 'timetrial' ? 'TIME TRIAL' : t.raceMode === 'freedrive' ? 'FREE DRIVE' : t.raceMode === 'career' ? 'CAREER' : 'GT RACE'
        if (modeRef.current.textContent !== label) modeRef.current.textContent = label
      }
      if (pbChipRef.current) {
        pbChipRef.current.classList.toggle(
          'is-on',
          t.phase === 'racing' && t.bestLap != null && (personalBest == null || t.bestLap < personalBest - 0.0005),
        )
      }

      for (let i = 0; i < t.mapCars.length; i++) {
        const el = mapRefs.current[i]
        if (!el) continue
        const c = t.mapCars[i]
        el.setAttribute('cx', c.x.toFixed(2))
        el.setAttribute('cy', c.y.toFixed(2))
        el.style.display = c.isPlayer || isRace ? '' : 'none'
        if (c.isPlayer && playerHaloRef.current) {
          playerHaloRef.current.setAttribute('cx', c.x.toFixed(2))
          playerHaloRef.current.setAttribute('cy', c.y.toFixed(2))
        }
      }

      // contextual warnings
      const warn =
        t.phase === 'racing' && t.wrongWay ? 'WRONG WAY' : t.phase === 'racing' && t.offTrack ? 'OFF TRACK' : t.finalLap && t.lap === t.laps ? 'FINAL LAP' : ''
      if (warnRef.current && warnTextRef.current) {
        if (warn !== lastFlag) {
          warnRef.current.classList.toggle('is-on', warn.length > 0)
          warnRef.current.classList.toggle('is-danger', warn === 'WRONG WAY' || warn === 'OFF TRACK')
          warnTextRef.current.textContent = warn
          lastFlag = warn
        }
      }

      // race start: five-lamp gantry builds one lamp at a time, then all cut to green
      const big = bigRef.current
      if (big && bigTextRef.current) {
        if (t.phase === 'countdown') {
          if (countStartRef.current == null) countStartRef.current = performance.now()
          const elapsed = (performance.now() - countStartRef.current) / 1000
          const lit = clamp(Math.floor(elapsed / 0.42) + 1, 0, 5)
          for (let i = 0; i < 5; i++) {
            const lamp = lampRefs.current[i]
            if (!lamp) continue
            const on = i < lit
            if (lamp.classList.contains('is-on') !== on) lamp.classList.toggle('is-on', on)
          }
          if (!big.classList.contains('is-on')) big.classList.add('is-on')
          big.classList.remove('is-go')
          if (bigKickerRef.current) {
            const grid = isRace ? `STARTING GRID · P${t.position} / ${t.totalCars}` : t.raceMode === 'timetrial' ? 'TIME TRIAL · OUT LAP' : 'FREE DRIVE · OPEN TRACK'
            if (bigKickerRef.current.textContent !== grid) bigKickerRef.current.textContent = grid
          }
          if (bigTextRef.current.textContent !== '') bigTextRef.current.textContent = ''
          lastGo = false
          lastCount = t.countdown
        } else if (t.goFlash) {
          for (let i = 0; i < 5; i++) {
            const lamp = lampRefs.current[i]
            if (lamp?.classList.contains('is-on')) lamp.classList.remove('is-on')
          }
          big.classList.add('is-on', 'is-go')
          if (bigKickerRef.current && bigKickerRef.current.textContent !== 'GREEN FLAG') bigKickerRef.current.textContent = 'GREEN FLAG'
          if (bigTextRef.current.textContent !== 'GO') bigTextRef.current.textContent = 'GO'
          if (!lastGo) {
            lastGo = true
            pop(bigTextRef.current)
            goTimerRef.current = performance.now()
          }
        } else {
          big.classList.remove('is-on', 'is-go')
          lastGo = false
          lastCount = -1
        }
      }
      countStartRef.current = t.phase === 'countdown' ? countStartRef.current : null
      lastLapShown = t.lastLap != null ? formatTime(t.lastLap) : ''
      void lastLapShown
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [gameRef, personalBest])

  const mapCars = gameRef.current?.getTelemetry().mapCars ?? []
  const playerCar = mapCars.find((c) => c.isPlayer)
  const aiCars = mapCars.map((c, i) => ({ c, i })).filter(({ c }) => !c.isPlayer)

  return (
    <div
      className={`hud hud--${hudMode}${mirror ? ' hud--mirror' : ''}${events.length ? ' hud--events' : ''}`}
      role="region"
      aria-label="Race HUD"
    >
      {/* top-left race information */}
      <div className="hud-info">
        <div className="hud-info__row">
          <div className="hud-pos" ref={posBoxRef}>
            <span className="hud-pos__p">P</span>
            <span className="hud-pos__num tnum" ref={posRef}>
              7
            </span>
            <span className="hud-pos__of tnum" ref={posOfRef}>
              /7
            </span>
          </div>
          <div className="hud-lap" ref={lapBoxRef}>
            <span className="hud-label">LAP</span>
            <span className="hud-lap__num tnum" ref={lapRef}>
              1
            </span>
            <span className="hud-lap__of tnum">
              /<span ref={lapsRef}>3</span>
            </span>
          </div>
        </div>
        <div className="hud-clock tnum" ref={raceTimeRef}>
          0:00.000
        </div>
        <div className="hud-subline tnum">
          <span>
            LAP <b ref={lapTimeRef}>0:00.000</b>
          </span>
          <span className="hud-subline__best">
            BEST <b ref={bestRef}>–:––.–––</b>
          </span>
          <span className="hud-pb" ref={pbChipRef}>
            PB
          </span>
        </div>
      </div>

      {/* top-right: circuit map in minimal + telemetry, full timing stack in telemetry */}
      {hudMode !== 'hidden' ? (
        <div className="hud-side">
          <div className="hud-mapbox">
            <svg viewBox="-3 -3 106 106" aria-hidden="true">
              <polyline
                points={polyline}
                fill="none"
                stroke="rgba(244,245,246,0.1)"
                strokeWidth="4.4"
                strokeLinejoin="round"
                strokeLinecap="round"
              />
              <polyline
                points={polyline}
                fill="none"
                stroke="rgba(244,245,246,0.55)"
                strokeWidth="1"
                strokeLinejoin="round"
                strokeLinecap="round"
              />
              {startPoint ? <circle cx={startPoint[0]} cy={startPoint[1]} r="1.4" fill="var(--fg)" /> : null}
              {aiCars.map(({ c, i }) => (
                <circle key={c.id} ref={(el) => { mapRefs.current[i] = el }} r="2" fill="var(--fg)" stroke="rgba(7,8,10,0.9)" strokeWidth="0.7" />
              ))}
              {playerCar ? (
                <>
                  <circle ref={playerHaloRef} cx={playerCar.x} cy={playerCar.y} r="5.4" fill="none" stroke="rgba(225,6,0,0.55)" strokeWidth="0.8" />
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
            <div className="hud-mapbox__foot tnum">
              <span ref={modeRef}>GT RACE</span>
              <span>
                CAM · <span ref={camRef}>CHASE</span>
              </span>
            </div>
          </div>

          {hudMode === 'telemetry' ? (
            <>
          <div className="hud-gaps tnum" ref={gapBoxRef}>
            <div>
              <span>AHEAD</span>
              <b ref={gapAheadRef}>—</b>
            </div>
            <div>
              <span>BEHIND</span>
              <b ref={gapBehindRef}>—</b>
            </div>
          </div>

          <div className="hud-times tnum">
            <div>
              <span>LAST LAP</span>
              <b ref={lastLapRef}>–:––.–––</b>
            </div>
            <div>
              <span>SESSION BEST</span>
              <b ref={sessionRef}>–:––.–––</b>
            </div>
            <div>
              <span>SECTOR</span>
              <b ref={sectorRef}>1 / 3</b>
            </div>
            <div>
              <span>LAST SPLIT</span>
              <b ref={sectorSplitRef}>–:––.–––</b>
            </div>
            <div>
              <span>SESSION</span>
              <b>{setup.mode === 'freedrive' ? 'OPEN' : `${setup.weather.toUpperCase()} · ${setup.timeOfDay.toUpperCase()}`}</b>
            </div>
          </div>
            </>
          ) : null}
        </div>
      ) : null}

      {/* bottom-right instrument cluster */}
      <div className="hud-cluster" aria-hidden="true">
        <div className="hud-damage" ref={damageBoxRef}>
          <span className="hud-damage__label">INTEGRITY</span>
          <span className="hud-damage__pct tnum" ref={damageTextRef}>
            100%
          </span>
          <div className="hud-damage__track">
            <div className="hud-damage__fill" ref={damageFillRef} />
          </div>
        </div>
        <div className="hud-nitro" ref={nitroBarRef}>
          <span className="hud-nitro__label">NITRO</span>
          <div className="hud-nitro__track">
            <div className="hud-nitro__fill" ref={nitroFillRef} />
          </div>
        </div>
        <div className="hud-rpm">
          {Array.from({ length: RPM_SEGMENTS }).map((_, i) => (
            <span
              key={i}
              ref={(el) => {
                rpmRefs.current[i] = el
              }}
              className={`hud-rpm__seg${i >= RPM_SEGMENTS - 4 ? ' is-red' : ''}`}
            />
          ))}
        </div>
        <div className="hud-cluster__main">
          <div className="hud-gear">
            <div className="hud-gear__box" ref={gearBoxRef}>
              <span className="tnum" ref={gearRef}>
                1
              </span>
            </div>
            <span className="hud-label">GEAR</span>
          </div>
          <div className="hud-speed">
            <span className="hud-speed__num tnum" ref={speedRef}>
              0
            </span>
            <span className="hud-speed__unit">
              <b>KM/H</b>
            </span>
          </div>
        </div>
      </div>

      {/* bottom-left telemetry-only inputs */}
      {hudMode === 'telemetry' ? (
        <div className="hud-inputs" aria-hidden="true">
          <div className="hud-pedals">
            <div className="hud-pedal">
              <div className="hud-pedal__track">
                <div className="hud-pedal__fill hud-pedal__fill--throttle" ref={throttleRef} />
              </div>
              <span>THR</span>
            </div>
            <div className="hud-pedal">
              <div className="hud-pedal__track">
                <div className="hud-pedal__fill hud-pedal__fill--brake" ref={brakeRef} />
              </div>
              <span>BRK</span>
            </div>
          </div>
          <div className="hud-slip">
            <span className="hud-label">TYRE SLIP</span>
            <div className="hud-slip__track">
              <i ref={slipRef} />
            </div>
          </div>
          <div className="hud-steer">
            <span className="hud-label">STEER</span>
            <div className="hud-steer__track">
              <i ref={steerRef} />
            </div>
          </div>
        </div>
      ) : null}

      {/* rear-view mirror overlay aligns with the scissored 3D pass */}
      {mirror && hudMode !== 'hidden' ? <div className="hud-mirror" aria-hidden="true" /> : null}

      {/* centre notifications */}
      <div className="hud-events" aria-live="polite">
        {events.slice(-3).map((ev) => (
          <div className={`hud-event hud-event--${ev.tone ?? 'neutral'}`} key={ev.id}>
            <span className="hud-event__title">{ev.title}</span>
            {ev.subtitle ? <span className="hud-event__sub">{ev.subtitle}</span> : null}
          </div>
        ))}
      </div>

      {/* contextual warning */}
      <div className={`hud-warn${hudMode === 'hidden' ? ' hud-warn--keep' : ''}`} ref={warnRef} role="status">
        <span ref={warnTextRef}>WRONG WAY</span>
      </div>

      {/* race start: starting-light gantry → GO */}
      <div className={`hud-big${hudMode === 'hidden' ? ' hud-big--keep' : ''}`} ref={bigRef} aria-hidden="true">
        <div className="hud-big__kicker" ref={bigKickerRef}>
          STARTING GRID
        </div>
        <div className="hud-lights">
          {Array.from({ length: 5 }).map((_, i) => (
            <span
              key={i}
              className="hud-lights__lamp"
              ref={(el) => {
                lampRefs.current[i] = el
              }}
            >
              <i />
            </span>
          ))}
        </div>
        <div className="hud-big__text" ref={bigTextRef} />
      </div>

      {phase === 'countdown' ? (
        <button
          type="button"
          className="hud-skip"
          onPointerDown={(e) => {
            e.preventDefault()
            gameRef.current?.skipCountdown()
          }}
          onClick={() => gameRef.current?.skipCountdown()}
        >
          SKIP COUNTDOWN
        </button>
      ) : null}

      {isTouch && phase !== 'finished' ? (
        <button type="button" className="hud-pause-btn" onClick={onPause} aria-label="Pause race">
          <Pause aria-hidden="true" size={16} />
        </button>
      ) : null}
    </div>
  )
}
