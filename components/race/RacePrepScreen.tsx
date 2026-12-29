'use client'

import { useMemo } from 'react'
import { ChevronRight, Flag, Lock, Play } from 'lucide-react'
import { DIFFICULTY_META, GRID_POSITION_OPTIONS, formatTime, type Difficulty, type GridPosition } from '@/lib/game/config'
import {
  CARS,
  LAPS_OPTIONS,
  TIME_OPTIONS,
  WEATHER_OPTIONS,
  getCar,
  getCarStats,
  getPaint,
  getTrack,
  getTrackGeometry,
  type TimeOfDayId,
  type WeatherId,
} from '@/lib/game/catalog'
import type { CareerRound } from '@/lib/game/progress'
import type { MenuInfo, RaceAssists, RaceMode, RaceSetup } from '@/lib/game/types'
import { ScreenHeader, Segmented, StatLine, ToggleRow, TrackMap } from './ui'

interface RacePrepScreenProps {
  setup: RaceSetup
  info: MenuInfo | null
  personalBest: number | null
  careerRound: CareerRound | null
  onChange: (patch: Partial<RaceSetup>) => void
  onAssistChange: (patch: Partial<RaceAssists>) => void
  onBack: () => void
  onStart: () => void
  onGoGarage: () => void
  onGoTracks: () => void
}

const DIFFICULTIES: Difficulty[] = ['rookie', 'pro', 'ace']

const MODE_COPY: Record<RaceMode, { kicker: string; title: string; cta: string; note: string }> = {
  race: {
    kicker: 'RACE PREP · GT CHALLENGE',
    title: 'Race Setup',
    cta: 'START RACE',
    note: '7-car grid · you start on pole · six independent AI opponents',
  },
  career: {
    kicker: 'CAREER · CHAMPIONSHIP ROUND',
    title: 'Race Setup',
    cta: 'START ROUND',
    note: 'Championship points are awarded to the top seven finishers',
  },
  timetrial: {
    kicker: 'RACE PREP · TIME TRIAL',
    title: 'Time Trial Setup',
    cta: 'START TIME TRIAL',
    note: 'Open solo session · every clean lap counts toward your personal best',
  },
  freedrive: {
    kicker: 'RACE PREP · FREE DRIVE',
    title: 'Free Drive Setup',
    cta: 'START FREE DRIVE',
    note: 'Open session · no rivals · explore the circuit at your own pace',
  },
}

