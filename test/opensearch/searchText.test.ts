// node:test's test() returns a promise the runner tracks itself
/* oxlint-disable typescript/no-floating-promises */
// The test of where `parseSearchText()` splits a word, against a real OpenSearch: wherever the viewer splits, the
// standard analysis of the field `text` has to split too. Where the viewer splits a word that the index has as one, a
// page that has only that word is not found.
//
// The test makes the four indices of the archive with the prefix `viewer-test-search-text-`, without documents, and
// deletes them when it is done. `_analyze` needs an index with the fields of the archive.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { parseSearchText } from '../../src/searchText.ts';
import { deleteArchive, openSearchOptions, storeArchive } from './setUp.ts';

const PREFIX = 'viewer-test-search-text-';

// The three places a sign is tried in: between two letters, between two digits, and between a letter and a digit
const CONTEXTS = [
	['ab', 'cd'],
	['12', '34'],
	['ab', '12'],
] as const;

// The characters that the parser of the ingester changes in the text of a page before it is stored: it normalizes the
// text to NFC, removes the characters that are never visible, and writes a normal space for a no-break space
// (`normalizeCharacters()` in its `src/parser/text.ts`). The index has the text as it is then.
const asStored = (text: string) => text.normalize('NFC').replaceAll(/[­​-‍⁠﻿]/gu, '').replaceAll(/[   ]/gu, ' ');

// The most texts in one request. Each text gives OpenSearch at most three tokens, and it takes 10 000 in one request
// (`index.analyze.max_token_count`).
const TEXTS_PER_REQUEST = 3000;

type Token = { start_offset: number; end_offset: number };

const authorization = `Basic ${Buffer.from(`${openSearchOptions.username}:${openSearchOptions.password}`).toString('base64')}`;

// Asks OpenSearch how the field `text` splits each text, in one request: the texts with a space between them. Returns,
// for each text, whether a token of OpenSearch has the character before the sign and the character after it, which
// is where the sign starts at `signAt` and has the length `signLength`.
const keptWhole = async (texts: { text: string; signAt: number; signLength: number }[]) => {
	const response = await fetch(new URL(`/${PREFIX}ingestion-snapshots-v1/_analyze`, openSearchOptions.url), {
		method: 'POST',
		headers: { authorization, 'content-type': 'application/json' },
		body: JSON.stringify({ field: 'text', text: texts.map(({ text }) => text).join(' ') }),
	});
	const { tokens } = (await response.json()) as { tokens: Token[] };
	let offset = 0;
	let next = 0;
	return texts.map(({ text, signAt, signLength }) => {
		const lastBefore = offset + signAt - 1;
		const afterSign = offset + signAt + signLength;
		offset += text.length + 1;
		// The tokens are in the order of the text
		while (next < tokens.length && (tokens[next]?.end_offset ?? 0) <= lastBefore) next++;
		for (let index = next; index < tokens.length && (tokens[index]?.start_offset ?? 0) <= lastBefore; index++) {
			if ((tokens[index]?.end_offset ?? 0) > afterSign) return true;
		}
		return false;
	});
};

before(() => storeArchive(PREFIX, {}));

after(() => deleteArchive(PREFIX));

test('splits a word only where OpenSearch splits it, for every character of the Basic Multilingual Plane', async () => {
	// Every character from U+0020, without the surrogates and the private use area, in each of the three places, where
	// `parseSearchText()` splits the text
	const texts: { code: number; text: string; signAt: number; signLength: number }[] = [];
	for (let code = 0x20; code <= 0xffff; code++) {
		if (code >= 0xd800 && code <= 0xf8ff) continue;
		const sign = String.fromCharCode(code);
		for (const [start, end] of CONTEXTS) {
			if (parseSearchText(`${start}${sign}${end}`).words.length === 1) continue;
			const stored = asStored(sign);
			texts.push({ code, text: `${start}${stored}${end}`, signAt: start.length, signLength: stored.length });
		}
	}
	const requests = Array.from({ length: Math.ceil(texts.length / TEXTS_PER_REQUEST) }, (_, index) =>
		texts.slice(index * TEXTS_PER_REQUEST, (index + 1) * TEXTS_PER_REQUEST)
	);
	// One request at a time: the thread pool of `_analyze` in the OpenSearch on this machine has one thread, and a
	// queue of 16
	const kept: string[] = [];
	for (const chunk of requests) {
		// oxlint-disable-next-line no-await-in-loop -- one request at a time
		const whole = await keptWhole(chunk);
		for (const [index, { code, text }] of chunk.entries()) {
			if (whole[index]) kept.push(`U+${code.toString(16).toUpperCase().padStart(4, '0')} in ${text}`);
		}
	}

	// 17 277 texts on 2026-12-08: the test has to have tried them
	assert.ok(texts.length > 15_000, String(texts.length));
	assert.deepEqual(kept, []);
});
