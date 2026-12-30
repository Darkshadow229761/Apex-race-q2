import { clamp } from './config'

export interface AudioState {
  rpm: number
  throttle: number
  brake: number
  speedKmh: number
  slip: number
  offTrack: boolean
  gear: number
  running: boolean
}

export interface AudioVolumes {
  master: number
  engine: number
  fx: number
  ambient: number
  tires: number
  collisions: number
  music: number
  musicMuted?: boolean
}

/** MIDI note number → frequency in Hz. */
const midiHz = (m: number) => 440 * Math.pow(2, (m - 69) / 12)

/**
 * Original instrumental soundtrack — "Apex Horizon". A calm 8-bar loop at 70 BPM in D major:
 * warm detuned pad, soft sine/triangle piano melody, sparse bell arpeggio, gentle sub bass and
 * a tempo-synced delay tail. Scheduled bar-by-bar so the loop is seamless and lyric-free.
 */
const TRACK_BEAT = 60 / 70
const TRACK_BAR = TRACK_BEAT * 4
const TRACK_CHORDS: { pad: number[]; bass: number }[] = [
  { pad: [50, 57, 61, 64, 69], bass: 38 },
  { pad: [50, 57, 61, 64, 69], bass: 38 },
  { pad: [47, 54, 57, 61, 64], bass: 35 },
  { pad: [47, 54, 57, 61, 64], bass: 35 },
  { pad: [43, 50, 54, 59, 62], bass: 31 },
  { pad: [43, 50, 54, 59, 62], bass: 31 },
  { pad: [45, 52, 57, 61, 64], bass: 33 },
  { pad: [45, 52, 57, 61, 64], bass: 33 },
]
const TRACK_MELODY: [number, number, number][][] = [
  [[0, 74, 0.9], [1.5, 78, 0.75], [2.5, 81, 0.7], [3.3, 78, 0.6]],
  [[0, 76, 0.82], [1.25, 74, 0.7], [2.5, 78, 0.65]],
  [[0, 74, 0.85], [1.25, 76, 0.72], [2.25, 78, 0.68], [3.25, 81, 0.6]],
  [[0, 83, 0.82], [1.5, 81, 0.7], [2.5, 78, 0.62]],
  [[0, 79, 0.85], [1, 83, 0.72], [2.25, 86, 0.68], [3.3, 83, 0.58]],
  [[0, 81, 0.8], [1.5, 79, 0.68], [2.75, 78, 0.62]],
  [[0, 76, 0.82], [1, 81, 0.72], [2, 85, 0.66], [3, 83, 0.62]],
  [[0, 81, 0.82], [1.5, 78, 0.68], [2.5, 76, 0.62], [3.3, 74, 0.56]],
]

/**
 * Fully procedural racing soundtrack built with the Web Audio API:
 * layered oscillators + filtered noise model a twin-cam V8, tyre scrub, wind,
 * gravel, crowd ambience, gear-shift pops and collision thuds.
 */
export class RaceAudio {
  private ctx: AudioContext | null = null
  private master!: GainNode
  private gate!: GainNode
  private comp!: DynamicsCompressorNode
  private engineBus!: GainNode
  private fxBus!: GainNode
  private engineFilter!: BiquadFilterNode
  private oscillators: { osc: OscillatorNode; gain: GainNode; mult: number; detune: number }[] = []
  private intakeGain!: GainNode
  private exhaustGain!: GainNode
  private tireGain!: GainNode
  private windGain!: GainNode
  private gravelGain!: GainNode
  private crowdGain!: GainNode
  private noiseBuffer!: AudioBuffer
  private rimGain!: GainNode
  private rimOsc!: OscillatorNode
  private lastGear = 1
  private paused = false
  private muted = false
  private volumes: AudioVolumes = { master: 0.65, engine: 0.9, fx: 0.85, ambient: 0.7, tires: 0.85, collisions: 0.9, music: 0.35 }
  private lastPopup = 0
  private musicGain: GainNode | null = null
  private menuMusicOn = false
  private musicScene: 'off' | 'menu' | 'race' = 'off'
  private musicMuted = false
  private musicTimer = 0
  private nextBarTime = 0
  private barIndex = 0
  private padBus: GainNode | null = null
  private pianoBus: GainNode | null = null
  private bellBus: GainNode | null = null
  private delaySend: GainNode | null = null
  private rainGain: GainNode | null = null
  private rainAmount = 0

  get ready() {
    return this.ctx !== null
  }

  /** True once the audio graph exists and the browser has actually let it start. */
  get running() {
    return this.ctx !== null && this.ctx.state === 'running'
  }

