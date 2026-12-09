// node:test's test() returns a promise the runner tracks itself
/* oxlint-disable typescript/no-floating-promises */
//
// The tests of the requests that `search()` and `filterValues()` send, without OpenSearch: the client gets a `fetch` of
// the test's own, which records each request and answers in the form that OpenSearch answered the same requests in on
// 2026-12-08. What the search finds is tested against a real OpenSearch, in `test/opensearch/search.test.ts`. These
// tests are for what that archive can't show: the parts of a request that change only the size of the answer, the
// time that only `pnpm measure` reads, an answer that only a larger archive gets, and the messages of the errors.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as s from '@itsy/speck';
import { createOpenSearch } from '../src/openSearch.ts';
import { createSearch, type PeriodFilter } from '../src/search.ts';

const KEY = 'aaaa:no';

// The answers of OpenSearch to the requests of a search for one page, `aaaa:no`, which has three snapshots, by the
// filter path of each request, or by its path for `_mget`. Each can be changed by a test.
const defaultAnswers = (): Record<string, unknown> => ({
	keys: { took: 1, aggregations: { keys: { buckets: [{ key: KEY }, { key: 'bbbb:no' }], sum_other_doc_count: 0 } } },
	newest: {
		took: 0,
		aggregations: { pages: { buckets: [{ key: KEY, newest: { value: 1 } }], sum_other_doc_count: 0 } },
	},
	byKey: {
		took: 1,
		hits: { hits: [{ fields: { key: [KEY] } }] },
		aggregations: { byKey: { sum_other_doc_count: 0 }, pages: { count: 1 } },
	},
	matching: {
		took: 0,
		aggregations: {
			matching: {
				buckets: [
					{
						key: KEY,
						doc_count: 1,
						oldest: { hits: { hits: [{ fields: { capturedAt: ['2026-11-12T08:00:00.000Z'] } }] } },
						newest: {
							hits: {
								hits: [
									{
										_source: { title: 'Dagpenger - nav.no' },
										fields: {
											number: [2],
											capturedAt: ['2026-11-12T08:00:00.000Z'],
											url: ['https://www.nav.no/dagpenger'],
											lang: ['no'],
											'meta.type': ['no.nav.navno:content-page-with-sidemenus'],
										},
										highlight: { text: ['Om dagpenger.'] },
									},
								],
							},
						},
					},
				],
			},
		},
	},
	mget: {
		docs: [
			{
				_index: 'ingestion-pages-v1',
				_id: KEY,
				found: true,
				_source: {
					status: 'page',
					number: 3,
					capturedAt: '2026-11-25T08:00:00.000Z',
					lastSeenUrl: 'https://www.nav.no/dagpenger',
				},
			},
			{
				_index: 'ingestion-snapshots-v1',
				_id: `${KEY}:3`,
				found: true,
				_source: { capturedAt: '2026-11-25T08:00:00.000Z' },
			},
		],
	},
	filterValues: {
		took: 0,
		aggregations: {
			types: { buckets: [{ key: 'no.nav.navno:content-page-with-sidemenus' }] },
			languages: { buckets: [{ key: 'no' }] },
		},
	},
});

// The name of the answer to a request, from the part of its filter path that only that request has, or from its path
// for `_mget`
const ANSWER_NAMES = {
	keys: 'aggregations.keys',
	newest: 'aggregations.pages.buckets',
	byKey: 'aggregations.byKey',
	matching: 'aggregations.matching',
	filterValues: 'aggregations.types',
};

const answerNameOf = (url: URL) => {
	if (url.pathname === '/_mget') return 'mget';
	const filterPath = url.searchParams.get('filter_path') ?? '';
	const name = Object.entries(ANSWER_NAMES).find(([, part]) => filterPath.includes(part))?.[0];
	if (name === undefined) throw new Error(`No answer for ${url.pathname}${url.search}`);
	return name;
};

// Makes the search with a client whose `fetch` records the path with its query string and the body of each request,
// and answers with `answers`. Without `periodFilter` and `siteOrigin`, the search is made without options.
const recordedSearch = ({
	periodFilter,
	siteOrigin,
	change,
}: { periodFilter?: PeriodFilter; siteOrigin?: string; change?: (answers: Record<string, unknown>) => void } = {}) => {
	const answers = defaultAnswers();
	change?.(answers);
	const sent: { path: string; body: unknown }[] = [];
	const fetch: typeof globalThis.fetch = async (input, init) => {
		const url = new URL(input instanceof Request ? input.url : input);
		sent.push({
			path: `${url.pathname}${url.search}`,
			body: typeof init?.body === 'string' ? (JSON.parse(init.body) as unknown) : undefined,
		});
		return Response.json(answers[answerNameOf(url)]);
	};
	const openSearch = createOpenSearch({ url: 'http://opensearch.test', username: 'user', password: 'password', fetch });
	const options = { ...(periodFilter ? { periodFilter } : {}), ...(siteOrigin ? { siteOrigin } : {}) };
	return { ...(periodFilter || siteOrigin ? createSearch(openSearch, options) : createSearch(openSearch)), sent };
};

