// node:test's test() returns a promise the runner tracks itself
/* oxlint-disable typescript/no-floating-promises */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Version } from '../src/archive.ts';
import { type Candidate, openAnswerOf } from '../src/openAnswer.ts';

const N = 'https://www.nav.no';

// A snapshot from 08:00 UTC on a date
const snapshot = (key: string, number: number, date: string, path: string, fields: Partial<Version> = {}): Version => ({
	key,
	number,
	status: 'page',
	capturedAt: `${date}T08:00:00.000Z`,
	cause: 'replay',
	url: `${N}${path}`,
	...fields,
});

// A page with its snapshots, the oldest first. The document of the page has the newest snapshot, and the URL that it
// was last seen at, which is the URL of the newest snapshot unless another is given. With `checkedAt`, the candidate
// has the time the page was last checked, as `openByUrl()` gives it to a page that was last seen at one of the URLs.
const candidate = (versions: Version[], lastSeenUrl?: string, checkedAt?: string): Candidate => {
	const newest = versions.at(-1);
	const key = versions[0]?.key ?? 'tom:no';
	return {
		page: {
			key,
			number: newest?.number ?? 0,
			status: newest?.status ?? 'page',
			capturedAt: newest?.capturedAt ?? '2026-12-01T08:00:00.000Z',
			checkedAt: '2026-12-05T01:00:00.000Z',
			lastSeenUrl: lastSeenUrl ?? newest?.url ?? `${N}/tom`,
		},
		versions,
		...(checkedAt === undefined ? {} : { checkedAt }),
	};
};

// The five pages of the examples in section 3.5 of the plan of step 2
const a = candidate([
	snapshot('a:no', 1, '2020-01-10', '/x'),
	snapshot('a:no', 2, '2021-01-10', '/x'),
	snapshot('a:no', 3, '2022-06-01', '/x', { status: 'gone', cause: 'sweep' }),
]);
const b = candidate([snapshot('b:no', 1, '2023-01-10', '/x')]);
const c = candidate([
	snapshot('c:no', 1, '2020-03-01', '/gammel'),
	snapshot('c:no', 2, '2021-03-01', '/gammel'),
	snapshot('c:no', 3, '2024-02-04', '/ny'),
]);
const d = candidate([snapshot('d:no', 1, '2022-05-01', '/d-gammel')], `${N}/d-ny`);
const e = candidate([
	snapshot('e:no', 1, '2021-05-01', '/e'),
	snapshot('e:no', 2, '2024-05-12', '/e', { status: 'redirect', cause: 'sweep', location: `${N}/f` }),
]);

test('answers that the URL has never been a page when no page has had it', () => {
	assert.deepEqual(openAnswerOf([`${N}/finnes-ikke`], '2026-11-27', []), { answer: 'never' });
	assert.deepEqual(openAnswerOf([`${N}/finnes-ikke`], undefined, []), { answer: 'never' });
	// `openByUrl()` checks the date itself, before it asks for the candidates
	assert.deepEqual(openAnswerOf([`${N}/finnes-ikke`], '2023-02-30', []), { answer: 'never' });
});

test('opens the page that had the URL on the date, of two pages that have had it', () => {
	assert.deepEqual(openAnswerOf([`${N}/x`], '2021-06-01', [a, b]), { answer: 'page', key: 'a:no', on: '2021-06-01' });
	assert.deepEqual(openAnswerOf([`${N}/x`], '2021-06-01', [b, a]), { answer: 'page', key: 'a:no', on: '2021-06-01' });
});

test('opens a page on a date when it was removed, and no other page had the URL yet', () => {
	assert.deepEqual(openAnswerOf([`${N}/x`], '2022-09-01', [a, b]), { answer: 'page', key: 'a:no', on: '2022-09-01' });
});

