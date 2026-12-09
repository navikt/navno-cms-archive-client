// Reads what the archive covers, for a line such as "The archive has nav.no from December 2019 until today. The whole
// site was last checked on 5 December 2026 at 02:00."
//
// A page counts as checked when its URL was checked, as in a full sweep of the ingester (`targetsNotCheckedSince()` in
// `src/ingest/ingester.ts`): the latest check of any page that was last seen at the URL counts. A page can keep
// `status: page` and never be fetched again. Example: content A is at /x, A is unpublished, and content B is published
// at /x before the next capture. The ingester stores B, A keeps `page` as its latest snapshot, and each full sweep
// fetches /x once, for B. A's own `checkedAt` then stays at the time from before B, and the check of /x is the newer one.
import * as s from '@itsy/speck';
import type { OpenSearch } from './openSearch.ts';

/**
 * What the archive covers. `from` is the time of its oldest snapshot. `checkedSince` is the oldest of the times that
 * the URL of a page that is on the site now was last checked: every page on the site was checked at that time or
 * later. An archive without pages has neither.
 */
export type Coverage = { from?: string; checkedSince?: string };

// The number of pages that one round reads, of those with `status: page` that were checked the longest ago, and whose
// URLs it looks up. A round asks for one page more: the next page, whose own check decides whether another round is
// needed. One request for the latest check of every URL took 70 to 200 ms for 17 000 pages on 2026-12-07, too slow for
// a start page.
const PAGES_IN_ROUND = 100;

// The most rounds that `checkedSince` is looked for in. After them, `checkedSince` is the check of the next page when
// that is older than every check so far: older than the true time, or equal to it, and every page on the site was
// still checked at that time or later. It takes more than 1 000 pages whose URL another page took over.
const MOST_ROUNDS = 10;

// What OpenSearch answers for a `min` aggregation of a date. The time is in `value_as_string`, and an index without a
// value has `{ "value": null }`, without `value_as_string`.
const firstSchema = s.standard(
	s.object({
		aggregations: s.object({ first: s.object({ value_as_string: s.optional(s.string()) }) }),
	})
);

// The pages that were checked the longest ago, with the URL each was last seen at, and the values it is sorted by,
// which the next round starts after. With the filter path, an answer without hits has no `hits` at all, and never
// `hits` without `hits.hits`: OpenSearch answered `{"took":3}` for a search that found no page on 2026-12-08.
const oldestChecksSchema = s.standard(
	s.object({
		hits: s.optional(
			s.object({
				hits: s.array(
					s.object({
						fields: s.object({ lastSeenUrl: s.tuple([s.string()]), checkedAt: s.tuple([s.string()]) }),
						sort: s.array(s.union(s.number(), s.string())),
					})
				),
			})
		),
	})
);

// The latest check of the pages that were last seen at each URL
const urlChecksSchema = s.standard(
	s.object({
		aggregations: s.object({
			urls: s.object({
				buckets: s.array(s.object({ key: s.string(), lastCheck: s.object({ value_as_string: s.string() }) })),
			}),
		}),
	})
);

// A page with `status: page`, as a round reads it
type CheckedPage = { lastSeenUrl: string; checkedAt: string; sort: (number | string)[] };

// Returns the oldest of some times written as ISO 8601, or undefined for none.
//
// `oldestOf(['2026-12-05T01:11:00.000Z', '2026-06-01T01:07:00.000Z'])` → `'2026-06-01T01:07:00.000Z'`
const oldestOf = (times: string[]): string | undefined =>
	times.reduce<string | undefined>(
		(oldest, time) => (oldest === undefined || Date.parse(time) < Date.parse(oldest) ? time : oldest),
		undefined
	);

/**
 * Makes `coverage()`, which reads what the archive covers.
 *
 * `coverage()` sends two searches at the same time: one for the time of the oldest snapshot, and one for the 101 pages
 * with `status: page` that were checked the longest ago. It then sends a third, for the latest check of any page that
 * was last seen at the URL of each of the first 100. The oldest of those checks is `checkedSince` when there is no
 * 101st page, or when that page was checked at that time or later: every page after it was checked later still.
 * Otherwise it reads the next 101 pages after the 100th, and the checks of their URLs, in the same way, for at most 10
 * rounds. After them, `checkedSince` is the check of the next page, which is then older than the true time.
 *
 * `checkedSince` is not the time a full sweep was requested. The ingester stores that as the document `sweep` in
 * `ingestion-state-v1`, but only the app stores it, and the archive doesn't store whether the sweep was completed. The
 * oldest check is true whatever happened to a sweep. A page that is removed now is left out, because a full sweep
 * doesn't check it again, and its check counts only for the URL it was last seen at.
 *
 * @example
 * ```ts
 * const { coverage } = createCoverage(createOpenSearch(options));
 * await coverage();
 * // { from: '2019-12-01T19:46:03.057Z', checkedSince: '2026-12-05T01:11:00.000Z' }, in the local archive
 * ```
 */
