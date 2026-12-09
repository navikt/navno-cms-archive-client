// The times that the reader of the archive needs: the start and the end of a date in Norway, and the time in the URL
// of a version. The strings are put together here, and not by `Intl`, so that the server and the browser make the
// same ones.

const norwegianTime = new Intl.DateTimeFormat('en-GB', {
	timeZone: 'Europe/Oslo',
	hourCycle: 'h23',
	year: 'numeric',
	month: '2-digit',
	day: '2-digit',
	hour: '2-digit',
	minute: '2-digit',
	second: '2-digit',
});

// Returns the date and the time of the clock in Norway at a time.
//
// `partsOf(Date.parse('2023-12-14T08:02:00.000Z'))` → `{ year: 2023, month: 12, day: 14, hour: 9, minute: 2, second: 0 }`
const partsOf = (time: number) => {
	const values: Record<string, number> = {};
	for (const { type, value } of norwegianTime.formatToParts(time)) values[type] = Number(value);
	return {
		year: values.year ?? 0,
		month: values.month ?? 1,
		day: values.day ?? 1,
		hour: values.hour ?? 0,
		minute: values.minute ?? 0,
		second: values.second ?? 0,
	};
};

// Returns midnight in UTC at the start of a date written as `yyyy-mm-dd`, in milliseconds. Undefined if the value is
// not such a date.
//
// `midnightInUtcOf('2023-06-01')` → `1685577600000`, which is 2023-06-01T00:00:00.000Z
//
// `midnightInUtcOf('2023-02-30')` → `undefined`, and so is `midnightInUtcOf('0099-12-31')`
const midnightInUtcOf = (date: string): number | undefined => {
	const [, year, month, day] = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date) ?? [];
	if (!year) return undefined;
	const asUtc = Date.UTC(Number(year), Number(month) - 1, Number(day));
	// `Date.UTC()` turns 30 February into 2 March, and reads the year 99 as 1999. Such a value is not a date.
	return new Date(asUtc).toISOString().slice(0, 10) === date ? asUtc : undefined;
};

// Returns midnight in Norway at the start of the day that starts at a midnight in UTC, as an ISO 8601 timestamp.
//
// `midnightInNorway(Date.parse('2023-06-01T00:00:00.000Z'))` → `'2023-05-31T22:00:00.000Z'`
const midnightInNorway = (midnightAsUtc: number): string => {
	// Midnight in Norway is one or two hours before midnight in UTC. The clock is changed at 01:00 UTC, so the
	// difference at midnight in UTC is the difference at midnight in Norway.
	const { year, month, day, hour, minute, second } = partsOf(midnightAsUtc);
	const ahead = Date.UTC(year, month - 1, day, hour, minute, second) - midnightAsUtc;
	return new Date(midnightAsUtc - ahead).toISOString();
};

/**
 * Returns the time a date ends in Norway: midnight at the start of the next day, as an ISO 8601 timestamp. Undefined
 * if the value is not a date written as `yyyy-mm-dd`.
 *
 * @example
 * `startOfNextDay('2023-06-01')` → `'2023-06-01T22:00:00.000Z'`, because Norway is two hours ahead of UTC in June
 *
 * `startOfNextDay('2023-01-15')` → `'2023-01-15T23:00:00.000Z'`
 *
 * `startOfNextDay('2023-02-30')` → `undefined`
 */
export const startOfNextDay = (date: string): string | undefined => {
	const midnightAsUtc = midnightInUtcOf(date);
	return midnightAsUtc === undefined ? undefined : midnightInNorway(midnightAsUtc + 86_400_000);
};

/**
 * Returns the time a date starts in Norway: midnight at the start of the day, as an ISO 8601 timestamp. Undefined if
 * the value is not a date written as `yyyy-mm-dd`.
 *
 * @example
 * `startOfDay('2023-06-01')` → `'2023-05-31T22:00:00.000Z'`, because Norway is two hours ahead of UTC in June
 *
 * `startOfDay('2023-03-26')` → `'2023-03-25T23:00:00.000Z'`: the clock was put forward at 02:00 that day
 *
 * `startOfDay('2023-02-30')` → `undefined`
 */
export const startOfDay = (date: string): string | undefined => {
	const midnightAsUtc = midnightInUtcOf(date);
	return midnightAsUtc === undefined ? undefined : midnightInNorway(midnightAsUtc);
};

/**
 * Returns the last millisecond that a time in a URL covers, or undefined when the value is not such a time. A time in
 * whole seconds covers the whole second, and a time with three decimals covers its millisecond. The time has to be in
 * UTC, with `Z`.
 *
 * @example
 * `lastMillisecondOf('2026-11-03T15:07:37Z')` → `1793718457999`, which is 2026-11-03T15:07:37.999Z
 *
 * `lastMillisecondOf('2026-11-03T15:07:37.045Z')` → `1793718457045`
 *
 * `lastMillisecondOf('2026-02-30T00:00:00Z')` → `undefined`, and so for `'14'`, `'2026-11-03T15:07:37'` and
 * `'2026-11-03T15:07:37.04Z'`
 */
export const lastMillisecondOf = (value: string): number | undefined => {
	const [, start, decimals] = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(\.\d{3})?Z$/.exec(value) ?? [];
	const time = Date.parse(value);
	// `Date.parse()` gives no number for 30 February, and takes 24:00:00 to be the start of the next day. A value that
	// doesn't come back as it was written is not a time. A value that is not written as a time has no `start`, so it
	// doesn't come back as it was written either.
	if (Number.isNaN(time) || new Date(time).toISOString().slice(0, 19) !== start) return undefined;
	return decimals ? time : time + 999;
};

/**
 * Writes a time as the URL of an entry has it: in UTC, in whole seconds, or with the three decimals.
 *
 * @example
 * `timeInUrl('2026-11-03T15:07:37.045Z', false)` → `'2026-11-03T15:07:37Z'`
 *
 * `timeInUrl('2026-11-03T15:07:37.045Z', true)` → `'2026-11-03T15:07:37.045Z'`
 */
export const timeInUrl = (time: string, withDecimals: boolean): string => {
	const written = new Date(Date.parse(time)).toISOString();
	return withDecimals ? written : `${written.slice(0, 19)}Z`;
};
