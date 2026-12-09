// Chooses the answer of "Open a historical page": the page that a nav.no URL belonged to on a date, or why there is
// none. It makes no request: `openByUrl()` finds the pages that have had the URL, and passes them here.
import type { PageSummary, Version } from './archive.ts';
import { startOfNextDay } from './format.ts';
import { entriesOf, shownEntry } from './history.ts';

/**
 * A page that has had a URL: the document of the page, and its snapshots, the oldest first. `checkedAt` is the time the
 * page was last checked, and only a page that was last seen at one of the URLs has it.
 */
export type Candidate = { page: PageSummary; versions: Version[]; checkedAt?: string };

/**
 * The answer of "Open a historical page".
 *
 * - `never`: no page in the archive has had the URL.
 * - `page`: open the page, on the date when one was given. On a date when the page was removed or redirected, the
 *   answer is `page` too.
 * - `before-first`: the date is before the first snapshot of the page that had the URL first. `first` is that snapshot.
 * - `other-url`: the page had the URL at another time, and was on the site at another URL on the date. `urlOnDate` is
 *   the URL it had on the date, and `urlNow` is the URL it was last seen at. With `until`, it moved away from the URL
 *   at that time, before the date. With `since`, it got the URL at that time, after the date. With neither, the
 *   archive doesn't have the time.
 *
 * A page that was last seen at the URL, and has no snapshot with it, had the URL at the time it was last checked, when
 * its newest snapshot is a page. The archive doesn't have the time it got the URL, so on a date before that check the
 * answer for such a page is `other-url`, without `until` and `since`.
 */
export type OpenAnswer =
	| { answer: 'never' }
	| { answer: 'page'; key: string; on?: string }
	| { answer: 'before-first'; key: string; on: string; first: { number: number; capturedAt: string } }
	| {
			answer: 'other-url';
			key: string;
			on: string;
			urlOnDate: string;
			urlNow: string;
			until?: string;
			since?: string;
	  };

// A snapshot of a candidate that has the URL. `time` is the time of the snapshot. `byUrl` is false for a snapshot that
// has the URL only as the URL the page was last seen at. `checkedAt` is the time the page was last checked, on the
// newest snapshot of a page that was last seen at the URL, when that snapshot is a page: the page was at the URL then.
type Found = { candidate: Candidate; index: number; time: number; byUrl: boolean; checkedAt?: number };

// Lists the snapshots of a candidate that have the URL, the oldest first. The newest snapshot also has the URL when the
// page was last seen at it: a page can move without a new snapshot, and the ingester then changes only `lastSeenUrl`
// and `checkedAt`. The time of the check is given only to a newest snapshot that is a page. When it is a removal or a
// redirect, the check only says that the URL answered the same again, and not that the page was at the URL.
//
// `withUrl('https://www.nav.no/d-ny', { page: { lastSeenUrl: 'https://www.nav.no/d-ny', … }, versions: [{ url: 'https://www.nav.no/d-gammel', … }], checkedAt: '2026-12-05T01:00:00.000Z' })`
// → `[{ index: 0, byUrl: false, checkedAt: 1796432400000, … }]`
const withUrl = (url: string, candidate: Candidate): Found[] => {
	const last = candidate.versions.length - 1;
	return candidate.versions.flatMap((version, index): Found[] => {
		const byUrl = version.url === url;
		const byLastSeen = index === last && candidate.page.lastSeenUrl === url;
		if (!byUrl && !byLastSeen) return [];
		const checked =
			byLastSeen && version.status === 'page' && candidate.checkedAt !== undefined
				? { checkedAt: Date.parse(candidate.checkedAt) }
				: {};
		return [{ candidate, index, time: Date.parse(version.capturedAt), byUrl, ...checked }];
	});
};

