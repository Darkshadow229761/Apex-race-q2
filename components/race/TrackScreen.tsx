'use client'

import { useMemo } from 'react'
import { ChevronRight, Cloud, Clock, Flag, Gauge, Ruler, Wind } from 'lucide-react'
import { DIFFICULTY_META, formatTime, type Difficulty } from '@/lib/game/config'
import {
  LAPS_OPTIONS,
  TIME_OPTIONS,
  TRACKS,
  TRACK_DIFFICULTY_LABEL,
  WEATHER_OPTIONS,
  getTrack,
  getTrackGeometry,
  type TimeOfDayId,
  type WeatherId,
} from '@/lib/game/catalog'
import type { RaceSetup } from '@/lib/game/types'
import { ScreenHeader, Segmented, TrackMap } from './ui'

interface TrackScreenProps {
  setup: RaceSetup
  personalBests: Record<string, number>
  onChange: (patch: Partial<RaceSetup>) => void
  onBack: () => void
  onContinue: () => void
}

const DIFFICULTIES: Difficulty[] = ['rookie', 'pro', 'ace']

export function TrackScreen({ setup, personalBests, onChange, onBack, onContinue }: TrackScreenProps) {
  const track = getTrack(setup.trackId)
  const geometry = useMemo(() => getTrackGeometry(track), [track])
  const pb = personalBests[track.id]

  return (
    <section className="screen tracks" aria-label="Track selection">
      <ScreenHeader kicker="TRACK SELECTION · FOUR CIRCUITS" title="Circuit Browser" onBack={onBack} backLabel="Main Menu">
        <button type="button" className="btn btn--primary btn--sm" onClick={onContinue}>
          RACE SETUP
          <ChevronRight aria-hidden="true" size={16} />
        </button>
      </ScreenHeader>

      <div className="tracks-grid">
        <aside className="tracks-list panel" aria-label="Circuits">
          <div className="panel__head">
            <span>CIRCUITS</span>
            <span className="tnum">
              {TRACKS.findIndex((t) => t.id === track.id) + 1} / {TRACKS.length}
            </span>
          </div>
          <ul role="listbox" aria-label="Available circuits">
            {TRACKS.map((t) => {
              const geo = getTrackGeometry(t)
              const active = t.id === track.id
              return (
                <li key={t.id}>
                  <button
                    type="button"
                    role="option"
                    aria-selected={active}
                    className={`track-item${active ? ' is-active' : ''}`}
                    onClick={() => onChange({ trackId: t.id })}
                  >
                    <TrackMap points={geo.mapPoints} className="track-item__map" strokeWidth={2.2} showMarker={false} />
                    <div className="track-item__body">
                      <span className="track-item__name">{t.name}</span>
                      <span className="track-item__sub">{t.subtitle}</span>
                      <span className="track-item__meta tnum">
                        {geo.lengthKm.toFixed(2)} KM · {geo.corners} TURNS · {TRACK_DIFFICULTY_LABEL[t.difficulty]}
                      </span>
                    </div>
                  </button>
                </li>
              )
            })}
          </ul>
        </aside>

        <div className="tracks-stage">
          <div className="tracks-map panel">
            <TrackMap points={geometry.mapPoints} className="tracks-map__svg" strokeWidth={1.35} />
            <div className="tracks-map__corner">
              <span className="kicker">{track.location}</span>
              <h2>{track.name}</h2>
              <span className="tracks-map__sub">{track.subtitle}</span>
            </div>
            <div className="tracks-map__pb tnum">
              <span>PERSONAL BEST</span>
              <b>{pb != null ? formatTime(pb) : '—:——.——'}</b>
            </div>
          </div>
          <p className="tracks-blurb">{track.blurb}</p>
          <div className="tracks-facts">
            <div className="fact">
              <Ruler aria-hidden="true" size={16} />
              <span>Length</span>
              <b className="tnum">{geometry.lengthKm.toFixed(2)} km</b>
            </div>
            <div className="fact">
              <Flag aria-hidden="true" size={16} />
              <span>Turns</span>
              <b className="tnum">{geometry.corners}</b>
            </div>
            <div className="fact">
              <Wind aria-hidden="true" size={16} />
              <span>Environment</span>
              <b>{track.environment}</b>
            </div>
            <div className="fact">
              <Gauge aria-hidden="true" size={16} />
              <span>Difficulty</span>
              <b>{TRACK_DIFFICULTY_LABEL[track.difficulty]}</b>
            </div>
          </div>
        </div>

        <aside className="tracks-options panel" aria-label="Track session settings">
          <div className="panel__head">
            <span>CONDITIONS &amp; GRID</span>
          </div>

          <div className="opt-block">
            <span className="opt-label">
              <Cloud aria-hidden="true" size={14} /> WEATHER
            </span>
            <Segmented
              label="Weather"
              small
              value={setup.weather}
              onChange={(v) => onChange({ weather: v as WeatherId })}
              options={WEATHER_OPTIONS.map((w) => ({ value: w.id, label: w.label, title: w.blurb }))}
            />
            <span className="opt-hint">{WEATHER_OPTIONS.find((w) => w.id === setup.weather)?.blurb}</span>
          </div>

          <div className="opt-block">
            <span className="opt-label">
              <Clock aria-hidden="true" size={14} /> TIME OF DAY
            </span>
            <div className="choice-grid" role="radiogroup" aria-label="Time of day">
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
            <span className="opt-hint">{TIME_OPTIONS.find((t) => t.id === setup.timeOfDay)?.blurb}</span>
          </div>

          <div className="opt-block">
            <span className="opt-label">RACE DISTANCE</span>
            <Segmented
              label="Race laps"
              small
              value={setup.laps}
              onChange={(v) => onChange({ laps: v })}
              options={LAPS_OPTIONS.map((n) => ({ value: n, label: `${n} LAPS` }))}
            />
          </div>

          <div className="opt-block">
            <span className="opt-label">AI DIFFICULTY</span>
            <Segmented
              label="AI difficulty"
              small
              value={setup.difficulty}
              onChange={(v) => onChange({ difficulty: v as Difficulty })}
              options={DIFFICULTIES.map((d) => ({ value: d, label: DIFFICULTY_META[d].label }))}
            />
            <span className="opt-hint">{DIFFICULTY_META[setup.difficulty].blurb} · 6 AI opponents</span>
          </div>

          <button type="button" className="btn btn--primary tracks-options__cta" onClick={onContinue}>
            CONTINUE TO RACE PREP
            <ChevronRight aria-hidden="true" size={18} />
          </button>
        </aside>
      </div>
    </section>
  )
}
