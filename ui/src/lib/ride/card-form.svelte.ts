// A settings card (Settings, Sharing privacy) sent in place: the page stays, and so does a ride recorded on it. Each
// card keeps its own answer; without JavaScript the answer comes with the page.
import { savedAs, toast } from '@hom3lab/tenant-kit-ui';
import type { SubmitFunction } from '$app/forms';
import type { Errors } from './profile-form';

export type CardAnswer = {
	saved?: boolean;
	/** The fields to show, not saved ("Set from maximum heart rate"). */
	filled?: boolean;
	refused?: string;
	stale?: string;
	errors?: Errors;
	values?: Record<string, string | string[]>;
};

/** Shows value in a field as if it was typed. */
export function put(field: HTMLInputElement, value: string): void {
	field.value = value;
	field.dispatchEvent(new Event('input', { bubbles: true }));
}

export class CardForm {
	/** The last answer; a save made in place is told in a toast instead. */
	answer = $state.raw<CardAnswer>();
	busy = $state(false);
	/** What was posted without JavaScript and refused. In place the fields still hold it. */
	typed = $state.raw<CardAnswer['values']>();

	/** `around` runs before a saved card's data is loaded again; what it returns runs after. */
	constructor(
		readonly title: string,
		first: CardAnswer | null | undefined,
		private readonly around?: () => () => Promise<void> | void
	) {
		this.answer = first ?? undefined;
		this.typed = first?.values;
	}

	value(field: string, stored: number): string {
		const typed = this.typed?.[field];
		return typeof typed === 'string' ? typed : String(stored);
	}

	checked(field: string, stored: boolean): boolean {
		return this.typed ? this.typed[field] !== undefined : stored;
	}

	submit: SubmitFunction<CardAnswer, CardAnswer> = (input) => {
		if (this.busy) return input.cancel();
		this.busy = true;
		const failed = savedAs('')(input);
		return async (done) => {
			const { result, update } = done;
			try {
				if (result.type === 'error') await (await failed)?.({ ...done, result });
				else if (result.type === 'redirect') await update();
				else await this.show(input.formElement, result.data, update);
			} finally {
				this.busy = false;
			}
		};
	};

	private async show(
		form: HTMLFormElement,
		answer: CardAnswer | undefined,
		update: (o: { reset: boolean; refreshAll?: boolean }) => Promise<void>
	): Promise<void> {
		if (answer?.saved) {
			const after = this.around?.();
			await update({ reset: false });
			this.typed = undefined;
			this.answer = undefined;
			await after?.();
			toast.dismiss();
			toast(`${this.title} saved`);
			return;
		}
		// A stale card needs the version that is stored now, or every further save is refused too.
		await update({ reset: false, refreshAll: answer?.stale !== undefined });
		if (answer?.stale) this.typed = undefined;
		if (answer?.filled) {
			for (const [name, value] of Object.entries(answer.values ?? {})) {
				const field = form.elements.namedItem(name);
				if (field instanceof HTMLInputElement) put(field, String(value));
			}
		}
		this.answer = answer;
	}
}
