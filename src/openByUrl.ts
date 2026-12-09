// Finds the page that a nav.no URL belonged to on a date, for a form such as "Open a historical page". The choice
// between the pages is `openAnswerOf()` in `openAnswer.ts`, which makes no request: this file finds the pages that
// have had the URL, reads them with the reader, and adds the title of the page.
import * as s from '@itsy/speck';
import { startOfNextDay } from './format.ts';
import { type Candidate, type OpenAnswer, openAnswerOf } from './openAnswer.ts';
import { navUrlsOf, SITE_ORIGIN, siteOriginOf } from './siteUrl.ts';
import type { Archive } from './archive.ts';
import type { OpenSearch } from './openSearch.ts';

/**
 * The answer of "Open a historical page": `OpenAnswer` of `openAnswer.ts`, with the title of the page on the
 * answers `before-first` and `other-url`. The title is left out when the archive has no snapshot of the page that is
 * a page.
 */
export type UrlAnswer =
	| Exclude<OpenAnswer, { answer: 'before-first' } | { answer: 'other-url' }>
	| (Extract<OpenAnswer, { answer: 'before-first' }> & { title?: string })
	| (Extract<OpenAnswer, { answer: 'other-url' }> & { title?: string });

/** What `openByUrl()` is asked: the URL as the user typed it, and a date as `yyyy-mm-dd`, or none. */
export type UrlQuestion = { url: string; on?: string };

/** What `createUrlLookup()` reads a page with: the functions of the reader of the archive. */
export type UrlLookupReader = Pick<Archive, 'page' | 'versions' | 'title'>;

/** The options of `createUrlLookup()`. */
export type UrlLookupOptions = {
	/**
	 * The origin that the URLs in the archive have. A URL on nav.no is read as the same path on it.
	 * @default SITE_ORIGIN
	 */
	siteOrigin?: string;
};

// The most pages that one URL is looked up for. More than two is not expected.
const MOST_PAGES = 100;

// The keys of the pages whose snapshots have had one of the URLs. With the filter path, an answer without buckets has
// no `aggregations` at all, and never `aggregations` without `pages.buckets`: OpenSearch answered `{"took":2}` for a
// URL that no snapshot has on 2026-12-08.
const snapshotKeysSchema = s.standard(
	s.object({
		aggregations: s.optional(s.object({ pages: s.object({ buckets: s.array(s.object({ key: s.string() })) }) })),
	})
);

// The keys of the pages that were last seen at one of the URLs, with the time each was last checked. With the filter
// path, an answer without hits has no `hits` at all, and never `hits` without `hits.hits`: OpenSearch answered
// `{"took":0}` for a URL that no page was last seen at on 2026-12-08.
const pageKeysSchema = s.standard(
	s.object({
		hits: s.optional(
			s.object({
				hits: s.array(s.object({ fields: s.object({ key: s.tuple([s.string()]), checkedAt: s.tuple([s.string()]) }) })),
			})
		),
	})
);

/**
 * Makes `openByUrl()`, which finds the page that a nav.no URL belonged to on a date. Throws a `RangeError` for a
 * `siteOrigin` that is not an origin.
 *
 * `openByUrl()` throws a `RangeError` for a date that is not a date, before it sends a request. For a text that is not
 * a URL on nav.no, it answers `never` without a request. Otherwise it sends two searches at the same time: one for the
 * snapshots that have had the URL, and one for the pages that were last seen at it, which is the only place a URL is
 * when a page moved without a new snapshot. The second also reads the time each of those pages was last checked: the
 * page was at the URL then. It then reads the document and the versions of each of those pages, and chooses the answer
 * with `openAnswerOf()`.
 *
 * @example
 * ```ts
 * const { openByUrl } = createUrlLookup(createOpenSearch(options), createArchive(options));
 * await openByUrl({ url: 'www.nav.no/aap' });
 * // { answer: 'page', key: 'baf59cae-6de9-48fb-b8fb-4d873a275112:no' }
 * await openByUrl({ url: 'www.nav.no/aap', on: '2020-03-01' });
 * // { answer: 'before-first', key: 'baf59cae-6de9-48fb-b8fb-4d873a275112:no', on: '2020-03-01',
 * //   first: { number: 1, capturedAt: '2021-05-10T11:03:55.468Z' }, title: 'Arbeidsavklaringspenger (AAP) - nav.no' }
 * await openByUrl({ url: 'aap' }); // { answer: 'never' }, without a request
 * ```
 */
