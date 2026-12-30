export type QualityPreset = 'auto' | 'low' | 'medium' | 'high' | 'custom'
export type ShadowQuality = 'off' | 'low' | 'high'
export type TextureQuality = 'low' | 'high'
export type HudMode = 'minimal' | 'telemetry' | 'hidden'
export type Transmission = 'auto' | 'manual'
export type TouchSteerMode = 'wheel' | 'buttons' | 'tilt'
export type TouchLayout = 'standard' | 'mirrored'

export interface GraphicsSettings {
  preset: QualityPreset
  resolutionScale: number
  shadowQuality: ShadowQuality
  reflections: 'low' | 'high'
  antiAliasing: boolean
  ambientOcclusion: boolean
  motionBlur: boolean
  bloom: boolean
  drawDistance: number
  textureQuality: TextureQuality
  fpsLimit: number
  /** Multiplier on the colour grade gain (1 = neutral). */
  brightness: number
  /** Multiplier on the tone-mapping exposure (1 = neutral). */
  exposure: number
  /** Multiplier on bloom strength (0 = none). */
  bloomIntensity: number
  /** Multiplier on radial speed blur (0 = none). */
  motionBlurStrength: number
}

export interface DrivingSettings {
  transmission: Transmission
  abs: boolean
  tractionControl: boolean
  stabilityControl: boolean
  steeringSensitivity: number
  steeringResponse: number
  brakeSensitivity: number
}

export interface CameraSettings {
  /** Higher values tighten the chase camera tracking. */
  sensitivity: number
}

export interface AudioSettings {
  master: number
  engine: number
  ambient: number
  tires: number
  collisions: number
  music: number
  /** Dedicated soundtrack mute, independent of the master mute. */
  musicMuted: boolean
}

export type ControlAction =
  | 'throttle'
  | 'brake'
  | 'steerLeft'
  | 'steerRight'
  | 'handbrake'
  | 'nitro'
  | 'shiftUp'
  | 'shiftDown'
  | 'camera'
  | 'reset'
  | 'pause'
  | 'hudMode'
  | 'photoMode'

export type KeyBindings = Record<ControlAction, string>

export interface ControlSettings {
  bindings: KeyBindings
  gamepadEnabled: boolean
}

export interface TouchSettings {
  /** Manual steering mode used when gyroscope steering is off or unavailable. */
  steerMode: TouchSteerMode
  sensitivity: number
  /** Scales the tilt angle needed for full lock when steering by device motion. */
  tiltSensitivity: number
  layout: TouchLayout
  /** Gyroscope / sensor-fusion steering. On by default on supported mobile devices. */
  gyroEnabled: boolean
}

export interface InterfaceSettings {
  hudMode: HudMode
  rearViewMirror: boolean
}

export interface GameSettings {
  graphics: GraphicsSettings
  driving: DrivingSettings
  camera: CameraSettings
  audio: AudioSettings
  controls: ControlSettings
  touch: TouchSettings
  ui: InterfaceSettings
}

export const GRAPHICS_PRESETS: Record<Exclude<QualityPreset, 'custom' | 'auto'>, GraphicsSettings> = {
  low: {
    preset: 'low',
    resolutionScale: 0.65,
    shadowQuality: 'off',
    reflections: 'low',
    antiAliasing: false,
    ambientOcclusion: false,
    motionBlur: false,
    bloom: false,
    drawDistance: 0.65,
    textureQuality: 'low',
    fpsLimit: 60,
    brightness: 1,
    exposure: 1,
    bloomIntensity: 0,
    motionBlurStrength: 0,
  },
  medium: {
    preset: 'medium',
    resolutionScale: 0.8,
    shadowQuality: 'low',
    reflections: 'low',
    antiAliasing: true,
    ambientOcclusion: false,
    motionBlur: false,
    bloom: true,
    drawDistance: 0.85,
    textureQuality: 'high',
    fpsLimit: 60,
    brightness: 1,
    exposure: 1,
    bloomIntensity: 1,
    motionBlurStrength: 0,
  },
  high: {
    preset: 'high',
    resolutionScale: 1,
    shadowQuality: 'high',
    reflections: 'high',
    antiAliasing: true,
    ambientOcclusion: true,
    motionBlur: false,
    bloom: true,
    drawDistance: 1,
    textureQuality: 'high',
    fpsLimit: 0,
    brightness: 1,
    exposure: 1,
    bloomIntensity: 1,
    motionBlurStrength: 0,
  },
}

