// node:test's test() returns a promise the runner tracks itself
/* oxlint-disable typescript/no-floating-promises */
// The tests of `entriesOf()` and `shownEntry()`, from `test/history.test.ts` in the viewer
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { Version } from '../src/archive.ts';
import { entriesOf, shownEntry } from '../src/history.ts';

const KEY = 'baf59cae-6de9-48fb-b8fb-4d873a275112:no';

const version = (number: number, capturedAt: string, fields: Partial<Version> = {}): Version => ({
	key: KEY,
	number,
	status: 'page',
	capturedAt,
	cause: 'replay',
	url: 'https://www.nav.no/aap',
	...fields,
});

// A page that was edited, got a change to shared content, was edited twice on the same day, was removed, was found
// on the site again by the app, was changed on the site, and then started to redirect
const VERSIONS = [
	version(1, '2023-01-10T08:00:00.000Z', { version: { id: 'a' }, hash: '1:a', lang: 'no', type: 'no.nav.navno:x' }),
	version(2, '2023-02-01T08:00:00.000Z', { version: { id: 'a' }, hash: '1:b' }),
	version(3, '2023-06-01T07:00:00.000Z', { version: { id: 'b' }, hash: '1:c' }),
	version(4, '2023-06-01T12:00:00.000Z', { version: { id: 'c' }, hash: '1:d' }),
	version(5, '2023-12-31T23:30:00.000Z', { status: 'gone', cause: 'sweep' }),
	version(6, '2024-03-01T09:00:00.000Z', { cause: 'invalidation', hash: '1:e' }),
	version(7, '2024-03-10T09:00:00.000Z', { cause: 'invalidation', hash: '1:f' }),
	version(8, '2024-04-01T09:00:00.000Z', { status: 'redirect', cause: 'sweep', location: 'https://www.nav.no/ny' }),
];

describe('entriesOf', () => {
	const entries = entriesOf(VERSIONS);

	test('returns the snapshots with the newest first', () => {
		assert.deepEqual(
			entries.map((entry) => entry.number),
			[8, 7, 6, 5, 4, 3, 2, 1]
		);
	});

	test('tells what happened at each snapshot', () => {
		assert.deepEqual(
			entries.map((entry) => entry.change),
			['redirected', 'captured', 'republished', 'removed', 'edited', 'edited', 'shared', 'first']
		);
	});

	test('takes the oldest snapshot as the first, also when it has no version, and not when it is a removal', () => {
		assert.equal(entriesOf([version(1, '2023-01-10T08:00:00.000Z')])[0]?.change, 'first');
		assert.equal(entriesOf([version(1, '2023-01-10T08:00:00.000Z', { status: 'gone' })])[0]?.change, 'removed');
		assert.equal(entriesOf([version(1, '2023-01-10T08:00:00.000Z', { status: 'redirect' })])[0]?.change, 'redirected');
	});

	test('takes a version in the CMS after a page without one as edited', () => {
		const history = entriesOf([
			version(1, '2023-01-10T08:00:00.000Z'),
			version(2, '2023-02-01T08:00:00.000Z', { version: { id: 'a' } }),
		]);

		assert.equal(history[0]?.change, 'edited');
	});

	test('takes a page after a redirect as published again', () => {
		const history = entriesOf([
			version(1, '2023-01-10T08:00:00.000Z', { version: { id: 'a' } }),
			version(2, '2023-02-01T08:00:00.000Z', { status: 'redirect' }),
			version(3, '2023-03-01T08:00:00.000Z', { version: { id: 'a' } }),
		]);

		assert.equal(history[0]?.change, 'republished');
	});

	test('gives each snapshot the time of the next one as the time it was on the site until', () => {
		assert.equal(entries.at(-1)?.until, '2023-02-01T08:00:00.000Z');
		assert.equal(entries[1]?.until, '2024-04-01T09:00:00.000Z');
	});

	test('gives the newest snapshot no time it was on the site until', () => {
		assert.equal('until' in (entries[0] ?? {}), false);
	});

	test('leaves out the checksum, the language and the type', () => {
		assert.deepEqual(entries.at(-1), {
			key: KEY,
			number: 1,
			status: 'page',
			capturedAt: '2023-01-10T08:00:00.000Z',
			cause: 'replay',
			url: 'https://www.nav.no/aap',
			version: { id: 'a' },
			change: 'first',
			until: '2023-02-01T08:00:00.000Z',
			time: '2023-01-10T08:00:00Z',
		});
	});

	test('takes a page that is back with the checksum of the last version before it as unchanged', () => {
		const back = entriesOf([
			version(1, '2023-01-10T08:00:00.000Z', { hash: '1:a' }),
			version(2, '2023-02-01T08:00:00.000Z', { hash: '1:b' }),
			version(3, '2023-03-01T08:00:00.000Z', { status: 'gone' }),
			version(4, '2023-03-02T08:00:00.000Z', { status: 'redirect' }),
			version(5, '2023-04-01T08:00:00.000Z', { hash: '1:b' }),
		]);

		assert.equal(back[0]?.change, 'republished');
		assert.equal(back[0]?.unchanged, true);
	});

	test('takes a page that is back with another checksum, or without one, as changed', () => {
		const withAnother = entriesOf([
			version(1, '2023-01-10T08:00:00.000Z', { hash: '1:a' }),
			version(2, '2023-02-01T08:00:00.000Z', { status: 'gone' }),
			version(3, '2023-03-01T08:00:00.000Z', { hash: '1:b' }),
		]);
		const withNone = entriesOf([
			version(1, '2023-01-10T08:00:00.000Z'),
			version(2, '2023-02-01T08:00:00.000Z', { status: 'gone' }),
			version(3, '2023-03-01T08:00:00.000Z'),
		]);

		assert.equal('unchanged' in (withAnother[0] ?? {}), false);
		assert.equal('unchanged' in (withNone[0] ?? {}), false);
	});

	test('marks only a page that is back as unchanged, and not a page with the checksum of the one before', () => {
		const same = entriesOf([
			version(1, '2023-01-10T08:00:00.000Z', { hash: '1:a' }),
			version(2, '2023-02-01T08:00:00.000Z', { hash: '1:a' }),
		]);

		assert.equal('unchanged' in (same[0] ?? {}), false);
	});

	test('gives each entry its time in whole seconds', () => {
		const history = entriesOf([version(1, '2026-11-03T15:07:37.045Z'), version(2, '2026-11-04T15:07:37.999Z')]);

		assert.deepEqual(
			history.map((entry) => entry.time),
			['2026-11-04T15:07:37Z', '2026-11-03T15:07:37Z']
		);
	});

	test('gives two entries in the same second their decimals, and the entry in the next second none', () => {
		const history = entriesOf([
			version(1, '2026-01-01T10:00:00.100Z'),
			version(2, '2026-01-01T10:00:00.900Z'),
			version(3, '2026-01-01T10:00:01.000Z'),
		]);

		assert.deepEqual(
			history.map((entry) => entry.time),
			['2026-01-01T10:00:01Z', '2026-01-01T10:00:00.900Z', '2026-01-01T10:00:00.100Z']
		);
	});
});

