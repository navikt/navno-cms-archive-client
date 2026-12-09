// node:test's test() returns a promise the runner tracks itself
/* oxlint-disable typescript/no-floating-promises */
//
// The tests of the reader of the archive, against a real OpenSearch: the one that OPEN_SEARCH_URI names. `pnpm
// test:opensearch` runs them against the OpenSearch on this machine. `pnpm test` doesn't run them.
//
// The tests store the sample archive in four indices of their own, with the prefix `viewer-test-`, and delete those
// indices when they are done. Each index is made with the mapping that the archive in the same OpenSearch has, so it
// has the fields that the ingester defines. `pnpm seed` makes that archive, so it has to have run first.
//
// The cases of `archiveCases.ts` run here and against the fake. The tests after them are of the four functions that
// only a real OpenSearch answers: each checks that `createArchive()` gives the reader the function, and the files of
// those functions have their own tests.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { createArchive } from '../../src/archive.ts';
import { describeArchive } from '../archiveCases.ts';
import { KEYS, sampleDocuments } from '../sampleArchive.ts';
import { deleteArchive, openSearchOptions, storeArchive } from './setUp.ts';

const PREFIX = 'viewer-test-';

before(() => storeArchive(PREFIX, sampleDocuments()));
after(() => deleteArchive(PREFIX));

describeArchive(`the reader of the archive, against OpenSearch at ${openSearchOptions.url}`, () =>
	createArchive({ ...openSearchOptions, indexPrefix: PREFIX })
);

test('searches the archive', async () => {
	const archive = createArchive({ ...openSearchOptions, indexPrefix: PREFIX });

	const result = await archive.search({ text: 'arbeidsevne' });

	// /aap has `arbeidsdager`, which OpenSearch indexes as `arbeidsdag`, and not as the `arbeidsevn` of `arbeidsevne`
	assert.equal(result.matchingPages, 1);
	assert.deepEqual(
		result.hits.map((hit) => hit.key),
		[KEYS.table]
	);
	const [hit] = result.hits;
	// Versions 1, 2 and 4 are pages, and version 3 is the removal
	assert.equal(hit?.matchingVersions, 3);
	assert.equal(hit?.version.number, 4);
	assert.equal(hit?.firstMatchAt, '2020-08-14T12:19:09.859Z');
});

test('filters on a period in the way the reader is made with', async () => {
	// In March 2022 the page that is removed now got its first version. /aap, the article and the table were on the
	// site then with versions from before.
	const query = { text: '', from: '2022-03-01', to: '2022-03-31' };
	const keysFound = async (periodFilter?: 'changed') => {
		const archive = createArchive({ ...openSearchOptions, indexPrefix: PREFIX, ...(periodFilter && { periodFilter }) });
		return (await archive.search(query)).hits.map((hit) => hit.key).toSorted();
	};

	assert.deepEqual(await keysFound(), [KEYS.aap, KEYS.article, KEYS.removed, KEYS.table].toSorted());
	assert.deepEqual(await keysFound('changed'), [KEYS.removed]);
});

test('lists the types and the languages of the archive', async () => {
	const archive = createArchive({ ...openSearchOptions, indexPrefix: PREFIX });

	// 52 versions in bokmål, and three in nynorsk: one of the page that redirects now, and two of the page that only the
	// ingester has stored. One version of the page that redirects to its own URL now is an article.
	assert.deepEqual(await archive.filterValues(), {
		types: ['no.nav.navno:content-page-with-sidemenus', 'no.nav.navno:main-article'],
		languages: ['no', 'nn'],
	});
});

test('opens a page by its URL', async () => {
	const archive = createArchive({ ...openSearchOptions, indexPrefix: PREFIX });

	assert.deepEqual(await archive.openByUrl({ url: 'www.nav.no/aap' }), { answer: 'page', key: KEYS.aap });
	assert.deepEqual(await archive.openByUrl({ url: 'https://www.nav.no/aap', on: '2020-03-01' }), {
		answer: 'before-first',
		key: KEYS.aap,
		on: '2020-03-01',
		first: { number: 1, capturedAt: '2021-05-10T11:03:55.468Z' },
		title: 'Arbeidsavklaringspenger (AAP) - nav.no',
	});
});

test('returns what the archive covers', async () => {
	const archive = createArchive({ ...openSearchOptions, indexPrefix: PREFIX });

	// The oldest snapshot is the article's. The table that is on the site was checked after /aap and the article.
	assert.deepEqual(await archive.coverage(), {
		from: '2019-12-01T19:46:03.057Z',
		checkedSince: '2026-12-05T01:11:00.000Z',
	});
});
