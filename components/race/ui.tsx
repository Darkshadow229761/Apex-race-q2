'use client'

import type { ReactNode } from 'react'
import { ArrowLeft } from 'lucide-react'

export function ScreenHeader({
  kicker,
  title,
  onBack,
  backLabel = 'Back',
  children,
}: {
  kicker: string
  title: string
  onBack: () => void
  backLabel?: string
  children?: ReactNode
}) {
  return (
    <header className="screen-head">
      <button type="button" className="back-btn" onClick={onBack}>
        <ArrowLeft aria-hidden="true" size={18} />
        <span>{backLabel}</span>
      </button>
      <div className="screen-head__title">
        <p className="kicker">{kicker}</p>
        <h1>{title}</h1>
      </div>
      <div className="screen-head__right">{children}</div>
    </header>
  )
}

export function Segmented<T extends string | number>({
  options,
  value,
  onChange,
  label,
  small = false,
}: {
  options: { value: T; label: string; title?: string }[]
  value: T
  onChange: (value: T) => void
  label: string
  small?: boolean
}) {
  return (
    <div className={`seg${small ? ' seg--sm' : ''}`} role="radiogroup" aria-label={label}>
      {options.map((opt) => (
        <button
          key={String(opt.value)}
          type="button"
          role="radio"
          aria-checked={value === opt.value}
          title={opt.title}
          className={`seg__btn${value === opt.value ? ' is-active' : ''}`}
          onClick={() => onChange(opt.value)}
        >
          {opt.label}
        </button>
      ))}
    </div>
  )
}

export function ToggleRow({
  label,
  hint,
  checked,
  onChange,
}: {
  label: string
  hint?: string
  checked: boolean
  onChange: (checked: boolean) => void
}) {
  return (
    <div className="field-row">
      <div className="field-row__text">
        <span className="field-row__label">{label}</span>
        {hint ? <span className="field-row__hint">{hint}</span> : null}
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        className={`toggle${checked ? ' is-on' : ''}`}
        onClick={() => onChange(!checked)}
      >
        <span className="toggle__dot" />
        <span className="toggle__state">{checked ? 'ON' : 'OFF'}</span>
      </button>
    </div>
  )
}

export function SliderRow({
  label,
  hint,
  value,
  min,
  max,
  step,
  onChange,
  format,
}: {
  label: string
  hint?: string
  value: number
  min: number
  max: number
  step: number
  onChange: (value: number) => void
  format?: (value: number) => string
}) {
  return (
    <div className="field-row field-row--slider">
      <div className="field-row__text">
        <span className="field-row__label">{label}</span>
        {hint ? <span className="field-row__hint">{hint}</span> : null}
      </div>
      <div className="slider-ctl">
        <input
          type="range"
          min={min}
          max={max}
          step={step}
          value={value}
          aria-label={label}
          onChange={(e) => onChange(Number(e.target.value))}
          style={{ ['--fill' as string]: `${((value - min) / (max - min)) * 100}%` }}
        />
        <output className="tnum">{format ? format(value) : Math.round(value * 100) + '%'}</output>
      </div>
    </div>
  )
}

/** Normalised circuit outline used in menus and the track browser. */
export function TrackMap({
  points,
  className = '',
  strokeWidth = 1.5,
  showMarker = true,
  marker,
}: {
  points: [number, number][]
  className?: string
  strokeWidth?: number
  showMarker?: boolean
  marker?: [number, number] | null
}) {
  const polyline = points.map(([x, y]) => `${x.toFixed(2)},${y.toFixed(2)}`).join(' ')
  const start = points[0]
  return (
    <svg className={`track-map ${className}`} viewBox="-4 -4 108 108" role="img" aria-label="Circuit layout">
      <polyline
        points={polyline}
        fill="none"
        stroke="rgba(255,255,255,0.09)"
        strokeWidth={strokeWidth + 5}
        strokeLinejoin="round"
        strokeLinecap="round"
      />
      <polyline
        points={polyline}
        fill="none"
        stroke="rgba(244,245,246,0.9)"
        strokeWidth={strokeWidth}
        strokeLinejoin="round"
        strokeLinecap="round"
      />
      {showMarker && start ? <circle cx={start[0]} cy={start[1]} r={strokeWidth * 1.9} fill="var(--accent)" /> : null}
      {marker ? (
        <circle cx={marker[0]} cy={marker[1]} r={strokeWidth * 1.6} fill="var(--fg)" stroke="var(--bg)" strokeWidth="0.6" />
      ) : null}
    </svg>
  )
}

export function StatLine({
  label,
  value,
  unit,
  compare,
  ratio,
}: {
  label: string
  value: string | number
  unit?: string
  compare?: number | null
  ratio?: number
}) {
  return (
    <div className="stat-line">
      <span className="stat-line__k">{label}</span>
      <span className="stat-line__v tnum">
        {value}
        {unit ? <small>{unit}</small> : null}
      </span>
      {compare != null ? (
        <span className={`stat-line__delta tnum${compare > 0 ? ' is-up' : compare < 0 ? ' is-down' : ''}`}>
          {compare > 0 ? '+' : ''}
          {compare}
        </span>
      ) : null}
      {ratio != null ? (
        <span className="stat-line__bar" aria-hidden="true">
          <i style={{ width: `${Math.max(4, Math.min(100, ratio * 100))}%` }} />
        </span>
      ) : null}
    </div>
  )
}