test('opens the page that got the URL on the date', () => {
	assert.deepEqual(openAnswerOf([`${N}/x`], '2023-01-10', [a, b]), { answer: 'page', key: 'b:no', on: '2023-01-10' });
	assert.deepEqual(openAnswerOf([`${N}/x`], '2023-01-09', [a, b]), { answer: 'page', key: 'a:no', on: '2023-01-09' });
});

test('answers that the date is before the first version, for the page that had the URL first', () => {
	const expected = {
		answer: 'before-first',
		key: 'a:no',
		on: '2019-06-01',
		first: { number: 1, capturedAt: '2020-01-10T08:00:00.000Z' },
	};

	assert.deepEqual(openAnswerOf([`${N}/x`], '2019-06-01', [a, b]), expected);
	assert.deepEqual(openAnswerOf([`${N}/x`], '2019-06-01', [b, a]), expected);
	assert.deepEqual(openAnswerOf([`${N}/ny`], '2019-01-01', [c]), {
		answer: 'before-first',
		key: 'c:no',
		on: '2019-01-01',
		first: { number: 1, capturedAt: '2020-03-01T08:00:00.000Z' },
	});
});

test('opens the page that had the URL last when there is no date', () => {
	assert.deepEqual(openAnswerOf([`${N}/x`], undefined, [a, b]), { answer: 'page', key: 'b:no' });
	assert.deepEqual(openAnswerOf([`${N}/x`], undefined, [b, a]), { answer: 'page', key: 'b:no' });
	assert.deepEqual(openAnswerOf([`${N}/gammel`], undefined, [c]), { answer: 'page', key: 'c:no' });
});

test('answers that the page had moved away from the URL, with the time it moved and its URL now', () => {
	assert.deepEqual(openAnswerOf([`${N}/gammel`], '2026-11-27', [c]), {
		answer: 'other-url',
		key: 'c:no',
		on: '2026-11-27',
		urlOnDate: `${N}/ny`,
		urlNow: `${N}/ny`,
		until: '2024-02-04T08:00:00.000Z',
	});
});

test('opens the page on a date when it had the URL', () => {
	assert.deepEqual(openAnswerOf([`${N}/gammel`], '2020-06-01', [c]), {
		answer: 'page',
		key: 'c:no',
		on: '2020-06-01',
	});
});

test('answers that the page got the URL later, with the time it got it', () => {
	assert.deepEqual(openAnswerOf([`${N}/ny`], '2021-06-01', [c]), {
		answer: 'other-url',
		key: 'c:no',
		on: '2021-06-01',
		urlOnDate: `${N}/gammel`,
		urlNow: `${N}/ny`,
		since: '2024-02-04T08:00:00.000Z',
	});
});

test('opens a page by the URL it was last seen at, which no snapshot has, when it was checked there before the date ended', () => {
	const checked = candidate([snapshot('d:no', 1, '2022-05-01', '/d-gammel')], `${N}/d-ny`, '2026-11-20T01:00:00.000Z');

	assert.deepEqual(openAnswerOf([`${N}/d-ny`], '2026-11-27', [checked]), {
		answer: 'page',
		key: 'd:no',
		on: '2026-11-27',
	});
	assert.deepEqual(openAnswerOf([`${N}/d-ny`], undefined, [d]), { answer: 'page', key: 'd:no' });
	assert.deepEqual(openAnswerOf([`${N}/d-gammel`], '2026-11-27', [d]), {
		answer: 'page',
		key: 'd:no',
		on: '2026-11-27',
	});
});

test('has no time for a URL that only the document of the page has', () => {
	const moved = candidate(
		[snapshot('d:no', 1, '2022-05-01', '/d-gammel'), snapshot('d:no', 2, '2023-05-01', '/d-gammel')],
		`${N}/d-ny`
	);

	assert.deepEqual(openAnswerOf([`${N}/d-ny`], '2022-09-01', [moved]), {
		answer: 'other-url',
		key: 'd:no',
		on: '2022-09-01',
		urlOnDate: `${N}/d-gammel`,
		urlNow: `${N}/d-ny`,
	});
});

