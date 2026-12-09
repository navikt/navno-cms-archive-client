// The search of the archive: the words and the phrases in the text of every version, the filters, the three sortings,
// one hit for each page, the count, the excerpt and the paging. `searchBody.ts` makes the bodies of the requests, and
// this file sends them with the client in `openSearch.ts` and reads the answers.
//
// Everything the file uses from outside is passed in as an option, as in the
// ingester.
import * as s from '@itsy/speck';
import { excerptOf, type Part } from './excerpt.ts';
import { startOfDay, startOfNextDay } from './format.ts';
import { parseSearchText, type SearchText } from './searchText.ts';
import { SITE_ORIGIN, siteOriginOf, urlPrefixOf } from './siteUrl.ts';
import type { PageSummary } from './archive.ts';
import { documentId, type OpenSearch } from './openSearch.ts';
import {
	FILTER_VALUES_FILTER_PATH,
	filterClauses,
	filterValuesBody,
	type Filters,
	HITS_PER_PAGE,
	LAST_PAGE,
	MATCHING_VERSIONS_FILTER_PATH,
	matchingVersionsBody,
	NEWEST_AT_FILTER_PATH,
	newestAtBody,
	SEARCH_FILTER_PATH,
	searchBody,
	STATUS_KEYS_FILTER_PATH,
	statusKeysBody,
} from './searchBody.ts';

/** How the pages of hits are ordered: by best match, by the newest version that matches, or by the oldest one. */
export type Sort = 'best' | 'newest' | 'oldest';

/**
 * How the filter "On the site between" reads the period. `on-site`: the versions that were on the site at some time in
 * the period. `changed`: the versions that started in the period.
 */
export type PeriodFilter = 'on-site' | 'changed';

/**
 * The way of the period filter when `createSearch()` is given none: `on-site`. The option `periodFilter` of
 * `createArchive()` chooses the other way.
 */
export const DEFAULT_PERIOD_FILTER: PeriodFilter = 'on-site';

/** A search. Each value can be written in a query string, so that a search is a URL. */
export type SearchQuery = {
	/** What the user typed in the search field */
	text: string;
	/** @default 'best' */
	sort?: Sort;
	/** The page of hits, from 1. @default 1 */
	page?: number;
	/** The first day of the period, as yyyy-mm-dd */
	from?: string;
	/** The last day of the period, as yyyy-mm-dd */
	to?: string;
	/** "The page today": the statuses that the page may have now */
	statuses?: PageSummary['status'][];
	/** The values of `meta.type` that a version may have */
	types?: string[];
	/** The values of `lang` that a version may have */
	languages?: string[];
	/** What the URL of a version starts with, as the user typed it */
	urlPrefix?: string;
};

/** A page that has a version that matches the search. */
export type SearchHit = {
	key: string;
	/** Of the version that is shown: the newest version of the page that matches the search */
	title?: string;
	url: string;
	type?: string;
	lang?: string;
	/** The version that is shown. `until` is the time of the snapshot after it: the newest snapshot of a page has none. */
	version: { number: number; capturedAt: string; until?: string };
	/** The fragments of the excerpt, in the order of the text */
	excerpt: Part[][];
	/** How many versions of the page match the search */
	matchingVersions: number;
	/** The `capturedAt` of the oldest version of the page that matches the search */
	firstMatchAt: string;
	/** The page today, from its document. `number` is the number of its newest snapshot, which is how many it has. */
	today?: { status: PageSummary['status']; number: number; capturedAt: string; lastSeenUrl: string; location?: string };
};

/** What `search()` returns. */
export type SearchResult = {
	/** How many pages have at least one version that matches the search */
	matchingPages: number;
	/** At most ten */
	hits: SearchHit[];
	/** The page of hits that this is */
	page: number;
	/** The last page of hits that can be asked for */
	lastPage: number;
};

/** The types and the languages that the versions of the archive have, each list with the most used first. */
export type FilterValues = { types: string[]; languages: string[] };