  /** Create/resume the audio graph. Must be called from a user gesture at least once. */
  unlock() {
    if (!this.ctx) this.build()
    if (this.ctx && this.ctx.state === 'suspended') void this.ctx.resume()
  }

  private build() {
    const Ctor = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!Ctor) return
    const ctx = new Ctor()
    this.ctx = ctx

    const master = ctx.createGain()
    master.gain.value = this.muted ? 0 : this.volumes.master
    master.connect(ctx.destination)
    const gate = ctx.createGain()
    gate.gain.value = 1
    gate.connect(master)
    const comp = ctx.createDynamicsCompressor()
    comp.threshold.value = -16
    comp.knee.value = 22
    comp.ratio.value = 5
    comp.attack.value = 0.006
    comp.release.value = 0.22
    comp.connect(gate)
    this.master = master
    this.gate = gate
    this.comp = comp

    const engineBus = ctx.createGain()
    engineBus.gain.value = this.volumes.engine
    engineBus.connect(comp)
    this.engineBus = engineBus
    const fxBus = ctx.createGain()
    fxBus.gain.value = this.volumes.fx
    fxBus.connect(comp)
    this.fxBus = fxBus

    // white noise buffer for tyres, intake, wind, gravel, crowd
    const len = ctx.sampleRate * 2
    const buf = ctx.createBuffer(1, len, ctx.sampleRate)
    const data = buf.getChannelData(0)
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1
    this.noiseBuffer = buf

    /* ---------------- engine tone stack ---------------- */
    const filter = ctx.createBiquadFilter()
    filter.type = 'lowpass'
    filter.frequency.value = 520
    filter.Q.value = 0.9
    filter.connect(engineBus)
    this.engineFilter = filter

    const shaper = ctx.createWaveShaper()
    const curve = new Float32Array(1024)
    for (let i = 0; i < 1024; i++) {
      const x = (i / 1023) * 2 - 1
      curve[i] = Math.tanh(x * 2.6)
    }
    shaper.curve = curve
    shaper.oversample = '2x'
    const preGain = ctx.createGain()
    preGain.gain.value = 2.2
    preGain.connect(shaper)
    shaper.connect(filter)

    const layers: { type: OscillatorType; mult: number; gain: number; detune: number }[] = [
      { type: 'sawtooth', mult: 1, gain: 0.34, detune: 0 },
      { type: 'square', mult: 0.5, gain: 0.24, detune: -4 },
      { type: 'sawtooth', mult: 2.006, gain: 0.12, detune: 8 },
      { type: 'triangle', mult: 3.01, gain: 0.075, detune: 3 },
      { type: 'sawtooth', mult: 1.5, gain: 0.1, detune: -9 },
    ]
    layers.forEach((l) => {
      const osc = ctx.createOscillator()
      osc.type = l.type
      osc.frequency.value = 55 * l.mult
      osc.detune.value = l.detune
      const gain = ctx.createGain()
      gain.gain.value = l.gain
      osc.connect(gain)
      gain.connect(preGain)
      osc.start()
      this.oscillators.push({ osc, gain, mult: l.mult, detune: l.detune })
    })

    // slight cam lope at idle
    const lfo = ctx.createOscillator()
    lfo.type = 'sine'
    lfo.frequency.value = 11.5
    const lfoGain = ctx.createGain()
    lfoGain.gain.value = 0.016
    lfo.connect(lfoGain)
    lfoGain.connect(preGain.gain)
    lfo.start()

    // intake honk
    {
      const src = ctx.createBufferSource()
      src.buffer = buf
      src.loop = true
      const bp = ctx.createBiquadFilter()
      bp.type = 'bandpass'
      bp.frequency.value = 780
      bp.Q.value = 0.85
      const gain = ctx.createGain()
      gain.gain.value = 0
      src.connect(bp)
      bp.connect(gain)
      gain.connect(engineBus)
      src.start()
      this.intakeGain = gain
    }
    // low exhaust rumble
    {
      const src = ctx.createBufferSource()
      src.buffer = buf
      src.loop = true
      const lp = ctx.createBiquadFilter()
      lp.type = 'lowpass'
      lp.frequency.value = 170
      lp.Q.value = 0.6
      const gain = ctx.createGain()
      gain.gain.value = 0.15
      src.connect(lp)
      lp.connect(gain)
      gain.connect(engineBus)
      src.start()
      this.exhaustGain = gain
    }