test('opens a page on a date when its URL redirected', () => {
	assert.deepEqual(openAnswerOf([`${N}/e`], '2025-01-01', [e]), { answer: 'page', key: 'e:no', on: '2025-01-01' });
});

test('takes a URL that is one of several', () => {
	assert.deepEqual(openAnswerOf([`${N}/x?utm=1`, `${N}/x`], '2021-06-01', [a]), {
		answer: 'page',
		key: 'a:no',
		on: '2021-06-01',
	});
});

test('leaves out a page without a snapshot', () => {
	const empty = candidate([]);

	assert.deepEqual(openAnswerOf([`${N}/tom`], '2026-11-27', [empty]), { answer: 'never' });
	assert.deepEqual(openAnswerOf([`${N}/tom`], undefined, [empty]), { answer: 'never' });
	assert.deepEqual(openAnswerOf([`${N}/x`], '2023-01-10', [empty, b]), {
		answer: 'page',
		key: 'b:no',
		on: '2023-01-10',
	});
});

test('takes a snapshot from midnight in Norway to be of the day that starts then', () => {
	const fromMidnight = candidate([snapshot('b:no', 1, '2023-01-10', '/x', { capturedAt: '2023-01-10T23:00:00.000Z' })]);

	assert.deepEqual(openAnswerOf([`${N}/x`], '2023-01-10', [a, fromMidnight]), {
		answer: 'page',
		key: 'a:no',
		on: '2023-01-10',
	});
	assert.deepEqual(openAnswerOf([`${N}/x`], '2023-01-11', [a, fromMidnight]), {
		answer: 'page',
		key: 'b:no',
		on: '2023-01-11',
	});
});

test('gives the same answer in either order for two pages that got the URL at the same time', () => {
	const f = candidate([snapshot('f:no', 1, '2023-01-10', '/x')]);

	assert.deepEqual(openAnswerOf([`${N}/x`], undefined, [f, b]), { answer: 'page', key: 'b:no' });
	assert.deepEqual(openAnswerOf([`${N}/x`], undefined, [b, f]), { answer: 'page', key: 'b:no' });
	assert.deepEqual(openAnswerOf([`${N}/x`], '2023-06-01', [f, b]), { answer: 'page', key: 'b:no', on: '2023-06-01' });
});

test('answers with the URL the page had on the date, when it has moved again since', () => {
	const twice = candidate([
		snapshot('g:no', 1, '2020-03-01', '/gammel'),
		snapshot('g:no', 2, '2022-03-01', '/mellom'),
		snapshot('g:no', 3, '2024-02-04', '/ny'),
	]);

	assert.deepEqual(openAnswerOf([`${N}/gammel`], '2023-01-01', [twice]), {
		answer: 'other-url',
		key: 'g:no',
		on: '2023-01-01',
		urlOnDate: `${N}/mellom`,
		urlNow: `${N}/ny`,
		until: '2022-03-01T08:00:00.000Z',
	});
});

test('answers with the page that got the URL first, of two that were at other URLs on the date', () => {
	const p = candidate([snapshot('p:no', 1, '2020-01-01', '/p'), snapshot('p:no', 2, '2023-01-01', '/z')]);
	const q = candidate([snapshot('q:no', 1, '2020-01-01', '/q'), snapshot('q:no', 2, '2022-01-01', '/z')]);
	const expected = {
		answer: 'other-url',
		key: 'q:no',
		on: '2021-01-01',
		urlOnDate: `${N}/q`,
		urlNow: `${N}/z`,
		since: '2022-01-01T08:00:00.000Z',
	};

	assert.deepEqual(openAnswerOf([`${N}/z`], '2021-01-01', [p, q]), expected);
	assert.deepEqual(openAnswerOf([`${N}/z`], '2021-01-01', [q, p]), expected);
});