// Chooses the newest of the snapshots by `timeOf`, or the oldest with `newest: false`. Of two from the same time, the
// one of the page with the first key, so that the order of the candidates doesn't change the answer.
//
// `chooseByTime([{ time: 1, candidate: b, … }, { time: 2, candidate: a, … }], { newest: true, timeOf: ({ time }) => time })`
// → the one with `time: 2`
//
// `chooseByTime([{ time: 2, candidate: b, … }, { time: 2, candidate: a, … }], { newest: false, timeOf: ({ time }) => time })`
// → the one of `a`
const chooseByTime = (
	found: Found[],
	{ newest, timeOf }: { newest: boolean; timeOf: (found: Found) => number }
): Found | undefined =>
	found.reduce<Found | undefined>((best, other) => {
		if (!best) return other;
		const [otherTime, bestTime] = [timeOf(other), timeOf(best)];
		const better = newest ? otherTime > bestTime : otherTime < bestTime;
		const tie = otherTime === bestTime && other.candidate.page.key < best.candidate.page.key;
		return better || tie ? other : best;
	}, undefined);

// The time of a snapshot
const ownTime = ({ time }: Found): number => time;

/**
 * Chooses the answer of "Open a historical page" from the pages that have had a URL.
 *
 * The URLs are tried in order: the answer is from the pages that have had the first of the URLs that any page has had.
 * So a page that has had the URL with its query string is chosen over one that has had it without.
 *
 * Without a date, it opens the page whose snapshot with the URL is the newest. With a date, it takes the page whose
 * snapshot with the URL is the newest from before the date ended in Norway. The newest snapshot of a page that was
 * last seen at the URL counts as from the time the page was last checked, when that snapshot is a page, and the check
 * is from before the date ended or there is no date: the page was at the URL then. A newest snapshot that has another
 * URL itself has the URL only from that check, so with a date it counts only when the check is from before the date
 * ended: the archive doesn't have the time the page moved to the URL. If the page that is taken was at another URL
 * when the date ended, the answer is `other-url`. If no snapshot had the URL by then, it is `other-url` for a page that
 * was on the site at another URL on the date, and `before-first` when no page was in the archive then. On a date when
 * the page was removed or redirected, the answer is `page`.
 *
 * @example
 * `openAnswerOf(['https://www.nav.no/x'], '2021-06-01', [a, b])` → `{ answer: 'page', key: 'a:no', on: '2021-06-01' }`
 *
 * `openAnswerOf(['https://www.nav.no/gammel'], '2026-11-27', [c])`
 * → `{ answer: 'other-url', key: 'c:no', on: '2026-11-27', urlOnDate: 'https://www.nav.no/ny', urlNow: 'https://www.nav.no/ny', until: '2024-02-04T08:00:00.000Z' }`
 *
 * `openAnswerOf(['https://www.nav.no/x'], '2019-06-01', [a, b])`
 * → `{ answer: 'before-first', key: 'a:no', on: '2019-06-01', first: { number: 1, capturedAt: '2020-01-10T08:00:00.000Z' } }`
 *
 * `openAnswerOf(['https://www.nav.no/x'], '2022-06-01', [q])`, where `q` has one snapshot, from 2021 at /y, and was last
 * seen at /x when it was checked on 5 December 2026
 * → `{ answer: 'other-url', key: 'q:no', on: '2022-06-01', urlOnDate: 'https://www.nav.no/y', urlNow: 'https://www.nav.no/x' }`
 *
 * `openAnswerOf(['https://www.nav.no/finnes-ikke'], '2026-11-27', [])` → `{ answer: 'never' }`
 *
 * @param urls The URLs that `navUrlsOf()` returned for what the user typed, the most exact first
 * @param on A date as `yyyy-mm-dd`, or undefined when the user gave none
 * @param candidates The pages that have had one of the URLs, each with its snapshots, the oldest first
 * @throws {RangeError} When `on` is not a date written as `yyyy-mm-dd`
 */