export function RacePrepScreen({
  setup,
  info,
  personalBest,
  careerRound,
  onChange,
  onAssistChange,
  onBack,
  onStart,
  onGoGarage,
  onGoTracks,
}: RacePrepScreenProps) {
  const car = getCar(setup.carId)
  const paint = getPaint(car, setup.paintId)
  const stats = getCarStats(car)
  const track = getTrack(setup.trackId)
  const geometry = useMemo(() => getTrackGeometry(track), [track])
  const copy = MODE_COPY[setup.mode]
  const mapPoints = info?.mapPoints ?? geometry.mapPoints
  const isSolo = setup.mode === 'timetrial' || setup.mode === 'freedrive'
  const locked = setup.mode === 'career' && careerRound != null
  const carMax = useMemo(() => Math.max(...CARS.map((c) => getCarStats(c).hp)), [])
  const topMax = useMemo(() => Math.max(...CARS.map((c) => getCarStats(c).topSpeedKmh)), [])
  const gridId: GridPosition = setup.gridPosition ?? 'pole'
  const gridOption = GRID_POSITION_OPTIONS.find((g) => g.id === gridId) ?? GRID_POSITION_OPTIONS[0]
  const raceNote =
    setup.mode === 'race'
      ? `7-car grid · ${gridOption.id === 'random' ? 'random grid slot' : `you start ${gridOption.slotLabel}`} · six independent AI opponents`
      : copy.note

  return (
    <section className="screen prep" aria-label="Race preparation">
      <ScreenHeader
        kicker={copy.kicker}
        title={copy.title}
        onBack={onBack}
        backLabel="Main Menu"
      />

      <div className="prep-grid">
        {/* ---------------- vehicle ---------------- */}
        <article className="prep-card panel">
          <div className="panel__head">
            <span>VEHICLE</span>
            <button type="button" className="link-btn" onClick={onGoGarage}>
              CHANGE
              <ChevronRight aria-hidden="true" size={14} />
            </button>
          </div>
          <div className="prep-car">
            <p className="kicker">
              {car.manufacturer} · {car.carClass}
            </p>
            <h2>{car.name}</h2>
            <div className="prep-car__paint">
              <i style={{ background: `#${paint.primary.toString(16).padStart(6, '0')}` }} aria-hidden="true" />
              {paint.name}
              <span>· {car.drivetrain}</span>
            </div>
          </div>
          <dl className="prep-specs">
            <StatLine label="Power" value={stats.hp} unit="HP" ratio={stats.hp / carMax} />
            <StatLine label="Top Speed" value={stats.topSpeedKmh} unit="KM/H" ratio={stats.topSpeedKmh / topMax} />
            <StatLine label="0–100" value={stats.zeroToHundred.toFixed(1)} unit="S" ratio={stats.zeroToHundred / 5} />
            <StatLine label="Handling" value={stats.handling} unit="/100" ratio={stats.handling / 100} />
            <StatLine label="Weight" value={stats.weightKg} unit="KG" ratio={stats.weightKg / 1700} />
          </dl>
          {setup.mode === 'career' ? (
            <p className="prep-lock">
              <Lock aria-hidden="true" size={13} /> Car choice is open for every championship round
            </p>
          ) : null}
        </article>

        {/* ---------------- circuit ---------------- */}
        <article className="prep-card panel">
          <div className="panel__head">
            <span>CIRCUIT</span>
            {locked ? (
              <span className="lock-tag">
                <Lock aria-hidden="true" size={12} /> ROUND LOCKED
              </span>
            ) : (
              <button type="button" className="link-btn" onClick={onGoTracks}>
                CHANGE
                <ChevronRight aria-hidden="true" size={14} />
              </button>
            )}
          </div>
          <div className="prep-track">
            <TrackMap points={mapPoints} className="prep-track__map" />
            <div className="prep-track__meta">
              <p className="kicker">{track.location}</p>
              <h2>{track.name}</h2>
              <span className="prep-track__sub">{track.subtitle}</span>
              <div className="prep-track__nums tnum">
                <span>
                  <b>{geometry.lengthKm.toFixed(2)}</b> KM
                </span>
                <span>
                  <b>{geometry.corners}</b> TURNS
                </span>
              </div>
              <span className="prep-track__pb tnum">
                PERSONAL BEST <b>{personalBest != null ? formatTime(personalBest) : '—:——.——'}</b>
              </span>
            </div>
          </div>
          <p className="prep-blurb">{careerRound ? careerRound.brief : track.blurb}</p>
        </article>

        {/* ---------------- settings ---------------- */}
        <article className="prep-card prep-card--config panel">
          <div className="panel__head">
            <span>SESSION CONFIGURATION</span>
          </div>

          {!locked ? (
            <div className="opt-block">
              <span className="opt-label">MODE</span>
              <Segmented
                label="Session mode"
                small
                value={setup.mode}
                onChange={(v) => onChange({ mode: v as RaceMode })}
                options={[
                  { value: 'race', label: 'RACE' },
                  { value: 'timetrial', label: 'TIME TRIAL' },
                  { value: 'freedrive', label: 'FREE DRIVE' },
                ]}
              />
            </div>
          ) : null}

          <div className="opt-row">
            <div className="opt-block">
              <span className="opt-label">RACE LENGTH</span>
              {isSolo ? (
                <span className="opt-static">OPEN SESSION</span>
              ) : (
                <Segmented
                  label="Race length"
                  small
                  value={setup.laps}
                  onChange={(v) => onChange({ laps: v })}
                  options={LAPS_OPTIONS.map((n) => ({ value: n, label: `${n}` }))}
                />
              )}
            </div>
            <div className="opt-block">
              <span className="opt-label">TRANSMISSION</span>
              <Segmented
                label="Transmission"
                small
                value={setup.assists.transmission}
                onChange={(v) => onAssistChange({ transmission: v })}
                options={[
                  { value: 'auto', label: 'AUTO' },
                  { value: 'manual', label: 'MANUAL' },
                ]}
              />
            </div>
          </div>

          {!isSolo ? (
            <div className="opt-block">
              <span className="opt-label">STARTING POSITION</span>
              {setup.mode === 'career' ? (
                <>
                  <span className="opt-static">QUALIFICATION-BASED · P7</span>
                  <span className="opt-hint">
                    Championship rounds set your grid slot from qualification — no pole advantage, race your way forward.
                  </span>
                </>
              ) : (
                <>
                  <div className="choice-grid" role="radiogroup" aria-label="Starting position">
                    {GRID_POSITION_OPTIONS.map((g) => (
                      <button
                        key={g.id}
                        type="button"
                        role="radio"
                        aria-checked={gridId === g.id}
                        className={`choice${gridId === g.id ? ' is-active' : ''}`}
                        title={g.blurb}
                        onClick={() => onChange({ gridPosition: g.id })}
                      >
                        {g.label}
                      </button>
                    ))}
                  </div>
                  <span className="opt-hint">{gridOption.blurb}</span>
                </>
              )}
            </div>
          ) : null}

          {!isSolo ? (
            <div className="opt-block">
              <span className="opt-label">OPPONENTS · 6 AI CARS</span>
              <Segmented
                label="Opponent difficulty"
                small
                value={setup.difficulty}
                onChange={(v) => onChange({ difficulty: v as Difficulty })}
                options={DIFFICULTIES.map((d) => ({ value: d, label: DIFFICULTY_META[d].label }))}
              />
              <span className="opt-hint">{DIFFICULTY_META[setup.difficulty].blurb}</span>
            </div>
          ) : null}

          <div className="opt-row">
            <div className="opt-block">
              <span className="opt-label">WEATHER</span>
              <Segmented
                label="Weather"
                small
                value={setup.weather}
                onChange={(v) => onChange({ weather: v as WeatherId })}
                options={WEATHER_OPTIONS.map((w) => ({ value: w.id, label: w.label, title: w.blurb }))}
              />
            </div>
            <div className="opt-block">
              <span className="opt-label">TIME OF DAY</span>
              <div className="choice-grid choice-grid--tight" role="radiogroup" aria-label="Time of day">
                {TIME_OPTIONS.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    role="radio"
                    aria-checked={setup.timeOfDay === t.id}
                    className={`choice${setup.timeOfDay === t.id ? ' is-active' : ''}`}
                    title={t.blurb}
                    onClick={() => onChange({ timeOfDay: t.id as TimeOfDayId })}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="prep-assists">
            <span className="opt-label">DRIVING ASSISTS</span>
            <ToggleRow
              label="ABS"
              checked={setup.assists.abs}
              onChange={(v) => onAssistChange({ abs: v })}
            />
            <ToggleRow
              label="Traction Control"
              checked={setup.assists.tractionControl}
              onChange={(v) => onAssistChange({ tractionControl: v })}
            />
            <ToggleRow
              label="Stability Control"
              checked={setup.assists.stabilityControl}
              onChange={(v) => onAssistChange({ stabilityControl: v })}
            />
          </div>
        </article>
      </div>

      <footer className="prep-foot">
        <span className="prep-foot__note">
          <Flag aria-hidden="true" size={14} /> {raceNote}
        </span>
        <button type="button" className="btn btn--primary btn--lg" onClick={onStart}>
          <Play aria-hidden="true" size={18} fill="currentColor" />
          {copy.cta}
          <ChevronRight aria-hidden="true" size={20} />
        </button>
      </footer>
    </section>
  )
}
