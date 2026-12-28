'use client'

import { useMemo, useState } from 'react'
import { ChevronRight, Columns2 } from 'lucide-react'
import { CARS, getCar, getCarStats, getPaint } from '@/lib/game/catalog'
import { GarageViewer } from './GarageViewer'
import { ScreenHeader, StatLine } from './ui'

interface GarageScreenProps {
  carId: string
  paintId: string
  onSelect: (carId: string, paintId: string) => void
  onBack: () => void
  onRace: () => void
}

export function GarageScreen({ carId, paintId, onSelect, onBack, onRace }: GarageScreenProps) {
  const [compare, setCompare] = useState(false)
  const car = getCar(carId)
  const paint = getPaint(car, paintId)
  const stats = getCarStats(car)
  const baseline = CARS[0]
  const baseStats = getCarStats(baseline)
  const allStats = useMemo(() => CARS.map((c) => getCarStats(c)), [])
  const max = useMemo(
    () => ({
      hp: Math.max(...allStats.map((s) => s.hp)),
      torque: Math.max(...allStats.map((s) => s.torqueNm)),
      speed: Math.max(...allStats.map((s) => s.topSpeedKmh)),
      accel: Math.max(...allStats.map((s) => s.zeroToHundred)),
      handling: 100,
      weight: Math.max(...allStats.map((s) => s.weightKg)),
    }),
    [allStats],
  )

  const delta = (a: number, b: number) => (compare ? Math.round(a - b) : null)

  return (
    <section className="screen garage" aria-label="Garage">
      <GarageViewer carId={car.id} paintId={paint.id} className="garage__viewer" />
      <div className="garage__vignette" aria-hidden="true" />

      <ScreenHeader kicker="GARAGE · VEHICLE BAY" title="Select Vehicle" onBack={onBack} backLabel="Main Menu">
        <button
          type="button"
          className={`btn btn--ghost btn--sm${compare ? ' is-active' : ''}`}
          aria-pressed={compare}
          onClick={() => setCompare((v) => !v)}
        >
          <Columns2 aria-hidden="true" size={15} />
          {compare ? 'COMPARING' : 'COMPARE'}
        </button>
        <button type="button" className="btn btn--primary btn--sm" onClick={onRace}>
          RACE THIS CAR
          <ChevronRight aria-hidden="true" size={16} />
        </button>
      </ScreenHeader>

      <div className="garage__grid">
        <aside className="garage__list panel" aria-label="Vehicle list">
          <div className="panel__head">
            <span>VEHICLES</span>
            <span className="tnum">
              {CARS.findIndex((c) => c.id === car.id) + 1} / {CARS.length}
            </span>
          </div>
          <ul className="garage-list" role="listbox" aria-label="Available vehicles">
            {CARS.map((c) => {
              const active = c.id === car.id
              return (
                <li key={c.id}>
                  <button
                    type="button"
                    role="option"
                    aria-selected={active}
                    className={`garage-item${active ? ' is-active' : ''}`}
                    onClick={() => onSelect(c.id, c.paints[0].id)}
                  >
                    <span className="garage-item__make">{c.manufacturer}</span>
                    <span className="garage-item__name">{c.name}</span>
                    <span className="garage-item__tags">
                      <i>{c.carClass}</i>
                      <i>{c.drivetrain}</i>
                    </span>
                  </button>
                </li>
              )
            })}
          </ul>
        </aside>

        <div className="garage__stage" aria-hidden="true">
          <span className="garage__stage-hint">DRAG TO ROTATE · SCROLL TO ZOOM</span>
          <span className="garage__stage-name">{car.name}</span>
        </div>

        <aside className="garage__detail panel" aria-label="Vehicle specification">
          <header className="garage-detail__head">
            <p className="kicker">
              {car.manufacturer} · {car.year}
            </p>
            <h2>{car.name}</h2>
            <p className="garage-detail__blurb">{car.blurb}</p>
          </header>

          <div className="garage-paints">
            <div className="garage-paints__row" role="group" aria-label="Paint selection">
              {car.paints.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  className={`swatch${p.id === paint.id ? ' is-active' : ''}`}
                  style={{ background: `#${p.primary.toString(16).padStart(6, '0')}` }}
                  aria-label={`${p.name} paint`}
                  aria-pressed={p.id === paint.id}
                  title={p.name}
                  onClick={() => onSelect(car.id, p.id)}
                />
              ))}
            </div>
            <span className="garage-paints__name">
              {paint.name} · {paint.finish.toUpperCase()}
            </span>
          </div>

          <dl className="garage-specs">
            <StatLine label="Power" value={stats.hp} unit="HP" compare={delta(stats.hp, baseStats.hp)} ratio={stats.hp / max.hp} />
            <StatLine
              label="Torque"
              value={stats.torqueNm}
              unit="NM"
              compare={delta(stats.torqueNm, baseStats.torqueNm)}
              ratio={stats.torqueNm / max.torque}
            />
            <StatLine
              label="Top Speed"
              value={stats.topSpeedKmh}
              unit="KM/H"
              compare={delta(stats.topSpeedKmh, baseStats.topSpeedKmh)}
              ratio={stats.topSpeedKmh / max.speed}
            />
            <StatLine
              label="0–100"
              value={stats.zeroToHundred.toFixed(1)}
              unit="S"
              compare={compare ? Math.round((stats.zeroToHundred - baseStats.zeroToHundred) * 10) / 10 : null}
              ratio={stats.zeroToHundred / max.accel}
            />
            <StatLine
              label="Handling"
              value={stats.handling}
              unit="/100"
              compare={delta(stats.handling, baseStats.handling)}
              ratio={stats.handling / max.handling}
            />
            <StatLine
              label="Weight"
              value={stats.weightKg}
              unit="KG"
              compare={delta(stats.weightKg, baseStats.weightKg)}
              ratio={stats.weightKg / max.weight}
            />
            <div className="garage-specs__pair">
              <div>
                <span>DRIVETRAIN</span>
                <b>{car.drivetrain}</b>
              </div>
              <div>
                <span>ENGINE</span>
                <b>{car.engine}</b>
              </div>
              <div>
                <span>POWER / WEIGHT</span>
                <b className="tnum">{stats.powerToWeight} HP/T</b>
              </div>
            </div>
          </dl>

          {compare ? (
            <p className="garage-compare">
              Compared against the <b>{baseline.manufacturer} {baseline.name}</b> baseline. Positive power and speed deltas are
              better; lower weight and 0–100 are better.
            </p>
          ) : null}
        </aside>
      </div>
    </section>
  )
}
