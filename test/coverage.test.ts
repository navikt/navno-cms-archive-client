// node:test's test() returns a promise the runner tracks itself
/* oxlint-disable typescript/no-floating-promises */
//
// The tests of the requests that `coverage()` sends, without OpenSearch: the client gets a `fetch` of the test's own,
// which records each request and answers in the form that OpenSearch answered the same requests in on 2026-12-08. What
// `coverage()` returns for an archive is tested against a real OpenSearch, in `test/opensearch/coverage.test.ts`.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createCoverage } from '../src/coverage.ts';
import { createOpenSearch } from '../src/openSearch.ts';

const N = 'https://www.nav.no';

// The time of the first check, 1 January 2026 at 00:00 UTC
const START = Date.parse('2026-01-01T00:00:00.000Z');

// A made-up archive of pages with `status: page`, in the order of their checks: page n was checked n minutes after
// START, and was last seen at the URL that `urlOf` gives it. `urlCheck` gives the latest check of a URL.
type Pages = { count: number; urlOf: (n: number) => string; urlCheck: (url: string) => string };

const checkOf = (n: number) => new Date(START + n * 60_000).toISOString();

// The key of page n, which sorts as n does
const keyOf = (n: number) => `p${String(n).padStart(5, '0')}:no`;

// What OpenSearch answers for a search in an index that is not there
const INDEX_NOT_FOUND = {
	error: { type: 'index_not_found_exception', reason: 'no such index [ingestion-pages-v1]' },
	status: 404,
};

// The answers of OpenSearch to the searches of `coverage()`, by the index and the body of the search: the oldest
// snapshot, the pages of a round after its `search_after`, and the checks of the URLs. With `urlChecksMissing`, the
// checks of the URLs get the answer for an index that is not there.
const answerOf = (
	path: string,
	body: Record<string, unknown>,
	pages: Pages,
	urlChecksMissing: boolean
): [number, unknown] => {
	if (path.startsWith('/ingestion-snapshots-v1/')) {
		const first = { value: 1_575_229_563_057, value_as_string: '2019-12-01T19:46:03.057Z' };
		return [200, { took: 0, aggregations: { first } }];
	}
	if ('aggs' in body) {
		if (urlChecksMissing) return [404, INDEX_NOT_FOUND];
		const urls = (body.query as { terms: { lastSeenUrl: string[] } }).terms.lastSeenUrl;
		const buckets = urls.map((url) => ({ key: url, lastCheck: { value_as_string: pages.urlCheck(url) } }));
		return [200, { took: 1, aggregations: { urls: { buckets } } }];
	}
	const after = body.search_after as [number, string] | undefined;
	const from = after === undefined ? 0 : Number(after[1].slice(1, 6)) + 1;
	const hits = Array.from({ length: Math.max(0, Math.min(Number(body.size), pages.count - from)) }, (_, index) => {
		const n = from + index;
		return {
			fields: { checkedAt: [checkOf(n)], lastSeenUrl: [pages.urlOf(n)] },
			sort: [START + n * 60_000, keyOf(n)],
		};
	});
	return [200, hits.length === 0 ? { took: 0 } : { took: 0, hits: { hits } }];
};

// Calls `coverage()` with a client whose `fetch` records the path with its query string and the body of each request,
// and answers from the made-up archive
const recordedCoverage = async (pages: Pages, { urlChecksMissing = false } = {}) => {
	const sent: { path: string; body: Record<string, unknown> }[] = [];
	const fetch: typeof globalThis.fetch = async (input, init) => {
		const url = new URL(input instanceof Request ? input.url : input);
		const body = (typeof init?.body === 'string' ? JSON.parse(init.body) : {}) as Record<string, unknown>;
		sent.push({ path: `${url.pathname}${url.search}`, body });
		const [status, answer] = answerOf(url.pathname, body, pages, urlChecksMissing);
		return new Response(JSON.stringify(answer), { status, headers: { 'content-type': 'application/json' } });
	};
	const openSearch = createOpenSearch({ url: 'http://opensearch.test', username: 'user', password: 'password', fetch });
	const coverage = await createCoverage(openSearch).coverage();
	return { coverage, sent };
};

// 102 pages. Pages 0 and 1 were last seen at /x, which was checked on 5 December as another page. Every other page n
// was last seen at /s<n>, which was checked at the check of the page.
const ONE_ROUND: Pages = {
	count: 102,
	urlOf: (n) => (n < 2 ? `${N}/x` : `${N}/s${n}`),
	urlCheck: (url) => (url === `${N}/x` ? '2026-12-05T01:30:00.000Z' : checkOf(Number(url.slice(`${N}/s`.length)))),
};

