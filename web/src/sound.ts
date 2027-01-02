/**
 * The synthesizer for a run's recorded sounds (SPEC 5.4,
 * ADR 0019): the core records sound events and the shell
 * performs them, in order, through WebAudio. An event with
 * a pitch and a length above zero is a tone; anything else
 * is a rest, which takes its length and sounds nothing.
 * Where WebAudio is unavailable the performance is silent.
 */

/** One recorded sound: a pitch in hertz and a length in milliseconds. */
export type SoundEvent = {
  readonly pitch: number;
  readonly length: number;
};

let context: AudioContext | null = null;

const audioContext = (): AudioContext | null => {
  if (typeof AudioContext === 'undefined') {
    return null;
  }
  context ??= new AudioContext();
  return context;
};

/** Perform the events in order, each at the end of the one before it. */
export const playSounds = (events: readonly SoundEvent[]): void => {
  const ctx = audioContext();
  if (ctx === null || events.length === 0) {
    return;
  }
  void ctx.resume();
  let at = ctx.currentTime;
  events.forEach((event) => {
    const seconds = Math.max(event.length, 0) / 1000;
    if (event.pitch > 0 && seconds > 0) {
      const oscillator = ctx.createOscillator();
      oscillator.type = 'square';
      oscillator.frequency.value = event.pitch;
      const gain = ctx.createGain();
      gain.gain.value = 0.05;
      oscillator.connect(gain);
      gain.connect(ctx.destination);
      oscillator.start(at);
      oscillator.stop(at + seconds);
    }
    at += seconds;
  });
};
