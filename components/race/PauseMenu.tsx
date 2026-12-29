'use client'

import { useEffect, useRef, useState } from 'react'
import { ArrowLeft, Camera as CameraIcon, ChevronRight, Play } from 'lucide-react'
import { CAMERA_META, CAMERA_MODES, DIFFICULTY_META, type CameraMode } from '@/lib/game/config'
import { getCar, getPaint, getTrack, TIME_OPTIONS, WEATHER_OPTIONS } from '@/lib/game/catalog'
import type { GameSettings, HudMode } from '@/lib/game/settings'
import type { RaceSetup } from '@/lib/game/types'
import { SettingsPanel, type SettingsTab } from './SettingsPanel'
import { Segmented, ToggleRow } from './ui'

type PauseView = 'root' | 'camera' | 'driving' | 'controls' | 'graphics' | 'audio'

interface PauseMenuProps {
  setup: RaceSetup
  settings: GameSettings
  currentCamera: CameraMode
  onResume: () => void
  onRestart: () => void
  onChangeCar: () => void
  onChangeTrack: () => void
  onQuit: () => void
  onSettingsChange: (next: GameSettings) => void
  onCameraChange: (mode: CameraMode) => void
  onPhotoMode: () => void
}

const VIEW_FOR_SETTINGS: Record<'driving' | 'controls' | 'graphics' | 'audio', SettingsTab> = {
  driving: 'driving',
  controls: 'controls',
  graphics: 'graphics',
  audio: 'audio',
}

const TITLES: Record<PauseView, { kicker: string; title: string }> = {
  root: { kicker: 'SESSION PAUSED', title: 'Pit Wall' },
  camera: { kicker: 'PAUSE · CAMERA', title: 'Camera Settings' },
  driving: { kicker: 'PAUSE · DRIVING', title: 'Driving Assists' },
  controls: { kicker: 'PAUSE · CONTROLS', title: 'Controls' },
  graphics: { kicker: 'PAUSE · GRAPHICS', title: 'Graphics' },
  audio: { kicker: 'PAUSE · AUDIO', title: 'Audio' },
}

