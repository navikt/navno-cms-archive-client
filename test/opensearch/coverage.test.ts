// node:test's test() returns a promise the runner tracks itself
/* oxlint-disable typescript/no-floating-promises */
//
// The tests of `coverage()`, against a real OpenSearch: the one that OPEN_SEARCH_URI names. They store archives in
// indices of their own, each with a prefix that starts with `viewer-test-coverage-`, and delete those indices when
// they are done. `pnpm seed` has to have run first, because the indices are made with the mappings of the local
// archive.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { createCoverage } from '../../src/coverage.ts';
import { createOpenSearch } from '../../src/openSearch.ts';
import { type ArchivePage, documentsOf, otherSnapshot, pageSnapshot } from '../sampleArchive.ts';
import { deleteArchive, openSearchOptions, storeArchive } from './setUp.ts';

const PREFIX = 'viewer-test-coverage-';
const EMPTY_PREFIX = 'viewer-test-coverage-empty-';
// The archives of the pages that keep `status: page` after another page got their URL
const ON_SITE_PREFIX = 'viewer-test-coverage-on-site-';
const REMOVED_PREFIX = 'viewer-test-coverage-removed-';
// The archives of 100 and of 101 such pages: one round of `coverage()` reads 100
const ONE_ROUND_PREFIX = 'viewer-test-coverage-one-round-';
const TWO_ROUNDS_PREFIX = 'viewer-test-coverage-two-rounds-';
const PREFIXES = [PREFIX, EMPTY_PREFIX, ON_SITE_PREFIX, REMOVED_PREFIX, ONE_ROUND_PREFIX, TWO_ROUNDS_PREFIX];

const coverageOf = (indexPrefix: string) =>
	createCoverage(createOpenSearch({ ...openSearchOptions, indexPrefix })).coverage();

// Calls `coverage()` with a client that records the path of each request it sends
const recordedCoverageOf = async (indexPrefix: string) => {
	const requests: string[] = [];
	const recording: typeof fetch = (input, init) => {
		requests.push(`${init?.method ?? 'GET'} ${new URL(input instanceof Request ? input.url : input).pathname}`);
		return fetch(input, init);
	};
	const coverage = await createCoverage(
		createOpenSearch({ ...openSearchOptions, indexPrefix, fetch: recording })
	).coverage();
	return { coverage, requests: requests.toSorted() };
};

// A snapshot of a page with a name, at a time, at the URL with the path, or with the name as its path
const page = (name: string, number: number, capturedAt: string, path = `/${name}`) =>
	pageSnapshot({
		key: `${name}:no`,
		number,
		capturedAt,
		cause: 'replay',
		url: `https://www.nav.no${path}`,
		title: `${name} - nav.no`,
		body: '<p>Tekst</p>',
	});

// A snapshot of the removal of a page with a name, at a time, at the URL with the path
const removal = (name: string, number: number, capturedAt: string, path: string) =>
	otherSnapshot({ key: `${name}:no`, number, capturedAt, cause: 'sweep', url: `https://www.nav.no${path}` });

// Three pages. The oldest snapshot is from the page that is removed now, and so is the oldest check: a page that is
// removed is not checked again by a full sweep.
const documents = () =>
	documentsOf([
		{
			snapshots: [
				page('gammel', 1, '2019-12-01T19:46:03.057Z'),
				removal('gammel', 2, '2022-01-01T08:00:00.000Z', '/gammel'),
			],
			checkedAt: '2022-01-01T08:00:00.000Z',
		},
		{
			snapshots: [page('aap', 1, '2021-05-10T11:03:55.468Z'), page('aap', 2, '2026-11-03T15:07:37.045Z')],
			checkedAt: '2026-12-05T01:11:00.000Z',
		},
		{ snapshots: [page('ny', 1, '2026-12-01T08:00:00.000Z')], checkedAt: '2026-12-05T01:42:00.000Z' },
	]);

// Page `a` was at /x, and was unpublished. Page `b` was published at /x before the next capture, so `a` keeps
// `status: page`, and was last checked on 1 June. Each full sweep fetches /x after that. `b` is on the site at /x,
// or, with `bRemoved`, was removed from /x later, and /x is still fetched each night because of `a`.
const takenOver = ({ bRemoved }: { bRemoved: boolean }): ArchivePage[] => [
	{ snapshots: [page('a', 1, '2026-05-01T08:00:00.000Z', '/x')], checkedAt: '2026-06-01T01:07:00.000Z' },
	{
		snapshots: [
			page('b', 1, '2026-06-02T08:00:00.000Z', '/x'),
			...(bRemoved ? [removal('b', 2, '2026-09-01T01:00:00.000Z', '/x')] : []),
		],
		checkedAt: '2026-12-05T01:30:00.000Z',
	},
	{ snapshots: [page('c', 1, '2026-01-01T08:00:00.000Z')], checkedAt: '2026-12-05T01:40:00.000Z' },
	{ snapshots: [page('d', 1, '2026-01-01T08:00:00.000Z')], checkedAt: '2026-12-05T01:50:00.000Z' },
];