test('opens the page that was last seen at the URL, over a page that was removed from it before that check', () => {
	// `p:no` was at the URL until 2022. `q:no` moved to it without a change to its content, and was last checked there
	// on 5 December 2026.
	const p = candidate([
		snapshot('p:no', 1, '2021-01-10', '/flyttet-til'),
		snapshot('p:no', 2, '2022-06-01', '/flyttet-til', { status: 'gone', cause: 'sweep' }),
	]);
	const q = candidate([snapshot('q:no', 1, '2020-03-01', '/q-gammel')], `${N}/flyttet-til`, '2026-12-05T01:00:00.000Z');

	assert.deepEqual(openAnswerOf([`${N}/flyttet-til`], undefined, [p, q]), { answer: 'page', key: 'q:no' });
	assert.deepEqual(openAnswerOf([`${N}/flyttet-til`], '2026-12-06', [p, q]), {
		answer: 'page',
		key: 'q:no',
		on: '2026-12-06',
	});
	assert.deepEqual(openAnswerOf([`${N}/flyttet-til`], '2021-06-01', [p, q]), {
		answer: 'page',
		key: 'p:no',
		on: '2021-06-01',
	});
});

test('takes a check after the date ended as no check, and the snapshot as from its own time', () => {
	const p = candidate([
		snapshot('p:no', 1, '2021-01-10', '/flyttet-til'),
		snapshot('p:no', 2, '2022-06-01', '/flyttet-til', { status: 'gone', cause: 'sweep' }),
	]);
	// Checked at 02:00 on 5 December in Norway, which is after 4 December ended
	const q = candidate([snapshot('q:no', 1, '2020-03-01', '/q-gammel')], `${N}/flyttet-til`, '2026-12-05T01:00:00.000Z');

	assert.deepEqual(openAnswerOf([`${N}/flyttet-til`], '2026-12-04', [p, q]), {
		answer: 'page',
		key: 'p:no',
		on: '2026-12-04',
	});
	assert.deepEqual(openAnswerOf([`${N}/flyttet-til`], '2026-12-05', [p, q]), {
		answer: 'page',
		key: 'q:no',
		on: '2026-12-05',
	});
});

test('opens the page that has had the URL with its query string, over one that has had it without', () => {
	const withQuery = candidate([snapshot('path:/sok?ord=aap', 1, '2024-01-10', '/sok?ord=aap')]);
	const withoutQuery = candidate([snapshot('path:/sok', 1, '2025-01-10', '/sok')]);
	const urls = [`${N}/sok?ord=aap`, `${N}/sok`];

	assert.deepEqual(openAnswerOf(urls, undefined, [withoutQuery, withQuery]), {
		answer: 'page',
		key: 'path:/sok?ord=aap',
	});
	assert.deepEqual(openAnswerOf(urls, '2025-06-01', [withoutQuery, withQuery]), {
		answer: 'page',
		key: 'path:/sok?ord=aap',
		on: '2025-06-01',
	});
	// No page has had the URL with this query string, so the URL without it is used
	assert.deepEqual(openAnswerOf([`${N}/sok?ord=dagpenger`, `${N}/sok`], undefined, [withoutQuery, withQuery]), {
		answer: 'page',
		key: 'path:/sok',
	});
});

test('opens the page on a date when it was removed, and had the URL later', () => {
	const removedThenBack = candidate([
		snapshot('r:no', 1, '2020-03-01', '/gammel'),
		snapshot('r:no', 2, '2021-03-01', '/gammel', { status: 'gone', cause: 'sweep' }),
		snapshot('r:no', 3, '2024-02-04', '/ny'),
	]);

	assert.deepEqual(openAnswerOf([`${N}/ny`], '2022-06-01', [removedThenBack]), {
		answer: 'page',
		key: 'r:no',
		on: '2022-06-01',
	});
});

