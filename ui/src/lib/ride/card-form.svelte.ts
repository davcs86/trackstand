// A settings card (Settings, Sharing privacy) sent in place: the page stays, and so does a ride recorded on it. Each
// card keeps its own answer; without JavaScript the answer comes with the page.
import { loadAgain, once, saveFailure, stillAt, toast } from '@hom3lab/tenant-kit-ui';
import type { SubmitFunction } from '$app/forms';
import type { Errors } from './profile-form';
import type { Told } from './told';

export type CardAnswer = {
	saved?: boolean;
	/** The fields to show, not saved ("Set from maximum heart rate"). */
	filled?: boolean;
	refused?: string;
	stale?: string;
	errors?: Errors;
	values?: Record<string, string | string[]>;
};

const reason = (data: CardAnswer | undefined) => data?.stale ?? data?.refused ?? Object.values(data?.errors ?? {})[0] ?? 'Try again.';

/** Fills in the fields whose value is still the one that was sent. */
function fill(form: HTMLFormElement, sent: FormData, values: CardAnswer['values'] = {}): void {
	for (const [name, value] of Object.entries(values)) {
		const field = form.elements.namedItem(name);
		if (!(field instanceof HTMLInputElement) || field.value !== sent.get(name)) continue;
		field.value = String(value);
		// As typed: nothing has saved it yet.
		field.dispatchEvent(new Event('input', { bubbles: true }));
	}
}

export class CardForm {
	/** The last answer; a save made in place is told in a toast instead. */
	answer = $state.raw<CardAnswer>();
	/** Why the last save did not happen, or that nobody knows. */
	failure = $state.raw<Told>();
	private answered = false;
	/** What was posted without JavaScript and refused, until this card's next answer. In place the fields still hold it. */
	readonly typed = $derived.by(() => {
		const now = this.form();
		this.answered ||= now !== undefined && now !== this.first;
		return this.answered ? undefined : this.first?.values;
	});
	private readonly first: CardAnswer | undefined;

	/** `form` is the page's answer while it is this card's. */
	constructor(
		readonly title: string,
		private readonly form: () => CardAnswer | undefined
	) {
		this.answer = this.first = form();
	}

	value(field: string, stored: number): string {
		const typed = this.typed?.[field];
		return typeof typed === 'string' ? typed : String(stored);
	}

	checked(field: string, stored: boolean): boolean {
		return this.typed ? this.typed[field] !== undefined : stored;
	}

	submit = once(({ formData, formElement }) => {
		const online = navigator.onLine;
		const here = stillAt(formElement);
		this.failure = undefined;
		return async ({ result, update }) => {
			const failure = saveFailure(result, online);
			const answer = result.type === 'success' || result.type === 'failure' ? (result.data as CardAnswer | undefined) : undefined;
			const saved = `${this.title} saved`;
			if (!(await here())) {
				if (answer?.filled) return;
				if (result.type === 'failure' && !failure) return void toast.failure({ title: `${this.title} not saved.`, sentence: reason(answer) });
				if (answer?.saved) toast(saved);
				return update();
			}
			if (failure?.outcome === 'no-answer') {
				this.failure = { ...failure, sentence: 'This may not be saved. Save again.' };
				// With the version of before, that Save would be refused as changed on another device.
				loadAgain();
			} else if (failure) this.failure = failure;
			else if (answer?.filled) {
				fill(formElement, formData, answer.values);
				this.answer = undefined;
			} else if (answer?.saved) {
				await update({ reset: false });
				this.answer = undefined;
				toast(saved);
			} else {
				// A stale card needs the version that is stored now too.
				if (answer?.stale || !answer) await update({ reset: false, refreshAll: true });
				this.answer = answer;
			}
		};
	}) as SubmitFunction<CardAnswer, CardAnswer>;
}