/** The options of `createSearch()`. */
export type SearchOptions = {
	/** @default DEFAULT_PERIOD_FILTER */
	periodFilter?: PeriodFilter;
	/**
	 * The origin that the URLs in the archive have. The filter `urlPrefix` reads a URL on nav.no as the same path on it.
	 * @default SITE_ORIGIN
	 */
	siteOrigin?: string;
};

/** What `createSearch()` returns. */
export type Search = {
	/** Searches the text of every version, and returns one page of hits, with one hit for each page. */
	search: (query: SearchQuery) => Promise<SearchResult>;
	/** Lists the types and the languages that the versions of the archive have, the most used first. */
	filterValues: () => Promise<FilterValues>;
};

const STATUSES = ['page', 'gone', 'redirect'] as const;

// A list that the filter path leaves out of an answer when it is empty
// The default is made anew for each answer, so no two answers share a list.
const listOf = <Item extends s.AnySchema>(item: Item) => s.withDefault(s.array(item), () => []);

// The fields that OpenSearch reads from the index: each field has a list of values, and a field that the document
// doesn't have is left out
const fieldsSchema = s.record(s.string(), s.array(s.unknown()));

// When no version matches, or when the page of hits is after the last one that OpenSearch returns, the filter path
// leaves out `hits` altogether. It never sends `hits` without its list (tried on 2026-12-08).
const searchAnswerSchema = s.standard(
	s.object({
		hits: s.withDefault(s.object({ hits: s.array(s.object({ fields: fieldsSchema })) }), () => ({ hits: [] })),
		aggregations: s.object({
			pages: s.object({ count: s.number() }),
			byKey: s.object({ sum_other_doc_count: s.number() }),
		}),
	})
);

// The newest or the oldest version of a page that matches: the one hit of `top_hits` with `size: 1`. A terms
// aggregation has a bucket only for a page that has a version that matches, so OpenSearch sends that hit in every
// bucket, and the list is not checked for it: on 2026-12-08 every bucket of the tests had one.
const topHitSchema = <Hit extends s.AnySchema>(hit: Hit) => s.object({ hits: s.object({ hits: s.array(hit) }) });

// When no page has a bucket, the filter path leaves out `aggregations`: an empty list, and the objects that are then
// empty. `_source` is there for every version, and is `{}` for a version without a title. `highlight` is left out for a
// version without a text, which `no_match_size` has no start of (both tried on 2026-12-08).
const matchingVersionsAnswerSchema = s.standard(
	s.object({
		aggregations: s.optional(
			s.object({
				matching: s.object({
					buckets: s.array(
						s.object({
							key: s.string(),
							doc_count: s.number(),
							newest: topHitSchema(
								s.object({
									_source: s.object({ title: s.optional(s.string()) }),
									fields: fieldsSchema,
									highlight: s.optional(s.record(s.string(), s.array(s.string()))),
								})
							),
							oldest: topHitSchema(s.object({ fields: fieldsSchema })),
						})
					),
				}),
			})
		),
	})
);

const statusKeysAnswerSchema = s.standard(
	s.object({
		aggregations: s.object({
			keys: s.object({ buckets: listOf(s.object({ key: s.string() })), sum_other_doc_count: s.number() }),
		}),
	})
);

const newestAtAnswerSchema = s.standard(
	s.object({
		aggregations: s.object({
			pages: s.object({
				buckets: listOf(s.object({ key: s.string(), newest: s.object({ value: s.number() }) })),
				sum_other_doc_count: s.number(),
			}),
		}),
	})
);

// An aggregation without buckets is left out by the filter path, and `aggregations` when both are: an archive without
// versions, or whose versions have neither a type nor a language. OpenSearch never sends an aggregation without its
// list (tried on 2026-12-08).
const filterValuesAnswerSchema = s.standard(
	s.object({
		aggregations: s.optional(
			s.object({
				types: s.optional(s.object({ buckets: s.array(s.object({ key: s.string() })) })),
				languages: s.optional(s.object({ buckets: s.array(s.object({ key: s.string() })) })),
			})
		),
	})
);

// What `_mget` answers. A document that is not there has `found: false`, and a document in an index that doesn't exist
// has an `error` and no `found`.
const mgetAnswerSchema = s.object({
	docs: s.array(s.object({ found: s.optional(s.boolean()), _source: s.optional(s.unknown()) })),
});

