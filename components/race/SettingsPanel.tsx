'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { RotateCcw } from 'lucide-react'
import {
  CONTROL_ACTIONS,
  DEFAULT_BINDINGS,
  GRAPHICS_PRESETS,
  applyGraphicsPreset,
  keyLabel,
  updateGraphics,
  type ControlAction,
  type GameSettings,
  type GraphicsSettings,
  type QualityPreset,
  type ShadowQuality,
  type TouchLayout,
  type TouchSteerMode,
} from '@/lib/game/settings'
import {
  requestTiltPermission,
  tiltEngine,
  tiltNeedsPermission,
  tiltSupported,
  type TiltSnapshot,
} from '@/lib/game/tilt'
import { TiltMeter, type TiltMeterHandle } from './TiltMeter'
import { Segmented, SliderRow, ToggleRow } from './ui'

export type SettingsTab = 'graphics' | 'driving' | 'audio' | 'controls'

interface PanelProps {
  settings: GameSettings
  onChange: (next: GameSettings) => void
}

export const SETTINGS_TABS: { id: SettingsTab; label: string }[] = [
  { id: 'graphics', label: 'GRAPHICS' },
  { id: 'driving', label: 'DRIVING' },
  { id: 'audio', label: 'AUDIO' },
  { id: 'controls', label: 'CONTROLS' },
]

/* ------------------------------------------------------------------ */
/* Graphics                                                            */
/* ------------------------------------------------------------------ */

