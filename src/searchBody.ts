// Makes the bodies of the requests of the search, and sends none of them. `search.ts` sends them and reads the
// answers. The numbers of the search are constants here, each in one place.
import { MARK_END, MARK_START } from './excerpt.ts';
import type { SearchText } from './searchText.ts';
import type { Sort } from './search.ts';

/** How many hits a page of hits has. */
export const HITS_PER_PAGE = 10;

/**
 * The most hits that OpenSearch returns for one search: `from` and `size` together can't be more. It is
 * `index.max_result_window`, which the ingester doesn't change. On 2026-12-07, `from: 9991` with `size: 10` was
 * answered with status 400, "Result window is too large".
 */
export const MOST_HITS = 10_000;

/** The last page of hits that has hits: page 1000 ends at hit 10 000. */
export const LAST_PAGE = MOST_HITS / HITS_PER_PAGE;

/**
 * The most pages that an aggregation by key lists, and so the most pages that the search counts. It is the most
 * buckets that one aggregation returns (`search.max_buckets`), which is one less than the most terms that one query
 * takes (`index.max_terms_count`), so a list of keys from such an aggregation can be sent back in a query. On
 * 2026-12-07 the OpenSearch on this machine, 2.19.6, had `search.max_buckets` 65535 and `index.max_terms_count` 65536,
 * the defaults, which the ingester doesn't change. The archive has about 16 000 pages.
 */
export const MOST_PAGES = 65_535;

/** How much more the title counts than the text, for the order by best match. A first value that nobody has judged. */
export const TITLE_WEIGHT = 3;

/**
 * The fields that a word is asked for in. `title` and `text` have the word as it is. Their copies `norwegian` have it
 * without its ending, so `dagpenger` also finds `dagpengene`, and they leave out the most common words, such as `er`.
 */
export const WORD_FIELDS = [`title^${TITLE_WEIGHT}`, `title.norwegian^${TITLE_WEIGHT}`, 'text', 'text.norwegian'];

/** The fields that a phrase is asked for in: the title and the text themselves, in the form that was typed. */
export const PHRASE_FIELDS = [`title^${TITLE_WEIGHT}`, 'text'];

/** The most fragments in the excerpt of a hit. */
export const EXCERPT_FRAGMENTS = 2;

/** The length of a fragment of the excerpt, in characters, as OpenSearch counts it. */
export const FRAGMENT_SIZE = 160;

/** How much of the start of the text the excerpt has when nothing in the text is marked, in characters. */
export const START_OF_TEXT_SIZE = 200;

/**
 * The most characters of a text that OpenSearch analyzes to mark the words in it. It is the limit of the index
 * (`index.highlight.max_analyzed_offset`), which the ingester doesn't change. Without the option, one text that is
 * longer fails the whole search with status 400 (tried on 2026-12-07). With it, a word after the limit is not marked.
 */
export const MOST_ANALYZED_CHARACTERS = 1_000_000;

/**
 * The parts of the answer of the search that `search.ts` reads: the key of each hit, and the count. The buckets of
 * `byKey`, one for each page that matches, are left out: only their number is read.
 */
export const SEARCH_FILTER_PATH = [
	'took',
	'hits.hits.fields',
	'aggregations.pages.count',
	'aggregations.byKey.sum_other_doc_count',
];

// The order of the pages, for each sorting. `collapse` orders the pages by the version of each page that sorts first.
// The key is the last, so two pages with the same time are in the same order each time.
const SORTS: Record<Sort, unknown[]> = {
	best: [{ _score: 'desc' }, { capturedAt: 'desc' }, { key: 'asc' }],
	newest: [{ capturedAt: 'desc' }, { key: 'asc' }],
	oldest: [{ capturedAt: 'asc' }, { key: 'asc' }],
};

// Makes the query of the search and of the request for the versions that match: the versions that are pages, have
// every word and every phrase, and pass the clauses in `filter`.
//
// `searchQuery({ words: ['dagpenger'], phrases: [] }, [{ terms: { lang: ['nn'] } }])`
// → `{ bool: { must: [{ multi_match: { query: 'dagpenger', fields: ['title^3', 'title.norwegian^3', 'text', 'text.norwegian'], operator: 'and' } }], filter: [{ term: { status: 'page' } }, { terms: { lang: ['nn'] } }] } }`
const searchQuery = ({ words, phrases }: SearchText, filter: unknown[]) => ({
	bool: {
		must: [
			// `and` is for a word that OpenSearch splits at a sign that `parseSearchText()` doesn't split at, such as
			// `kap.5` at the full stop: a field has to have every part. The Norwegian copies leave out the most common
			// words, so a common part of such a word is not asked for there.
			...words.map((word) => ({ multi_match: { query: word, fields: WORD_FIELDS, operator: 'and' } })),
			...phrases.map((phrase) => ({ multi_match: { query: phrase, fields: PHRASE_FIELDS, type: 'phrase' } })),
		],
		// A removal and a redirect have no text, and would match a search without words
		filter: [{ term: { status: 'page' } }, ...filter],
	},
});