export const createCoverage = (openSearch: OpenSearch) => {
	const { snapshots: snapshotsIndex, pages: pagesIndex } = openSearch.indices;

	// Reads the pages of one round: the next 101 pages with `status: page` in the order of their checks, the oldest
	// first, after the sort values of the last page of the round before. None when the archive has no pages index.
	//
	// `await pagesAfter(undefined)` → `[{ lastSeenUrl: 'https://www.nav.no/aap', checkedAt: '2026-12-05T01:11:00.000Z',
	// sort: [1796433060000, 'baf59cae-6de9-48fb-b8fb-4d873a275112:no'] }, …]`, in the local archive
	const pagesAfter = async (after: CheckedPage['sort'] | undefined): Promise<CheckedPage[]> => {
		const answer = await openSearch.search(
			pagesIndex,
			{
				size: PAGES_IN_ROUND + 1,
				track_total_hits: false,
				query: { term: { status: 'page' } },
				// The key makes the order complete, so that the next round starts after exactly the pages of this one
				sort: [{ checkedAt: 'asc' }, { key: 'asc' }],
				// The first round has no page to start after: JSON leaves out a value that is undefined
				search_after: after,
				_source: false,
				docvalue_fields: ['lastSeenUrl', 'checkedAt'],
			},
			oldestChecksSchema,
			['took', 'hits.hits.fields', 'hits.hits.sort']
		);
		return (answer?.hits?.hits ?? []).map(({ fields, sort }) => ({
			lastSeenUrl: fields.lastSeenUrl[0],
			checkedAt: fields.checkedAt[0],
			sort,
		}));
	};

	// Returns the latest check of each URL: the latest check of any page that was last seen at it. The page itself was
	// last seen at its URL, so its bucket is there, and is at least its own check. Without the answer, as when the index
	// was deleted between the requests, its own check is the one that is known.
	//
	// `await urlChecksOf([{ lastSeenUrl: 'https://www.nav.no/x', checkedAt: '2026-06-01T01:07:00.000Z', … }])`
	// → `['2026-12-05T01:30:00.000Z']`, when another page that was last seen at /x was checked then
	const urlChecksOf = async (pages: CheckedPage[]): Promise<string[]> => {
		const urls = [...new Set(pages.map(({ lastSeenUrl }) => lastSeenUrl))];
		const answer = await openSearch.search(
			pagesIndex,
			{
				size: 0,
				track_total_hits: false,
				query: { terms: { lastSeenUrl: urls } },
				aggs: {
					urls: {
						terms: { field: 'lastSeenUrl', size: urls.length },
						aggs: { lastCheck: { max: { field: 'checkedAt' } } },
					},
				},
			},
			urlChecksSchema,
			['took', 'aggregations.urls.buckets.key', 'aggregations.urls.buckets.lastCheck.value_as_string']
		);
		const lastCheckByUrl = new Map(
			(answer?.aggregations.urls.buckets ?? []).map(({ key, lastCheck }) => [key, lastCheck.value_as_string])
		);
		return pages.map(({ lastSeenUrl, checkedAt }) => lastCheckByUrl.get(lastSeenUrl) ?? checkedAt);
	};

	// Returns the oldest time that the URL of a page with `status: page` was last checked, or undefined when the
	// archive has no such page or no pages index. `round` is the pages of a round, `number` is its number, from 1, and
	// `soFar` has the oldest check of a URL of the rounds before, and nothing in the first round. Each round runs after
	// the one before, because it starts after its last page.
	//
	// `await checkedSinceOf(firstRound, 1, [])` → `'2026-12-05T01:00:00.000Z'`, when 101 pages were last checked
	// in January 2026, each at a URL that another page took over and that was checked on 5 December at 01:00, and the
	// other pages later
	const checkedSinceOf = async (round: CheckedPage[], number: number, soFar: string[]): Promise<string | undefined> => {
		const lookedUp = round.slice(0, PAGES_IN_ROUND);
		if (lookedUp.length === 0) return oldestOf(soFar);
		const checks = await urlChecksOf(lookedUp);
		const oldest = oldestOf([...soFar, ...checks]);
		const next = round[PAGES_IN_ROUND];
		// The check of a URL is never older than the check of a page that was last seen at it, and every page after the
		// next one was checked at the time of the next one or later
		if (next === undefined || oldest === undefined || Date.parse(next.checkedAt) >= Date.parse(oldest)) return oldest;
		if (number === MOST_ROUNDS) return next.checkedAt;
		return checkedSinceOf(await pagesAfter(lookedUp.at(-1)?.sort), number + 1, [oldest]);
	};

	/** Returns what the archive covers. Neither time when the indices are empty, or are not made. */
	const coverage = async (): Promise<Coverage> => {
		const [snapshots, firstRound] = await Promise.all([
			openSearch.search(
				snapshotsIndex,
				{ size: 0, track_total_hits: false, aggs: { first: { min: { field: 'capturedAt' } } } },
				firstSchema,
				['took', 'aggregations']
			),
			pagesAfter(undefined),
		]);
		const from = snapshots?.aggregations.first.value_as_string;
		const checkedSince = await checkedSinceOf(firstRound, 1, []);
		return { ...(from === undefined ? {} : { from }), ...(checkedSince === undefined ? {} : { checkedSince }) };
	};

	return { coverage };
};
