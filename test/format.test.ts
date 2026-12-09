// node:test's test() returns a promise the runner tracks itself
/* oxlint-disable typescript/no-floating-promises */
// The tests of the four functions of `format.ts`, from `test/history.test.ts` in the viewer
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { lastMillisecondOf, startOfDay, startOfNextDay, timeInUrl } from '../src/format.ts';

describe('format', () => {
	test('returns the time a date ends in Norway', () => {
		assert.equal(startOfNextDay('2023-06-01'), '2023-06-01T22:00:00.000Z');
		assert.equal(startOfNextDay('2023-01-15'), '2023-01-15T23:00:00.000Z');
	});

	test('returns the time a date ends on the days the clock is changed', () => {
		// The clock was put forward on 26 March 2023, and back on 29 October 2023
		assert.equal(startOfNextDay('2023-03-25'), '2023-03-25T23:00:00.000Z');
		assert.equal(startOfNextDay('2023-03-26'), '2023-03-26T22:00:00.000Z');
		assert.equal(startOfNextDay('2023-10-28'), '2023-10-28T22:00:00.000Z');
		assert.equal(startOfNextDay('2023-10-29'), '2023-10-29T23:00:00.000Z');
	});

	test('returns no time for a value that is not a date', () => {
		assert.equal(startOfNextDay('2023-02-30'), undefined);
		assert.equal(startOfNextDay('2023-6-1'), undefined);
		assert.equal(startOfNextDay(''), undefined);
	});
	test('returns the time a date starts in Norway', () => {
		assert.equal(startOfDay('2026-11-10'), '2026-11-09T23:00:00.000Z');
		assert.equal(startOfDay('2023-06-01'), '2023-05-31T22:00:00.000Z');
		assert.equal(startOfDay('2024-01-01'), '2023-12-31T23:00:00.000Z');
	});

	test('returns the time a date starts on the days the clock is changed', () => {
		// The clock was put forward on 26 March 2023, and back on 29 October 2023
		assert.equal(startOfDay('2023-03-26'), '2023-03-25T23:00:00.000Z');
		assert.equal(startOfDay('2023-03-27'), '2023-03-26T22:00:00.000Z');
		assert.equal(startOfDay('2023-10-29'), '2023-10-28T22:00:00.000Z');
		assert.equal(startOfDay('2023-10-30'), '2023-10-29T23:00:00.000Z');
	});

	test('has a start for every date that has an end, also for the first day of the year 100', () => {
		// The day before is in the year 99, which `Date.UTC()` reads as 1999. The time zone data of Node has `Europe/Oslo`
		// 53 minutes and 28 seconds ahead of UTC then.
		assert.equal(startOfNextDay('0100-01-01'), '0100-01-01T23:06:32.000Z');
		assert.equal(startOfDay('0100-01-01'), '0099-12-31T23:06:32.000Z');
		assert.equal(startOfNextDay('0099-12-31'), undefined);
		assert.equal(startOfDay('0099-12-31'), undefined);
	});
	test('returns the last millisecond that a time in a URL covers', () => {
		assert.equal(lastMillisecondOf('2026-11-03T15:07:37Z'), Date.parse('2026-11-03T15:07:37.999Z'));
		assert.equal(lastMillisecondOf('2026-11-03T15:07:37.045Z'), 1793718457045);
		assert.equal(lastMillisecondOf('2026-11-03T15:07:37.000Z'), Date.parse('2026-11-03T15:07:37.000Z'));
	});

	test('returns no millisecond for what is not a time in a URL', () => {
		for (const value of [
			'14',
			'2026-02-30T00:00:00Z',
			'2026-11-03T24:00:00Z',
			'2026-11-03T15:60:00Z',
			'2026-11-03T15:07:37',
			'2026-11-03T15:07:37+01:00',
			'2026-11-03T15:07:37.04Z',
			'2026-11-03T15:07:37.0450Z',
			'x2026-11-03T15:07:37Z',
			'2026-11-03T15:07:37Zx',
			// `Date.parse()` reads both: a year with six digits and a sign, and a NUL after the time
			'+002026-11-03T15:07:37Z',
			'2026-11-03T15:07:37Z\u0000',
			'',
		]) {
			assert.equal(lastMillisecondOf(value), undefined, JSON.stringify(value));
		}
	});

	test('returns no millisecond for a time without Z, also where the local time is UTC', () => {
		// `Date.parse()` reads a time without Z as local time. Where that is UTC, the time comes back as it was written.
		const timeZone = process.env.TZ;
		process.env.TZ = 'UTC';
		try {
			assert.equal(Date.parse('2026-11-03T15:07:37'), Date.parse('2026-11-03T15:07:37Z'));
			assert.equal(lastMillisecondOf('2026-11-03T15:07:37'), undefined);
		} finally {
			if (timeZone === undefined) delete process.env.TZ;
			else process.env.TZ = timeZone;
		}
	});

	test('writes a time as a URL has it', () => {
		assert.equal(timeInUrl('2026-11-03T15:07:37.045Z', false), '2026-11-03T15:07:37Z');
		assert.equal(timeInUrl('2026-11-03T15:07:37.045Z', true), '2026-11-03T15:07:37.045Z');
		assert.equal(timeInUrl('2026-11-03T15:07:37.999Z', false), '2026-11-03T15:07:37Z');
		assert.equal(timeInUrl('2026-11-03T15:07:37Z', true), '2026-11-03T15:07:37.000Z');
	});
	test('has no start for a value that is not a date', () => {
		assert.equal(startOfDay('2023-02-30'), undefined);
		assert.equal(startOfDay('i går'), undefined);
		assert.equal(startOfDay('27.11.2026'), undefined);
		assert.equal(startOfDay(''), undefined);
	});
});
