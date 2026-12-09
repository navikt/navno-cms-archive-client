// node:test's test() returns a promise the runner tracks itself
/* oxlint-disable typescript/no-floating-promises */
//
// The tests of `openByUrl()`, against a real OpenSearch: the one that OPEN_SEARCH_URI names. They store the archive of
// `urlArchive.ts` in four indices of their own, with the prefix `viewer-test-url-`, and delete those indices when they
// are done. `pnpm seed` has to have run first, because the indices are made with the mappings of the local archive.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { createArchive } from '../../src/archive.ts';
import { createUrlLookup } from '../../src/openByUrl.ts';
import { createOpenSearch } from '../../src/openSearch.ts';
import { deleteArchive, openSearchOptions, storeArchive } from './setUp.ts';
import { N, TITLES, urlDocuments } from './urlArchive.ts';

const PREFIX = 'viewer-test-url-';
// A prefix that no index has
const NO_INDEX = 'viewer-test-url-none-';

// Makes `openByUrl()` with a client and a reader that record each request they send: in `requests` the method and the
// path, and in `sent` the path with its query string, and the body
const lookUp = () => {
	const requests: string[] = [];
	const sent: { path: string; body: unknown }[] = [];
	const recording: typeof fetch = (input, init) => {
		const url = new URL(input instanceof Request ? input.url : input);
		requests.push(`${init?.method ?? 'GET'} ${url.pathname}`);
		sent.push({
			path: `${url.pathname}${url.search}`,
			body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined,
		});
		return fetch(input, init);
	};
	const options = { ...openSearchOptions, indexPrefix: PREFIX, fetch: recording };
	const { openByUrl } = createUrlLookup(createOpenSearch(options), createArchive(options));
	return { openByUrl, requests, sent };
};

// Makes `openByUrl()` with a client that sends the searches in one index of the archive to an index that is not there,
// so OpenSearch answers as it does when that index is not made. The reader reads the archive as it is.
const lookUpWithout = (index: 'ingestion-snapshots-v1' | 'ingestion-pages-v1') => {
	const withoutIndex: typeof fetch = (input, init) => {
		const url = new URL(input instanceof Request ? input.url : input);
		url.pathname = url.pathname.replace(`/${PREFIX}${index}/`, `/${NO_INDEX}${index}/`);
		return fetch(url, init);
	};
	const options = { ...openSearchOptions, indexPrefix: PREFIX };
	return createUrlLookup(createOpenSearch({ ...options, fetch: withoutIndex }), createArchive(options));
};

before(() => storeArchive(PREFIX, urlDocuments()));
after(() => deleteArchive(PREFIX));

test('opens the page that has the URL now', async () => {
	const { openByUrl, requests } = lookUp();

	assert.deepEqual(await openByUrl({ url: `${N}/ny` }), { answer: 'page', key: 'c:no' });
	// Two searches, and the document and the versions of the one page
	assert.equal(requests.length, 4);
	assert.deepEqual(await openByUrl({ url: `${N}/ny`, on: '2026-11-27' }), {
		answer: 'page',
		key: 'c:no',
		on: '2026-11-27',
	});
});

test('opens the page that had the URL on the date, when another page has it now', async () => {
	const { openByUrl, requests } = lookUp();

	assert.deepEqual(await openByUrl({ url: `${N}/x`, on: '2021-06-01' }), {
		answer: 'page',
		key: 'a:no',
		on: '2021-06-01',
	});
	assert.deepEqual(await openByUrl({ url: `${N}/x`, on: '2023-01-10' }), {
		answer: 'page',
		key: 'b:no',
		on: '2023-01-10',
	});
	// Each page is found by both searches, and read once: two searches and four reads for each call
	assert.equal(requests.length, 12);
});

test('opens a page on a date when it was removed', async () => {
	const { openByUrl } = lookUp();

	assert.deepEqual(await openByUrl({ url: `${N}/fjernet`, on: '2024-01-01' }), {
		answer: 'page',
		key: 'f:no',
		on: '2024-01-01',
	});
	assert.deepEqual(await openByUrl({ url: `${N}/x`, on: '2022-09-01' }), {
		answer: 'page',
		key: 'a:no',
		on: '2022-09-01',
	});
});