    /* ---------------- tyre scrub ---------------- */
    {
      const src = ctx.createBufferSource()
      src.buffer = buf
      src.loop = true
      const bp1 = ctx.createBiquadFilter()
      bp1.type = 'bandpass'
      bp1.frequency.value = 1450
      bp1.Q.value = 4.5
      const bp2 = ctx.createBiquadFilter()
      bp2.type = 'bandpass'
      bp2.frequency.value = 2450
      bp2.Q.value = 5.5
      const gain = ctx.createGain()
      gain.gain.value = 0
      src.connect(bp1)
      src.connect(bp2)
      bp1.connect(gain)
      bp2.connect(gain)
      gain.connect(fxBus)
      src.start()
      this.tireGain = gain

      // narrow tonal squeal
      const osc = ctx.createOscillator()
      osc.type = 'sawtooth'
      osc.frequency.value = 920
      const bp = ctx.createBiquadFilter()
      bp.type = 'bandpass'
      bp.frequency.value = 1000
      bp.Q.value = 9
      const rg = ctx.createGain()
      rg.gain.value = 0
      osc.connect(bp)
      bp.connect(rg)
      rg.connect(fxBus)
      osc.start()
      this.rimOsc = osc
      this.rimGain = rg
    }

    // wind rush
    {
      const src = ctx.createBufferSource()
      src.buffer = buf
      src.loop = true
      const lp = ctx.createBiquadFilter()
      lp.type = 'lowpass'
      lp.frequency.value = 520
      lp.Q.value = 0.4
      const gain = ctx.createGain()
      gain.gain.value = 0
      src.connect(lp)
      lp.connect(gain)
      gain.connect(fxBus)
      src.start()
      this.windGain = gain
      void lp
    }
    // gravel / grass roar
    {
      const src = ctx.createBufferSource()
      src.buffer = buf
      src.loop = true
      const bp = ctx.createBiquadFilter()
      bp.type = 'bandpass'
      bp.frequency.value = 360
      bp.Q.value = 1.1
      const gain = ctx.createGain()
      gain.gain.value = 0
      src.connect(bp)
      bp.connect(gain)
      gain.connect(fxBus)
      src.start()
      this.gravelGain = gain
    }
    // distant crowd murmur
    {
      const src = ctx.createBufferSource()
      src.buffer = buf
      src.loop = true
      const bp = ctx.createBiquadFilter()
      bp.type = 'bandpass'
      bp.frequency.value = 640
      bp.Q.value = 0.35
      const gain = ctx.createGain()
      gain.gain.value = 0.018
      src.connect(bp)
      bp.connect(gain)
      gain.connect(fxBus)
      src.start()
      const slow = ctx.createOscillator()
      slow.type = 'sine'
      slow.frequency.value = 0.13
      const slowGain = ctx.createGain()
      slowGain.gain.value = 0.008
      slow.connect(slowGain)
      slowGain.connect(gain.gain)
      slow.start()
      this.crowdGain = gain
    }

    /* ---------------- rain hiss (wet weather ambience) ---------------- */
    {
      const src = ctx.createBufferSource()
      src.buffer = buf
      src.loop = true
      const hp = ctx.createBiquadFilter()
      hp.type = 'highpass'
      hp.frequency.value = 850
      hp.Q.value = 0.4
      const lp = ctx.createBiquadFilter()
      lp.type = 'lowpass'
      lp.frequency.value = 5400
      const gain = ctx.createGain()
      gain.gain.value = 0
      src.connect(hp)
      hp.connect(lp)
      lp.connect(gain)
      gain.connect(fxBus)
      src.start()
      this.rainGain = gain
    }

    /* ---------------- original instrumental soundtrack ---------------- */
    {
      const music = ctx.createGain()
      music.gain.value = this.targetMusicGain()
      music.connect(master)
      this.musicGain = music

      // warm pad bus: gentle lowpass with a slow sweep so the chords breathe
      const padBus = ctx.createGain()
      padBus.gain.value = 1
      const padFilter = ctx.createBiquadFilter()
      padFilter.type = 'lowpass'
      padFilter.frequency.value = 780
      padFilter.Q.value = 0.45
      padBus.connect(padFilter)
      padFilter.connect(music)
      this.padBus = padBus
      const lfo = ctx.createOscillator()
      lfo.type = 'sine'
      lfo.frequency.value = 0.045
      const lfoGain = ctx.createGain()
      lfoGain.gain.value = 240
      lfo.connect(lfoGain)
      lfoGain.connect(padFilter.frequency)
      lfo.start()

      // piano bus: soft top-end rolloff keeps the melody round and calm
      const pianoBus = ctx.createGain()
      pianoBus.gain.value = 1
      const pianoFilter = ctx.createBiquadFilter()
      pianoFilter.type = 'lowpass'
      pianoFilter.frequency.value = 3400
      pianoBus.connect(pianoFilter)
      pianoFilter.connect(music)
      this.pianoBus = pianoBus

      const bellBus = ctx.createGain()
      bellBus.gain.value = 1
      bellBus.connect(music)
      this.bellBus = bellBus

      // dotted-eighth feedback delay: floating ambient tail for piano and bells
      const delay = ctx.createDelay(1.0)
      delay.delayTime.value = TRACK_BEAT * 0.75
      const feedback = ctx.createGain()
      feedback.gain.value = 0.3
      const wet = ctx.createGain()
      wet.gain.value = 0.34
      delay.connect(feedback)
      feedback.connect(delay)
      delay.connect(wet)
      wet.connect(music)
      const send = ctx.createGain()
      send.gain.value = 1
      send.connect(delay)
      this.delaySend = send
    }

