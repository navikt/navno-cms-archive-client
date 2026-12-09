// The documents of the tests of `openByUrl()`: the five made-up pages of section 3.5 of the plan of step 2, each with a
// title, a sixth page that is removed now and has had a URL of its own, a seventh that has snapshots and no document of
// its own, and an eighth whose only snapshot is a removal. Then two pages of which one moved to the URL of the other
// after it was removed, two pages whose URLs differ only by a query string, a page that was removed and came back at
// another URL, three pages that have had one URL, and two pages that have had one URL, where the page with more
// snapshots with the URL had it last.
//
// | Page                | Its snapshots, each at 08:00 UTC                                                                       |
// | ------------------- | ------------------------------------------------------------------------------------------------------ |
// | `a:no`              | 1: 2020-01-10 at `N/x`. 2: 2021-01-10 at `N/x`. 3: 2022-06-01, removed, at `N/x`                        |
// | `b:no`              | 1: 2023-01-10 at `N/x`                                                                                 |
// | `c:no`              | 1: 2020-03-01 at `N/gammel`. 2: 2021-03-01 at `N/gammel`. 3: 2024-02-04 at `N/ny`                      |
// | `d:no`              | 1: 2022-05-01 at `N/d-gammel`. The page was last seen at `N/d-ny`                                      |
// | `e:no`              | 1: 2021-05-01 at `N/e`. 2: 2024-05-12, a redirect from `N/e` to `N/f`                                  |
// | `f:no`              | 1: 2021-02-01 at `N/fjernet`. 2: 2022-02-01 at `N/fjernet`, with another title. 3: 2023-03-01, removed |
// | `g:no`              | 1: 2022-01-01 at `N/uten-side`. The pages index has no document of it                                  |
// | `h:no`              | 1: 2022-01-01, removed, at `N/bare-fjernet`. It has never been a page, so it has no title              |
// | `p:no`              | 1: 2021-01-10 at `N/flyttet-til`. 2: 2022-06-01, removed, at `N/flyttet-til`                           |
// | `q:no`              | 1: 2020-03-01 at `N/q-gammel`. The page was last seen at `N/flyttet-til`, and checked 2026-12-05 01:00 |
// | `path:/sok?ord=aap` | 1: 2024-01-10 at `N/sok?ord=aap`                                                                       |
// | `path:/sok`         | 1: 2025-01-10 at `N/sok`                                                                               |
// | `r:no`              | 1: 2020-03-01 at `N/r-gammel`. 2: 2021-03-01, removed, at `N/r-gammel`. 3: 2024-02-04 at `N/r-ny`       |
// | `t1:no`             | 1: 2020-01-01 at `N/tre`. 2: 2020-06-01 at `N/tre`. 3: 2021-01-01, removed, at `N/tre`                  |
// | `t2:no`             | 1: 2022-01-01 at `N/tre`. 2: 2022-06-01 at `N/tre`. 3: 2023-01-01, removed, at `N/tre`                  |
// | `t3:no`             | 1: 2024-01-01 at `N/tre`. The page was last seen at `N/tre-ny`                                         |
// | `u1:no`             | 1: 2023-01-01 at `N/to-sider`. 2: 2023-06-01 at `N/to-sider`. 3: 2024-01-01 at `N/to-sider`            |
// | `u2:no`             | 1: 2022-01-01 at `N/to-sider`. 2: 2022-06-01, removed, at `N/to-sider`                                 |
//
// A page was last checked at the time of its newest snapshot, unless the table has another time.
import { type ArchivePage, type Documents, documentsOf, otherSnapshot, pageSnapshot } from '../sampleArchive.ts';

/** The origin of every URL in the archive. */
export const N = 'https://www.nav.no';

// A snapshot of a page, from 08:00 UTC on a date
const page = (key: string, number: number, date: string, path: string, title: string) =>
	pageSnapshot({
		key,
		number,
		capturedAt: `${date}T08:00:00.000Z`,
		cause: 'replay',
		url: `${N}${path}`,
		title,
		body: `<h1>${title}</h1><p>Tekst</p>`,
	});

// A snapshot of a removal, or of a redirect when it has a `location`, from 08:00 UTC on a date
const other = (key: string, number: number, date: string, path: string, location?: string) =>
	otherSnapshot({
		key,
		number,
		capturedAt: `${date}T08:00:00.000Z`,
		cause: 'sweep',
		url: `${N}${path}`,
		...(location === undefined ? {} : { location }),
	});

/** The titles of the pages, as their newest snapshot that is a page has them. */
export const TITLES = {
	a: 'Side A - nav.no',
	b: 'Side B - nav.no',
	c: 'Side C - nav.no',
	d: 'Side D - nav.no',
	e: 'Side E - nav.no',
	f: 'Side F, som er fjernet - nav.no',
	u1: 'Side U1 - nav.no',
	u2: 'Side U2 - nav.no',
};