test('opens a page on a date when its URL redirected', async () => {
	const { openByUrl } = lookUp();

	assert.deepEqual(await openByUrl({ url: `${N}/e`, on: '2025-01-01' }), {
		answer: 'page',
		key: 'e:no',
		on: '2025-01-01',
	});
});

test('answers that the URL has never been a page', async () => {
	const { openByUrl } = lookUp();

	assert.deepEqual(await openByUrl({ url: `${N}/finnes-ikke`, on: '2026-11-27' }), { answer: 'never' });
	assert.deepEqual(await openByUrl({ url: `${N}/finnes-ikke` }), { answer: 'never' });
	// A redirect goes to `N/f`, and no page has had that URL
	assert.deepEqual(await openByUrl({ url: `${N}/f` }), { answer: 'never' });
});

test('answers that a text that is not a URL on nav.no has never been a page, and sends no request', async () => {
	const { openByUrl, requests } = lookUp();

	assert.deepEqual(await openByUrl({ url: 'x', on: '2021-06-01' }), { answer: 'never' });
	assert.deepEqual(await openByUrl({ url: 'https://example.com/x' }), { answer: 'never' });
	assert.deepEqual(requests, []);
});

test('answers that the date is before the first version, with the title and the first version', async () => {
	const { openByUrl, requests } = lookUp();

	assert.deepEqual(await openByUrl({ url: `${N}/ny`, on: '2019-01-01' }), {
		answer: 'before-first',
		key: 'c:no',
		on: '2019-01-01',
		first: { number: 1, capturedAt: '2020-03-01T08:00:00.000Z' },
		title: TITLES.c,
	});
	// The title is in the document of the page, so it takes no request of its own
	assert.equal(requests.length, 4);
});

test('answers that the page had the URL until a time, with its title and its URL now', async () => {
	const { openByUrl } = lookUp();

	assert.deepEqual(await openByUrl({ url: `${N}/gammel`, on: '2026-11-27' }), {
		answer: 'other-url',
		key: 'c:no',
		on: '2026-11-27',
		urlOnDate: `${N}/ny`,
		urlNow: `${N}/ny`,
		until: '2024-02-04T08:00:00.000Z',
		title: TITLES.c,
	});
});

test('answers that the page got the URL after the date', async () => {
	const { openByUrl } = lookUp();

	assert.deepEqual(await openByUrl({ url: `${N}/ny`, on: '2021-06-01' }), {
		answer: 'other-url',
		key: 'c:no',
		on: '2021-06-01',
		urlOnDate: `${N}/gammel`,
		urlNow: `${N}/ny`,
		since: '2024-02-04T08:00:00.000Z',
		title: TITLES.c,
	});
});

test('finds a page by the URL it was last seen at, which no snapshot has', async () => {
	const { openByUrl } = lookUp();

	assert.deepEqual(await openByUrl({ url: `${N}/d-ny`, on: '2026-11-27' }), {
		answer: 'page',
		key: 'd:no',
		on: '2026-11-27',
	});
	assert.deepEqual(await openByUrl({ url: `${N}/d-ny` }), { answer: 'page', key: 'd:no' });
	// Also when the URL has a query string that the page never had
	assert.deepEqual(await openByUrl({ url: `${N}/d-ny?utm_source=y` }), { answer: 'page', key: 'd:no' });
});

test('opens the newest version when there is no date', async () => {
	const { openByUrl } = lookUp();

	assert.deepEqual(await openByUrl({ url: `${N}/x` }), { answer: 'page', key: 'b:no' });
	assert.deepEqual(await openByUrl({ url: `${N}/gammel` }), { answer: 'page', key: 'c:no' });
});

