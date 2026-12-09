// node:test's test() returns a promise the runner tracks itself
/* oxlint-disable typescript/no-floating-promises */
// The tests of the body of the search, for what the small archive of the tests against OpenSearch can't show.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { MARK_END, MARK_START } from '../src/excerpt.ts';
import {
	filterClauses,
	filterValuesBody,
	matchingVersionsBody,
	newestAtBody,
	searchBody,
	statusKeysBody,
} from '../src/searchBody.ts';

const noText = { words: [], phrases: [] };

test('asks for ten hits, from the hit that the page starts at', () => {
	assert.deepEqual(
		[1, 2, 1000].map((page) => {
			const { from, size } = searchBody(noText, { sort: 'best', page, filter: [] });
			return { from, size };
		}),
		[
			{ from: 0, size: 10 },
			{ from: 10, size: 10 },
			{ from: 9990, size: 10 },
		]
	);
});

test('asks for no hits after the first 10 000, and for the count', () => {
	const first = searchBody(noText, { sort: 'best', page: 1, filter: [] });
	const body = searchBody(noText, { sort: 'best', page: 1001, filter: [] });

	// The body of the first page with no hits: the same query, the same order and the same aggregation of the count
	assert.deepEqual(body, { ...first, from: 0, size: 0 });
});

test('is the body that the JSDoc of searchBody() has', () => {
	assert.deepEqual(searchBody({ words: ['dagpenger'], phrases: ['rett til'] }, { sort: 'best', page: 2, filter: [] }), {
		from: 10,
		size: 10,
		track_total_hits: false,
		_source: false,
		query: {
			bool: {
				must: [
					{
						multi_match: {
							query: 'dagpenger',
							fields: ['title^3', 'title.norwegian^3', 'text', 'text.norwegian'],
							operator: 'and',
						},
					},
					{ multi_match: { query: 'rett til', fields: ['title^3', 'text'], type: 'phrase' } },
				],
				filter: [{ term: { status: 'page' } }],
			},
		},
		collapse: { field: 'key' },
		sort: [{ _score: 'desc' }, { capturedAt: 'desc' }, { key: 'asc' }],
		aggs: {
			byKey: { terms: { field: 'key', size: 65535 } },
			pages: { stats_bucket: { buckets_path: 'byKey>_count' } },
		},
	});
});

test('asks for the keys of the pages with the statuses, up to 65 535 of them', () => {
	assert.deepEqual(statusKeysBody(['gone', 'redirect']), {
		size: 0,
		track_total_hits: false,
		query: { terms: { status: ['gone', 'redirect'] } },
		aggs: { keys: { terms: { field: 'key', size: 65535 } } },
	});
});

test('asks for the highest number of each page from the time or before, for up to 65 535 pages', () => {
	assert.deepEqual(newestAtBody('2026-11-09T23:00:00.000Z'), {
		size: 0,
		track_total_hits: false,
		query: { range: { capturedAt: { lte: '2026-11-09T23:00:00.000Z' } } },
		aggs: { pages: { terms: { field: 'key', size: 65535 }, aggs: { newest: { max: { field: 'number' } } } } },
	});
});

test('asks for up to 1000 types and 1000 languages, from every snapshot', () => {
	assert.deepEqual(filterValuesBody, {
		size: 0,
		track_total_hits: false,
		aggs: {
			types: { terms: { field: 'meta.type', size: 1000 } },
			languages: { terms: { field: 'lang', size: 1000 } },
		},
	});
});

describe('filterClauses', () => {
	test('has a clause for each filter with a value', () => {
		assert.deepEqual(
			filterClauses({ types: ['no.nav.navno:large-table'], languages: [], urlPrefix: 'https://www.nav.no/no/' }),
			[{ terms: { 'meta.type': ['no.nav.navno:large-table'] } }, { prefix: { url: 'https://www.nav.no/no/' } }]
		);
		assert.deepEqual(filterClauses({ languages: ['nn', 'en'], keys: [] }), [
			{ terms: { lang: ['nn', 'en'] } },
			{ terms: { key: [] } },
		]);
		assert.deepEqual(filterClauses({}), []);
	});

	test('takes a version from the moment the period starts as in it, and one from the moment it ends as not, in the way changed', () => {
		assert.deepEqual(
			filterClauses({ changed: { start: '2026-11-09T23:00:00.000Z', end: '2026-11-20T23:00:00.000Z' } }),
			[{ range: { capturedAt: { gte: '2026-11-09T23:00:00.000Z', lt: '2026-11-20T23:00:00.000Z' } } }]
		);
	});

	test('has a clause with one side for a period with one side, and none for a period without a side, in the way changed', () => {
		assert.deepEqual(filterClauses({ changed: { start: '2026-11-09T23:00:00.000Z' } }), [
			{ range: { capturedAt: { gte: '2026-11-09T23:00:00.000Z' } } },
		]);
		assert.deepEqual(filterClauses({ changed: { end: '2026-11-20T23:00:00.000Z' } }), [
			{ range: { capturedAt: { lt: '2026-11-20T23:00:00.000Z' } } },
		]);
		assert.deepEqual(filterClauses({ changed: {} }), []);
	});

	test('takes a version from the moment the period starts as in it, and one from the moment it ends as not, in the way on-site', () => {
		assert.deepEqual(
			filterClauses({
				onSite: { start: '2026-11-09T23:00:00.000Z', end: '2026-11-20T23:00:00.000Z', ids: ['aap:no:39'] },
			}),
			[
				{ range: { capturedAt: { lt: '2026-11-20T23:00:00.000Z' } } },
				{
					bool: {
						should: [
							{ range: { capturedAt: { gte: '2026-11-09T23:00:00.000Z' } } },
							{ ids: { values: ['aap:no:39'] } },
						],
						minimum_should_match: 1,
					},
				},
			]
		);
	});

	test('has a clause for each side of the period that is given, in the way on-site', () => {
		assert.deepEqual(filterClauses({ onSite: { end: '2026-11-20T23:00:00.000Z', ids: [] } }), [
			{ range: { capturedAt: { lt: '2026-11-20T23:00:00.000Z' } } },
		]);
		assert.deepEqual(filterClauses({ onSite: { start: '2026-11-09T23:00:00.000Z', ids: [] } }), [
			{
				bool: {
					should: [{ range: { capturedAt: { gte: '2026-11-09T23:00:00.000Z' } } }, { ids: { values: [] } }],
					minimum_should_match: 1,
				},
			},
		]);
		assert.deepEqual(filterClauses({ onSite: { ids: [] } }), []);
	});
});