test('opens the page on a date when it redirected, and had moved away from the URL', () => {
	const movedThenRedirected = candidate([
		snapshot('s:no', 1, '2020-03-01', '/gammel'),
		snapshot('s:no', 2, '2021-03-01', '/ny'),
		snapshot('s:no', 3, '2022-03-01', '/ny', { status: 'redirect', cause: 'sweep', location: `${N}/annen` }),
	]);

	assert.deepEqual(openAnswerOf([`${N}/gammel`], '2023-01-01', [movedThenRedirected]), {
		answer: 'page',
		key: 's:no',
		on: '2023-01-01',
	});
});

test('answers with the time the page moved away from the URL, when it changed again before the date', () => {
	const movedThenChanged = candidate([
		snapshot('g:no', 1, '2020-03-01', '/gammel'),
		snapshot('g:no', 2, '2022-03-01', '/mellom'),
		snapshot('g:no', 3, '2022-06-01', '/mellom'),
	]);

	assert.deepEqual(openAnswerOf([`${N}/gammel`], '2023-01-01', [movedThenChanged]), {
		answer: 'other-url',
		key: 'g:no',
		on: '2023-01-01',
		urlOnDate: `${N}/mellom`,
		urlNow: `${N}/mellom`,
		until: '2022-03-01T08:00:00.000Z',
	});
});

test('answers that the page moved away, when another page has the URL at the place in its list of the shown version', () => {
	// The version of `c:no` on the date is its third snapshot, at /ny. The third snapshot of `y:no` has /gammel, from
	// before `c:no` had it.
	const y = candidate([
		snapshot('y:no', 1, '2019-01-01', '/y'),
		snapshot('y:no', 2, '2019-02-01', '/y'),
		snapshot('y:no', 3, '2019-03-01', '/gammel'),
	]);

	assert.deepEqual(openAnswerOf([`${N}/gammel`], '2026-11-27', [c, y]), {
		answer: 'other-url',
		key: 'c:no',
		on: '2026-11-27',
		urlOnDate: `${N}/ny`,
		urlNow: `${N}/ny`,
		until: '2024-02-04T08:00:00.000Z',
	});
});

test('answers that the date is before the first version, when the first snapshot is from the moment the date ended', () => {
	// 1 June 2021 ended at 22:00 UTC
	const fromEnd = candidate([
		snapshot('t:no', 1, '2021-06-01', '/gammel', { capturedAt: '2021-06-01T22:00:00.000Z' }),
		snapshot('t:no', 2, '2024-02-04', '/ny'),
	]);

	assert.deepEqual(openAnswerOf([`${N}/ny`], '2021-06-01', [fromEnd]), {
		answer: 'before-first',
		key: 't:no',
		on: '2021-06-01',
		first: { number: 1, capturedAt: '2021-06-01T22:00:00.000Z' },
	});
});

test('throws for a date that is not a date, with the date in the message', () => {
	assert.throws(() => openAnswerOf([`${N}/x`], '2023-02-30', [a, b]), {
		name: 'RangeError',
		message: 'Not a date written as yyyy-mm-dd: 2023-02-30',
	});
	assert.throws(() => openAnswerOf([`${N}/x`], '27.11.2026', [a, b]), {
		name: 'RangeError',
		message: 'Not a date written as yyyy-mm-dd: 27.11.2026',
	});
});

test('counts the check of a page only for its newest snapshot, at the URL it was last seen at', () => {
	// `p:no` had /x?a=1 in 2020, and has been at /x since 2023, where it was last checked on 5 December 2026. `q:no`
	// had /x?a=1 in 2022. The check of `p:no` is from /x, and not from /x?a=1.
	const p = candidate(
		[snapshot('p:no', 1, '2020-01-10', '/x?a=1'), snapshot('p:no', 2, '2023-01-10', '/x')],
		`${N}/x`,
		'2026-12-05T01:00:00.000Z'
	);
	const q = candidate([snapshot('q:no', 1, '2022-01-10', '/x?a=1')], `${N}/q`);

	assert.deepEqual(openAnswerOf([`${N}/x?a=1`, `${N}/x`], undefined, [p, q]), { answer: 'page', key: 'q:no' });
});