test('reads the URL as the user typed it', async () => {
	const { openByUrl } = lookUp();
	const typed = ['nav.no/x', '/x', 'http://www.nav.no/x/', 'https://www.nav.no/x#hvem', `${N}/x?utm_source=y`];

	const answers = await Promise.all(typed.map((url) => openByUrl({ url, on: '2021-06-01' })));
	for (const [index, answer] of answers.entries()) {
		assert.deepEqual(answer, { answer: 'page', key: 'a:no', on: '2021-06-01' }, typed[index]);
	}
	// Only the snapshots of `c:no` have this URL without the query string: the page was last seen at another URL
	assert.deepEqual(await openByUrl({ url: `${N}/gammel?utm_source=y`, on: '2020-06-01' }), {
		answer: 'page',
		key: 'c:no',
		on: '2020-06-01',
	});
});

test('has the title that a page that is removed now had last', async () => {
	const { openByUrl, requests } = lookUp();

	assert.deepEqual(await openByUrl({ url: `${N}/fjernet`, on: '2020-01-01' }), {
		answer: 'before-first',
		key: 'f:no',
		on: '2020-01-01',
		first: { number: 1, capturedAt: '2021-02-01T08:00:00.000Z' },
		title: TITLES.f,
	});
	// The document of a page that is removed now has no title, so the title takes one more request
	assert.equal(requests.length, 5);
	assert.deepEqual(await openByUrl({ url: `${N}/x`, on: '2019-06-01' }), {
		answer: 'before-first',
		key: 'a:no',
		on: '2019-06-01',
		first: { number: 1, capturedAt: '2020-01-10T08:00:00.000Z' },
		title: TITLES.a,
	});
});

test('has no title for a page that has never been a page in the archive', async () => {
	const { openByUrl } = lookUp();

	assert.deepEqual(await openByUrl({ url: `${N}/bare-fjernet`, on: '2020-01-01' }), {
		answer: 'before-first',
		key: 'h:no',
		on: '2020-01-01',
		first: { number: 1, capturedAt: '2022-01-01T08:00:00.000Z' },
	});
});

test('leaves out a page that has snapshots and no document', async () => {
	const { openByUrl } = lookUp();

	assert.deepEqual(await openByUrl({ url: `${N}/uten-side` }), { answer: 'never' });
	assert.deepEqual(await openByUrl({ url: `${N}/uten-side`, on: '2026-11-27' }), { answer: 'never' });
});

test('opens the page that was last checked at the URL, over a page that was removed from it before', async () => {
	const { openByUrl } = lookUp();

	assert.deepEqual(await openByUrl({ url: 'www.nav.no/flyttet-til' }), { answer: 'page', key: 'q:no' });
	assert.deepEqual(await openByUrl({ url: 'www.nav.no/flyttet-til', on: '2026-12-06' }), {
		answer: 'page',
		key: 'q:no',
		on: '2026-12-06',
	});
	// `q:no` was checked at the URL after 4 December ended, and `p:no` was removed from it on that date
	assert.deepEqual(await openByUrl({ url: 'www.nav.no/flyttet-til', on: '2026-12-04' }), {
		answer: 'page',
		key: 'p:no',
		on: '2026-12-04',
	});
	assert.deepEqual(await openByUrl({ url: 'www.nav.no/flyttet-til', on: '2021-06-01' }), {
		answer: 'page',
		key: 'p:no',
		on: '2021-06-01',
	});
});

test('opens the page that has had the URL with its query string, over one that has had it without', async () => {
	const { openByUrl } = lookUp();

	assert.deepEqual(await openByUrl({ url: `${N}/sok?ord=aap` }), { answer: 'page', key: 'path:/sok?ord=aap' });
	assert.deepEqual(await openByUrl({ url: `${N}/sok?ord=aap`, on: '2025-06-01' }), {
		answer: 'page',
		key: 'path:/sok?ord=aap',
		on: '2025-06-01',
	});
	assert.deepEqual(await openByUrl({ url: `${N}/sok?ord=dagpenger` }), { answer: 'page', key: 'path:/sok' });
});