const todaySchema = s.object({
	status: s.literal(...STATUSES),
	number: s.number(),
	capturedAt: s.string(),
	lastSeenUrl: s.string(),
	location: s.optional(s.string()),
});

const nextSnapshotSchema = s.object({ capturedAt: s.string() });

// The fields of the page today that are read from its document
const TODAY_FIELDS = ['status', 'number', 'capturedAt', 'lastSeenUrl', 'location'];

// Reads the page of hits that a query asks for: a whole number above 0, or the first page.
//
// `pageOf(3)` → `3`
//
// `pageOf(0)`, `pageOf(1.5)`, `pageOf(Number.NaN)`, `pageOf(undefined)` → `1`
const pageOf = (page: number | undefined) => (page !== undefined && Number.isInteger(page) && page > 0 ? page : 1);

// Reads a day of the period into a time, with `startOfDay()` or `startOfNextDay()`. Undefined when the day is not
// given. Throws a `RangeError` for a day that is not a date.
//
// `timeOf('2026-11-10', startOfDay)` → `'2026-11-09T23:00:00.000Z'`
//
// `timeOf('2026-02-30', startOfDay)` throws
const timeOf = (day: string | undefined, read: (date: string) => string | undefined) => {
	if (day === undefined) return undefined;
	const time = read(day);
	if (time === undefined) throw new RangeError(`${day} is not a date written as yyyy-mm-dd`);
	return time;
};

// The number of the last page of hits that can be asked for. OpenSearch returns the first 10 000 hits and no more.
//
// `lastPageOf(12)` → `2`, `lastPageOf(0)` → `1`, `lastPageOf(16_000_000)` → `1000`
const lastPageOf = (matchingPages: number) =>
	Math.max(1, Math.min(Math.ceil(matchingPages / HITS_PER_PAGE), LAST_PAGE));

// The result of a search that has no hits.
//
// `noHits(2)` → `{ matchingPages: 0, hits: [], page: 2, lastPage: 1 }`
const noHits = (page: number): SearchResult => ({ matchingPages: 0, hits: [], page, lastPage: 1 });

// The values of the buckets of a terms aggregation, in their order
const keysOfBuckets = (buckets: { key: string }[] | undefined) => (buckets ?? []).map((bucket) => bucket.key);

/**
 * Makes the search of the archive, with `search()` and `filterValues()`. Throws a `RangeError` for a `siteOrigin` that
 * is not an origin.
 *
 * @example
 * ```ts
 * const { search } = createSearch(createOpenSearch({ url: 'http://localhost:9200', username: 'user', password: 'password' }));
 * const result = await search({ text: '"10–14"' });
 * result.matchingPages; // 1
 * result.hits[0].version; // { number: 37, capturedAt: '2026-07-01T05:00:00.000Z', until: '2026-08-15T05:00:00.000Z' }
 * result.hits[0].matchingVersions; // 6
 * ```
 */