function GraphicsPanel({ settings, onChange }: PanelProps) {
  const g = settings.graphics
  const set = (patch: Partial<GraphicsSettings>) => onChange(updateGraphics(settings, patch))
  const presets: { id: Exclude<QualityPreset, 'custom' | 'auto'> | 'auto'; label: string; meta: string }[] = [
    { id: 'auto', label: 'AUTO', meta: 'ADAPTIVE RES · AUTO FPS' },
    ...(['low', 'medium', 'high'] as const).map((id) => ({
      id,
      label: id.toUpperCase(),
      meta: `${Math.round(GRAPHICS_PRESETS[id].resolutionScale * 100)}% · ${GRAPHICS_PRESETS[id].fpsLimit || '∞'} FPS`,
    })),
  ]

  return (
    <div className="settings-body">
      <section className="settings-group">
        <h3 className="settings-group__title">Quality Preset</h3>
        <div className="preset-row" role="radiogroup" aria-label="Quality preset">
          {presets.map((p) => (
            <button
              key={p.id}
              type="button"
              role="radio"
              aria-checked={g.preset === p.id}
              className={`preset${g.preset === p.id ? ' is-active' : ''}`}
              onClick={() => onChange(applyGraphicsPreset(settings, p.id))}
            >
              <span className="preset__name">{p.label}</span>
              <span className="preset__meta tnum">{p.meta}</span>
            </button>
          ))}
          <div className={`preset preset--custom${g.preset === 'custom' ? ' is-active' : ''}`} aria-live="polite">
            <span className="preset__name">CUSTOM</span>
            <span className="preset__meta">{g.preset === 'custom' ? 'TUNED' : 'ADJUST ANY SLIDER'}</span>
          </div>
        </div>
      </section>

      <section className="settings-group">
        <h3 className="settings-group__title">Display</h3>
        <SliderRow
          label="Resolution Scale"
          hint="Render resolution relative to the display · Auto scales this live"
          value={g.resolutionScale}
          min={0.5}
          max={1}
          step={0.05}
          onChange={(v) => set({ resolutionScale: v })}
          format={(v) => `${Math.round(v * 100)}%`}
        />
        <SliderRow
          label="Draw Distance"
          hint="Visibility range and atmospheric depth"
          value={g.drawDistance}
          min={0.5}
          max={1.4}
          step={0.05}
          onChange={(v) => set({ drawDistance: v })}
          format={(v) => `${Math.round(v * 100)}%`}
        />
        <div className="field-row">
          <div className="field-row__text">
            <span className="field-row__label">FPS Limit</span>
            <span className="field-row__hint">Caps the render loop to save power</span>
          </div>
          <Segmented
            label="FPS limit"
            small
            value={g.fpsLimit}
            onChange={(v) => set({ fpsLimit: v })}
            options={[
              { value: 30, label: '30' },
              { value: 60, label: '60' },
              { value: 90, label: '90' },
              { value: 120, label: '120' },
              { value: 0, label: '∞' },
            ]}
          />
        </div>
      </section>

      <section className="settings-group">
        <h3 className="settings-group__title">Lighting &amp; Effects</h3>
        <SliderRow
          label="Exposure"
          hint="Tone-mapping exposure — lower it if bright tarmac blows out"
          value={g.exposure ?? 1}
          min={0.6}
          max={1.4}
          step={0.05}
          onChange={(v) => set({ exposure: v })}
          format={(v) => `${Math.round(v * 100)}%`}
        />
        <SliderRow
          label="Brightness"
          hint="Display brightness trim applied after colour grading"
          value={g.brightness ?? 1}
          min={0.7}
          max={1.3}
          step={0.02}
          onChange={(v) => set({ brightness: v })}
          format={(v) => `${Math.round(v * 100)}%`}
        />
        <SliderRow
          label="Bloom Intensity"
          hint="Strength of the soft highlight glow"
          value={g.bloomIntensity ?? 1}
          min={0}
          max={1.5}
          step={0.05}
          onChange={(v) => set({ bloomIntensity: v })}
          format={(v) => `${Math.round(v * 100)}%`}
        />
        <SliderRow
          label="Motion Blur"
          hint="Strength of the radial speed blur at high velocity"
          value={g.motionBlurStrength ?? 1}
          min={0}
          max={1.5}
          step={0.05}
          onChange={(v) => set({ motionBlurStrength: v })}
          format={(v) => `${Math.round(v * 100)}%`}
        />
        <div className="field-row">
          <div className="field-row__text">
            <span className="field-row__label">Shadow Quality</span>
            <span className="field-row__hint">Dynamic sun shadows on cars and scenery</span>
          </div>
          <Segmented
            label="Shadow quality"
            small
            value={g.shadowQuality}
            onChange={(v) => set({ shadowQuality: v as ShadowQuality })}
            options={[
              { value: 'off', label: 'OFF' },
              { value: 'low', label: 'LOW' },
              { value: 'high', label: 'HIGH' },
            ]}
          />
        </div>
        <div className="field-row">
          <div className="field-row__text">
            <span className="field-row__label">Reflections</span>
            <span className="field-row__hint">Image-based lighting intensity on paint and glass</span>
          </div>
          <Segmented
            label="Reflections"
            small
            value={g.reflections}
            onChange={(v) => set({ reflections: v })}
            options={[
              { value: 'low', label: 'LOW' },
              { value: 'high', label: 'HIGH' },
            ]}
          />
        </div>
        <div className="field-row">
          <div className="field-row__text">
            <span className="field-row__label">Texture Quality</span>
            <span className="field-row__hint">Anisotropic filtering on road and car textures</span>
          </div>
          <Segmented
            label="Texture quality"
            small
            value={g.textureQuality}
            onChange={(v) => set({ textureQuality: v })}
            options={[
              { value: 'low', label: 'LOW' },
              { value: 'high', label: 'HIGH' },
            ]}
          />
        </div>
        <ToggleRow label="Anti-Aliasing" hint="SMAA edge smoothing" checked={g.antiAliasing} onChange={(v) => set({ antiAliasing: v })} />
        <ToggleRow
          label="Ambient Occlusion"
          hint="Contact shadows in corners and under the car"
          checked={g.ambientOcclusion}
          onChange={(v) => set({ ambientOcclusion: v })}
        />
        <ToggleRow label="Bloom" hint="Soft glow around bright highlights" checked={g.bloom} onChange={(v) => set({ bloom: v })} />
        <ToggleRow
          label="Motion Blur"
          hint="Radial speed blur at high velocity"
          checked={g.motionBlur}
          onChange={(v) => set({ motionBlur: v })}
        />
      </section>
    </div>
  )
}

/* ------------------------------------------------------------------ */
/* Driving                                                             */
/* ------------------------------------------------------------------ */

