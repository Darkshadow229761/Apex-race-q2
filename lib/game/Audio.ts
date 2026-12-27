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
}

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
  private volumes: AudioVolumes = { master: 0.6, engine: 0.85, fx: 0.85 }
  private lastPopup = 0

  get ready() {
    return this.ctx !== null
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
  }

  setVolumes(v: Partial<AudioVolumes>) {
    this.volumes = { ...this.volumes, ...v }
    if (!this.ctx) return
    const now = this.ctx.currentTime
    this.master.gain.setTargetAtTime(this.muted ? 0 : this.volumes.master, now, 0.05)
    this.engineBus.gain.setTargetAtTime(this.volumes.engine, now, 0.05)
    this.fxBus.gain.setTargetAtTime(this.volumes.fx, now, 0.05)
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

    const tireTarget = running ? clamp(s.slip - 0.24, 0, 1) * (s.offTrack ? 0.3 : 0.3) : 0
    this.tireGain.gain.setTargetAtTime(tireTarget * 0.75, now, 0.04)
    this.rimGain.gain.setTargetAtTime(tireTarget * 0.16, now, 0.05)
    this.rimOsc.frequency.setTargetAtTime(760 + rpmNorm * 420 + clamp(s.slip, 0, 1) * 180, now, 0.08)
    this.windGain.gain.setTargetAtTime(running ? speedNorm * speedNorm * 0.14 : 0, now, 0.08)
    this.gravelGain.gain.setTargetAtTime(running && s.offTrack ? clamp(s.speedKmh / 90, 0, 1) * 0.24 : 0, now, 0.05)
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

  /** Nitro ignition: a hiss of compressed gas layered with a rising turbine whine. */
  nitroBlast() {
    const ctx = this.ctx
    if (!ctx) return
    const now = ctx.currentTime
    const src = this.noiseSource()
    const bp = ctx.createBiquadFilter()
    bp.type = 'bandpass'
    bp.Q.value = 0.9
    bp.frequency.setValueAtTime(520, now)
    bp.frequency.exponentialRampToValueAtTime(3400, now + 0.42)
    const g = ctx.createGain()
    g.gain.setValueAtTime(0.0001, now)
    g.gain.exponentialRampToValueAtTime(0.2, now + 0.05)
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.6)
    src.connect(bp)
    bp.connect(g)
    g.connect(this.fxBus)
    src.start(now)
    src.stop(now + 0.7)

    const osc = ctx.createOscillator()
    osc.type = 'sawtooth'
    osc.frequency.setValueAtTime(140, now)
    osc.frequency.exponentialRampToValueAtTime(620, now + 0.5)
    const lp = ctx.createBiquadFilter()
    lp.type = 'lowpass'
    lp.frequency.setValueAtTime(900, now)
    lp.frequency.exponentialRampToValueAtTime(2600, now + 0.5)
    const og = ctx.createGain()
    og.gain.setValueAtTime(0.0001, now)
    og.gain.exponentialRampToValueAtTime(0.12, now + 0.04)
    og.gain.exponentialRampToValueAtTime(0.0001, now + 0.65)
    osc.connect(lp)
    lp.connect(og)
    og.connect(this.fxBus)
    osc.start(now)
    osc.stop(now + 0.7)
  }

  collision(intensity: number) {
    const ctx = this.ctx
    if (!ctx) return
    const now = ctx.currentTime
    const power = clamp(intensity / 14, 0.15, 1)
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

  /** Instant repair: pneumatic ratchet bursts for 0.57s, a latch clunk, then a confirmation chirp. */
  repair() {
    const ctx = this.ctx
    if (!ctx) return
    const now = ctx.currentTime
    const bursts = 7
    for (let i = 0; i < bursts; i++) {
      const t0 = now + i * 0.07
      const src = this.noiseSource()
      const bp = ctx.createBiquadFilter()
      bp.type = 'bandpass'
      bp.Q.value = 5.5
      bp.frequency.setValueAtTime(1550 + (i % 3) * 240, t0)
      bp.frequency.exponentialRampToValueAtTime(2300 + (i % 2) * 260, t0 + 0.036)
      const g = ctx.createGain()
      g.gain.setValueAtTime(0.0001, t0)
      g.gain.exponentialRampToValueAtTime(0.17, t0 + 0.006)
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.052)
      src.connect(bp)
      bp.connect(g)
      g.connect(this.fxBus)
      src.start(t0, Math.random() * 0.5)
      src.stop(t0 + 0.065)
    }

    // low servo whirr underneath the ratchet
    const servo = ctx.createOscillator()
    servo.type = 'sawtooth'
    servo.frequency.setValueAtTime(110, now)
    servo.frequency.exponentialRampToValueAtTime(280, now + 0.5)
    const servoFilter = ctx.createBiquadFilter()
    servoFilter.type = 'lowpass'
    servoFilter.frequency.setValueAtTime(700, now)
    servoFilter.frequency.exponentialRampToValueAtTime(1500, now + 0.5)
    const servoGain = ctx.createGain()
    servoGain.gain.setValueAtTime(0.0001, now)
    servoGain.gain.exponentialRampToValueAtTime(0.055, now + 0.05)
    servoGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.56)
    servo.connect(servoFilter)
    servoFilter.connect(servoGain)
    servoGain.connect(this.fxBus)
    servo.start(now)
    servo.stop(now + 0.6)

    // final latch clunk at 0.57s
    const done = now + 0.57
    const clunk = ctx.createOscillator()
    clunk.type = 'triangle'
    clunk.frequency.setValueAtTime(150, done)
    clunk.frequency.exponentialRampToValueAtTime(68, done + 0.09)
    const clunkGain = ctx.createGain()
    clunkGain.gain.setValueAtTime(0.0001, done)
    clunkGain.gain.exponentialRampToValueAtTime(0.24, done + 0.008)
    clunkGain.gain.exponentialRampToValueAtTime(0.0001, done + 0.14)
    clunk.connect(clunkGain)
    clunkGain.connect(this.fxBus)
    clunk.start(done)
    clunk.stop(done + 0.16)

    const ping = ctx.createOscillator()
    ping.type = 'triangle'
    ping.frequency.setValueAtTime(784, done + 0.02)
    ping.frequency.setValueAtTime(1174.66, done + 0.09)
    const pingGain = ctx.createGain()
    pingGain.gain.setValueAtTime(0.0001, done + 0.02)
    pingGain.gain.exponentialRampToValueAtTime(0.11, done + 0.04)
    pingGain.gain.exponentialRampToValueAtTime(0.0001, done + 0.22)
    ping.connect(pingGain)
    pingGain.connect(this.fxBus)
    ping.start(done + 0.02)
    ping.stop(done + 0.26)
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
    if (this.ctx) {
      void this.ctx.close()
      this.ctx = null
    }
  }
}