test('takes a check from the moment the date ended as no check', () => {
	// `q:no` had the URL first, and `p:no` got it in 2021 and was removed in 2022. `q:no` was checked at the URL at the
	// moment 4 December 2026 ended, at 23:00 UTC.
	const p = candidate([
		snapshot('p:no', 1, '2021-01-10', '/flyttet-til'),
		snapshot('p:no', 2, '2022-06-01', '/flyttet-til', { status: 'gone', cause: 'sweep' }),
	]);
	const q = candidate(
		[snapshot('q:no', 1, '2020-03-01', '/flyttet-til')],
		`${N}/flyttet-til`,
		'2026-12-04T23:00:00.000Z'
	);

	assert.deepEqual(openAnswerOf([`${N}/flyttet-til`], '2026-12-04', [p, q]), {
		answer: 'page',
		key: 'p:no',
		on: '2026-12-04',
	});
});

test('finds the page that got the URL first by the times of the snapshots, and not by the time a page was checked', () => {
	// `a:no` got /x in 2023 with a snapshot. `b:no` moved to /x without a snapshot after its snapshot from 2022, and was
	// last checked there in 2026. By the times of the snapshots, `b:no` had /x first.
	const first = candidate([snapshot('a:no', 1, '2019-06-01', '/a'), snapshot('a:no', 2, '2023-01-10', '/x')]);
	const second = candidate(
		[snapshot('b:no', 1, '2019-06-01', '/b1'), snapshot('b:no', 2, '2022-01-10', '/b2')],
		`${N}/x`,
		'2026-12-05T01:00:00.000Z'
	);

	assert.deepEqual(openAnswerOf([`${N}/x`], '2020-06-01', [first, second]), {
		answer: 'other-url',
		key: 'b:no',
		on: '2020-06-01',
		urlOnDate: `${N}/b1`,
		urlNow: `${N}/x`,
	});
});

test('answers that the date is before the first version for the page with the oldest snapshot, and not by the checks', () => {
	const first = candidate([snapshot('a:no', 1, '2023-01-10', '/x')]);
	const second = candidate([snapshot('b:no', 1, '2022-01-10', '/b')], `${N}/x`, '2026-12-05T01:00:00.000Z');

	assert.deepEqual(openAnswerOf([`${N}/x`], '2019-06-01', [first, second]), {
		answer: 'before-first',
		key: 'b:no',
		on: '2019-06-01',
		first: { number: 1, capturedAt: '2022-01-10T08:00:00.000Z' },
	});
});

test('counts the check of a page only when its newest snapshot is a page', () => {
	// `a:no` was removed from /x in 2022, and the URL was checked as `a:no` in 2024. `b:no` was at /x from 2023, and
	// moved to /y in 2024.
	const removed = candidate(
		[
			snapshot('a:no', 1, '2020-01-10', '/x'),
			snapshot('a:no', 2, '2022-01-10', '/x', { status: 'gone', cause: 'sweep' }),
		],
		`${N}/x`,
		'2024-06-01T01:00:00.000Z'
	);
	const moved = candidate([snapshot('b:no', 1, '2023-01-10', '/x'), snapshot('b:no', 2, '2024-05-10', '/y')]);
	// `b:no` moved to /y without a new snapshot
	const movedWithoutSnapshot = candidate([snapshot('b:no', 1, '2023-01-10', '/x')], `${N}/y`);

	assert.deepEqual(openAnswerOf([`${N}/x`], undefined, [removed, moved]), { answer: 'page', key: 'b:no' });
	assert.deepEqual(openAnswerOf([`${N}/x`], '2025-06-01', [removed, moved]), {
		answer: 'other-url',
		key: 'b:no',
		on: '2025-06-01',
		urlOnDate: `${N}/y`,
		urlNow: `${N}/y`,
		until: '2024-05-10T08:00:00.000Z',
	});
	assert.deepEqual(openAnswerOf([`${N}/x`], undefined, [removed, movedWithoutSnapshot]), {
		answer: 'page',
		key: 'b:no',
	});
});