/**
 * Makes the body of the search: one hit for each page, ten hits from the start of the page of hits, and the count of
 * the pages. `filter` has the clauses of the filters, and the clause that leaves out a removal and a redirect is added
 * to them. A page of hits after the last one that OpenSearch returns asks for no hits, and gets the count. The
 * versions of each page that match are asked for with `matchingVersionsBody()`.
 *
 * @example
 * `searchBody({ words: ['dagpenger'], phrases: ['rett til'] }, { sort: 'best', page: 2, filter: [] })`
 * → `{ from: 10, size: 10, track_total_hits: false, _source: false, query: { bool: { must: [{ multi_match: { query: 'dagpenger', fields: ['title^3', 'title.norwegian^3', 'text', 'text.norwegian'], operator: 'and' } }, { multi_match: { query: 'rett til', fields: ['title^3', 'text'], type: 'phrase' } }], filter: [{ term: { status: 'page' } }] } }, collapse: { field: 'key' }, sort: [{ _score: 'desc' }, { capturedAt: 'desc' }, { key: 'asc' }], aggs: { byKey: { terms: { field: 'key', size: 65535 } }, pages: { stats_bucket: { buckets_path: 'byKey>_count' } } } }`
 *
 * `searchBody({ words: [], phrases: [] }, { sort: 'newest', page: 1001, filter: [] })` has `from: 0` and `size: 0`.
 */
export const searchBody = (
	text: SearchText,
	{ sort, page, filter }: { sort: Sort; page: number; filter: unknown[] }
) => {
	const from = (page - 1) * HITS_PER_PAGE;
	const pastTheLast = from + HITS_PER_PAGE > MOST_HITS;
	return {
		from: pastTheLast ? 0 : from,
		size: pastTheLast ? 0 : HITS_PER_PAGE,
		track_total_hits: false,
		// A hit is read for its order and its key only. OpenSearch returns the field that the hits are collapsed on with
		// each hit, as `fields.key`, so the key is not asked for.
		_source: false,
		query: searchQuery(text, filter),
		collapse: { field: 'key' },
		sort: SORTS[sort],
		aggs: {
			// One bucket for each page that matches. `cardinality` is not exact: at 15 000 pages it returned 14 999.
			byKey: { terms: { field: 'key', size: MOST_PAGES } },
			pages: { stats_bucket: { buckets_path: 'byKey>_count' } },
		},
	};
};

/** The parts of the answer that `matchingVersionsBody()` gets that `search.ts` reads. */
export const MATCHING_VERSIONS_FILTER_PATH = [
	'took',
	'aggregations.matching.buckets.key',
	'aggregations.matching.buckets.doc_count',
	'aggregations.matching.buckets.newest.hits.hits._source',
	'aggregations.matching.buckets.newest.hits.hits.fields',
	'aggregations.matching.buckets.newest.hits.hits.highlight',
	'aggregations.matching.buckets.oldest.hits.hits.fields',
];