test('opens the page on a date when it was removed, and not the URL it had later', async () => {
	const { openByUrl } = lookUp();

	assert.deepEqual(await openByUrl({ url: `${N}/r-ny`, on: '2022-06-01' }), {
		answer: 'page',
		key: 'r:no',
		on: '2022-06-01',
	});
});

test('finds three pages that have had one URL', async () => {
	const { openByUrl } = lookUp();

	// `t3:no` had the URL last. It has fewer snapshots with the URL than the other two, and was last seen at another
	// URL, so a limit of two pages would leave it out.
	assert.deepEqual(await openByUrl({ url: `${N}/tre` }), { answer: 'page', key: 't3:no' });
});

test('asks for the parts of each answer that it reads, and for no count of the hits', async () => {
	const { openByUrl, sent } = lookUp();

	await openByUrl({ url: `${N}/finnes-ikke` });
	const urls = [`${N}/finnes-ikke`];
	assert.deepEqual(
		sent.toSorted((one, other) => one.path.localeCompare(other.path)),
		[
			{
				path: `/${PREFIX}ingestion-pages-v1/_search?filter_path=took,hits.hits.fields`,
				body: {
					size: 100,
					track_total_hits: false,
					query: { terms: { lastSeenUrl: urls } },
					_source: false,
					docvalue_fields: ['key', 'checkedAt'],
				},
			},
			{
				path: `/${PREFIX}ingestion-snapshots-v1/_search?filter_path=took,aggregations.pages.buckets.key`,
				body: {
					size: 0,
					track_total_hits: false,
					query: { terms: { url: urls } },
					aggs: { pages: { terms: { field: 'key', size: 100 } } },
				},
			},
		]
	);
});

test('sends two requests for a URL that no page has had', async () => {
	const { openByUrl, requests } = lookUp();

	await openByUrl({ url: `${N}/finnes-ikke`, on: '2026-11-27' });
	assert.deepEqual(requests.toSorted(), [
		`POST /${PREFIX}ingestion-pages-v1/_search`,
		`POST /${PREFIX}ingestion-snapshots-v1/_search`,
	]);
});

test('throws for a date that is not a date, and sends no request', async () => {
	const { openByUrl, requests } = lookUp();

	await assert.rejects(openByUrl({ url: `${N}/x`, on: '2023-02-30' }), {
		name: 'RangeError',
		message: 'Not a date written as yyyy-mm-dd: 2023-02-30',
	});
	await assert.rejects(openByUrl({ url: `${N}/finnes-ikke`, on: '2023-02-30' }), RangeError);
	await assert.rejects(openByUrl({ url: `${N}/finnes-ikke`, on: '27.11.2026' }), RangeError);
	assert.deepEqual(requests, []);
});

test('has the title of the page of the answer, when another page that has had the URL is found first', async () => {
	const { openByUrl } = lookUp();

	// `u1:no` has more snapshots with the URL, so the search finds it first
	assert.deepEqual(await openByUrl({ url: `${N}/to-sider`, on: '2019-06-01' }), {
		answer: 'before-first',
		key: 'u2:no',
		on: '2019-06-01',
		first: { number: 1, capturedAt: '2022-01-01T08:00:00.000Z' },
		title: TITLES.u2,
	});
});

test('finds a page by the URL it was last seen at when the index of the snapshots is not there', async () => {
	assert.deepEqual(await lookUpWithout('ingestion-snapshots-v1').openByUrl({ url: `${N}/d-ny` }), {
		answer: 'page',
		key: 'd:no',
	});
});

test('finds a page by its snapshots when the index of the pages is not there', async () => {
	assert.deepEqual(await lookUpWithout('ingestion-pages-v1').openByUrl({ url: `${N}/gammel` }), {
		answer: 'page',
		key: 'c:no',
	});
});

test('answers that the URL has never been a page when the indices are not there', async () => {
	const options = { ...openSearchOptions, indexPrefix: NO_INDEX };
	const { openByUrl } = createUrlLookup(createOpenSearch(options), createArchive(options));

	assert.deepEqual(await openByUrl({ url: `${N}/x` }), { answer: 'never' });
});