test('counts a page that only was last seen at the URL on a date only when it was checked there before the date ended', () => {
	// `a:no` was at /x from 2020, and was removed in 2023. `b:no` has one snapshot, at /y, and was last seen at /x when
	// it was checked on 5 December 2026.
	const removed = candidate([
		snapshot('a:no', 1, '2020-01-10', '/x'),
		snapshot('a:no', 2, '2023-01-10', '/x', { status: 'gone', cause: 'sweep' }),
	]);
	const lastSeen = candidate([snapshot('b:no', 1, '2021-01-10', '/y')], `${N}/x`, '2026-12-05T01:00:00.000Z');

	assert.deepEqual(openAnswerOf([`${N}/x`], undefined, [removed, lastSeen]), { answer: 'page', key: 'b:no' });
	for (const on of ['2020-06-01', '2022-06-01', '2023-06-01']) {
		assert.deepEqual(openAnswerOf([`${N}/x`], on, [removed, lastSeen]), { answer: 'page', key: 'a:no', on }, on);
	}
	assert.deepEqual(openAnswerOf([`${N}/x`], '2026-12-06', [removed, lastSeen]), {
		answer: 'page',
		key: 'b:no',
		on: '2026-12-06',
	});
	// Alone, `b:no` was at /y on the date, and the archive doesn't have the time it moved to /x
	const otherUrl = { answer: 'other-url', key: 'b:no', on: '2022-06-01', urlOnDate: `${N}/y`, urlNow: `${N}/x` };
	assert.deepEqual(openAnswerOf([`${N}/x`], '2022-06-01', [lastSeen]), otherUrl);
	// The same with a check from the moment 1 June 2022 ended, at 22:00 UTC, and without a check
	const checkedAtEnd = candidate([snapshot('b:no', 1, '2021-01-10', '/y')], `${N}/x`, '2022-06-01T22:00:00.000Z');
	assert.deepEqual(openAnswerOf([`${N}/x`], '2022-06-01', [checkedAtEnd]), otherUrl);
	const notChecked = candidate([snapshot('b:no', 1, '2021-01-10', '/y')], `${N}/x`);
	assert.deepEqual(openAnswerOf([`${N}/x`], '2022-06-01', [notChecked]), otherUrl);
	// With a check from before the date ended, `b:no` had /x on the date
	const checkedBefore = candidate([snapshot('b:no', 1, '2021-01-10', '/y')], `${N}/x`, '2022-06-01T21:00:00.000Z');
	assert.deepEqual(openAnswerOf([`${N}/x`], '2022-06-01', [checkedBefore]), {
		answer: 'page',
		key: 'b:no',
		on: '2022-06-01',
	});
});

test('answers that the page was at another URL on a date, when it is at the URL again since a check after the date', () => {
	// `p:no` was at /x in 2020 and at /y from 2021. It was last seen at /x when it was checked on 5 December 2026, so its
	// newest snapshot has /x only from that check.
	const backAgain = candidate(
		[snapshot('p:no', 1, '2020-01-10', '/x'), snapshot('p:no', 2, '2021-01-10', '/y')],
		`${N}/x`,
		'2026-12-05T01:00:00.000Z'
	);

	assert.deepEqual(openAnswerOf([`${N}/x`], '2022-06-01', [backAgain]), {
		answer: 'other-url',
		key: 'p:no',
		on: '2022-06-01',
		urlOnDate: `${N}/y`,
		urlNow: `${N}/x`,
		until: '2021-01-10T08:00:00.000Z',
	});
	assert.deepEqual(openAnswerOf([`${N}/x`], '2026-12-06', [backAgain]), {
		answer: 'page',
		key: 'p:no',
		on: '2026-12-06',
	});
});