/**
 * Makes the body of the request for the versions that match the search on the pages of one page of hits: for each
 * page, how many versions match (`doc_count`), the newest of them with its title, its fields and its excerpt, and the
 * time of the oldest of them. The query is the one of the search. `filter` has the clauses of the filters for those
 * pages only, with their keys.
 *
 * The details are a request of their own, and not two inner hits of each hit of the search. OpenSearch runs each inner
 * hit as a search of its own with the whole query, so a page of ten hits ran the filters 21 times: the keys of up to
 * 16 000 pages with "The page today", and the ids of up to 17 000 snapshots with "On the site between" in the way
 * `on-site`. This request has the filter once, with ten keys. Measured on 2026-12-07 on a made-up archive of 17 000
 * pages and 221 533 snapshots in the OpenSearch on this machine, medians of five runs, for the search of `er` sorted by
 * newest with both filters: 717 ms with the inner hits. Without them: 83 ms, and 13 ms for this request. Both ways
 * returned the same ten hits: the same versions, the same number of matching versions, the same first match and the
 * same highlights. Without any filter: 56 ms with the inner hits, and 42 ms plus 4 ms without.
 *
 * @example
 * `matchingVersionsBody({ words: ['dagpenger'], phrases: [] }, [{ terms: { key: ['aap:no'] } }])`
 * → `{ size: 0, track_total_hits: false, query: { bool: { must: [{ multi_match: { query: 'dagpenger', … } }], filter: [{ term: { status: 'page' } }, { terms: { key: ['aap:no'] } }] } }, aggs: { matching: { terms: { field: 'key', size: 10 }, aggs: { newest: { top_hits: { size: 1, sort: [{ capturedAt: 'desc' }], _source: ['title'], docvalue_fields: ['number', 'capturedAt', 'url', 'lang', 'meta.type'], highlight: { … } } }, oldest: { top_hits: { size: 1, sort: [{ capturedAt: 'asc' }], _source: false, docvalue_fields: ['capturedAt'] } } } } } }`
 */
export const matchingVersionsBody = (text: SearchText, filter: unknown[]) => ({
	size: 0,
	track_total_hits: false,
	query: searchQuery(text, filter),
	aggs: {
		// The filter has at most ten keys, so every page has a bucket
		matching: {
			terms: { field: 'key', size: HITS_PER_PAGE },
			aggs: {
				// The version that the hit shows, with every sorting
				newest: {
					top_hits: {
						size: 1,
						sort: [{ capturedAt: 'desc' }],
						_source: ['title'],
						docvalue_fields: ['number', 'capturedAt', 'url', 'lang', 'meta.type'],
						highlight: {
							pre_tags: [MARK_START],
							post_tags: [MARK_END],
							number_of_fragments: EXCERPT_FRAGMENTS,
							fragment_size: FRAGMENT_SIZE,
							max_analyzer_offset: MOST_ANALYZED_CHARACTERS,
							// `text.norwegian` marks every form of a word, and `text` marks a phrase and the most common words
							fields: { 'text.norwegian': {}, text: { no_match_size: START_OF_TEXT_SIZE } },
						},
					},
				},
				// The time of the first version that matches
				oldest: {
					top_hits: { size: 1, sort: [{ capturedAt: 'asc' }], _source: false, docvalue_fields: ['capturedAt'] },
				},
			},
		},
	},
});

/** The parts of the answer that `statusKeysBody()` gets that `search.ts` reads. */
export const STATUS_KEYS_FILTER_PATH = [
	'took',
	'aggregations.keys.buckets.key',
	'aggregations.keys.sum_other_doc_count',
];

/**
 * Makes the body of the request for the keys of the pages that have one of the statuses now, from the documents of the
 * pages.
 *
 * @example
 * `statusKeysBody(['gone', 'redirect'])`
 * → `{ size: 0, track_total_hits: false, query: { terms: { status: ['gone', 'redirect'] } }, aggs: { keys: { terms: { field: 'key', size: 65535 } } } }`
 */
export const statusKeysBody = (statuses: string[]) => ({
	size: 0,
	track_total_hits: false,
	query: { terms: { status: statuses } },
	aggs: { keys: { terms: { field: 'key', size: MOST_PAGES } } },
});

/** The parts of the answer that `newestAtBody()` gets that `search.ts` reads. */
export const NEWEST_AT_FILTER_PATH = [
	'took',
	'aggregations.pages.buckets.key',
	'aggregations.pages.buckets.newest.value',
	'aggregations.pages.sum_other_doc_count',
];

/**
 * Makes the body of the request for the newest snapshot of each page at a time: for each page, the highest number of
 * its snapshots from that time or before. A snapshot from that very moment is the version that was on the site then.
 *
 * @example
 * `newestAtBody('2026-11-09T23:00:00.000Z')`
 * → `{ size: 0, track_total_hits: false, query: { range: { capturedAt: { lte: '2026-11-09T23:00:00.000Z' } } }, aggs: { pages: { terms: { field: 'key', size: 65535 }, aggs: { newest: { max: { field: 'number' } } } } } }`
 */
export const newestAtBody = (time: string) => ({
	size: 0,
	track_total_hits: false,
	query: { range: { capturedAt: { lte: time } } },
	aggs: { pages: { terms: { field: 'key', size: MOST_PAGES }, aggs: { newest: { max: { field: 'number' } } } } },
});