// The period from 10 to 20 November 2026 in Norway
const PERIOD = { from: '2026-11-10', to: '2026-11-20' };
const START = '2026-11-09T23:00:00.000Z';
const END = '2026-11-20T23:00:00.000Z';

// The query of a search for `dagpenger`
const DAGPENGER = {
	multi_match: {
		query: 'dagpenger',
		fields: ['title^3', 'title.norwegian^3', 'text', 'text.norwegian'],
		operator: 'and',
	},
};

test('sends each request with the parts of the answer that it reads, and the time that OpenSearch took', async () => {
	// Made without options, so in the way `on-site`
	const { search, sent } = recordedSearch();
	const result = await search({ text: 'dagpenger', ...PERIOD, statuses: ['page', 'gone'] });

	assert.deepEqual(
		sent.map(({ path }) => path),
		[
			'/ingestion-pages-v1/_search?filter_path=took,aggregations.keys.buckets.key,aggregations.keys.sum_other_doc_count',
			'/ingestion-snapshots-v1/_search?filter_path=took,aggregations.pages.buckets.key,aggregations.pages.buckets.newest.value,aggregations.pages.sum_other_doc_count',
			// The buckets of `byKey`, one for each page that matches, are left out
			'/ingestion-snapshots-v1/_search?filter_path=took,hits.hits.fields,aggregations.pages.count,aggregations.byKey.sum_other_doc_count',
			'/ingestion-snapshots-v1/_search?filter_path=took,aggregations.matching.buckets.key,aggregations.matching.buckets.doc_count,aggregations.matching.buckets.newest.hits.hits._source,aggregations.matching.buckets.newest.hits.hits.fields,aggregations.matching.buckets.newest.hits.hits.highlight,aggregations.matching.buckets.oldest.hits.hits.fields',
			'/_mget',
		]
	);
	assert.deepEqual(result.hits[0]?.version, {
		number: 2,
		capturedAt: '2026-11-12T08:00:00.000Z',
		until: '2026-11-25T08:00:00.000Z',
	});
});

test('asks for only the fields of the page today, and only the time of the snapshot after the shown version', async () => {
	const { search, sent } = recordedSearch();
	await search({ text: 'dagpenger' });

	assert.deepEqual(sent.at(-1), {
		path: '/_mget',
		body: {
			docs: [
				{
					_index: 'ingestion-pages-v1',
					_id: KEY,
					_source: ['status', 'number', 'capturedAt', 'lastSeenUrl', 'location'],
				},
				{ _index: 'ingestion-snapshots-v1', _id: `${KEY}:3`, _source: ['capturedAt'] },
			],
		},
	});
});

test('asks for the filter values with the parts of the answer that it reads, and the time that OpenSearch took', async () => {
	const { filterValues, sent } = recordedSearch();

	assert.deepEqual(await filterValues(), { types: ['no.nav.navno:content-page-with-sidemenus'], languages: ['no'] });
	assert.deepEqual(
		sent.map(({ path }) => path),
		[
			'/ingestion-snapshots-v1/_search?filter_path=took,aggregations.types.buckets.key,aggregations.languages.buckets.key',
		]
	);
});

test('asks for the versions that started in the period, and only for them, in the way changed', async () => {
	const { search, sent } = recordedSearch({ periodFilter: 'changed' });
	await search({ text: 'dagpenger', ...PERIOD });

	const period = { range: { capturedAt: { gte: START, lt: END } } };
	assert.deepEqual(
		sent.map(({ body }) => (body as { query?: { bool: unknown } }).query?.bool),
		[
			{ must: [DAGPENGER], filter: [{ term: { status: 'page' } }, period] },
			{ must: [DAGPENGER], filter: [{ term: { status: 'page' } }, { terms: { key: [KEY] } }, period] },
			undefined,
		]
	);
});

test('has the types or the languages alone when the versions of the archive have only one of them', async () => {
	// As OpenSearch answers when no version has a type, or no version has a language: the filter path leaves out the
	// aggregation without buckets
	const onlyLanguages = recordedSearch({
		change: (answers) =>
			(answers.filterValues = { took: 0, aggregations: { languages: { buckets: [{ key: 'no' }] } } }),
	});
	const onlyTypes = recordedSearch({
		change: (answers) =>
			(answers.filterValues = { took: 0, aggregations: { types: { buckets: [{ key: 'no.nav.navno:large-table' }] } } }),
	});

	assert.deepEqual(await onlyLanguages.filterValues(), { types: [], languages: ['no'] });
	assert.deepEqual(await onlyTypes.filterValues(), { types: ['no.nav.navno:large-table'], languages: [] });
});