export const createSearch = (
	openSearch: OpenSearch,
	{ periodFilter = DEFAULT_PERIOD_FILTER, siteOrigin = SITE_ORIGIN }: SearchOptions = {}
): Search => {
	const { pages: pagesIndex, snapshots: snapshotsIndex } = openSearch.indices;
	const origin = siteOriginOf(siteOrigin);

	// Lists the keys of the pages that have one of the statuses now. No list, and no request, when every status or none
	// is chosen: a form sends nothing for a box that is not ticked, so none means that the filter is not there. An
	// empty list when the archive has no index of pages: no page has the statuses.
	//
	// In the archive of the tests of the search:
	// `keysWithStatus(['redirect'])` → `['a0000000-0000-4000-8000-000000000009:nn']`
	//
	// `keysWithStatus(['page', 'gone', 'redirect'])` and `keysWithStatus([])` → `undefined`
	const keysWithStatus = async (statuses: SearchQuery['statuses']) => {
		const chosen = statuses ?? [];
		if (chosen.length === 0 || STATUSES.every((status) => chosen.includes(status))) return undefined;
		const answer = await openSearch.search(
			pagesIndex,
			statusKeysBody(chosen),
			statusKeysAnswerSchema,
			STATUS_KEYS_FILTER_PATH
		);
		if (!answer) return [];
		const { buckets, sum_other_doc_count: notListed } = answer.aggregations.keys;
		if (notListed !== 0) throw new Error(`More than ${buckets.length} pages have the statuses ${chosen.join(', ')}`);
		return buckets.map((bucket) => bucket.key);
	};

	// Returns the id of the newest snapshot of each page at a time, by the key of the page. The snapshots of a page are
	// numbered in the order of their times, so the snapshot with the highest number from that time or before is the
	// newest one.
	//
	// In the archive of the tests of the search, `newestSnapshotsAt('2026-11-09T23:00:00.000Z')` has
	// `'a0000000-0000-4000-8000-000000000035:no' => 'a0000000-0000-4000-8000-000000000035:no:2'`: that page has a
	// snapshot from that very moment. A key of more than 512 bytes has the id `sha256:…`.
	const newestSnapshotsAt = async (time: string) => {
		const answer = await openSearch.search(
			snapshotsIndex,
			newestAtBody(time),
			newestAtAnswerSchema,
			NEWEST_AT_FILTER_PATH
		);
		if (!answer) return new Map<string, string>();
		const { buckets, sum_other_doc_count: notListed } = answer.aggregations.pages;
		if (notListed !== 0) throw new Error(`More than ${buckets.length} pages have a snapshot from ${time} or before`);
		return new Map(buckets.map((bucket) => [bucket.key, documentId(`${bucket.key}:${bucket.newest.value}`)]));
	};

	// Reads the versions that match the search on the pages of the hits, for each page by its key: how many match, the
	// newest of them and the oldest. `filters` are the filters of the search, and only the keys and the ids are made
	// smaller. Each key of a hit passed the filter of keys in the search, and an id is the id of one snapshot, so the
	// id of a snapshot of another page matches no snapshot of these pages: the filter is the same for them.
	// A search without hits sends no request.
	//
	// In the archive of the tests of the search, `matchingVersionsOf({ words: ['jobben'], phrases: [] },
	// ['a0000000-0000-4000-8000-000000000001:no'], {}, new Map())` → a map with one bucket, for that key, with
	// `doc_count: 2`, the version from 2023-01-10T09:00:00.000Z as `newest`, and the one from 2021-01-10T09:00:00.000Z
	// as `oldest`
	const matchingVersionsOf = async (
		text: SearchText,
		keys: string[],
		filters: Filters,
		idByKey: Map<string, string>
	) => {
		if (keys.length === 0) return new Map<string, never>();
		const answer = await openSearch.search(
			snapshotsIndex,
			matchingVersionsBody(
				text,
				filterClauses({
					...filters,
					keys,
					// In the way `changed`, `filters.onSite` is undefined, and this has no start and no end, and so no clause
					onSite: { ...filters.onSite, ids: keys.flatMap((key) => idByKey.get(key) ?? []) },
				})
			),
			matchingVersionsAnswerSchema,
			MATCHING_VERSIONS_FILTER_PATH
		);
		return new Map((answer?.aggregations?.matching.buckets ?? []).map((bucket) => [bucket.key, bucket]));
	};

	// Reads the document of the page of each hit, and the snapshot after the version that each hit shows, in one
	// request, and returns each hit with them. `_mget` returns the documents in the order they were asked for.
	//
	// In the archive of the tests of the search, `todayAndUntil([hit])`, where `hit` has the key
	// `'a0000000-0000-4000-8000-000000000001:no'` and the version 1 → `[{ hit, today: { status: 'page', number: 3,
	// capturedAt: '2023-01-10T09:00:00.000Z', lastSeenUrl: 'https://www.nav.no/side-001-no' }, until:
	// '2022-01-10T09:00:00.000Z' }]`
	const todayAndUntil = async (hits: SearchHit[]) => {
		const { json } = await openSearch.request('POST', '/_mget', {
			docs: hits.flatMap(({ key, version: { number } }) => [
				{ _index: pagesIndex, _id: documentId(key), _source: TODAY_FIELDS },
				{ _index: snapshotsIndex, _id: documentId(`${key}:${number + 1}`), _source: ['capturedAt'] },
			]),
		});
		const { docs } = s.parse(mgetAnswerSchema, json);
		const sourceOf = <Schema extends s.AnySchema>(position: number, schema: Schema): s.Infer<Schema> | undefined => {
			const document = docs[position];
			return document?.found === true ? s.parse(schema, document._source) : undefined;
		};
		return hits.map((hit, index) => ({
			hit,
			today: sourceOf(2 * index, todaySchema),
			until: sourceOf(2 * index + 1, nextSnapshotSchema)?.capturedAt,
		}));
	};

	return {
		search: async (query) => {
			const text = parseSearchText(query.text);
			const page = pageOf(query.page);
			const start = timeOf(query.from, startOfDay);
			const end = timeOf(query.to, startOfNextDay);
			if (start !== undefined && end !== undefined && end <= start) return noHits(page);

			const [keys, idByKey] = await Promise.all([
				keysWithStatus(query.statuses),
				periodFilter === 'on-site' && start !== undefined ? newestSnapshotsAt(start) : new Map<string, string>(),
			]);
			const filters: Filters = {
				types: query.types,
				languages: query.languages,
				urlPrefix: query.urlPrefix === undefined ? undefined : urlPrefixOf(query.urlPrefix, origin),
				keys,
				...(periodFilter === 'on-site'
					? { onSite: { start, end, ids: [...idByKey.values()] } }
					: { changed: { start, end } }),
			};

			const answer = await openSearch.search(
				snapshotsIndex,
				searchBody(text, { sort: query.sort ?? 'best', page, filter: filterClauses(filters) }),
				searchAnswerSchema,
				SEARCH_FILTER_PATH
			);
			if (!answer) return noHits(page);
			if (answer.aggregations.byKey.sum_other_doc_count !== 0) {
				throw new Error(`More pages match the search than the ${answer.aggregations.pages.count} that are counted`);
			}

			const hitKeys = answer.hits.hits.map((hit) => s.parse(s.string(), hit.fields.key?.[0]));
			const versionsByKey = await matchingVersionsOf(text, hitKeys, filters, idByKey);
			// The hits keep the order of the search: a terms aggregation lists the page with the most versions first
			const hits = hitKeys.map((key): SearchHit => {
				const bucket = versionsByKey.get(key);
				if (!bucket) throw new Error(`The page ${key} is a hit of the search, and has no version that matches`);
				const [version] = bucket.newest.hits.hits;
				const first = (name: string) => version.fields[name]?.[0];
				const title = version._source.title;
				const type = s.parse(s.optional(s.string()), first('meta.type'));
				const lang = s.parse(s.optional(s.string()), first('lang'));
				const hit: SearchHit = {
					key,
					url: s.parse(s.string(), first('url')),
					version: {
						number: s.parse(s.number(), first('number')),
						capturedAt: s.parse(s.string(), first('capturedAt')),
					},
					excerpt: excerptOf(version.highlight, { exactFirst: text.phrases.length > 0 }),
					matchingVersions: bucket.doc_count,
					firstMatchAt: s.parse(s.string(), bucket.oldest.hits.hits[0].fields.capturedAt?.[0]),
				};
				if (title !== undefined) hit.title = title;
				if (type !== undefined) hit.type = type;
				if (lang !== undefined) hit.lang = lang;
				return hit;
			});
			if (hits.length > 0) {
				for (const { hit, today, until } of await todayAndUntil(hits)) {
					if (until !== undefined) hit.version.until = until;
					if (today !== undefined) hit.today = today;
				}
			}

			const matchingPages = answer.aggregations.pages.count;
			return { matchingPages, hits, page, lastPage: lastPageOf(matchingPages) };
		},

		filterValues: async () => {
			const answer = await openSearch.search(
				snapshotsIndex,
				filterValuesBody,
				filterValuesAnswerSchema,
				FILTER_VALUES_FILTER_PATH
			);
			return {
				types: keysOfBuckets(answer?.aggregations?.types?.buckets),
				languages: keysOfBuckets(answer?.aggregations?.languages?.buckets),
			};
		},
	};
};
