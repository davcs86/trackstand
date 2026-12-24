import type { SaveFailure } from '@hom3lab/tenant-kit-ui';

/** What an alert says of a write that did not happen, and the step it offers, if there is one. */
export type Told = Pick<SaveFailure, 'title' | 'sentence' | 'offer'>;