export const DEFAULT_BINDINGS: KeyBindings = {
  throttle: 'KeyW',
  brake: 'KeyS',
  steerLeft: 'KeyA',
  steerRight: 'KeyD',
  handbrake: 'Space',
  nitro: 'ShiftLeft',
  shiftUp: 'KeyE',
  shiftDown: 'KeyQ',
  camera: 'KeyC',
  reset: 'KeyR',
  pause: 'Escape',
  hudMode: 'KeyH',
  photoMode: 'KeyF',
}

export const CONTROL_ACTIONS: { id: ControlAction; label: string; group: 'driving' | 'session' }[] = [
  { id: 'throttle', label: 'Throttle', group: 'driving' },
  { id: 'brake', label: 'Brake / Reverse', group: 'driving' },
  { id: 'steerLeft', label: 'Steer Left', group: 'driving' },
  { id: 'steerRight', label: 'Steer Right', group: 'driving' },
  { id: 'handbrake', label: 'Handbrake', group: 'driving' },
  { id: 'nitro', label: 'Nitro Boost', group: 'driving' },
  { id: 'shiftUp', label: 'Shift Up (manual)', group: 'driving' },
  { id: 'shiftDown', label: 'Shift Down (manual)', group: 'driving' },
  { id: 'camera', label: 'Change Camera', group: 'session' },
  { id: 'reset', label: 'Reset To Track', group: 'session' },
  { id: 'hudMode', label: 'Cycle HUD Mode', group: 'session' },
  { id: 'photoMode', label: 'Photo Mode', group: 'session' },
  { id: 'pause', label: 'Pause Race', group: 'session' },
]

export const DEFAULT_SETTINGS: GameSettings = {
  graphics: { ...GRAPHICS_PRESETS.high, preset: 'auto' },
  driving: {
    transmission: 'auto',
    abs: true,
    tractionControl: true,
    stabilityControl: true,
    steeringSensitivity: 1,
    steeringResponse: 1,
    brakeSensitivity: 1,
  },
  camera: {
    sensitivity: 1,
  },
  audio: {
    master: 0.65,
    engine: 0.9,
    ambient: 0.7,
    tires: 0.85,
    collisions: 0.9,
    music: 0.35,
    musicMuted: false,
  },
  controls: {
    bindings: { ...DEFAULT_BINDINGS },
    gamepadEnabled: true,
  },
  touch: {
    steerMode: 'wheel',
    sensitivity: 1,
    tiltSensitivity: 0.7,
    layout: 'standard',
    gyroEnabled: true,
  },
  ui: {
    hudMode: 'minimal',
    rearViewMirror: false,
  },
}

const STORAGE_KEY = 'apex.settings.v1'

/** Picks a starting quality tier for the device; the Auto preset then adapts resolution live. */
export function resolveAutoGraphics(device?: { coarse: boolean; cores: number }): GraphicsSettings {
  const coarse = device?.coarse ?? (typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches)
  const cores = device?.cores ?? (typeof navigator !== 'undefined' ? navigator.hardwareConcurrency ?? 8 : 8)
  const tier: 'low' | 'medium' | 'high' = coarse ? (cores >= 8 ? 'medium' : 'low') : cores <= 4 ? 'medium' : 'high'
  return { ...GRAPHICS_PRESETS[tier], preset: 'auto' }
}

function mergeSettings(raw: Partial<GameSettings> | null | undefined): GameSettings {
  const r = raw ?? {}
  const preset = r.graphics?.preset as string | undefined
  // The old Ultra preset is retired: it caused shader/post-FX glitches on weaker GPUs. Saved
  // Ultra profiles fall back to the tuned High preset instead of resurrecting its settings.
  const wasUltra = preset === 'ultra'
  const validPreset =
    preset === 'auto' || preset === 'custom' || (preset && preset in GRAPHICS_PRESETS) ? (preset as QualityPreset) : DEFAULT_SETTINGS.graphics.preset
  const graphics = wasUltra
    ? { ...GRAPHICS_PRESETS.high }
    : { ...DEFAULT_SETTINGS.graphics, ...(r.graphics ?? {}), preset: validPreset }
  return {
    graphics,
    driving: { ...DEFAULT_SETTINGS.driving, ...(r.driving ?? {}) },
    camera: { ...DEFAULT_SETTINGS.camera, ...(r.camera ?? {}) },
    audio: { ...DEFAULT_SETTINGS.audio, ...(r.audio ?? {}) },
    controls: {
      bindings: { ...DEFAULT_BINDINGS, ...(r.controls?.bindings ?? {}) },
      gamepadEnabled: r.controls?.gamepadEnabled ?? DEFAULT_SETTINGS.controls.gamepadEnabled,
    },
    touch: mergeTouch(r.touch),
    ui: { ...DEFAULT_SETTINGS.ui, ...(r.ui ?? {}) },
  }
}