test('has no types and no languages when the archive has no versions', async () => {
	// As OpenSearch answered for an index of the snapshots without documents, on 2026-12-08
	const { filterValues } = recordedSearch({ change: (answers) => (answers.filterValues = { took: 0 }) });

	assert.deepEqual(await filterValues(), { types: [], languages: [] });
});

test('has a hit without the page today when the index of the pages is not there', async () => {
	// As OpenSearch answered `_mget` for an index that is not there, on 2026-12-08: an `error`, and no `found`
	const { search } = recordedSearch({
		change: (answers) => {
			const { docs } = answers.mget as { docs: Record<string, unknown>[] };
			docs[0] = {
				_index: 'ingestion-pages-v1',
				_id: KEY,
				error: { type: 'index_not_found_exception', reason: 'no such index [ingestion-pages-v1]' },
			};
		},
	});
	const [hit] = (await search({ text: 'dagpenger' })).hits;

	assert.ok(hit);
	assert.ok(!('today' in hit));
	assert.equal(hit.version.until, '2026-11-25T08:00:00.000Z');
});

test('throws when the document of a page has no field that the page today reads', async () => {
	const { search } = recordedSearch({
		change: (answers) => {
			const { docs } = answers.mget as { docs: { _source: Record<string, unknown> }[] };
			if (docs[0]) delete docs[0]._source.lastSeenUrl;
		},
	});

	await assert.rejects(search({ text: 'dagpenger' }), s.ValidationError);
});

test('throws for a day of the period that is not a date, with the day in the message', async () => {
	const { search, sent } = recordedSearch();

	await assert.rejects(search({ text: 'dagpenger', from: '2026-02-30' }), {
		name: 'RangeError',
		message: '2026-02-30 is not a date written as yyyy-mm-dd',
	});
	assert.deepEqual(sent, []);
});

test('throws when more pages have the statuses than are listed, with how many were listed and the statuses', async () => {
	const { search } = recordedSearch({
		change: (answers) => {
			(
				answers.keys as { aggregations: { keys: { sum_other_doc_count: number } } }
			).aggregations.keys.sum_other_doc_count = 1;
		},
	});

	await assert.rejects(search({ text: 'dagpenger', statuses: ['gone', 'redirect'] }), {
		message: 'More than 2 pages have the statuses gone, redirect',
	});
});

test('throws when more pages have a snapshot from the start of the period than are listed, with how many and the time', async () => {
	const { search } = recordedSearch({
		change: (answers) => {
			const { pages } = (answers.newest as { aggregations: { pages: { sum_other_doc_count: number } } }).aggregations;
			pages.sum_other_doc_count = 1;
		},
	});

	await assert.rejects(search({ text: 'dagpenger', ...PERIOD }), {
		message: `More than 1 pages have a snapshot from ${START} or before`,
	});
});

// The filter on the start of the URL is in the search for the keys of the hits, and in the request for their versions
const prefixClausesOf = (sent: { body: unknown }[]) =>
	sent.flatMap(({ body }) => JSON.stringify(body ?? null).match(/\{"prefix":\{"url":"[^"]*"\}\}/gu) ?? []);

// Found in the viewer in dev on 2026-12-09: every URL in the archive there starts with https://www.ekstern.dev.nav.no
test('filters on the start of a URL on nav.no as the same path on the origin that the search is given', async () => {
	const dev = recordedSearch({ siteOrigin: 'https://www.ekstern.dev.nav.no' });
	await dev.search({ text: 'dagpenger', urlPrefix: 'www.nav.no/no/' });
	const prod = recordedSearch();
	await prod.search({ text: 'dagpenger', urlPrefix: 'www.nav.no/no/' });

	assert.deepEqual(prefixClausesOf(dev.sent), [
		'{"prefix":{"url":"https://www.ekstern.dev.nav.no/no/"}}',
		'{"prefix":{"url":"https://www.ekstern.dev.nav.no/no/"}}',
	]);
	assert.deepEqual(prefixClausesOf(prod.sent), [
		'{"prefix":{"url":"https://www.nav.no/no/"}}',
		'{"prefix":{"url":"https://www.nav.no/no/"}}',
	]);
});

test('has no filter for the whole site on the origin that the search is given', async () => {
	const { search, sent } = recordedSearch({ siteOrigin: 'https://www.ekstern.dev.nav.no' });
	await search({ text: 'dagpenger', urlPrefix: 'www.ekstern.dev.nav.no' });

	assert.deepEqual(prefixClausesOf(sent), []);
});

test('throws a RangeError for an origin that is not an origin, when the search is made', () => {
	const openSearch = createOpenSearch({ url: 'http://opensearch.test', username: 'user', password: 'password' });

	assert.throws(() => createSearch(openSearch, { siteOrigin: 'www.ekstern.dev.nav.no' }), {
		name: 'RangeError',
		message: 'Not an origin, such as https://www.nav.no: "www.ekstern.dev.nav.no"',
	});
});
