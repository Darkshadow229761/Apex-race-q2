'use client'

import { useMemo, useState } from 'react'
import {
  Car,
  ChevronRight,
  Info,
  Map as MapIcon,
  Maximize,
  Minimize,
  Play,
  Settings,
  Trophy,
  Volume2,
  VolumeX,
  Zap,
  type LucideIcon,
} from 'lucide-react'
import { formatTime } from '@/lib/game/config'
import { getCar, getCarStats, getPaint, getTrack, getTrackGeometry } from '@/lib/game/catalog'
import type { MenuInfo, RaceMode, RaceSetup } from '@/lib/game/types'
import { Brand } from './Brand'
import { TrackMap } from './ui'

export type MainDestination = 'prep' | 'quick' | 'career' | 'garage' | 'tracks' | 'settings' | 'controls' | 'credits'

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
  icon: LucideIcon
}

const ENTRIES: MenuEntry[] = [
  { id: 'career', label: 'CAREER', desc: 'Four-round championship season with points', dest: 'career', icon: Trophy },
  { id: 'quick', label: 'QUICK RACE', desc: 'Straight to the grid with your current car and circuit', dest: 'quick', icon: Zap },
  { id: 'garage', label: 'GARAGE', desc: 'Inspect, compare and configure vehicles', dest: 'garage', icon: Car },
  { id: 'tracks', label: 'TRACK SELECTION', desc: 'Choose circuit, weather, time and grid slot', dest: 'tracks', icon: MapIcon },
  { id: 'settings', label: 'SETTINGS', desc: 'Graphics, driving assists, audio mix and controls', dest: 'settings', icon: Settings },
  { id: 'credits', label: 'CREDITS', desc: 'Production and third-party attributions', dest: 'credits', icon: Info },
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
  const focused = ENTRIES[focusIdx] ?? ENTRIES[0]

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
          <p className="kicker">GT SERIES · SEASON 01</p>
          <h1 className="menu-title" aria-label="APEX Racing">
            <span>APEX</span>
            <em>//</em>
            <span>RACING</span>
          </h1>
        </div>

        <div className="menu-actions">
          <button type="button" className="menu-play" onClick={() => onSelect('prep', 'race')}>
            <span className="menu-play__icon" aria-hidden="true">
              <Play size={20} strokeWidth={0} fill="currentColor" />
            </span>
            <span className="menu-play__text">
              <b>PLAY</b>
              <i>
                {car.name} · {track.name}
              </i>
            </span>
            <ChevronRight className="menu-play__chev" aria-hidden="true" size={22} />
          </button>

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
                <entry.icon className="menu-item__icon" aria-hidden="true" size={17} strokeWidth={1.9} />
                <span className="menu-item__label">{entry.label}</span>
                <ChevronRight className="menu-item__chev" aria-hidden="true" size={18} strokeWidth={1.8} />
              </button>
            ))}
          </nav>
        </div>

        <p className="menu-desc" aria-live="polite">
          {focused.desc}
        </p>
      </div>

      <aside className="menu-side">
        <div className="menu-card menu-card--car">
          <div className="menu-card__head">
            <span className="kicker">SELECTED VEHICLE</span>
            <span className="menu-card__class">{car.carClass}</span>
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

        <div className="menu-card menu-card--track">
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
          APEX — Created by <b>Aayushmaan Shah</b>
        </span>
        <span className="menu-foot__hint">
          {isTouch ? 'Touch controls appear on the grid · Esc pauses' : 'Navigate with the mouse or keyboard · Esc backs out'}
        </span>
      </footer>
    </section>
  )
}
