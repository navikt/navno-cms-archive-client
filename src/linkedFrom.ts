// Reads which pages linked to a page on a date, the titles of the snapshots that are listed, and the page that had a
// URL before a time, such as the page that a redirect goes to.
//
// The links of a snapshot are in `links.href`, with the URL of each link as the parser of the ingester resolved it,
// with its query string and its fragment. A link to `/aap#sok` is `https://www.nav.no/aap#sok`, so a link to a page is
// its URL, or a URL that starts with its URL and `#` or `?`.
import * as s from '@itsy/speck';
import { documentId, type OpenSearch } from './openSearch.ts';

/**
 * A page that linked to a page on a date. `number` is its snapshot that was on the site then, and has the link.
 * `since` is the time of its oldest snapshot with the link. `unbroken` is true when every snapshot of the page from
 * that one to `number` has the link.
 *
 * @example
 * `{ key: '22b96ae7-b1c6-4d06-a3d0-c73efecd4b8f:no', number: 1, since: '2026-12-06T11:02:35.360Z', unbroken: true }`
 */
export type LinkingPage = { key: string; number: number; since: string; unbroken: boolean };

/**
 * The URL and the title of a snapshot. A snapshot without a title, such as a removal, has none.
 *
 * @example
 * `{ key: '22b96ae7-…:no', number: 1, url: 'https://www.nav.no/no/…/arkiv-grunnstonad-per-31.mars-2016-2025', title: 'Arkiv - Grunnstønad per 31. mars 2016-2025 - nav.no' }`
 */
export type SnapshotTitle = { key: string; number: number; url: string; title?: string };

// The most pages that one aggregation by key lists. OpenSearch returns at most 65 535 buckets
// (`search.max_buckets`), and a page that more pages than this have linked to gets a number that is too low.
const MOST_PAGES = 10_000;

// What OpenSearch answers for the pages that have linked to a URL: for each page, the number of its snapshots with the
// link, the lowest and the highest of their numbers, and the time of the oldest of them. A `max` or a `min` of a date
// has the time in milliseconds as `value`, and as text in `value_as_string`.
const linkingSchema = s.standard(
	s.object({
		aggregations: s.object({
			pages: s.object({
				buckets: s.array(
					s.object({
						key: s.string(),
						doc_count: s.number(),
						oldest: s.object({ value: s.number() }),
						newest: s.object({ value: s.number() }),
						since: s.object({ value_as_string: s.string() }),
					})
				),
			}),
		}),
	})
);

// What OpenSearch answers for the newest snapshot of each page before a time
const newestSchema = s.standard(
	s.object({
		aggregations: s.object({
			pages: s.object({ buckets: s.array(s.object({ key: s.string(), newest: s.object({ value: s.number() }) })) }),
		}),
	})
);

const titlesSchema = s.standard(
	s.object({
		hits: s.object({
			hits: s.array(
				s.object({
					_source: s.object({ key: s.string(), number: s.number(), url: s.string(), title: s.optional(s.string()) }),
				})
			),
		}),
	})
);

const keySchema = s.standard(
	s.object({
		hits: s.object({ hits: s.array(s.object({ fields: s.object({ key: s.tuple([s.string()]) }) })) }),
	})
);

/**
 * Makes `linkedFrom()`, `snapshotTitles()` and `pageWithUrl()`, which read the links between the pages of the archive.
 *
 * `linkedFrom()` sends two searches, the second after the first. The first finds the pages whose snapshots from before
 * a time have a link to the URL. The second finds the newest snapshot of each of those pages before the time, and a page
 * is in the list only when that snapshot is the newest one with the link: a page that was edited and lost the link, or
 * that was removed, has a newer snapshot. The second is not sent when the first found no page.
 *
 * @example
 * ```ts
 * const { linkedFrom, snapshotTitles, pageWithUrl } = createLinkLookup(createOpenSearch(options));
 * await linkedFrom('https://www.nav.no/aap', {
 * 	before: '2026-12-06T23:00:00.000Z',
 * 	except: 'baf59cae-6de9-48fb-b8fb-4d873a275112:no',
 * });
 * // [
 * //   { key: 'b9d9573f-5ca4-46e0-aad6-d1e0b3d17a0a:no', number: 4, since: '2020-08-14T12:19:09.859Z', unbroken: false },
 * //   { key: 'c2f1a6b0-7d3e-4f58-9a1b-6e4d2c8f0a37:nn', number: 2, since: '2025-02-03T08:00:05.000Z', unbroken: true },
 * // ], in the sample archive of the tests
 * await snapshotTitles([{ key: 'c2f1a6b0-7d3e-4f58-9a1b-6e4d2c8f0a37:nn', number: 2 }]);
 * // [{ key: 'c2f1a6b0-…:nn', number: 2, url: 'https://www.nav.no/hjelpemidler/nn', title: 'Hjelpemiddel og tilrettelegging - nav.no' }]
 * await pageWithUrl('https://www.nav.no/hjelpemidler/nn', '2025-02-03T23:00:00.000Z');
 * // 'c2f1a6b0-7d3e-4f58-9a1b-6e4d2c8f0a37:nn'
 * ```
 */