function mergeTouch(raw: Partial<TouchSettings> | null | undefined): TouchSettings {
  const legacy = (raw ?? {}) as Partial<TouchSettings> & { steerMode?: string }
  const merged = { ...DEFAULT_SETTINGS.touch, ...(raw ?? {}) }
  // Older builds folded sensor steering into steerMode: 'tilt'. That now lives on the dedicated
  // gyroscope toggle, so migrate it and keep wheel as the manual fallback.
  if (legacy.steerMode === 'tilt') {
    merged.gyroEnabled = legacy.gyroEnabled ?? true
    merged.steerMode = 'wheel'
  }
  if (merged.steerMode !== 'wheel' && merged.steerMode !== 'buttons') merged.steerMode = 'wheel'
  if (merged.layout !== 'standard' && merged.layout !== 'mirrored') merged.layout = 'standard'
  merged.gyroEnabled = merged.gyroEnabled !== false
  const tilt = merged.tiltSensitivity
  // Builds saved before tilt steering existed have no tilt sensitivity — fall back to default.
  merged.tiltSensitivity =
    typeof tilt === 'number' && Number.isFinite(tilt) ? Math.min(1.4, Math.max(0.5, tilt)) : DEFAULT_SETTINGS.touch.tiltSensitivity
  return merged
}

const TILT_TUNING_KEY = 'apex.tilt.tuning.v2'

function migrateTiltTuning(parsed: Partial<GameSettings>): void {
  try {
    if (window.localStorage.getItem(TILT_TUNING_KEY)) return
    const touch = parsed.touch as Partial<TouchSettings> | undefined
    // The previous build shipped 1.0× as its factory gyro sensitivity, which played far too
    // twitchy. Move that untouched default onto the calmer 0.7× tune once; explicit other
    // values the player chose are left alone.
    if (touch && touch.tiltSensitivity === 1) {
      parsed.touch = { ...(touch as TouchSettings), tiltSensitivity: DEFAULT_SETTINGS.touch.tiltSensitivity }
      // Persist immediately: Strict Mode runs the load effect twice, and the marker alone would
      // make the second pass skip a migration the first pass never wrote back.
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(parsed))
    }
    window.localStorage.setItem(TILT_TUNING_KEY, '1')
  } catch {
    /* storage unavailable — in-memory defaults still apply */
  }
}

export function loadSettings(): GameSettings {
  if (typeof window === 'undefined') return mergeSettings(null)
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    if (!raw) return mergeSettings(null)
    const parsed = JSON.parse(raw) as Partial<GameSettings>
    migrateTiltTuning(parsed)
    return mergeSettings(parsed)
  } catch {
    return mergeSettings(null)
  }
}

export function saveSettings(settings: GameSettings): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(settings))
  } catch {
    /* storage unavailable — settings stay in memory */
  }
}

export function applyGraphicsPreset(settings: GameSettings, preset: Exclude<QualityPreset, 'custom'>): GameSettings {
  if (preset === 'auto') return { ...settings, graphics: resolveAutoGraphics() }
  return { ...settings, graphics: { ...GRAPHICS_PRESETS[preset] } }
}

/** Marks a graphics tweak as custom while keeping the edited value. */
export function updateGraphics(settings: GameSettings, patch: Partial<GraphicsSettings>): GameSettings {
  return { ...settings, graphics: { ...settings.graphics, ...patch, preset: 'custom' } }
}

export function keyLabel(code: string): string {
  if (!code) return '—'
  if (code.startsWith('Key')) return code.slice(3)
  if (code.startsWith('Digit')) return code.slice(5)
  if (code.startsWith('Numpad')) return `NUM ${code.slice(6)}`
  const map: Record<string, string> = {
    Space: 'SPACE',
    Escape: 'ESC',
    Enter: 'ENTER',
    Tab: 'TAB',
    Backspace: 'BKSP',
    ShiftLeft: 'L-SHIFT',
    ShiftRight: 'R-SHIFT',
    ControlLeft: 'L-CTRL',
    ControlRight: 'R-CTRL',
    AltLeft: 'L-ALT',
    AltRight: 'R-ALT',
    ArrowUp: 'UP',
    ArrowDown: 'DOWN',
    ArrowLeft: 'LEFT',
    ArrowRight: 'RIGHT',
    Minus: '-',
    Equal: '=',
    BracketLeft: '[',
    BracketRight: ']',
    Semicolon: ';',
    Quote: "'",
    Comma: ',',
    Period: '.',
    Slash: '/',
    Backslash: '\\',
    Backquote: '`',
  }
  return map[code] ?? code.toUpperCase()
}
