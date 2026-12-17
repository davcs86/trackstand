// True while a ride is recording or paused on this page: the shell defers its sign-in link (design § 3 "Session").
import { writable } from 'svelte/store';

export const rideActive = writable(false);