test('asks for a word in the four fields, and for a phrase in the title and the text themselves', () => {
	const body = searchBody({ words: ['dagpenger'], phrases: ['rett til'] }, { sort: 'best', page: 1, filter: [] });

	assert.deepEqual(body.query.bool.must, [
		{
			multi_match: {
				query: 'dagpenger',
				fields: ['title^3', 'title.norwegian^3', 'text', 'text.norwegian'],
				operator: 'and',
			},
		},
		{ multi_match: { query: 'rett til', fields: ['title^3', 'text'], type: 'phrase' } },
	]);
});

// The newest version that matches, for each page, as `matchingVersionsBody()` asks for it
const newestOf = (filter: unknown[] = []) => matchingVersionsBody(noText, filter).aggs.matching.aggs.newest.top_hits;

test('asks OpenSearch to analyze at most 1 000 000 characters for an excerpt', () => {
	assert.equal(newestOf().highlight.max_analyzer_offset, 1_000_000);
});

test('counts up to 65 535 pages', () => {
	const { aggs } = searchBody(noText, { sort: 'best', page: 1, filter: [] });

	assert.deepEqual(aggs, {
		byKey: { terms: { field: 'key', size: 65_535 } },
		pages: { stats_bucket: { buckets_path: 'byKey>_count' } },
	});
});

test('has the marks of the excerpt as the two characters of excerpt.ts', () => {
	assert.deepEqual(newestOf().highlight.pre_tags, [MARK_START]);
	assert.deepEqual(newestOf().highlight.post_tags, [MARK_END]);
});

test('leaves out a removal and a redirect, before the filters', () => {
	const filter = [{ terms: { lang: ['nn'] } }];

	assert.deepEqual(searchBody(noText, { sort: 'best', page: 1, filter }).query.bool.filter, [
		{ term: { status: 'page' } },
		{ terms: { lang: ['nn'] } },
	]);
});

test('asks for one hit for each page, and for no document and no versions of it', () => {
	const body = searchBody(noText, { sort: 'best', page: 1, filter: [] });

	assert.deepEqual([body.collapse, body._source], [{ field: 'key' }, false]);
});

test('asks for the versions that match with the query of the search', () => {
	const text = { words: ['dagpenger'], phrases: ['rett til'] };
	const filter = [{ terms: { key: ['aap:no'] } }];

	assert.deepEqual(
		matchingVersionsBody(text, filter).query,
		searchBody(text, { sort: 'newest', page: 3, filter }).query
	);
});

test('asks for the versions of up to ten pages, and for no hits', () => {
	const body = matchingVersionsBody(noText, []);

	assert.deepEqual([body.size, body.track_total_hits], [0, false]);
	assert.deepEqual(body.aggs.matching.terms, { field: 'key', size: 10 });
});

test('asks for the newest version that matches, with its title and the fields of the hit, and the oldest one', () => {
	const { newest, oldest } = matchingVersionsBody(noText, []).aggs.matching.aggs;
	const { highlight: _highlight, ...newestWithoutHighlight } = newest.top_hits;

	assert.deepEqual(newestWithoutHighlight, {
		size: 1,
		sort: [{ capturedAt: 'desc' }],
		_source: ['title'],
		docvalue_fields: ['number', 'capturedAt', 'url', 'lang', 'meta.type'],
	});
	assert.deepEqual(oldest.top_hits, {
		size: 1,
		sort: [{ capturedAt: 'asc' }],
		_source: false,
		docvalue_fields: ['capturedAt'],
	});
});

test('marks the words in the Norwegian copy of the text, and in the text with its start when nothing is marked', () => {
	assert.deepEqual(newestOf().highlight, {
		pre_tags: [MARK_START],
		post_tags: [MARK_END],
		number_of_fragments: 2,
		fragment_size: 160,
		max_analyzer_offset: 1_000_000,
		fields: { 'text.norwegian': {}, text: { no_match_size: 200 } },
	});
});
