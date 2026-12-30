'use client'

import { useMemo, useState } from 'react'
import { ChevronRight, Columns2, RotateCcw } from 'lucide-react'
import {
  CALIPER_OPTIONS,
  CARS,
  INTERIOR_OPTIONS,
  LIVERY_OPTIONS,
  RIM_OPTIONS,
  TINT_OPTIONS,
  WHEEL_NAMES,
  getCar,
  getCarStats,
  getPaint,
  type CarCustomization,
} from '@/lib/game/catalog'
import type { WheelStyleId } from '@/lib/game/carStyles'
import { GarageViewer } from './GarageViewer'
import { ScreenHeader, StatLine } from './ui'

interface GarageScreenProps {
  carId: string
  paintId: string
  custom: CarCustomization
  onSelect: (carId: string, paintId: string, custom: CarCustomization) => void
  onBack: () => void
  onRace: () => void
}

const WHEEL_ORDER: WheelStyleId[] = ['twin5', 'mesh', 'star', 'aero', 'split10', 'classic']
const WHEEL_SHORT: Record<WheelStyleId, string> = {
  twin5: 'TWIN 5',
  mesh: 'MESH',
  star: 'STAR',
  aero: 'AERO',
  split10: 'SPLIT 10',
  classic: 'WIRE',
}

const hex = (n: number) => `#${n.toString(16).padStart(6, '0')}`