const PAGES: ArchivePage[] = [
	{
		snapshots: [
			page('a:no', 1, '2020-01-10', '/x', 'Side A, første tittel - nav.no'),
			page('a:no', 2, '2021-01-10', '/x', TITLES.a),
			other('a:no', 3, '2022-06-01', '/x'),
		],
	},
	{ snapshots: [page('b:no', 1, '2023-01-10', '/x', TITLES.b)] },
	{
		snapshots: [
			page('c:no', 1, '2020-03-01', '/gammel', TITLES.c),
			page('c:no', 2, '2021-03-01', '/gammel', TITLES.c),
			page('c:no', 3, '2024-02-04', '/ny', TITLES.c),
		],
	},
	{ snapshots: [page('d:no', 1, '2022-05-01', '/d-gammel', TITLES.d)], lastSeenUrl: `${N}/d-ny` },
	{
		snapshots: [page('e:no', 1, '2021-05-01', '/e', TITLES.e), other('e:no', 2, '2024-05-12', '/e', `${N}/f`)],
	},
	{
		snapshots: [
			page('f:no', 1, '2021-02-01', '/fjernet', 'Side F, første tittel - nav.no'),
			page('f:no', 2, '2022-02-01', '/fjernet', TITLES.f),
			other('f:no', 3, '2023-03-01', '/fjernet'),
		],
	},
	{ snapshots: [page('g:no', 1, '2022-01-01', '/uten-side', 'Side G - nav.no')] },
	{ snapshots: [other('h:no', 1, '2022-01-01', '/bare-fjernet')] },
	{
		snapshots: [
			page('p:no', 1, '2021-01-10', '/flyttet-til', 'Side P - nav.no'),
			other('p:no', 2, '2022-06-01', '/flyttet-til'),
		],
	},
	{
		snapshots: [page('q:no', 1, '2020-03-01', '/q-gammel', 'Side Q - nav.no')],
		lastSeenUrl: `${N}/flyttet-til`,
		checkedAt: '2026-12-05T01:00:00.000Z',
	},
	{ snapshots: [page('path:/sok?ord=aap', 1, '2024-01-10', '/sok?ord=aap', 'Søk etter aap - nav.no')] },
	{ snapshots: [page('path:/sok', 1, '2025-01-10', '/sok', 'Søk - nav.no')] },
	{
		snapshots: [
			page('r:no', 1, '2020-03-01', '/r-gammel', 'Side R - nav.no'),
			other('r:no', 2, '2021-03-01', '/r-gammel'),
			page('r:no', 3, '2024-02-04', '/r-ny', 'Side R - nav.no'),
		],
	},
	{
		snapshots: [
			page('t1:no', 1, '2020-01-01', '/tre', 'Side T1 - nav.no'),
			page('t1:no', 2, '2020-06-01', '/tre', 'Side T1 - nav.no'),
			other('t1:no', 3, '2021-01-01', '/tre'),
		],
	},
	{
		snapshots: [
			page('t2:no', 1, '2022-01-01', '/tre', 'Side T2 - nav.no'),
			page('t2:no', 2, '2022-06-01', '/tre', 'Side T2 - nav.no'),
			other('t2:no', 3, '2023-01-01', '/tre'),
		],
	},
	{ snapshots: [page('t3:no', 1, '2024-01-01', '/tre', 'Side T3 - nav.no')], lastSeenUrl: `${N}/tre-ny` },
	{
		snapshots: [
			page('u1:no', 1, '2023-01-01', '/to-sider', TITLES.u1),
			page('u1:no', 2, '2023-06-01', '/to-sider', TITLES.u1),
			page('u1:no', 3, '2024-01-01', '/to-sider', TITLES.u1),
		],
	},
	{ snapshots: [page('u2:no', 1, '2022-01-01', '/to-sider', TITLES.u2), other('u2:no', 2, '2022-06-01', '/to-sider')] },
];

/**
 * Returns the documents of the archive of the tests of `openByUrl()`, for each index by their ids. The page `g:no` has
 * its snapshot and no document in the pages index, as when a pod of the ingester was stopped between the two writes.
 *
 * @example
 * ```ts
 * const documents = urlDocuments();
 * Object.keys(documents['ingestion-pages-v1']); // ['a:no', 'b:no', 'c:no', 'd:no', 'e:no', 'f:no', 'h:no', 'p:no', …]
 * documents['ingestion-pages-v1']['d:no'].lastSeenUrl; // 'https://www.nav.no/d-ny'
 * ```
 */
export const urlDocuments = (): Documents => {
	const documents = documentsOf(PAGES);
	const pages = Object.entries(documents['ingestion-pages-v1'] ?? {}).filter(([id]) => id !== 'g:no');
	return { ...documents, 'ingestion-pages-v1': Object.fromEntries(pages) };
};
