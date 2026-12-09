// node:test's test() returns a promise the runner tracks itself
/* oxlint-disable typescript/no-floating-promises */
//
// The tests of an archive whose URLs have another origin than https://www.nav.no, against a real OpenSearch: the one
// that OPEN_SEARCH_URI names. They store two pages with URLs on https://www.ekstern.dev.nav.no, as the replay in dev
// stores them, in four indices of their own, with the prefix `viewer-test-origin-`, and delete those indices when they
// are done. `pnpm seed` has to have run first, because the indices are made with the mappings of the local archive.
//
// Found in the viewer in dev on 2026-12-09: every URL in the archive there starts with https://www.ekstern.dev.nav.no,
// and `openByUrl()` answered `never` for every URL, and the filter `urlPrefix` found no page.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { createArchive } from '../../src/archive.ts';
import { createUrlLookup } from '../../src/openByUrl.ts';
import { createOpenSearch } from '../../src/openSearch.ts';
import { createSearch } from '../../src/search.ts';
import { documentsOf, pageSnapshot } from '../sampleArchive.ts';
import { deleteArchive, openSearchOptions, storeArchive } from './setUp.ts';

const PREFIX = 'viewer-test-origin-';
const DEV = 'https://www.ekstern.dev.nav.no';

// Two pages that have the word `opprinnelse`, each with one snapshot on the origin in dev
const AAP = 'd0000000-0000-4000-8000-000000000001:no';
const ARBEID = 'd0000000-0000-4000-8000-000000000002:no';

const devPage = (key: string, path: string, title: string) =>
	pageSnapshot({
		key,
		number: 1,
		capturedAt: '2025-03-01T08:00:00.000Z',
		cause: 'replay',
		url: `${DEV}${path}`,
		title,
		body: `<h1>${title}</h1><p>Opprinnelse</p>`,
	});

before(() =>
	storeArchive(
		PREFIX,
		documentsOf([
			{ snapshots: [devPage(AAP, '/aap', 'Arbeidsavklaringspenger (AAP) - nav.no')] },
			{ snapshots: [devPage(ARBEID, '/no/person/arbeid', 'Arbeid - nav.no')] },
		])
	)
);
after(() => deleteArchive(PREFIX));

const options = { ...openSearchOptions, indexPrefix: PREFIX };

// The keys of the hits of a search, sorted
const keysOf = async (archive: ReturnType<typeof createArchive>, urlPrefix: string) =>
	(await archive.search({ text: 'opprinnelse', urlPrefix })).hits.map((hit) => hit.key).sort();

test('opens the page of a URL on nav.no, and of a URL on the origin, with the origin of the archive', async () => {
	const archive = createArchive({ ...options, siteOrigin: DEV });

	const urls = ['/aap', 'www.nav.no/aap', 'nav.no/aap/', `${DEV}/aap`, 'http://www.ekstern.dev.nav.no/aap#hvem'];
	const answers = await Promise.all(urls.map((url) => archive.openByUrl({ url })));

	assert.deepEqual(
		answers,
		urls.map(() => ({ answer: 'page', key: AAP }))
	);
	assert.deepEqual(await archive.openByUrl({ url: 'www.nav.no/aap', on: '2026-01-01' }), {
		answer: 'page',
		key: AAP,
		on: '2026-01-01',
	});
	assert.deepEqual(await archive.openByUrl({ url: 'www.ansatt.dev.nav.no/aap' }), { answer: 'never' });
});

test('answers never for every URL of the archive when it is read without its origin', async () => {
	const archive = createArchive(options);

	const urls = ['/aap', 'www.nav.no/aap', `${DEV}/aap`];
	const answers = await Promise.all(urls.map((url) => archive.openByUrl({ url })));

	assert.deepEqual(
		answers,
		urls.map(() => ({ answer: 'never' }))
	);
});

test('filters on the start of a URL on nav.no, and on the origin, with the origin of the archive', async () => {
	const archive = createArchive({ ...options, siteOrigin: DEV });

	assert.deepEqual(await keysOf(archive, 'www.nav.no/no/'), [ARBEID]);
	assert.deepEqual(await keysOf(archive, `${DEV}/no/`), [ARBEID]);
	assert.deepEqual(await keysOf(archive, '/aap'), [AAP]);
	// The whole site is no filter
	assert.deepEqual(await keysOf(archive, 'www.ekstern.dev.nav.no'), [AAP, ARBEID]);
});

test('finds no page by the start of a URL on nav.no when it is read without its origin', async () => {
	const archive = createArchive(options);

	assert.deepEqual(await keysOf(archive, 'www.nav.no/no/'), []);
	assert.deepEqual(await keysOf(archive, '/aap'), []);
});

test('reads the URLs on the origin that createUrlLookup() and createSearch() are given', async () => {
	const openSearch = createOpenSearch(options);
	const { openByUrl } = createUrlLookup(openSearch, createArchive(options), { siteOrigin: DEV });
	const { search } = createSearch(openSearch, { siteOrigin: DEV });

	assert.deepEqual(await openByUrl({ url: 'www.nav.no/aap' }), { answer: 'page', key: AAP });
	assert.deepEqual(
		(await search({ text: 'opprinnelse', urlPrefix: 'www.nav.no/no/' })).hits.map((hit) => hit.key),
		[ARBEID]
	);
});
