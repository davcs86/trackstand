// The browser's two outputs for cues, each handed its browser object so tests use fakes: speech (the engine's `speak`)
// and a short tone for when speech fails.

/** What the engine uses of window.speechSynthesis. */
export type SpeechSynthesisLike = { speak(utterance: SpeechSynthesisUtterance): void; cancel(): void };

export const SPEECH_LIMIT_MS = 15_000;

/**
 * `speak` resolves when the utterance ends, rejects when it fails or does not end within `limitMs` (some mobile engines
 * never say; it is then cancelled), and treats a cancelled one as ended. Called inside a tap, the first utterance unlocks speech on mobile.
 */
export function speaker(
	synth: SpeechSynthesisLike,
	make: (text: string) => SpeechSynthesisUtterance = (text) => new SpeechSynthesisUtterance(text),
	limitMs = SPEECH_LIMIT_MS
) {
	return {
		speak(text: string): Promise<void> {
			return new Promise<void>((resolve, reject) => {
				const utterance = make(text);
				const timer = setTimeout(() => {
					synth.cancel(); // a hung utterance stays queued and every later cue waits behind it
					reject(new Error('speech did not finish'));
				}, limitMs);
				utterance.onend = () => {
					clearTimeout(timer);
					resolve();
				};
				utterance.onerror = (e) => {
					clearTimeout(timer);
					if (e.error === 'canceled' || e.error === 'interrupted') resolve();
					else reject(new Error(e.error));
				};
				synth.speak(utterance);
			});
		},
		cancel(): void {
			synth.cancel();
		}
	};
}

const TONE_HZ = 880;
const TONE_S = 0.2;
const TONE_GAIN = 0.2;

/** The slice of AudioContext the tone uses. */
export type AudioContextLike = {
	currentTime: number;
	state: string;
	destination: unknown;
	resume(): Promise<void>;
	createOscillator(): {
		type: string;
		frequency: { value: number };
		connect(to: unknown): void;
		start(at: number): void;
		stop(at: number): void;
	};
	createGain(): { gain: { value: number }; connect(to: unknown): void };
};

/** A ~200 ms beep on one context. `prime` (in a tap) makes the context so a later `play` is allowed to sound. */
export function createTone(makeContext: () => AudioContextLike) {
	let context: AudioContextLike | undefined;
	const ready = (): AudioContextLike => {
		context ??= makeContext();
		if (context.state === 'suspended') void context.resume().catch(() => undefined);
		return context;
	};
	return {
		prime(): void {
			try {
				ready();
			} catch {
				// No Web Audio: a failed cue is then silent.
			}
		},
		play(): void {
			try {
				const ctx = ready();
				const osc = ctx.createOscillator();
				const gain = ctx.createGain();
				osc.type = 'sine';
				osc.frequency.value = TONE_HZ;
				gain.gain.value = TONE_GAIN;
				osc.connect(gain);
				gain.connect(ctx.destination);
				osc.start(ctx.currentTime);
				osc.stop(ctx.currentTime + TONE_S);
			} catch {
				// Nothing more can be done for this cue.
			}
		}
	};
}

/** The page's own speech and audio; with no speech synthesis a cue fails at once, so the tone sounds instead. */
export function browserAudio(): { speaker: { speak(text: string): Promise<void>; cancel(): void }; tone: ReturnType<typeof createTone> } {
	const synth = typeof speechSynthesis === 'undefined' ? undefined : speechSynthesis;
	const Context: typeof AudioContext | undefined =
		typeof AudioContext === 'undefined'
			? (globalThis as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
			: AudioContext;
	return {
		speaker: synth
			? speaker(synth)
			: { speak: () => Promise.reject(new Error('no speech synthesis')), cancel: () => undefined },
		tone: createTone(() => {
			if (!Context) throw new Error('no Web Audio');
			return new Context() as unknown as AudioContextLike;
		})
	};
}