function DrivingPanel({ settings, onChange }: PanelProps) {
  const d = settings.driving
  const set = (patch: Partial<GameSettings['driving']>) => onChange({ ...settings, driving: { ...d, ...patch } })
  return (
    <div className="settings-body">
      <section className="settings-group">
        <h3 className="settings-group__title">Transmission</h3>
        <div className="field-row">
          <div className="field-row__text">
            <span className="field-row__label">Gearbox</span>
            <span className="field-row__hint">Manual uses your Shift Up / Shift Down bindings</span>
          </div>
          <Segmented
            label="Transmission"
            value={d.transmission}
            onChange={(v) => set({ transmission: v })}
            options={[
              { value: 'auto', label: 'AUTOMATIC' },
              { value: 'manual', label: 'MANUAL' },
            ]}
          />
        </div>
      </section>

      <section className="settings-group">
        <h3 className="settings-group__title">Electronic Aids</h3>
        <ToggleRow
          label="ABS"
          hint="Prevents brake lock-up under heavy pedal pressure"
          checked={d.abs}
          onChange={(v) => set({ abs: v })}
        />
        <ToggleRow
          label="Traction Control"
          hint="Trims engine torque when the rear steps out"
          checked={d.tractionControl}
          onChange={(v) => set({ tractionControl: v })}
        />
        <ToggleRow
          label="Stability Control"
          hint="Damps yaw when the car slides beyond the limit"
          checked={d.stabilityControl}
          onChange={(v) => set({ stabilityControl: v })}
        />
      </section>

      <section className="settings-group">
        <h3 className="settings-group__title">Input Calibration</h3>
        <SliderRow
          label="Steering Sensitivity"
          hint="Scales steering input for keyboard and gamepad"
          value={d.steeringSensitivity}
          min={0.5}
          max={1.5}
          step={0.05}
          onChange={(v) => set({ steeringSensitivity: v })}
          format={(v) => `${v.toFixed(2)}×`}
        />
        <SliderRow
          label="Steering Response"
          hint="How fast the steering rack reaches full lock — higher is sharper"
          value={d.steeringResponse ?? 1}
          min={0.5}
          max={2}
          step={0.05}
          onChange={(v) => set({ steeringResponse: v })}
          format={(v) => `${v.toFixed(2)}×`}
        />
        <SliderRow
          label="Brake Sensitivity"
          hint="Scales brake pedal input"
          value={d.brakeSensitivity}
          min={0.5}
          max={1.5}
          step={0.05}
          onChange={(v) => set({ brakeSensitivity: v })}
          format={(v) => `${v.toFixed(2)}×`}
        />
        <SliderRow
          label="Camera Sensitivity"
          hint="How tightly the chase camera tracks steering and direction changes"
          value={settings.camera?.sensitivity ?? 1}
          min={0.5}
          max={2}
          step={0.05}
          onChange={(v) => onChange({ ...settings, camera: { ...settings.camera, sensitivity: v } })}
          format={(v) => `${v.toFixed(2)}×`}
        />
      </section>
    </div>
  )
}

/* ------------------------------------------------------------------ */
/* Audio                                                               */
/* ------------------------------------------------------------------ */

function AudioPanel({ settings, onChange }: PanelProps) {
  const a = settings.audio
  const set = (patch: Partial<GameSettings['audio']>) => onChange({ ...settings, audio: { ...a, ...patch } })
  const rows: { key: 'master' | 'engine' | 'ambient' | 'tires' | 'collisions' | 'music'; label: string; hint: string }[] = [
    { key: 'master', label: 'Master Volume', hint: 'Overall output level' },
    { key: 'engine', label: 'Engine', hint: 'Powertrain and exhaust' },
    { key: 'ambient', label: 'Environment', hint: 'Wind, gravel and crowd' },
    { key: 'tires', label: 'Tires', hint: 'Scrub and squeal' },
    { key: 'collisions', label: 'Collisions', hint: 'Impacts and scrapes' },
    { key: 'music', label: 'Music Volume', hint: 'Peaceful instrumental soundtrack' },
  ]
  return (
    <div className="settings-body">
      <section className="settings-group">
        <h3 className="settings-group__title">Mix</h3>
        {rows.map((r) => (
          <SliderRow
            key={r.key}
            label={r.label}
            hint={r.hint}
            value={a[r.key]}
            min={0}
            max={1}
            step={0.05}
            onChange={(v) => set({ [r.key]: v })}
          />
        ))}
        <ToggleRow
          label="Mute Music"
          hint="Silences the soundtrack only — engine, tyres and effects stay on"
          checked={a.musicMuted ?? false}
          onChange={(v) => set({ musicMuted: v })}
        />
      </section>
    </div>
  )
}