export const openAnswerOf = (urls: string[], on: string | undefined, candidates: Candidate[]): OpenAnswer => {
	// The snapshots with the first of the URLs that a page has had. A candidate without a snapshot has had none.
	const found = urls
		.map((url) => candidates.flatMap((candidate) => withUrl(url, candidate)))
		.find((list) => list.length > 0);
	if (found === undefined) return { answer: 'never' };

	if (on === undefined) {
		const newest = chooseByTime(found, { newest: true, timeOf: ({ time, checkedAt }) => checkedAt ?? time });
		return newest ? { answer: 'page', key: newest.candidate.page.key } : { answer: 'never' };
	}

	const end = startOfNextDay(on);
	if (end === undefined) throw new RangeError(`Not a date written as yyyy-mm-dd: ${on}`);
	const endTime = Date.parse(end);

	// Which snapshots are from before the date ended is decided by their own time. A page that was last checked after
	// the date ended can have got the URL after the date. A snapshot that has another URL itself had the URL only from
	// the time the page was last checked, so it counts only with a check from before the date ended.
	const foundBefore = found.filter(
		({ time, byUrl, checkedAt }) => time < endTime && (byUrl || (checkedAt !== undefined && checkedAt < endTime))
	);
	const newestBefore = chooseByTime(foundBefore, {
		newest: true,
		timeOf: ({ time, checkedAt }) => (checkedAt !== undefined && checkedAt < endTime ? checkedAt : time),
	});
	if (newestBefore) {
		const { candidate, index } = newestBefore;
		const { page, versions } = candidate;
		// The snapshot that was the newest when the date ended, as `shownEntry()` finds it for the date
		const shown = shownEntry(entriesOf(versions), { on });
		const shownIndex = versions.findIndex((version) => version.number === shown?.number);
		// `shownEntry()` finds a snapshot, because the one with the URL is from before the date ended. When the page was
		// removed or redirected on the date, it was at no other URL, and the answer is the page. The shown snapshot had the
		// URL on the date only when it is in the same list: a snapshot that has another URL itself, and has the URL only
		// from a check after the date ended, had the other URL then.
		if (
			!shown ||
			shown.status !== 'page' ||
			foundBefore.some((other) => other.candidate === candidate && other.index === shownIndex)
		) {
			return { answer: 'page', key: page.key, on };
		}
		// `index` is the newest snapshot with the URL before the date ended, so the one after it is the first without it
		const movedAt = versions[index + 1]?.capturedAt;
		return {
			answer: 'other-url',
			key: page.key,
			on,
			urlOnDate: shown.url,
			urlNow: page.lastSeenUrl,
			...(movedAt === undefined ? {} : { until: movedAt }),
		};
	}

	// No page had the URL when the date ended. A page that was in the archive then had another URL, or was not on the
	// site.
	const inArchive = found.filter(({ candidate }) => Date.parse(candidate.versions[0]?.capturedAt ?? '') < endTime);
	const firstWithUrl = chooseByTime(inArchive, { newest: false, timeOf: ownTime });
	if (firstWithUrl) {
		const { candidate, byUrl, index } = firstWithUrl;
		const gotUrlAt = candidate.versions[index]?.capturedAt;
		// The page has a snapshot from before the date ended, so `shownEntry()` finds one
		const shown = shownEntry(entriesOf(candidate.versions), { on });
		if (shown && shown.status !== 'page') return { answer: 'page', key: candidate.page.key, on };
		return {
			answer: 'other-url',
			key: candidate.page.key,
			on,
			urlOnDate: shown?.url ?? candidate.page.lastSeenUrl,
			urlNow: candidate.page.lastSeenUrl,
			// The archive doesn't have the time a page moved without a new snapshot
			...(byUrl && gotUrlAt !== undefined ? { since: gotUrlAt } : {}),
		};
	}

	const oldest = chooseByTime(found, { newest: false, timeOf: ownTime });
	const first = oldest?.candidate.versions[0];
	if (!oldest || !first) return { answer: 'never' };
	return {
		answer: 'before-first',
		key: oldest.candidate.page.key,
		on,
		first: { number: first.number, capturedAt: first.capturedAt },
	};
};