export const createUrlLookup = (
	openSearch: OpenSearch,
	reader: UrlLookupReader,
	{ siteOrigin = SITE_ORIGIN }: UrlLookupOptions = {}
) => {
	const { snapshots: snapshotsIndex, pages: pagesIndex } = openSearch.indices;
	const origin = siteOriginOf(siteOrigin);

	// Returns the keys of the pages that have had one of the URLs, in a snapshot or as the URL they were last seen at,
	// and the time each page that was last seen at one of them was last checked. An index that doesn't exist has no
	// keys.
	//
	// `await keysOf(['https://www.nav.no/x'])`
	// → `{ keys: ['a:no', 'b:no'], checkedAtByKey: new Map([['a:no', '2022-06-01T08:00:00.000Z'], ['b:no', '2023-01-10T08:00:00.000Z']]) }`,
	// in the archive of the tests
	const keysOf = async (urls: string[]): Promise<{ keys: string[]; checkedAtByKey: Map<string, string> }> => {
		const [bySnapshot, byPage] = await Promise.all([
			openSearch.search(
				snapshotsIndex,
				{
					size: 0,
					track_total_hits: false,
					query: { terms: { url: urls } },
					aggs: { pages: { terms: { field: 'key', size: MOST_PAGES } } },
				},
				snapshotKeysSchema,
				['took', 'aggregations.pages.buckets.key']
			),
			openSearch.search(
				pagesIndex,
				{
					size: MOST_PAGES,
					track_total_hits: false,
					query: { terms: { lastSeenUrl: urls } },
					_source: false,
					docvalue_fields: ['key', 'checkedAt'],
				},
				pageKeysSchema,
				['took', 'hits.hits.fields']
			),
		]);
		const lastSeen = (byPage?.hits?.hits ?? []).map(({ fields }) => [fields.key[0], fields.checkedAt[0]] as const);
		const keys = [
			...(bySnapshot?.aggregations?.pages.buckets ?? []).map(({ key }) => key),
			...lastSeen.map(([key]) => key),
		];
		// A page that has had the URL in a snapshot and was last seen at it is found by both
		return { keys: [...new Set(keys)], checkedAtByKey: new Map(lastSeen) };
	};

	/**
	 * Finds the page that a nav.no URL belonged to on a date, or why there is none.
	 *
	 * @throws {RangeError} When `on` is given and is not a date written as `yyyy-mm-dd`
	 */
	const openByUrl = async ({ url, on }: UrlQuestion): Promise<UrlAnswer> => {
		// `openAnswerOf()` checks the date too, but only when a page has had the URL
		if (on !== undefined && startOfNextDay(on) === undefined) {
			throw new RangeError(`Not a date written as yyyy-mm-dd: ${on}`);
		}
		const urls = navUrlsOf(url, origin);
		if (urls.length === 0) return { answer: 'never' };

		const { keys, checkedAtByKey } = await keysOf(urls);
		const candidates = await Promise.all(
			keys.map(async (key): Promise<Candidate[]> => {
				const [page, versions] = await Promise.all([reader.page(key), reader.versions(key)]);
				const checkedAt = checkedAtByKey.get(key);
				return page ? [{ page, versions, ...(checkedAt === undefined ? {} : { checkedAt }) }] : [];
			})
		);
		const pages = candidates.flat();
		const answer = openAnswerOf(urls, on, pages);
		if (answer.answer !== 'before-first' && answer.answer !== 'other-url') return answer;

		// The document of a page that is removed or redirects now has no title, so it is read from the newest snapshot
		// that is a page, as the layout of a page does
		const page = pages.find((candidate) => candidate.page.key === answer.key)?.page;
		const title = page?.title ?? (await reader.title(answer.key));
		return title === undefined ? answer : { ...answer, title };
	};

	return { openByUrl };
};