describe('shownEntry', () => {
	const entries = entriesOf(VERSIONS);
	const inOneSecond = entriesOf([
		version(1, '2026-01-01T10:00:00.100Z'),
		version(2, '2026-01-01T10:00:00.900Z'),
		version(3, '2026-01-01T10:00:01.000Z'),
	]);

	test('finds the entry of a time, in whole seconds', () => {
		assert.equal(shownEntry(entries, { time: '2023-02-01T08:00:00Z' })?.number, 2);
		assert.equal(shownEntry(inOneSecond, { time: '2026-01-01T10:00:01Z' })?.number, 3);
	});

	test('takes a time in whole seconds to mean the whole second', () => {
		assert.equal(shownEntry(inOneSecond, { time: '2026-01-01T10:00:00Z' })?.number, 2);
	});

	test('takes a time with decimals exactly', () => {
		assert.equal(shownEntry(inOneSecond, { time: '2026-01-01T10:00:00.500Z' })?.number, 1);
		assert.equal(shownEntry(inOneSecond, { time: '2026-01-01T10:00:00.900Z' })?.number, 2);
		assert.equal(shownEntry(inOneSecond, { time: '2026-01-01T10:00:00.899Z' })?.number, 1);
	});

	test('finds the entry that was in force at a time between two entries', () => {
		assert.equal(shownEntry(entries, { time: '2023-03-15T12:00:00Z' })?.number, 2);
	});

	test('finds nothing for a time before the first entry', () => {
		assert.equal(shownEntry(inOneSecond, { time: '2026-01-01T09:59:59Z' }), undefined);
		assert.equal(shownEntry(inOneSecond, { time: '2026-01-01T10:00:00.099Z' }), undefined);
	});

	test('finds nothing for what is no time', () => {
		for (const time of ['14', '2', '2026-02-30T00:00:00Z', '2023-02-01T08:00:00', '2023-02-01T08:00:00+01:00', '']) {
			assert.equal(shownEntry(entries, { time }), undefined, time);
		}
	});

	test('finds the entry of the time when the URL has both a time and a date', () => {
		assert.equal(shownEntry(entries, { time: '2023-01-10T08:00:00Z', on: '2024-01-01' })?.number, 1);
	});

	test('finds the entry that was on the site on a date', () => {
		assert.equal(shownEntry(entries, { on: '2023-03-15' })?.number, 2);
	});

	test('finds the last entry of a day on which the page changed twice', () => {
		assert.equal(shownEntry(entries, { on: '2023-06-01' })?.number, 4);
	});

	test('takes a date to end at midnight in Norway, and not in UTC', () => {
		// Snapshot 5 is from 00:30 on 1 January in Norway, which is 23:30 on 31 December in UTC
		assert.equal(shownEntry(entries, { on: '2023-12-31' })?.number, 4);
		assert.equal(shownEntry(entries, { on: '2024-01-01' })?.number, 5);
	});

	test('takes a snapshot from midnight in Norway to be of the day that starts then', () => {
		const fromMidnight = entriesOf([version(1, '2023-01-10T08:00:00.000Z'), version(2, '2023-01-15T23:00:00.000Z')]);

		assert.equal(shownEntry(fromMidnight, { on: '2023-01-15' })?.number, 1);
		assert.equal(shownEntry(fromMidnight, { on: '2023-01-16' })?.number, 2);
	});

	test('finds nothing for a date before the first entry, or for something that is not a date', () => {
		assert.equal(shownEntry(entries, { on: '2023-01-09' }), undefined);
		assert.equal(shownEntry(entries, { on: 'i går' }), undefined);
		assert.equal(shownEntry(entries, { on: '2023-02-30' }), undefined);
	});

	test('finds the newest entry when the URL has neither', () => {
		assert.equal(shownEntry(entries, {})?.number, 8);
		assert.equal(shownEntry([], {}), undefined);
	});
});
