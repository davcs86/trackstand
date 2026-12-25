import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';

// DESIGN 9.6: the apostrophes and quotation marks of a sentence are typographic. The kit words its own files.
const SRC = join(import.meta.dirname, '../src');
const STRAIGHT = /[A-Za-z]'[A-Za-z]|\}'s\b|[a-z] "[A-Z][a-z]+ [a-z]+"/;
const COMMENT = /\/\*[\s\S]*?\*\/|<!--[\s\S]*?-->|(^|\s)\/\/.*$/gm;

test('no sentence in the source has a straight apostrophe or quotation mark', () => {
	const files = readdirSync(SRC, { recursive: true, encoding: 'utf8' }).filter((f) => /\.(ts|svelte|html)$/.test(f));
	const found = files.flatMap((file) => {
		const text = readFileSync(join(SRC, file), 'utf8');
		if (/tenantkit: generated|Code generated|@generated/.test(text.slice(0, 300))) return [];
		const lines = text.replace(COMMENT, '').split('\n');
		return lines.flatMap((line) => (STRAIGHT.test(line) ? [`${file}: ${line.trim()}`] : []));
	});
	expect(files.length).toBeGreaterThan(50);
	expect(found).toEqual([]);
});
