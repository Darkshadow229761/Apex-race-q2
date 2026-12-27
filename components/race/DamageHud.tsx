'use client'

import { useEffect, useRef } from 'react'
import { Wrench } from 'lucide-react'
import {
  DAMAGE_LABELS,
  DAMAGE_LEVEL_LABELS,
  DAMAGE_ZONES,
  damageLevel,
  type DamageZone,
} from '@/lib/game/Damage'
import type { RaceGame } from '@/lib/game/RaceGame'

interface DamageHudProps {
  gameRef: React.RefObject<RaceGame | null>
}

const LEGEND = ['Healthy', 'Minor', 'Moderate', 'Critical'] as const

export function DamageHud({ gameRef }: DamageHudProps) {
  const rootRef = useRef<HTMLElement>(null)
  const overallRef = useRef<HTMLSpanElement>(null)
  const statusRef = useRef<HTMLSpanElement>(null)
  const repairBtnRef = useRef<HTMLButtonElement>(null)
  const repairLabelRef = useRef<HTMLSpanElement>(null)
  const announcerRef = useRef<HTMLSpanElement>(null)
  const crackRef = useRef<SVGGElement>(null)
  const rowRefs = useRef<Partial<Record<DamageZone, HTMLLIElement | null>>>({})
  const barRefs = useRef<Partial<Record<DamageZone, HTMLElement | null>>>({})
  const pctRefs = useRef<Partial<Record<DamageZone, HTMLElement | null>>>({})

  useEffect(() => {
    let raf = 0
    let lastHit = -1
    let lastLevel = -1
    let wasRepairing = false
    let lastRepairPct = -1

    const tick = () => {
      raf = requestAnimationFrame(tick)
      const root = rootRef.current
      const game = gameRef.current
      if (!root || !game) return
      const dmg = game.getTelemetry().damage

      // overall chassis score + status colour state
      if (overallRef.current) {
        const next = String(Math.round(dmg.overall))
        if (overallRef.current.textContent !== next) overallRef.current.textContent = next
      }
      const level = damageLevel(dmg.overall)
      if (level !== lastLevel) {
        root.dataset.state = String(level)
        if (statusRef.current) statusRef.current.textContent = DAMAGE_LEVEL_LABELS[level]
        if (lastLevel >= 0 && level > lastLevel && announcerRef.current) {
          announcerRef.current.textContent = `Vehicle condition: ${DAMAGE_LEVEL_LABELS[level].toLowerCase()}. Press R to repair.`
        }
        lastLevel = level
      }

      // per-component rows
      const zoneLevels: Partial<Record<DamageZone, number>> = {}
      for (const zone of DAMAGE_ZONES) {
        const pct = dmg.zones[zone]
        const lv = damageLevel(pct)
        zoneLevels[zone] = lv
        const row = rowRefs.current[zone]
        if (row && row.dataset.level !== String(lv)) row.dataset.level = String(lv)
        const bar = barRefs.current[zone]
        if (bar) bar.style.transform = `scaleX(${Math.min(1, Math.max(0, pct / 100)).toFixed(3)})`
        const pctEl = pctRefs.current[zone]
        if (pctEl) {
          const next = `${Math.round(pct)}%`
          if (pctEl.textContent !== next) pctEl.textContent = next
        }
      }

      // top-down diagram zones
      const nodes = root.querySelectorAll<SVGElement>('[data-zone]')
      for (const node of nodes) {
        const zone = node.dataset.zone as DamageZone
        const lv = zoneLevels[zone]
        if (lv == null) continue
        if (node.dataset.level !== String(lv)) node.dataset.level = String(lv)
      }

      // windscreen cracks become visible as glass damage climbs
      if (crackRef.current) {
        const w = dmg.zones.windshield
        crackRef.current.style.opacity = Math.min(1, Math.max(0, (w - 8) / 30)).toFixed(2)
      }

      // impact flash
      if (dmg.hitSeq !== lastHit) {
        lastHit = dmg.hitSeq
        root.classList.remove('is-hit')
        void root.offsetWidth
        root.style.setProperty('--hit', dmg.hitStrength.toFixed(2))
        root.classList.add('is-hit')
      }

      // timed repair state
      if (dmg.repairing !== wasRepairing) {
        wasRepairing = dmg.repairing
        root.classList.toggle('is-repairing', dmg.repairing)
        if (repairBtnRef.current) repairBtnRef.current.disabled = dmg.repairing
        if (!dmg.repairing && lastRepairPct >= 0 && announcerRef.current) {
          announcerRef.current.textContent = 'Vehicle repaired. All systems nominal.'
        }
      }
      root.style.setProperty('--repair', dmg.repairProgress.toFixed(3))
      const repairPct = Math.round(dmg.repairProgress * 100)
      lastRepairPct = dmg.repairing ? repairPct : -1
      if (repairLabelRef.current) {
        const next = dmg.repairing ? `Repairing ${repairPct}%` : 'Repair'
        if (repairLabelRef.current.textContent !== next) repairLabelRef.current.textContent = next
      }
    }

    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [gameRef])

  const handleRepair = () => {
    if (rootRef.current?.classList.contains('is-repairing')) return
    gameRef.current?.repairPlayer()
  }

  return (
    <aside ref={rootRef} className="damage cut" data-state="0" aria-label="Vehicle damage monitor">
      <div className="cut__in damage__in">
        <header className="damage__head">
          <div className="damage__id">
            <span className="damage__kicker">Chassis status</span>
            <div className="damage__overall">
              <span className="damage__overall-num tnum">
                <span ref={overallRef}>0</span>
                <i>%</i>
              </span>
              <span className="damage__status" ref={statusRef}>
                HEALTHY
              </span>
            </div>
          </div>
          <button
            ref={repairBtnRef}
            type="button"
            className="damage__repair"
            onClick={handleRepair}
            aria-label="Repair vehicle"
            title="Instant repair (R)"
          >
            <Wrench aria-hidden="true" size={13} strokeWidth={2.5} />
            <span ref={repairLabelRef}>Repair</span>
            <kbd className="key">R</kbd>
          </button>
        </header>

        <div className="damage__body">
          <div className="damage__diagram">
            <span className="damage__diagram-label" aria-hidden="true">
              Top view
            </span>
            <svg viewBox="0 0 120 198" role="img" aria-label="Top-down diagram of vehicle damage by zone">
              <path
                className="dmg-shell"
                d="M60 3 C74 3 86 11 89 26 L93 32 L114 36 L114 58 L95 64 L93 74 L95 132 L107 136 L116 140 L116 166 L99 172 L95 178 C88 186 76 191 60 192 C44 191 32 186 25 178 L21 172 L4 166 L4 140 L13 136 L25 132 L27 74 L25 64 L6 58 L6 36 L27 32 L31 26 C34 11 46 3 60 3 Z"
              />

              <path
                className="dmg-zone"
                data-zone="frontBumper"
                data-level="0"
                d="M60 4 C72 4 82 9 87 20 L91 31 L78 39 Q60 32 42 39 L29 31 L33 20 C38 9 48 4 60 4 Z"
              />
              <path
                className="dmg-zone"
                data-zone="engine"
                data-level="0"
                d="M42 41 Q60 34 78 41 L85 60 L80 76 L40 76 L35 60 Z"
              />
              <path
                className="dmg-zone"
                data-zone="tires"
                data-level="0"
                d="M8.5 41 Q8.5 37 12.5 37 L19.5 37 Q23.5 37 23.5 41 L23.5 55 Q23.5 59 19.5 59 L12.5 59 Q8.5 59 8.5 55 Z M96.5 41 Q96.5 37 100.5 37 L107.5 37 Q111.5 37 111.5 41 L111.5 55 Q111.5 59 107.5 59 L100.5 59 Q96.5 59 96.5 55 Z M6 143 Q6 139 10 139 L18.5 139 Q22.5 139 22.5 143 L22.5 162 Q22.5 166 18.5 166 L10 166 Q6 166 6 162 Z M97.5 143 Q97.5 139 101.5 139 L110 139 Q114 139 114 143 L114 162 Q114 166 110 166 L101.5 166 Q97.5 166 97.5 162 Z"
              />
              <path
                className="dmg-zone"
                data-zone="leftPanel"
                data-level="0"
                d="M25.5 65 L37 78 L39 100 L39 132 L25 132 L27 100 Z"
              />
              <path
                className="dmg-zone"
                data-zone="rightPanel"
                data-level="0"
                d="M94.5 65 L83 78 L81 100 L81 132 L95 132 L93 100 Z"
              />
              <path
                className="dmg-zone dmg-zone--line"
                data-zone="suspension"
                data-level="0"
                d="M24.5 46 L34.5 51 L24.5 56 M95.5 46 L85.5 51 L95.5 56 M23.5 149 L36 153.5 L23.5 158 M96.5 149 L84 153.5 L96.5 158"
              />
              <path
                className="dmg-zone"
                data-zone="windshield"
                data-level="0"
                d="M43 79 L77 79 L72 98 L48 98 Z"
              />
              <path className="dmg-cabin" d="M48 100 L72 100 L77 131 L43 131 Z" />
              <path
                className="dmg-zone"
                data-zone="transmission"
                data-level="0"
                d="M38 133 L82 133 L86 148 L78 158 L42 158 L34 148 Z"
              />
              <path
                className="dmg-zone"
                data-zone="rearBumper"
                data-level="0"
                d="M35 163 Q40 184 60 188 Q80 184 85 163 L76 159 L60 162 L44 159 Z"
              />
              <g className="dmg-zone dmg-zone--line" data-zone="steering" data-level="0">
                <path d="M60 107.4 A7.4 7.4 0 1 1 59.99 107.4 M52.6 114.8 H67.4 M60 114.8 V122.2" />
                <circle cx="60" cy="114.8" r="1.8" className="dmg-steer-hub" />
              </g>

              <path
                className="dmg-detail"
                d="M47.5 50 H57.5 M46 56 H56.5 M62.5 50 H72.5 M63.5 56 H74"
              />

              <g className="dmg-cracks" ref={crackRef} aria-hidden="true">
                <path d="M61 87 L67 83 L72 84" />
                <path d="M61 87 L56 91 L49 90" />
                <path d="M61 87 L65 92 L69 96" />
                <path d="M61 87 L58 83 L54 81" />
                <path d="M61 87 L70 89" />
                <path d="M65 92 L72 93" />
                <path d="M67 83 L69 79" />
                <path d="M56 91 L59 95" />
              </g>
            </svg>
            <span className="damage__sweep" aria-hidden="true" />
          </div>

          <ul className="damage__list" aria-label="Component damage percentages">
            {DAMAGE_ZONES.map((zone) => (
              <li
                key={zone}
                className="dmg-row"
                data-level="0"
                ref={(el) => {
                  rowRefs.current[zone] = el
                }}
              >
                <span className="dmg-row__name">{DAMAGE_LABELS[zone]}</span>
                <span className="dmg-row__bar" aria-hidden="true">
                  <i
                    ref={(el) => {
                      barRefs.current[zone] = el
                    }}
                  />
                </span>
                <b
                  className="dmg-row__pct tnum"
                  ref={(el) => {
                    pctRefs.current[zone] = el
                  }}
                >
                  0%
                </b>
              </li>
            ))}
          </ul>
        </div>

        <div className="damage__legend" aria-hidden="true">
          {LEGEND.map((label, i) => (
            <span key={label} data-level={i}>
              <i />
              {label}
            </span>
          ))}
        </div>

        <span className="damage__flash" aria-hidden="true" />
        <div className="damage__progress" aria-hidden="true">
          <i />
        </div>
      </div>
      <span className="sr-only" aria-live="polite" ref={announcerRef} />
    </aside>
  )
}