export const createLinkLookup = (openSearch: OpenSearch) => {
	const { snapshots: snapshotsIndex } = openSearch.indices;

	/**
	 * Lists the pages that linked to a URL when the time `before` began, the oldest link first, and then by key. `url`
	 * is the URL that the page had then. A link to the URL with a fragment or a query string counts, and a link to a URL
	 * that only starts with it doesn't: `https://www.nav.no/aap#sok` and `https://www.nav.no/aap?kilde=tabell` are links
	 * to /aap, and `https://www.nav.no/aap/kalkulator` is not. The page with the key `except` is left out: a page links
	 * to itself. No pages when the index is not made.
	 */
	const linkedFrom = async (
		url: string,
		{ before, except }: { before: string; except: string }
	): Promise<LinkingPage[]> => {
		const beforeTime = { range: { capturedAt: { lt: before } } };
		const linking = await openSearch.search(
			snapshotsIndex,
			{
				size: 0,
				query: {
					bool: {
						filter: [
							beforeTime,
							{
								bool: {
									should: [
										{ term: { 'links.href': url } },
										{ prefix: { 'links.href': `${url}#` } },
										{ prefix: { 'links.href': `${url}?` } },
									],
									minimum_should_match: 1,
								},
							},
						],
						must_not: [{ term: { key: except } }],
					},
				},
				aggs: {
					pages: {
						terms: { field: 'key', size: MOST_PAGES },
						aggs: {
							newest: { max: { field: 'number' } },
							oldest: { min: { field: 'number' } },
							since: { min: { field: 'capturedAt' } },
						},
					},
				},
			},
			linkingSchema
		);
		const buckets = linking?.aggregations.pages.buckets ?? [];
		if (buckets.length === 0) return [];

		const newestBefore = await openSearch.search(
			snapshotsIndex,
			{
				size: 0,
				query: { bool: { filter: [{ terms: { key: buckets.map(({ key }) => key) } }, beforeTime] } },
				aggs: { pages: { terms: { field: 'key', size: MOST_PAGES }, aggs: { newest: { max: { field: 'number' } } } } },
			},
			newestSchema
		);
		const newestByKey = new Map(
			(newestBefore?.aggregations.pages.buckets ?? []).map((bucket) => [bucket.key, bucket.newest.value])
		);

		return (
			buckets
				.filter(({ key, newest }) => newestByKey.get(key) === newest.value)
				// The snapshots of a page are numbered 1, 2, 3 and so on, without a gap. When as many snapshots have the link
				// as there are numbers from the oldest to the newest, every snapshot between them has it.
				.map(({ key, doc_count, oldest, newest, since }) => ({
					key,
					number: newest.value,
					since: since.value_as_string,
					unbroken: doc_count === newest.value - oldest.value + 1,
				}))
				.sort((a, b) => (a.since === b.since ? a.key.localeCompare(b.key) : a.since < b.since ? -1 : 1))
		);
	};

	/**
	 * Returns the URL and the title of each snapshot, in the order they are given. A snapshot that the archive doesn't
	 * have is left out. Sends no request for no snapshots. The title is a text field, which OpenSearch reads from the
	 * document, so the list is read only for the snapshots that are shown.
	 */
	const snapshotTitles = async (snapshots: { key: string; number: number }[]): Promise<SnapshotTitle[]> => {
		if (snapshots.length === 0) return [];
		const answer = await openSearch.search(
			snapshotsIndex,
			{
				size: snapshots.length,
				query: { ids: { values: snapshots.map(({ key, number }) => documentId(`${key}:${number}`)) } },
				_source: ['key', 'number', 'url', 'title'],
			},
			titlesSchema
		);
		// OpenSearch returns the hits in an order of its own
		const byId = new Map((answer?.hits.hits ?? []).map(({ _source }) => [`${_source.key}:${_source.number}`, _source]));
		return snapshots.flatMap(({ key, number }) => {
			const found = byId.get(`${key}:${number}`);
			return found === undefined ? [] : [found];
		});
	};

	// Returns the key of the page of the newest snapshot that has exactly the URL and is from before the time `before`
	const pageWithExactUrl = async (url: string, before: string): Promise<string | undefined> => {
		const answer = await openSearch.search(
			snapshotsIndex,
			{
				size: 1,
				query: { bool: { filter: [{ term: { url } }, { range: { capturedAt: { lt: before } } }] } },
				sort: [{ capturedAt: 'desc' }],
				_source: false,
				docvalue_fields: ['key'],
			},
			keySchema
		);
		return answer?.hits.hits[0]?.fields.key[0];
	};

	/**
	 * Returns the key of the page whose newest snapshot with the URL is the newest one before the time `before`, or
	 * undefined when no snapshot from before then has the URL. A page that moved to the URL without a change to its
	 * content has no snapshot with the URL, and is not found.
	 *
	 * The URL of a redirect is stored with its query string and its fragment, and the URL of a snapshot has no fragment.
	 * The fragment is therefore left out. A URL with a query string is looked for as it is first, and when no snapshot
	 * has it, without the query string, in a second request: `https://www.nav.no/hjelpemidler/nn?x=1#sok` finds the page
	 * at `https://www.nav.no/hjelpemidler/nn`. A slash at the end is not handled: `https://www.nav.no/aap/` doesn't find
	 * the page at `https://www.nav.no/aap`.
	 */
	const pageWithUrl = async (url: string, before: string): Promise<string | undefined> => {
		const [withoutFragment = url] = url.split('#', 1);
		const [withoutQuery = withoutFragment] = withoutFragment.split('?', 1);
		const found = await pageWithExactUrl(withoutFragment, before);
		if (found !== undefined || withoutQuery === withoutFragment) return found;
		return pageWithExactUrl(withoutQuery, before);
	};

	return { linkedFrom, snapshotTitles, pageWithUrl };
};