export function PauseMenu({
  setup,
  settings,
  currentCamera,
  onResume,
  onRestart,
  onChangeCar,
  onChangeTrack,
  onQuit,
  onSettingsChange,
  onCameraChange,
  onPhotoMode,
}: PauseMenuProps) {
  const [view, setView] = useState<PauseView>('root')
  const resumeRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    resumeRef.current?.focus()
  }, [])

  const car = getCar(setup.carId)
  const paint = getPaint(car, setup.paintId)
  const track = getTrack(setup.trackId)

  const items: {
    id: string
    label: string
    hint?: string
    view?: PauseView
    danger?: boolean
    action?: () => void
  }[] = [
    { id: 'resume', label: 'RESUME RACE', hint: 'Back to the cockpit · Esc', action: onResume },
    { id: 'restart', label: 'RESTART RACE', hint: 'Reset the grid and session clock', action: onRestart },
    { id: 'camera', label: 'CAMERA SETTINGS', hint: 'Views, HUD mode and photo mode', view: 'camera' },
    { id: 'driving', label: 'DRIVING ASSISTS', hint: 'Transmission, ABS, traction and stability', view: 'driving' },
    { id: 'controls', label: 'CONTROLS', hint: 'Key bindings, gamepad and touch', view: 'controls' },
    { id: 'graphics', label: 'GRAPHICS', hint: 'Quality preset and effects', view: 'graphics' },
    { id: 'audio', label: 'AUDIO', hint: 'Mix levels', view: 'audio' },
    { id: 'car', label: 'CHANGE CAR', hint: 'Exit the race and open the garage', action: onChangeCar },
    { id: 'track', label: 'CHANGE TRACK', hint: 'Exit the race and open the circuit browser', action: onChangeTrack },
    { id: 'quit', label: 'RETURN TO MAIN MENU', hint: 'Abandon the current session', danger: true, action: onQuit },
  ]

  return (
    <div className="pause-overlay" role="presentation">
      <div className="pause" role="dialog" aria-modal="true" aria-labelledby="pause-title">
        <div className="pause__left">
          <header className="pause__head">
            {view !== 'root' ? (
              <button type="button" className="back-btn" onClick={() => setView('root')}>
                <ArrowLeft aria-hidden="true" size={16} />
                <span>Pause Menu</span>
              </button>
            ) : (
              <span className="kicker">{TITLES[view].kicker}</span>
            )}
            <h2 id="pause-title">{TITLES[view].title}</h2>
          </header>

          {view === 'root' ? (
            <>
              <nav className="pause-nav" aria-label="Pause menu">
                {items.map((item, i) => (
                  <button
                    key={item.id}
                    type="button"
                    ref={item.id === 'resume' ? resumeRef : undefined}
                    className={`pause-item${item.danger ? ' is-danger' : ''}`}
                    onClick={() => {
                      if (item.action) item.action()
                      else if (item.view) setView(item.view)
                    }}
                    data-autofocus={i === 0 ? 'true' : undefined}
                  >
                    {item.id === 'resume' ? <Play aria-hidden="true" size={15} fill="currentColor" /> : null}
                    <span className="pause-item__label">{item.label}</span>
                    <ChevronRight aria-hidden="true" size={15} className="pause-item__chev" />
                  </button>
                ))}
              </nav>
              <p className="pause__hint">
                Press <kbd className="keycap">ESC</kbd> at any time to resume instantly
              </p>
            </>
          ) : view === 'camera' ? (
            <div className="pause__pane">
              <section className="settings-group">
                <h3 className="settings-group__title">Camera View</h3>
                <div className="camera-grid" role="radiogroup" aria-label="Camera view">
                  {CAMERA_MODES.map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      role="radio"
                      aria-checked={currentCamera === mode}
                      className={`camera-opt${currentCamera === mode ? ' is-active' : ''}`}
                      onClick={() => onCameraChange(mode)}
                    >
                      <CameraIcon aria-hidden="true" size={15} />
                      <span className="camera-opt__name">{CAMERA_META[mode].label}</span>
                      <span className="camera-opt__blurb">{CAMERA_META[mode].blurb}</span>
                    </button>
                  ))}
                </div>
              </section>
              <section className="settings-group">
                <h3 className="settings-group__title">HUD</h3>
                <div className="field-row">
                  <div className="field-row__text">
                    <span className="field-row__label">HUD Mode</span>
                    <span className="field-row__hint">Toggle in-race with {`H`}</span>
                  </div>
                  <Segmented
                    label="HUD mode"
                    small
                    value={settings.ui.hudMode}
                    onChange={(v) => onSettingsChange({ ...settings, ui: { ...settings.ui, hudMode: v as HudMode } })}
                    options={[
                      { value: 'minimal', label: 'MINIMAL' },
                      { value: 'telemetry', label: 'TELEMETRY' },
                      { value: 'hidden', label: 'HIDDEN' },
                    ]}
                  />
                </div>
                <ToggleRow
                  label="Rear-View Mirror"
                  hint="Minimal broadcast mirror at the top of the screen"
                  checked={settings.ui.rearViewMirror}
                  onChange={(v) => onSettingsChange({ ...settings, ui: { ...settings.ui, rearViewMirror: v } })}
                />
              </section>
              <div className="pause__pane-actions">
                <button type="button" className="btn btn--primary btn--sm" onClick={onPhotoMode}>
                  <CameraIcon aria-hidden="true" size={15} />
                  ENTER PHOTO MODE
                </button>
              </div>
            </div>
          ) : (
            <div className="pause__pane pause__pane--settings">
              <SettingsPanel
                tab={VIEW_FOR_SETTINGS[view as keyof typeof VIEW_FOR_SETTINGS]}
                settings={settings}
                onChange={onSettingsChange}
              />
            </div>
          )}
        </div>

        <aside className="pause__right">
          <div className="pause__session">
            <span className="kicker">CURRENT SESSION</span>
            <div className="pause__session-row">
              <div>
                <span>TRACK</span>
                <b>{track.name}</b>
                <small>{track.location}</small>
              </div>
              <div>
                <span>VEHICLE</span>
                <b>
                  {car.manufacturer} {car.name}
                </b>
                <small>
                  <i className="swatch-dot" style={{ background: `#${paint.primary.toString(16).padStart(6, '0')}` }} aria-hidden="true" />
                  {paint.name} · {car.drivetrain}
                </small>
              </div>
              <div>
                <span>FORMAT</span>
                <b>
                  {setup.mode === 'timetrial' ? 'TIME TRIAL' : setup.mode === 'freedrive' ? 'FREE DRIVE' : `${setup.laps} LAPS · ${DIFFICULTY_META[setup.difficulty].label}`}
                </b>
                <small>
                  {WEATHER_OPTIONS.find((w) => w.id === setup.weather)?.label} ·{' '}
                  {TIME_OPTIONS.find((t) => t.id === setup.timeOfDay)?.label}
                </small>
              </div>
            </div>
          </div>
          <div className="pause__keys">
            <span className="kicker">QUICK REFERENCE</span>
            <div className="pause__keys-grid">
              <span>
                <kbd className="keycap">{keyOf(settings, 'throttle')}</kbd> Throttle
              </span>
              <span>
                <kbd className="keycap">{keyOf(settings, 'brake')}</kbd> Brake
              </span>
              <span>
                <kbd className="keycap">{keyOf(settings, 'steerLeft')}</kbd>
                <kbd className="keycap">{keyOf(settings, 'steerRight')}</kbd> Steer
              </span>
              <span>
                <kbd className="keycap">{keyOf(settings, 'handbrake')}</kbd> Handbrake
              </span>
              <span>
                <kbd className="keycap">{keyOf(settings, 'camera')}</kbd> Camera
              </span>
              <span>
                <kbd className="keycap">{keyOf(settings, 'reset')}</kbd> Reset
              </span>
              <span>
                <kbd className="keycap">{keyOf(settings, 'hudMode')}</kbd> HUD
              </span>
              <span>
                <kbd className="keycap">{keyOf(settings, 'photoMode')}</kbd> Photo
              </span>
            </div>
          </div>
        </aside>
      </div>
    </div>
  )
}

function keyOf(settings: GameSettings, action: keyof GameSettings['controls']['bindings']): string {
  const code = settings.controls.bindings[action]
  if (code.startsWith('Key')) return code.slice(3)
  if (code === 'Space') return 'SPACE'
  if (code === 'Escape') return 'ESC'
  if (code === 'ShiftLeft') return 'SHIFT'
  if (code === 'ControlLeft') return 'CTRL'
  return code.replace('Arrow', '').toUpperCase()
}
