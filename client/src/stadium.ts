import type { Ball } from '../../shared/types';
import { reaction, type Cue } from './moments';

// Seconds in the bundled recording, duration, gain, playback speed.
type Slice = [number, number, number, number];
const reactions: Record<Cue, Slice | null> = {
  four: [20.29, 1.65, 1.15, 1.04],
  six: [25.04, 2.3, 0.92, 1.03],
  wicket: [20.27, 1.94, 1.24, 0.94],
  fifty: [21.2, 2.1, 1.08, 1],
  century: [26.12, 2.4, 0.91, 1.08],
  win: [25.5, 3.25, 1, 1.04],
  tie: [20.31, 1.25, 0.95, 0.93],
  break: [22.25, 2.25, 0.9, 1],
  lastOver: [24.15, 1.68, 0.75, 1],
  over: [21.1, 0.95, 0.68, 1.06],
  run: null,
};
const asset = new URL('./stadium.mp3', import.meta.url).href;

export class Stadium {
  private context = new AudioContext();
  private bed = this.context.createGain();
  private effects = this.context.createGain();
  private buffer?: AudioBuffer;
  private pending = new AbortController();
  private sources = new Set<AudioBufferSourceNode>();
  private playing = false;

  constructor() {
    this.bed.connect(this.context.destination);
    this.effects.connect(this.context.destination);
  }
  async load() {
    const ctx = this.context;
    const [buffer] = await Promise.all([
      fetch(asset, { signal: this.pending.signal })
        .then((response) => {
          if (!response.ok) throw new Error('Sound unavailable');
          return response.arrayBuffer();
        })
        .then((bytes) => ctx.decodeAudioData(bytes)),
      ctx.resume(),
    ]);
    if (this.pending.signal.aborted) return;
    this.buffer = buffer;
    // Blend the tail into the start of the loop to avoid a repeated click.
    const rate = buffer.sampleRate;
    const fade = Math.floor(rate * 0.6);
    for (let i = 0; i < buffer.numberOfChannels; i++) {
      const data = buffer.getChannelData(i);
      for (let j = 0; j < fade; j++) {
        const t = j / fade;
        data[13 * rate - fade + j] =
          data[13 * rate - fade + j] * (1 - t) + data[rate - fade + j] * t;
      }
    }
  }
  volume(crowd: number, events: number) {
    const now = this.context.currentTime;
    this.bed.gain.setTargetAtTime(crowd / 100, now, 0.015);
    this.effects.gain.setTargetAtTime(events / 100, now, 0.015);
  }
  private track(bus: AudioNode) {
    const source = this.context.createBufferSource();
    source.buffer = this.buffer!;
    source.connect(bus);
    this.sources.add(source);
    source.onended = () => this.sources.delete(source);
    return source;
  }
  active(on: boolean) {
    if (this.playing === on || !this.buffer) return;
    this.playing = on;
    if (!on) {
      for (const source of this.sources) source.stop();
      this.sources.clear();
      return;
    }
    const loop = this.track(this.bed);
    loop.loop = true;
    loop.loopStart = 1;
    loop.loopEnd = 13;
    loop.start(0, 1);
  }
  private sample([offset, length, level, speed]: Slice, delay = 0) {
    const ctx = this.context;
    const envelope = ctx.createGain();
    envelope.connect(this.effects);
    const src = this.track(envelope);
    const start = ctx.currentTime + delay;
    const duration = length / speed;
    src.playbackRate.value = speed;
    envelope.gain.setValueAtTime(0, start);
    envelope.gain.linearRampToValueAtTime(level, start + 0.012);
    envelope.gain.setValueAtTime(level, start + duration * 0.62);
    envelope.gain.linearRampToValueAtTime(0, start + duration);
    src.start(start, offset, length);
  }
  play(ball: Ball) {
    if (!this.playing || document.hidden || this.context.state !== 'running') return;
    const cue = reaction(ball);
    if (!cue) return;
    if (ball.kind === 'wicket') this.sample([18.84, 0.65, 1, 1]);
    else if (ball.batRuns > 0)
      this.sample([14.08, 0.34, ball.batRuns >= 4 ? 1 : 0.35, ball.batRuns === 6 ? 0.9 : 1.06]);
    const crowd = reactions[cue];
    if (crowd) this.sample(crowd, ball.kind === 'wicket' ? 0.24 : 0.1);
  }
  close() {
    this.pending.abort();
    this.active(false);
    void this.context.close();
  }
}