/* ------------------------------------------------------------------ */
/* Controls                                                            */
/* ------------------------------------------------------------------ */

function ControlsPanel({ settings, onChange }: PanelProps) {
  const c = settings.controls
  const [capturing, setCapturing] = useState<ControlAction | null>(null)

  useEffect(() => {
    if (!capturing) return
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault()
      e.stopPropagation()
      if (e.code === 'Escape') {
        setCapturing(null)
        return
      }
      const old = c.bindings[capturing]
      const bindings = { ...c.bindings }
      const conflict = (Object.keys(bindings) as ControlAction[]).find((k) => k !== capturing && bindings[k] === e.code)
      if (conflict) bindings[conflict] = old
      bindings[capturing] = e.code
      onChange({ ...settings, controls: { ...c, bindings } })
      setCapturing(null)
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [capturing, c, onChange, settings])

  const resetKeys = () => {
    onChange({ ...settings, controls: { ...c, bindings: { ...DEFAULT_BINDINGS } } })
    setCapturing(null)
  }

  const groups: { id: 'driving' | 'session'; title: string }[] = [
    { id: 'driving', title: 'Driving' },
    { id: 'session', title: 'Session' },
  ]

  return (
    <div className="settings-body">
      {groups.map((group) => (
        <section className="settings-group" key={group.id}>
          <h3 className="settings-group__title">{group.title}</h3>
          <div className="bind-grid">
            {CONTROL_ACTIONS.filter((a) => a.group === group.id).map((a) => (
              <div className="bind-row" key={a.id}>
                <span className="bind-row__label">{a.label}</span>
                <button
                  type="button"
                  className={`keycap keycap--btn${capturing === a.id ? ' is-capturing' : ''}`}
                  onClick={() => setCapturing(capturing === a.id ? null : a.id)}
                  aria-label={`${a.label} binding: ${keyLabel(c.bindings[a.id])}. Click to change.`}
                >
                  {capturing === a.id ? 'PRESS A KEY…' : keyLabel(c.bindings[a.id])}
                </button>
              </div>
            ))}
          </div>
        </section>
      ))}

      <section className="settings-group">
        <h3 className="settings-group__title">Gamepad</h3>
        <ToggleRow
          label="Gamepad Support"
          hint="Left stick steer · RT throttle · LT brake · A handbrake · B camera · X reset · LB/RB shift"
          checked={c.gamepadEnabled}
          onChange={(v) => onChange({ ...settings, controls: { ...c, gamepadEnabled: v } })}
        />
      </section>

      <TouchControlsSection settings={settings} onChange={onChange} />

      <div className="settings-reset">
        <button type="button" className="btn btn--ghost btn--sm" onClick={resetKeys}>
          <RotateCcw aria-hidden="true" size={15} />
          Reset Controls To Default
        </button>
      </div>
    </div>
  )
}

type TiltSetup = 'idle' | 'checking' | 'ready' | 'denied' | 'unsupported'

const EMPTY_READOUT = { status: '', neutral: '' } as const

function describeTilt(snapshot: TiltSnapshot): string {
  switch (snapshot.state) {
    case 'waiting':
      return 'SYNCING MOTION SENSOR…'
    case 'calibrating':
      return 'CALIBRATING — HOLD THE PHONE IN YOUR RACING GRIP'
    case 'active':
      return 'READY · TILT STEERING ACTIVE'
    case 'unavailable':
      return 'NO SENSOR DATA — CHECK BROWSER MOTION SETTINGS'
    default:
      return ''
  }
}

function TouchControlsSection({ settings, onChange }: PanelProps) {
  const t = settings.touch
  const set = (patch: Partial<GameSettings['touch']>) => onChange({ ...settings, touch: { ...t, ...patch } })
  // Gyro steering is the default mobile steering; the manual mode is the fallback when it is off.
  const gyroOn = t.gyroEnabled !== false

  const [tiltSetup, setTiltSetup] = useState<TiltSetup>(() =>
    t.gyroEnabled !== false ? (tiltSupported() ? 'checking' : 'unsupported') : 'idle',
  )
  const [tiltReadout, setTiltReadout] = useState<{ status: string; neutral: string }>(EMPTY_READOUT)
  const meterRef = useRef<TiltMeterHandle>(null)
  const stopPreviewRef = useRef<(() => void) | null>(null)
  const armRef = useRef(0)
  const tiltSensitivityRef = useRef(t.tiltSensitivity)
  tiltSensitivityRef.current = t.tiltSensitivity
  const tiltAtMount = useRef(t.gyroEnabled !== false)

  const releaseSensors = useCallback(() => {
    armRef.current += 1
    stopPreviewRef.current?.()
    stopPreviewRef.current = null
    tiltEngine.stop()
    meterRef.current?.update(null)
  }, [])

  // Starts the live sensor preview. Must be called synchronously from a tap/click the first
  // time so Safari can show its motion-access prompt inside the user gesture.
  const armSensors = useCallback(async () => {
    if (!tiltSupported()) {
      setTiltSetup('unsupported')
      return
    }
    const arm = ++armRef.current
    setTiltSetup('checking')
    if (tiltNeedsPermission()) {
      const result = await requestTiltPermission()
      if (armRef.current !== arm) return
      tiltEngine.notePermission(result)
      if (result === 'unsupported') {
        setTiltSetup('unsupported')
        return
      }
      if (result !== 'granted') {
        setTiltSetup('denied')
        return
      }
    }
    if (armRef.current !== arm) return
    stopPreviewRef.current?.()
    tiltEngine.setSensitivity(tiltSensitivityRef.current)
    tiltEngine.start()
    let raf = 0
    const paint = () => {
      const snapshot = tiltEngine.getSnapshot()
      meterRef.current?.update(snapshot)
      const status = describeTilt(snapshot)
      const neutral = `Neutral checked at ${snapshot.neutralDeg >= 0 ? '+' : '−'}${Math.abs(snapshot.neutralDeg).toFixed(1)}°`
      setTiltReadout((prev) => (prev.status === status && prev.neutral === neutral ? prev : { status, neutral }))
      raf = requestAnimationFrame(paint)
    }
    raf = requestAnimationFrame(paint)
    stopPreviewRef.current = () => cancelAnimationFrame(raf)
    setTiltSetup('ready')
  }, [])

  useEffect(() => {
    if (gyroOn) return
    releaseSensors()
    setTiltSetup('idle')
    setTiltReadout(EMPTY_READOUT)
  }, [gyroOn, releaseSensors])

  useEffect(() => {
    tiltEngine.setSensitivity(t.tiltSensitivity)
  }, [t.tiltSensitivity])

  useEffect(() => {
    // Returning to the panel with tilt already selected: re-arm the preview when the browser
    // still remembers the permission from earlier in this session.
    if (tiltAtMount.current) void armSensors()
    return () => {
      armRef.current += 1
      stopPreviewRef.current?.()
      stopPreviewRef.current = null
      tiltEngine.stop()
    }
  }, [armSensors])

  const recalibrate = () => {
    if (tiltSetup !== 'ready') return
    tiltEngine.recalibrate()
    setTiltReadout((prev) => ({ ...prev, status: 'CALIBRATING — HOLD YOUR RACING GRIP STEADY' }))
  }

  const statusText =
    tiltSetup === 'unsupported'
      ? 'This device has no motion sensor.'
      : tiltSetup === 'denied'
        ? 'Motion access is blocked. Allow Motion & Orientation in your browser site settings, then reload.'
        : tiltSetup === 'checking'
          ? 'Waiting for motion access…'
          : tiltReadout.status

  return (
    <section className="settings-group">
      <h3 className="settings-group__title">Touch Controls</h3>
      <ToggleRow
        label="Gyroscope Steering"
        hint="Tilt the device to steer — on by default on supported phones and tablets. The wheel stays on screen for manual override. Turn off to use manual steering only."
        checked={gyroOn}
        onChange={(v) => {
          set({ gyroEnabled: v })
          // Arm inside the tap so the browser can ask for motion access in the gesture.
          if (v) void armSensors()
        }}
      />
      <div className="field-row">
        <div className="field-row__text">
          <span className="field-row__label">Manual Steering Mode</span>
          <span className="field-row__hint">Used whenever gyroscope steering is off or unavailable</span>
        </div>
        <Segmented
          label="Manual touch steering mode"
          small
          value={t.steerMode === 'buttons' ? 'buttons' : 'wheel'}
          onChange={(v) => set({ steerMode: v as TouchSteerMode })}
          options={[
            { value: 'buttons', label: 'ARROWS', title: 'Touch arrow buttons' },
            { value: 'wheel', label: 'WHEEL', title: 'Virtual steering wheel' },
          ]}
        />
      </div>
      <div className="field-row">
        <div className="field-row__text">
          <span className="field-row__label">Control Layout</span>
          <span className="field-row__hint">Swap steering and pedals for left-handed play</span>
        </div>
        <Segmented
          label="Touch control layout"
          small
          value={t.layout}
          onChange={(v) => set({ layout: v as TouchLayout })}
          options={[
            { value: 'standard', label: 'STEER LEFT' },
            { value: 'mirrored', label: 'STEER RIGHT' },
          ]}
        />
      </div>
      {t.steerMode === 'wheel' ? (
        <SliderRow
          label="Wheel Steering Sensitivity"
          hint="Drag distance needed for full lock on the virtual wheel"
          value={t.sensitivity}
          min={0.6}
          max={1.6}
          step={0.05}
          onChange={(v) => set({ sensitivity: v })}
          format={(v) => `${v.toFixed(2)}×`}
        />
      ) : null}
      {gyroOn ? (
        <>
          <SliderRow
            label="Gyroscope Sensitivity"
            hint="Lower is calmer — higher reaches full lock with less tilt"
            value={t.tiltSensitivity}
            min={0.5}
            max={1.4}
            step={0.05}
            onChange={(v) => set({ tiltSensitivity: v })}
            format={(v) => `${v.toFixed(2)}×`}
          />
          <div className="tilt-cal">
            <TiltMeter ref={meterRef} variant="panel" title="Live Tilt" className="tilt-cal__meter" />
            <div className="tilt-cal__info">
              <p className="tilt-cal__status" aria-live="polite">
                {statusText}
              </p>
              <p className="tilt-cal__neutral tnum">
                {tiltSetup === 'ready' && tiltReadout.neutral
                  ? tiltReadout.neutral
                  : 'Hold the phone in your racing grip and tap recalibrate. Neutral is also set automatically at the start of every race.'}
              </p>
              {tiltSetup === 'denied' ? (
                <button type="button" className="btn btn--primary btn--sm" onClick={() => void armSensors()}>
                  ENABLE MOTION SENSORS
                </button>
              ) : (
                <button
                  type="button"
                  className="btn btn--ghost btn--sm"
                  onClick={recalibrate}
                  disabled={tiltSetup !== 'ready'}
                >
                  <RotateCcw aria-hidden="true" size={15} />
                  RECALIBRATE
                </button>
              )}
            </div>
          </div>
        </>
      ) : null}
    </section>
  )
}

export function SettingsPanel({
  tab,
  settings,
  onChange,
}: {
  tab: SettingsTab
  settings: GameSettings
  onChange: (next: GameSettings) => void
}) {
  if (tab === 'graphics') return <GraphicsPanel settings={settings} onChange={onChange} />
  if (tab === 'driving') return <DrivingPanel settings={settings} onChange={onChange} />
  if (tab === 'audio') return <AudioPanel settings={settings} onChange={onChange} />
  return <ControlsPanel settings={settings} onChange={onChange} />
}