export function GarageScreen({ carId, paintId, custom, onSelect, onBack, onRace }: GarageScreenProps) {
  const [compare, setCompare] = useState(false)
  const [interiorView, setInteriorView] = useState(false)
  const car = getCar(carId)
  const paint = getPaint(car, paintId)
  const stats = getCarStats(car)
  const baseline = CARS[0]
  const baseStats = getCarStats(baseline)
  const allStats = useMemo(() => CARS.map((c) => getCarStats(c)), [])
  const hasCustom = Object.keys(custom).length > 0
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
  const patch = (next: Partial<CarCustomization>) => onSelect(car.id, paint.id, { ...custom, ...next })
  const livery = custom.livery ?? car.stripes
  const wheel = custom.wheel ?? car.wheel

  return (
    <section className="screen garage" aria-label="Garage">
      <GarageViewer carId={car.id} paintId={paint.id} custom={custom} interiorView={interiorView} className="garage__viewer" />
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
                    onClick={() => {
                      setInteriorView(false)
                      onSelect(c.id, c.paints[0].id, {})
                    }}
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

        <div className="garage__stage">
          <span className="garage__stage-hint" aria-hidden="true">
            DRAG TO ROTATE · SCROLL TO ZOOM
          </span>
          <span className="garage__stage-name" aria-hidden="true">
            {car.name}
          </span>
          <button
            type="button"
            className={`btn btn--ghost btn--sm garage__view-toggle${interiorView ? ' is-active' : ''}`}
            aria-pressed={interiorView}
            onClick={() => setInteriorView((v) => !v)}
          >
            {interiorView ? 'EXTERIOR VIEW' : 'INTERIOR VIEW'}
          </button>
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
            <span className="garage-custom__label">PAINT</span>
            <div className="garage-paints__row" role="group" aria-label="Paint selection">
              {car.paints.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  className={`swatch${p.id === paint.id ? ' is-active' : ''}`}
                  style={{ background: hex(p.primary) }}
                  aria-label={`${p.name} paint`}
                  aria-pressed={p.id === paint.id}
                  title={p.name}
                  onClick={() => onSelect(car.id, p.id, custom)}
                />
              ))}
            </div>
            <span className="garage-paints__name">
              {paint.name} · {paint.finish.toUpperCase()}
            </span>
          </div>

          <div className="garage-custom" role="group" aria-label="Vehicle customization">
            <div className="garage-custom__row">
              <span className="garage-custom__label">LIVERY</span>
              <div className="garage-custom__chips">
                {LIVERY_OPTIONS.map((o) => (
                  <button
                    key={o.id}
                    type="button"
                    className={`chip${livery === o.id ? ' is-active' : ''}`}
                    aria-pressed={livery === o.id}
                    onClick={() => patch({ livery: o.id })}
                  >
                    {o.name}
                  </button>
                ))}
              </div>
            </div>

            <div className="garage-custom__row">
              <span className="garage-custom__label">WHEELS</span>
              <div className="garage-custom__chips">
                {WHEEL_ORDER.map((w) => (
                  <button
                    key={w}
                    type="button"
                    className={`chip${wheel === w ? ' is-active' : ''}`}
                    aria-pressed={wheel === w}
                    title={WHEEL_NAMES[w]}
                    onClick={() => patch({ wheel: w })}
                  >
                    {WHEEL_SHORT[w]}
                  </button>
                ))}
              </div>
            </div>

            <div className="garage-custom__row">
              <span className="garage-custom__label">RIM FINISH</span>
              <div className="garage-custom__swatches" role="group" aria-label="Rim finish">
                {RIM_OPTIONS.map((o) => (
                  <button
                    key={o.id}
                    type="button"
                    className={`swatch swatch--sm${custom.rim === o.id ? ' is-active' : ''}`}
                    style={{ background: hex(o.color) }}
                    aria-label={`${o.name} rim finish`}
                    aria-pressed={custom.rim === o.id}
                    title={o.name}
                    onClick={() => patch({ rim: custom.rim === o.id ? undefined : o.id })}
                  />
                ))}
              </div>
            </div>

            <div className="garage-custom__row">
              <span className="garage-custom__label">CALIPERS</span>
              <div className="garage-custom__swatches" role="group" aria-label="Brake caliper colour">
                {CALIPER_OPTIONS.map((o) => (
                  <button
                    key={o.id}
                    type="button"
                    className={`swatch swatch--sm${custom.caliper === o.id ? ' is-active' : ''}`}
                    style={{ background: hex(o.color) }}
                    aria-label={`${o.name} calipers`}
                    aria-pressed={custom.caliper === o.id}
                    title={o.name}
                    onClick={() => patch({ caliper: custom.caliper === o.id ? undefined : o.id })}
                  />
                ))}
              </div>
            </div>

            <div className="garage-custom__row">
              <span className="garage-custom__label">GLASS TINT</span>
              <div className="garage-custom__swatches" role="group" aria-label="Window tint">
                {TINT_OPTIONS.map((o) => (
                  <button
                    key={o.id}
                    type="button"
                    className={`swatch swatch--sm${(custom.tint ?? 'light') === o.id ? ' is-active' : ''}`}
                    style={{ background: hex(o.color) }}
                    aria-label={`${o.name} glass`}
                    aria-pressed={(custom.tint ?? 'light') === o.id}
                    title={o.name}
                    onClick={() => patch({ tint: custom.tint === o.id ? undefined : o.id })}
                  />
                ))}
              </div>
            </div>

            <div className="garage-custom__row">
              <span className="garage-custom__label">INTERIOR</span>
              <div className="garage-custom__swatches" role="group" aria-label="Interior upholstery">
                {INTERIOR_OPTIONS.map((o) => (
                  <button
                    key={o.id}
                    type="button"
                    className={`swatch swatch--sm${custom.interior === o.id ? ' is-active' : ''}`}
                    style={{ background: hex(o.color) }}
                    aria-label={o.name}
                    aria-pressed={custom.interior === o.id}
                    title={o.name}
                    onClick={() => patch({ interior: custom.interior === o.id ? undefined : o.id })}
                  />
                ))}
              </div>
            </div>

            <button
              type="button"
              className="garage-custom__reset"
              onClick={() => onSelect(car.id, paint.id, {})}
              disabled={!hasCustom}
            >
              <RotateCcw aria-hidden="true" size={12} />
              RESET TO FACTORY SPEC
            </button>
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