// The URLs of the first 100 pages of ONE_ROUND, each once
const URLS = [`${N}/x`, ...Array.from({ length: 98 }, (_, index) => `${N}/s${index + 2}`)];

test('sends three searches, each for the parts of the answer that it reads, and for no hits or count it does not read', async () => {
	const { coverage, sent } = await recordedCoverage(ONE_ROUND);

	assert.deepEqual(sent, [
		{
			path: '/ingestion-snapshots-v1/_search?filter_path=took,aggregations',
			body: { size: 0, track_total_hits: false, aggs: { first: { min: { field: 'capturedAt' } } } },
		},
		{
			path: '/ingestion-pages-v1/_search?filter_path=took,hits.hits.fields,hits.hits.sort',
			body: {
				size: 101,
				track_total_hits: false,
				query: { term: { status: 'page' } },
				sort: [{ checkedAt: 'asc' }, { key: 'asc' }],
				_source: false,
				docvalue_fields: ['lastSeenUrl', 'checkedAt'],
			},
		},
		{
			path: '/ingestion-pages-v1/_search?filter_path=took,aggregations.urls.buckets.key,aggregations.urls.buckets.lastCheck.value_as_string',
			body: {
				size: 0,
				track_total_hits: false,
				query: { terms: { lastSeenUrl: URLS } },
				aggs: {
					urls: { terms: { field: 'lastSeenUrl', size: 99 }, aggs: { lastCheck: { max: { field: 'checkedAt' } } } },
				},
			},
		},
	]);
	// /x was checked on 5 December, so the oldest check is the one of /s2. The 101st page was checked later.
	assert.deepEqual(coverage, { from: '2019-12-01T19:46:03.057Z', checkedSince: checkOf(2) });
});

test('asks once for a URL that two of the pages were last seen at, and not for the URL of the 101st page', async () => {
	const { sent } = await recordedCoverage(ONE_ROUND);

	// /x once, /s2 to /s99, and not /s100 or /s101
	assert.deepEqual(sent[2]?.body.query, { terms: { lastSeenUrl: URLS } });
});

test('counts each page with its own check when the index of the pages is not there for the checks of the URLs', async () => {
	const { coverage, sent } = await recordedCoverage(ONE_ROUND, { urlChecksMissing: true });

	assert.equal(sent.length, 3);
	// The oldest of the own checks of the first 100 pages, which is older than the check of the 101st
	assert.deepEqual(coverage, { from: '2019-12-01T19:46:03.057Z', checkedSince: checkOf(0) });
});

test('reads the next pages after the last page of a round, and stops after ten rounds', async () => {
	// Every page was last seen at a URL of its own that another page took over, and that was checked on 5 December
	const { coverage, sent } = await recordedCoverage({
		count: 5000,
		urlOf: (n) => `${N}/s${n}`,
		urlCheck: () => '2026-12-05T01:00:00.000Z',
	});

	// The oldest snapshot, and ten rounds of two searches
	assert.equal(sent.length, 21);
	const rounds = sent.filter(({ body }) => body.size === 101);
	assert.deepEqual(
		rounds.map(({ body }) => body.search_after),
		[
			undefined,
			...Array.from({ length: 9 }, (_, index) => [START + (index * 100 + 99) * 60_000, keyOf(index * 100 + 99)]),
		]
	);
	// After ten rounds, the check of the next page, the 1001st, which is older than every check of a URL
	assert.deepEqual(coverage, { from: '2019-12-01T19:46:03.057Z', checkedSince: checkOf(1000) });
});

test('keeps the oldest check of a URL of the rounds before, and stops when the next page was checked after it', async () => {
	// The URL of page 5 was checked 150 minutes after START, and every other URL on 5 December. The 101st page was
	// checked before that, so a second round is read. The 201st page was checked after it.
	const { coverage, sent } = await recordedCoverage({
		count: 5000,
		urlOf: (n) => `${N}/s${n}`,
		urlCheck: (url) => (url === `${N}/s5` ? checkOf(150) : '2026-12-05T01:00:00.000Z'),
	});

	assert.equal(sent.length, 5);
	assert.deepEqual(coverage, { from: '2019-12-01T19:46:03.057Z', checkedSince: checkOf(150) });
});
