'use client'

import { useMemo, useState } from 'react'
import { ChevronRight, Maximize, Minimize, Volume2, VolumeX } from 'lucide-react'
import { formatTime } from '@/lib/game/config'
import { getCar, getCarStats, getPaint, getTrack, getTrackGeometry } from '@/lib/game/catalog'
import type { MenuInfo, RaceMode, RaceSetup } from '@/lib/game/types'
import { Brand } from './Brand'
import { TrackMap } from './ui'

export type MainDestination = 'prep' | 'career' | 'garage' | 'tracks' | 'settings' | 'controls' | 'credits'

interface MainMenuProps {
  info: MenuInfo | null
  setup: RaceSetup
  muted: boolean
  isFullscreen: boolean
  isTouch: boolean
  bestLap: number | null
  onToggleMute: () => void
  onToggleFullscreen: () => void
  onSelect: (dest: MainDestination, mode?: RaceMode) => void
}

interface MenuEntry {
  id: string
  label: string
  desc: string
  dest: MainDestination
  mode?: RaceMode
}

const ENTRIES: MenuEntry[] = [
  { id: 'quick', label: 'QUICK RACE', desc: 'Configure and launch a full grid race', dest: 'prep', mode: 'race' },
  { id: 'career', label: 'CAREER', desc: 'Four-round championship season with points', dest: 'career' },
  { id: 'timetrial', label: 'TIME TRIAL', desc: 'Solo session against the clock', dest: 'prep', mode: 'timetrial' },
  { id: 'freedrive', label: 'FREE DRIVE', desc: 'Open track, no rivals, no pressure', dest: 'prep', mode: 'freedrive' },
  { id: 'garage', label: 'GARAGE', desc: 'Inspect, compare and configure vehicles', dest: 'garage' },
  { id: 'tracks', label: 'TRACK SELECTION', desc: 'Choose circuit, weather, time and grid', dest: 'tracks' },
  { id: 'settings', label: 'SETTINGS', desc: 'Graphics, driving assists and audio mix', dest: 'settings' },
  { id: 'controls', label: 'CONTROLS', desc: 'Remap keyboard keys and configure gamepad', dest: 'controls' },
  { id: 'credits', label: 'CREDITS', desc: 'Production and third-party attributions', dest: 'credits' },
]

export function MainMenu({
  info,
  setup,
  muted,
  isFullscreen,
  isTouch,
  bestLap,
  onToggleMute,
  onToggleFullscreen,
  onSelect,
}: MainMenuProps) {
  const [focusIdx, setFocusIdx] = useState(0)
  const car = getCar(setup.carId)
  const paint = getPaint(car, setup.paintId)
  const stats = getCarStats(car)
  const track = getTrack(setup.trackId)
  const geometry = useMemo(() => getTrackGeometry(track), [track])
  const mapPoints = info?.mapPoints ?? geometry.mapPoints

  return (
    <section className="menu-screen" aria-label="APEX Racing main menu">
      <div className="menu-screen__shade" aria-hidden="true" />

      <header className="menu-top">
        <Brand />
        <div className="menu-top__right">
          <div className="menu-top__event">
            <span>GT SERIES</span>
            <b>SEASON 01 · ROUND 01 / 04</b>
          </div>
          <button
            type="button"
            className="icon-btn"
            onClick={onToggleMute}
            aria-label={muted ? 'Unmute audio' : 'Mute audio'}
            aria-pressed={muted}
            title={muted ? 'Unmute audio (M)' : 'Mute audio (M)'}
          >
            {muted ? <VolumeX aria-hidden="true" size={18} /> : <Volume2 aria-hidden="true" size={18} />}
          </button>
          <button
            type="button"
            className="icon-btn"
            onClick={onToggleFullscreen}
            aria-label={isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
            title={isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
          >
            {isFullscreen ? <Minimize aria-hidden="true" size={18} /> : <Maximize aria-hidden="true" size={18} />}
          </button>
        </div>
      </header>

      <div className="menu-main">
        <div className="menu-hero">
          <p className="kicker">THE HOME OF VIRTUAL GT RACING</p>
          <h1 className="menu-title" aria-label="APEX Racing">
            <span>APEX</span>
            <em>//</em>
            <span>RACING</span>
          </h1>
        </div>

        <nav className="menu-nav" aria-label="Main menu">
          {ENTRIES.map((entry, i) => (
            <button
              key={entry.id}
              type="button"
              className={`menu-item${focusIdx === i ? ' is-focus' : ''}`}
              onMouseEnter={() => setFocusIdx(i)}
              onFocus={() => setFocusIdx(i)}
              onClick={() => onSelect(entry.dest, entry.mode)}
            >
              <span className="menu-item__bar" aria-hidden="true" />
              <span className="menu-item__label">{entry.label}</span>
              <ChevronRight className="menu-item__chev" aria-hidden="true" size={20} strokeWidth={1.8} />
            </button>
          ))}
        </nav>

        <p className="menu-desc" aria-live="polite">
          {ENTRIES[focusIdx]?.desc}
        </p>
      </div>

      <aside className="menu-side">
        <div className="menu-car">
          <div className="menu-car__head">
            <span className="kicker">SELECTED VEHICLE</span>
            <span className="menu-car__class">{car.carClass}</span>
          </div>
          <div className="menu-car__name">
            <strong>{car.manufacturer}</strong>
            <h2>{car.name}</h2>
          </div>
          <div className="menu-car__stats tnum">
            <span>
              <b>{stats.hp}</b> HP
            </span>
            <span>
              <b>{stats.topSpeedKmh}</b> KM/H
            </span>
            <span>
              <b>{stats.zeroToHundred.toFixed(1)}</b> S · 0–100
            </span>
          </div>
          <div className="menu-car__paint">
            <i style={{ background: `#${paint.primary.toString(16).padStart(6, '0')}` }} aria-hidden="true" />
            {paint.name}
            <button type="button" className="link-btn" onClick={() => onSelect('garage')}>
              GARAGE
              <ChevronRight aria-hidden="true" size={14} />
            </button>
          </div>
        </div>

        <div className="menu-track">
          <TrackMap points={mapPoints} className="menu-track__map" />
          <div className="menu-track__meta">
            <span className="kicker">CURRENT CIRCUIT</span>
            <strong>{track.name}</strong>
            <span className="menu-track__loc">{track.location}</span>
            <div className="menu-track__stats tnum">
              <span>
                <b>{geometry.lengthKm.toFixed(2)}</b> KM
              </span>
              <span>
                <b>{geometry.corners}</b> TURNS
              </span>
            </div>
            <span className="menu-track__pb tnum">
              PERSONAL BEST <b>{bestLap != null ? formatTime(bestLap) : '—:——.——'}</b>
            </span>
          </div>
        </div>
      </aside>

      <footer className="menu-foot">
        <span className="menu-foot__credit">
          Created and Developed by <b>Aayushmaan Shah</b>
        </span>
        <span className="menu-foot__hint">
          {isTouch ? 'Touch controls appear on the grid · Esc pauses' : 'Navigate with the mouse or keyboard · Esc backs out'}
        </span>
      </footer>
    </section>
  )
}