// `count` pages like `a` above, each at a URL of its own that another page got later. Page `old-<n>` was last checked
// n minutes after 01:00 on 1 January 2026, and the page that got its URL on 5 December at 01:00. Five more pages were
// checked on 5 December at 01:10.
const manyTakenOver = (count: number): ArchivePage[] => [
	...Array.from({ length: count }, (_, n): ArchivePage[] => [
		{
			snapshots: [page(`old-${n}`, 1, '2025-12-01T08:00:00.000Z', `/x-${n}`)],
			checkedAt: new Date(Date.parse('2026-01-01T01:00:00.000Z') + n * 60_000).toISOString(),
		},
		{ snapshots: [page(`new-${n}`, 1, '2026-02-01T08:00:00.000Z', `/x-${n}`)], checkedAt: '2026-12-05T01:00:00.000Z' },
	]).flat(),
	...['c', 'd', 'e', 'f', 'g'].map((name): ArchivePage => ({
		snapshots: [page(name, 1, '2026-01-01T08:00:00.000Z')],
		checkedAt: '2026-12-05T01:10:00.000Z',
	})),
];

before(() =>
	Promise.all([
		storeArchive(PREFIX, documents()),
		storeArchive(ON_SITE_PREFIX, documentsOf(takenOver({ bRemoved: false }))),
		storeArchive(REMOVED_PREFIX, documentsOf(takenOver({ bRemoved: true }))),
		storeArchive(ONE_ROUND_PREFIX, documentsOf(manyTakenOver(100))),
		storeArchive(TWO_ROUNDS_PREFIX, documentsOf(manyTakenOver(101))),
	])
);
after(() => Promise.all(PREFIXES.map((prefix) => deleteArchive(prefix))));

test('returns the time of the oldest snapshot', async () => {
	assert.equal((await coverageOf(PREFIX)).from, '2019-12-01T19:46:03.057Z');
});

test('returns the oldest check of a page that is on the site now', async () => {
	assert.equal((await coverageOf(PREFIX)).checkedSince, '2026-12-05T01:11:00.000Z');
});

test('leaves a page that is removed now out of the oldest check', async () => {
	// The page that is removed was last checked on 2022-01-01, which is older than both of the others
	assert.notEqual((await coverageOf(PREFIX)).checkedSince, '2022-01-01T08:00:00.000Z');
	assert.deepEqual(await coverageOf(PREFIX), {
		from: '2019-12-01T19:46:03.057Z',
		checkedSince: '2026-12-05T01:11:00.000Z',
	});
});

test('counts a page as checked when another page that is on the site was last checked at its URL', async () => {
	// Page `a` was last checked on 1 June, and /x on 5 December at 01:30, as page `b`
	assert.deepEqual(await coverageOf(ON_SITE_PREFIX), {
		from: '2026-01-01T08:00:00.000Z',
		checkedSince: '2026-12-05T01:30:00.000Z',
	});
});

test('counts a page as checked when a page that is removed now was last checked at its URL', async () => {
	// Page `b` is removed, and /x was checked on 5 December at 01:30 as page `b`
	assert.deepEqual(await coverageOf(REMOVED_PREFIX), {
		from: '2026-01-01T08:00:00.000Z',
		checkedSince: '2026-12-05T01:30:00.000Z',
	});
});

test('looks up the URLs of the 100 pages that were checked the longest ago, in one request', async () => {
	const { coverage, requests } = await recordedCoverageOf(ONE_ROUND_PREFIX);

	assert.equal(coverage.checkedSince, '2026-12-05T01:00:00.000Z');
	assert.deepEqual(requests, [
		`POST /${ONE_ROUND_PREFIX}ingestion-pages-v1/_search`,
		`POST /${ONE_ROUND_PREFIX}ingestion-pages-v1/_search`,
		`POST /${ONE_ROUND_PREFIX}ingestion-snapshots-v1/_search`,
	]);
});

test('reads the next pages when more than 100 pages have a URL that was checked later than they were', async () => {
	// Page `old-100` was last checked in January, and is the first page of the second round. Its URL was checked on
	// 5 December at 01:00, as the 100 URLs of the first round were.
	const { coverage, requests } = await recordedCoverageOf(TWO_ROUNDS_PREFIX);

	assert.equal(coverage.checkedSince, '2026-12-05T01:00:00.000Z');
	// The oldest snapshot, and two rounds of two searches
	assert.equal(requests.length, 5);
});

// This test runs before the next one stores the empty archive with the same prefix: the tests of one file run in
// order.
test('returns neither when the indices are not made yet', async () => {
	await deleteArchive(EMPTY_PREFIX);
	assert.deepEqual(await coverageOf(EMPTY_PREFIX), {});
});

test('returns neither for an archive without pages', async () => {
	// Four indices without a document
	await storeArchive(EMPTY_PREFIX, {});
	const { coverage, requests } = await recordedCoverageOf(EMPTY_PREFIX);

	assert.deepEqual(coverage, {});
	// No page, so no URL to look up
	assert.deepEqual(requests, [
		`POST /${EMPTY_PREFIX}ingestion-pages-v1/_search`,
		`POST /${EMPTY_PREFIX}ingestion-snapshots-v1/_search`,
	]);
});