/** The parts of the answer that `filterValuesBody` gets that `search.ts` reads. */
export const FILTER_VALUES_FILTER_PATH = [
	'took',
	'aggregations.types.buckets.key',
	'aggregations.languages.buckets.key',
];

/**
 * The body of the request for the types and the languages that the versions of the archive have. A terms aggregation
 * lists the most used value first, and two values that are used as often in the order of their names. It has no query:
 * a removal and a redirect have no type and no language, so the snapshots that have one are the versions.
 *
 * @example
 * `filterValuesBody`
 * → `{ size: 0, track_total_hits: false, aggs: { types: { terms: { field: 'meta.type', size: 1000 } }, languages: { terms: { field: 'lang', size: 1000 } } } }`
 */
export const filterValuesBody = {
	size: 0,
	track_total_hits: false,
	aggs: {
		types: { terms: { field: 'meta.type', size: 1000 } },
		languages: { terms: { field: 'lang', size: 1000 } },
	},
};

/** The values of the filters of a search, as `search.ts` has read them. A value that is undefined is no filter. */
export type Filters = {
	/** The values of `meta.type` that a version may have. An empty list is no filter. */
	types?: string[];
	/** The values of `lang` that a version may have. An empty list is no filter. */
	languages?: string[];
	/** What the URL of a version starts with, in the form that the archive has */
	urlPrefix?: string;
	/** The keys of the pages that have one of the chosen statuses now */
	keys?: string[];
	/** The period, as the way `changed` asks for it: the versions that started in it */
	changed?: { start?: string; end?: string };
	/**
	 * The period, as the way `on-site` asks for it: the versions that started before its end, and either started in
	 * it or were the newest snapshot of their page at its start. `ids` are the ids of those newest snapshots.
	 */
	onSite?: { start?: string; end?: string; ids: string[] };
};

/**
 * Makes the clauses of the filters of a search. A filter without a value has no clause.
 *
 * @example
 * `filterClauses({ types: ['no.nav.navno:large-table'], languages: [], urlPrefix: 'https://www.nav.no/no/' })`
 * → `[{ terms: { 'meta.type': ['no.nav.navno:large-table'] } }, { prefix: { url: 'https://www.nav.no/no/' } }]`
 *
 * `filterClauses({ onSite: { start: '2026-11-09T23:00:00.000Z', end: '2026-11-20T23:00:00.000Z', ids: ['aap:no:39'] } })`
 * → `[{ range: { capturedAt: { lt: '2026-11-20T23:00:00.000Z' } } }, { bool: { should: [{ range: { capturedAt: { gte: '2026-11-09T23:00:00.000Z' } } }, { ids: { values: ['aap:no:39'] } }], minimum_should_match: 1 } }]`
 *
 * `filterClauses({ changed: { start: '2026-11-09T23:00:00.000Z', end: '2026-11-20T23:00:00.000Z' } })`
 * → `[{ range: { capturedAt: { gte: '2026-11-09T23:00:00.000Z', lt: '2026-11-20T23:00:00.000Z' } } }]`
 *
 * `filterClauses({ changed: {} })` → `[]`
 */
export const filterClauses = ({ types, languages, urlPrefix, keys, changed, onSite }: Filters): unknown[] => {
	const clauses: unknown[] = [];
	if (types && types.length > 0) clauses.push({ terms: { 'meta.type': types } });
	if (languages && languages.length > 0) clauses.push({ terms: { lang: languages } });
	if (urlPrefix !== undefined) clauses.push({ prefix: { url: urlPrefix } });
	// An empty list of keys finds nothing: no page has the chosen statuses
	if (keys) clauses.push({ terms: { key: keys } });
	if (changed && (changed.start !== undefined || changed.end !== undefined)) {
		clauses.push({
			range: {
				capturedAt: {
					...(changed.start === undefined ? {} : { gte: changed.start }),
					...(changed.end === undefined ? {} : { lt: changed.end }),
				},
			},
		});
	}
	if (onSite?.end !== undefined) clauses.push({ range: { capturedAt: { lt: onSite.end } } });
	if (onSite?.start !== undefined) {
		clauses.push({
			bool: {
				should: [{ range: { capturedAt: { gte: onSite.start } } }, { ids: { values: onSite.ids } }],
				minimum_should_match: 1,
			},
		});
	}
	return clauses;
};