    // Start on the next frame of the audio clock and keep the loop scheduler topped up.
    this.nextBarTime = ctx.currentTime + 0.12
    this.barIndex = 0
    this.musicTimer = window.setInterval(() => this.scheduleMusic(), 200)
    this.scheduleMusic()
  }

  private targetMusicGain() {
    if (this.musicScene === 'off' || this.musicMuted) return 0
    const sceneMul = this.musicScene === 'menu' ? 1 : 0.64
    return this.volumes.music * sceneMul
  }

  private applyMusicGain(tau = 0.35) {
    if (!this.ctx || !this.musicGain) return
    this.musicGain.gain.setTargetAtTime(this.targetMusicGain(), this.ctx.currentTime, tau)
  }

  /** Full soundtrack in menus, tucked under the engine while racing. */
  setMusicScene(scene: 'off' | 'menu' | 'race') {
    this.musicScene = scene
    this.menuMusicOn = scene !== 'off'
    this.applyMusicGain(0.5)
  }

  setMenuMusic(active: boolean) {
    this.setMusicScene(active ? 'menu' : 'off')
  }

  setMusicMuted(muted: boolean) {
    this.musicMuted = muted
    this.applyMusicGain(0.12)
  }

  /** 0..1 rain ambience layer synced with the weather. */
  setRain(amount: number) {
    const a = clamp(amount, 0, 1)
    if (a === this.rainAmount) return
    this.rainAmount = a
    if (this.rainGain && this.ctx) {
      this.rainGain.gain.setTargetAtTime(a * 0.11 * this.volumes.ambient, this.ctx.currentTime, 0.6)
    }
  }

  /** Short crowd swell for overtakes and the chequered flag. */
  crowdCheer(intensity = 1) {
    const ctx = this.ctx
    if (!ctx) return
    const now = ctx.currentTime
    const src = this.noiseSource()
    const bp = ctx.createBiquadFilter()
    bp.type = 'bandpass'
    bp.frequency.setValueAtTime(760, now)
    bp.frequency.linearRampToValueAtTime(1150, now + 0.5)
    bp.Q.value = 0.5
    const g = ctx.createGain()
    g.gain.setValueAtTime(0.0001, now)
    g.gain.exponentialRampToValueAtTime(0.2 * intensity * this.volumes.ambient, now + 0.28)
    g.gain.exponentialRampToValueAtTime(0.0001, now + 1.7)
    src.connect(bp)
    bp.connect(g)
    g.connect(this.fxBus)
    src.start(now)
    src.stop(now + 1.8)
  }

  /** Bar-by-bar lookahead scheduler — the 8-bar progression wraps without a seam. */
  private scheduleMusic() {
    const ctx = this.ctx
    if (!ctx) return
    const now = ctx.currentTime
    if (this.nextBarTime < now - 0.6) this.nextBarTime = now + 0.1
    let guard = 0
    while (this.nextBarTime < now + 1.5 && guard++ < 4) {
      this.scheduleBar(this.barIndex, this.nextBarTime)
      this.nextBarTime += TRACK_BAR
      this.barIndex = (this.barIndex + 1) % TRACK_CHORDS.length
    }
  }

  private scheduleBar(index: number, t0: number) {
    const ctx = this.ctx
    if (!ctx) return
    const chord = TRACK_CHORDS[index % TRACK_CHORDS.length]
    const padOut = this.padBus
    if (padOut) {
      for (const note of chord.pad) {
        const f = midiHz(note)
        const voices: [OscillatorType, number, number][] = [
          ['triangle', 1, 0.032],
          ['sawtooth', 1.003, 0.014],
        ]
        for (const [type, mul, level] of voices) {
          const osc = ctx.createOscillator()
          osc.type = type
          osc.frequency.value = f * mul
          osc.detune.value = (mul - 1) * 1000 + (Math.random() - 0.5) * 6
          const g = ctx.createGain()
          g.gain.setValueAtTime(0.0001, t0)
          g.gain.linearRampToValueAtTime(level, t0 + 1.5)
          g.gain.setValueAtTime(level, t0 + TRACK_BAR - 0.2)
          g.gain.linearRampToValueAtTime(0.0001, t0 + TRACK_BAR + 1.9)
          osc.connect(g)
          g.connect(padOut)
          osc.start(t0)
          osc.stop(t0 + TRACK_BAR + 2.0)
        }
      }
    }
    const musicOut = this.musicGain
    if (musicOut) {
      // gentle sub bass + soft octave
      const f = midiHz(chord.bass)
      const sub = ctx.createOscillator()
      sub.type = 'sine'
      sub.frequency.value = f
      const subG = ctx.createGain()
      subG.gain.setValueAtTime(0.0001, t0)
      subG.gain.linearRampToValueAtTime(0.085, t0 + 0.3)
      subG.gain.setValueAtTime(0.085, t0 + TRACK_BAR - 0.35)
      subG.gain.linearRampToValueAtTime(0.0001, t0 + TRACK_BAR + 0.35)
      sub.connect(subG)
      subG.connect(musicOut)
      sub.start(t0)
      sub.stop(t0 + TRACK_BAR + 0.4)

      const oct = ctx.createOscillator()
      oct.type = 'triangle'
      oct.frequency.value = f * 2
      const octG = ctx.createGain()
      octG.gain.setValueAtTime(0.0001, t0)
      octG.gain.linearRampToValueAtTime(0.011, t0 + 0.4)
      octG.gain.linearRampToValueAtTime(0.0001, t0 + TRACK_BAR + 0.2)
      oct.connect(octG)
      octG.connect(musicOut)
      oct.start(t0)
      oct.stop(t0 + TRACK_BAR + 0.3)
    }

    const melody = TRACK_MELODY[index % TRACK_MELODY.length]
    for (const [beat, note, vel] of melody) {
      this.playPiano(midiHz(note), t0 + beat * TRACK_BEAT, vel)
    }
    const arpOffsets = [0.5, 1.75, 3.0]
    for (let k = 0; k < arpOffsets.length; k++) {
      const note = chord.pad[(index + k * 2) % chord.pad.length] + 12
      this.playBell(midiHz(note), t0 + arpOffsets[k] * TRACK_BEAT, 0.55 + (k % 2) * 0.2)
    }
  }

  private playPiano(freq: number, t: number, vel: number) {
    const ctx = this.ctx
    if (!ctx) return
    const tone = ctx.createGain()
    tone.gain.value = 1
    const parts: [number, OscillatorType, number][] = [
      [1, 'sine', 0.13],
      [2, 'triangle', 0.03],
      [3, 'sine', 0.011],
    ]
    for (const [mul, type, level] of parts) {
      const osc = ctx.createOscillator()
      osc.type = type
      osc.frequency.value = freq * mul
      osc.detune.value = (Math.random() - 0.5) * 4
      const g = ctx.createGain()
      g.gain.setValueAtTime(0.0001, t)
      g.gain.linearRampToValueAtTime(level * vel, t + 0.014)
      g.gain.exponentialRampToValueAtTime(0.0006, t + 2.2)
      osc.connect(g)
      g.connect(tone)
      osc.start(t)
      osc.stop(t + 2.3)
    }
    if (this.pianoBus) tone.connect(this.pianoBus)
    if (this.delaySend) {
      const send = ctx.createGain()
      send.gain.value = 0.4
      tone.connect(send)
      send.connect(this.delaySend)
    }
  }

  private playBell(freq: number, t: number, vel: number) {
    const ctx = this.ctx
    if (!ctx) return
    const tone = ctx.createGain()
    tone.gain.value = 1
    const parts: [number, OscillatorType, number][] = [
      [1, 'sine', 0.04],
      [2.01, 'sine', 0.013],
      [4.02, 'sine', 0.005],
    ]
    for (const [mul, type, level] of parts) {
      const osc = ctx.createOscillator()
      osc.type = type
      osc.frequency.value = freq * mul
      const g = ctx.createGain()
      g.gain.setValueAtTime(0.0001, t)
      g.gain.linearRampToValueAtTime(level * vel, t + 0.005)
      g.gain.exponentialRampToValueAtTime(0.0005, t + 1.7)
      osc.connect(g)
      g.connect(tone)
      osc.start(t)
      osc.stop(t + 1.8)
    }
    if (this.bellBus) tone.connect(this.bellBus)
    if (this.delaySend) {
      const send = ctx.createGain()
      send.gain.value = 0.6
      tone.connect(send)
      send.connect(this.delaySend)
    }
  }

  setVolumes(v: Partial<AudioVolumes>) {
    if (v.musicMuted !== undefined) this.musicMuted = !!v.musicMuted
    const { musicMuted: _mutedFlag, ...rest } = v
    void _mutedFlag
    this.volumes = { ...this.volumes, ...rest }
    if (!this.ctx) return
    const now = this.ctx.currentTime
    this.master.gain.setTargetAtTime(this.muted ? 0 : this.volumes.master, now, 0.05)
    this.engineBus.gain.setTargetAtTime(this.volumes.engine, now, 0.05)
    this.fxBus.gain.setTargetAtTime(this.volumes.fx, now, 0.05)
    this.applyMusicGain(0.2)
    if (this.rainGain) this.rainGain.gain.setTargetAtTime(this.rainAmount * 0.11 * this.volumes.ambient, now, 0.3)
  }

  setMuted(muted: boolean) {
    this.muted = muted
    if (!this.ctx) return
    this.master.gain.setTargetAtTime(muted ? 0 : this.volumes.master, this.ctx.currentTime, 0.04)
  }

  setPaused(paused: boolean) {
    this.paused = paused
    if (!this.ctx) return
    const now = this.ctx.currentTime
    this.gate.gain.setTargetAtTime(paused ? 0.22 : 1, now, 0.08)
    if (paused) {
      this.tireGain.gain.setTargetAtTime(0, now, 0.08)
      this.rimGain.gain.setTargetAtTime(0, now, 0.08)
      this.windGain.gain.setTargetAtTime(0, now, 0.1)
      this.gravelGain.gain.setTargetAtTime(0, now, 0.08)
    }
  }

  update(dt: number, s: AudioState) {
    const ctx = this.ctx
    if (!ctx) return
    const now = ctx.currentTime
    const rpmNorm = clamp((s.rpm - 900) / 7400, 0, 1)
    const speedNorm = clamp(s.speedKmh / 315, 0, 1)
    const running = s.running && !this.paused
    const base = 32 + (s.rpm / 60) * 1.62
    for (const layer of this.oscillators) {
      layer.osc.frequency.setTargetAtTime(base * layer.mult, now, 0.028)
    }
    const throttle = running ? s.throttle : 0
    const idle = s.running ? 1 : 0
    const loadGain = running ? 0.085 + throttle * 0.1 + rpmNorm * 0.06 : 0.018
    const engineTarget = running ? loadGain : 0.02 * idle
    this.engineFilter.frequency.setTargetAtTime(420 + rpmNorm * 3200 + throttle * 2000, now, 0.04)
    // engine loudness is baked through the pre-gain; trim dynamically by adjusting filter + layer gains
    for (let i = 0; i < this.oscillators.length; i++) {
      const layer = this.oscillators[i]
      const baseLevel = [0.34, 0.24, 0.12, 0.075, 0.1][i] ?? 0.15
      const liveMul = running ? 0.65 + throttle * 0.35 + rpmNorm * 0.15 : 0.45
      layer.gain.gain.setTargetAtTime(baseLevel * liveMul, now, 0.05)
    }
    if (this.exhaustGain) this.exhaustGain.gain.setTargetAtTime(running ? 0.1 + throttle * 0.16 + rpmNorm * 0.08 : 0.05, now, 0.06)
    if (this.intakeGain) this.intakeGain.gain.setTargetAtTime(running ? throttle * (0.04 + rpmNorm * 0.12) : 0, now, 0.05)

    const tireTarget = running ? clamp(s.slip - 0.24, 0, 1) * 0.3 : 0
    this.tireGain.gain.setTargetAtTime(tireTarget * 0.75 * this.volumes.tires, now, 0.04)
    this.rimGain.gain.setTargetAtTime(tireTarget * 0.16 * this.volumes.tires, now, 0.05)
    this.rimOsc.frequency.setTargetAtTime(760 + rpmNorm * 420 + clamp(s.slip, 0, 1) * 180, now, 0.08)
    this.windGain.gain.setTargetAtTime(running ? speedNorm * speedNorm * 0.14 * this.volumes.ambient : 0, now, 0.08)
    this.gravelGain.gain.setTargetAtTime(
      running && s.offTrack ? clamp(s.speedKmh / 90, 0, 1) * 0.24 * this.volumes.ambient : 0,
      now,
      0.05,
    )
    if (this.crowdGain) this.crowdGain.gain.setTargetAtTime(this.paused ? 0.008 : 0.018 * this.volumes.ambient, now, 0.2)
    void engineTarget

    // gear-shift pop + overrun crackle
    if (s.running && s.gear > this.lastGear && s.throttle > 0.3 && now - this.lastPopup > 0.25) {
      this.shiftPop(s.throttle)
      this.lastPopup = now
    }
    if (s.running && s.gear < this.lastGear && s.throttle < 0.2 && now - this.lastPopup > 0.3) {
      this.crackle(0.6)
      this.lastPopup = now
    }
    this.lastGear = s.gear
  }

  private noiseSource() {
    const ctx = this.ctx!
    const src = ctx.createBufferSource()
    src.buffer = this.noiseBuffer
    return src
  }

  private shiftPop(intensity: number) {
    const ctx = this.ctx
    if (!ctx) return
    const now = ctx.currentTime
    const src = this.noiseSource()
    const bp = ctx.createBiquadFilter()
    bp.type = 'bandpass'
    bp.frequency.setValueAtTime(420, now)
    bp.frequency.exponentialRampToValueAtTime(160, now + 0.09)
    bp.Q.value = 0.9
    const g = ctx.createGain()
    g.gain.setValueAtTime(0.0001, now)
    g.gain.exponentialRampToValueAtTime(0.32 * intensity, now + 0.006)
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.14)
    src.connect(bp)
    bp.connect(g)
    g.connect(this.engineBus)
    src.start(now)
    src.stop(now + 0.18)
  }

  private crackle(intensity: number) {
    const ctx = this.ctx
    if (!ctx) return
    const now = ctx.currentTime
    const src = this.noiseSource()
    const bp = ctx.createBiquadFilter()
    bp.type = 'bandpass'
    bp.frequency.value = 240
    bp.Q.value = 0.7
    const g = ctx.createGain()
    g.gain.setValueAtTime(0.0001, now)
    g.gain.exponentialRampToValueAtTime(0.12 * intensity, now + 0.004)
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.09)
    src.connect(bp)
    bp.connect(g)
    g.connect(this.engineBus)
    src.start(now, Math.random())
    src.stop(now + 0.12)
  }

  /** UI / countdown beep. */
  beep(freq = 620, duration = 0.16, gain = 0.22, type: OscillatorType = 'triangle') {
    const ctx = this.ctx
    if (!ctx) return
    const now = ctx.currentTime
    const osc = ctx.createOscillator()
    osc.type = type
    osc.frequency.setValueAtTime(freq, now)
    const g = ctx.createGain()
    g.gain.setValueAtTime(0.0001, now)
    g.gain.exponentialRampToValueAtTime(gain, now + 0.012)
    g.gain.exponentialRampToValueAtTime(0.0001, now + duration)
    osc.connect(g)
    g.connect(this.fxBus)
    osc.start(now)
    osc.stop(now + duration + 0.03)
  }

  chime(notes: number[], spacing = 0.11, gain = 0.16) {
    notes.forEach((f, i) => {
      window.setTimeout(() => this.beep(f, 0.26, gain, 'triangle'), i * spacing * 1000)
    })
  }

  /** Short metallic tick for menu and button interactions. */
  uiClick() {
    const ctx = this.ctx
    if (!ctx) return
    const now = ctx.currentTime
    const osc = ctx.createOscillator()
    osc.type = 'triangle'
    osc.frequency.setValueAtTime(1280, now)
    osc.frequency.exponentialRampToValueAtTime(720, now + 0.045)
    const g = ctx.createGain()
    g.gain.setValueAtTime(0.0001, now)
    g.gain.exponentialRampToValueAtTime(0.05 * this.volumes.fx, now + 0.004)
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.075)
    osc.connect(g)
    g.connect(this.fxBus)
    osc.start(now)
    osc.stop(now + 0.1)
  }

  /** Starter-motor whirr rolling into a throttle blip for the opening title sequence. */
  ignition() {
    const ctx = this.ctx
    if (!ctx || ctx.state !== 'running') return
    const now = ctx.currentTime
    const t0 = now + 0.15
    const tFire = t0 + 0.78

    // starter motor: rising saw whirr with a fluttering gain
    const starter = ctx.createOscillator()
    starter.type = 'sawtooth'
    starter.frequency.setValueAtTime(86, t0)
    starter.frequency.exponentialRampToValueAtTime(172, tFire)
    const starterLp = ctx.createBiquadFilter()
    starterLp.type = 'lowpass'
    starterLp.frequency.setValueAtTime(340, t0)
    starterLp.frequency.exponentialRampToValueAtTime(900, tFire)
    const flutter = ctx.createOscillator()
    flutter.type = 'sine'
    flutter.frequency.value = 23
    const flutterGain = ctx.createGain()
    flutterGain.gain.value = 0.03
    flutter.connect(flutterGain)
    flutterGain.connect(starterLp.frequency)
    const starterGain = ctx.createGain()
    starterGain.gain.setValueAtTime(0.0001, t0)
    starterGain.gain.exponentialRampToValueAtTime(0.075 * this.volumes.engine, t0 + 0.1)
    starterGain.gain.setValueAtTime(0.075 * this.volumes.engine, tFire - 0.05)
    starterGain.gain.exponentialRampToValueAtTime(0.0001, tFire + 0.04)
    starter.connect(starterLp)
    starterLp.connect(starterGain)
    starterGain.connect(this.fxBus)
    starter.start(t0)
    starter.stop(tFire + 0.08)
    flutter.start(t0)
    flutter.stop(tFire + 0.08)

    // engine catches: low V8 flare through a tanh shaper
    const shaper = ctx.createWaveShaper()
    const curve = new Float32Array(512)
    for (let i = 0; i < 512; i++) {
      const x = (i / 511) * 2 - 1
      curve[i] = Math.tanh(x * 3.1)
    }
    shaper.curve = curve
    const lp = ctx.createBiquadFilter()
    lp.type = 'lowpass'
    lp.frequency.setValueAtTime(420, tFire)
    lp.frequency.exponentialRampToValueAtTime(1350, tFire + 0.42)
    lp.frequency.exponentialRampToValueAtTime(520, tFire + 1.5)
    const g = ctx.createGain()
    g.gain.setValueAtTime(0.0001, tFire)
    g.gain.exponentialRampToValueAtTime(0.16 * this.volumes.engine, tFire + 0.12)
    g.gain.exponentialRampToValueAtTime(0.07 * this.volumes.engine, tFire + 0.9)
    g.gain.exponentialRampToValueAtTime(0.0001, tFire + 1.65)
    shaper.connect(lp)
    lp.connect(g)
    g.connect(this.fxBus)
    for (const [mult, detune] of [
      [1, 0],
      [2.01, 7],
      [0.5, -3],
    ] as const) {
      const osc = ctx.createOscillator()
      osc.type = 'sawtooth'
      osc.detune.value = detune
      osc.frequency.setValueAtTime(48 * mult, tFire)
      osc.frequency.exponentialRampToValueAtTime(96 * mult, tFire + 0.34)
      osc.frequency.exponentialRampToValueAtTime(224 * mult, tFire + 0.78)
      osc.frequency.exponentialRampToValueAtTime(78 * mult, tFire + 1.62)
      osc.connect(shaper)
      osc.start(tFire)
      osc.stop(tFire + 1.7)
    }
  }

  whoosh() {
    const ctx = this.ctx
    if (!ctx) return
    const now = ctx.currentTime
    const src = this.noiseSource()
    const bp = ctx.createBiquadFilter()
    bp.type = 'bandpass'
    bp.Q.value = 1.4
    bp.frequency.setValueAtTime(380, now)
    bp.frequency.exponentialRampToValueAtTime(1900, now + 0.32)
    const g = ctx.createGain()
    g.gain.setValueAtTime(0.0001, now)
    g.gain.exponentialRampToValueAtTime(0.13, now + 0.07)
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.42)
    src.connect(bp)
    bp.connect(g)
    g.connect(this.fxBus)
    src.start(now)
    src.stop(now + 0.5)
  }

  collision(intensity: number) {
    const ctx = this.ctx
    if (!ctx) return
    const now = ctx.currentTime
    const power = clamp(intensity / 14, 0.15, 1) * this.volumes.collisions
    const osc = ctx.createOscillator()
    osc.type = 'sine'
    osc.frequency.setValueAtTime(96, now)
    osc.frequency.exponentialRampToValueAtTime(36, now + 0.2)
    const og = ctx.createGain()
    og.gain.setValueAtTime(0.0001, now)
    og.gain.exponentialRampToValueAtTime(0.42 * power, now + 0.008)
    og.gain.exponentialRampToValueAtTime(0.0001, now + 0.3)
    osc.connect(og)
    og.connect(this.fxBus)
    osc.start(now)
    osc.stop(now + 0.34)

    const src = this.noiseSource()
    const bp = ctx.createBiquadFilter()
    bp.type = 'bandpass'
    bp.frequency.value = 900
    bp.Q.value = 0.6
    const ng = ctx.createGain()
    ng.gain.setValueAtTime(0.0001, now)
    ng.gain.exponentialRampToValueAtTime(0.3 * power, now + 0.006)
    ng.gain.exponentialRampToValueAtTime(0.0001, now + 0.2)
    src.connect(bp)
    bp.connect(ng)
    ng.connect(this.fxBus)
    src.start(now)
    src.stop(now + 0.24)
  }

  finishFanfare() {
    this.chime([392, 523.25, 659.25, 783.99], 0.13, 0.14)
  }

  suspend() {
    if (this.ctx && this.ctx.state === 'running') void this.ctx.suspend()
  }

  resume() {
    if (this.ctx && this.ctx.state === 'suspended') void this.ctx.resume()
  }

  dispose() {
    if (this.musicTimer) {
      window.clearInterval(this.musicTimer)
      this.musicTimer = 0
    }
    if (this.ctx) {
      void this.ctx.close()
      this.ctx = null
    }
  }
}
