// The history of a page, made from the list of its snapshots: what changed at each one, how long each one was on the
// site, and which one was on the site at a time or on a date. `openAnswerOf()` uses them. Nothing here makes a
// request, so the server and the browser can both use it.
import type { Version } from './archive.ts';
import { lastMillisecondOf, startOfNextDay, timeInUrl } from './format.ts';

/**
 * What happened when a snapshot was stored.
 *
 * - `first`: the oldest snapshot of the page in the archive
 * - `edited`: a new version of the page was published in the CMS
 * - `shared`: shared content that the page shows was changed, such as a fragment. The page got no new version in the
 *   CMS, so the snapshot has the id of the same version as the snapshot before it.
 * - `captured`: the ingester found that the page had changed on the site. Such a snapshot has no version in the CMS,
 *   because the ingester fetches the page from the site.
 * - `republished`: the page was on the site again, after a removal or a redirect
 * - `removed`: the page was no longer on the site
 * - `redirected`: the URL of the page started to redirect
 */
export type Change = 'first' | 'edited' | 'shared' | 'captured' | 'republished' | 'removed' | 'redirected';

/**
 * A snapshot in the history of a page.
 *
 * `until` is the time of the next snapshot: the page was on the site as in this snapshot until then. The newest
 * snapshot has no `until`. `time` is the time in the URL of the entry. `unchanged` is set on a `republished` entry
 * that has the checksum of the last version before it.
 *
 * The checksum, the language and the type of a `Version` are left out: the entries are sent to the browser with
 * every page, a checksum is 66 characters, and /aap in dev has 465 entries.
 */
export type Entry = Omit<Version, 'hash' | 'lang' | 'type'> & {
	change: Change;
	until?: string;
	time: string;
	unchanged?: true;
};

// `changeOf({ status: 'page', version: { id: 'a' }, … }, { status: 'page', version: { id: 'a' }, … })` → `'shared'`
const changeOf = (version: Version, before: Version | undefined): Change => {
	if (version.status === 'gone') return 'removed';
	if (version.status === 'redirect') return 'redirected';
	if (!before) return 'first';
	if (before.status !== 'page') return 'republished';
	if (!version.version) return 'captured';
	return before.version?.id === version.version.id ? 'shared' : 'edited';
};

// The second of a time, as a number. Two snapshots in the same second have the same number.
const secondOf = (time: string) => Math.floor(Date.parse(time) / 1000);

/**
 * Makes the history of a page from its snapshots.
 *
 * An entry has the time of its URL: in whole seconds, and with the decimals when another entry of the page is from
 * the same second. Otherwise the older of the two could not be opened.
 *
 * @example
 * ```ts
 * entriesOf([
 * 	{ number: 1, status: 'page', capturedAt: '2023-01-01T08:00:00.000Z', version: { id: 'a' }, hash: '1:a', … },
 * 	{ number: 2, status: 'page', capturedAt: '2023-02-01T08:00:00.000Z', version: { id: 'a' }, hash: '1:b', … },
 * ]);
 * // [
 * // 	{ number: 2, change: 'shared', time: '2023-02-01T08:00:00Z', … },
 * // 	{ number: 1, change: 'first', until: '2023-02-01T08:00:00.000Z', time: '2023-01-01T08:00:00Z', … },
 * // ]
 * ```
 *
 * @param versions The snapshots of the page, the oldest first, as `archive.versions()` returns them
 * @returns The same snapshots, the newest first, without their checksum, language and type
 */
export const entriesOf = (versions: Version[]): Entry[] =>
	versions
		.map((version, index): Entry => {
			const { hash, lang: _lang, type: _type, ...fields } = version;
			const before: Version | undefined = versions[index - 1];
			const after: Version | undefined = versions[index + 1];
			const change = changeOf(version, before);
			const sameSecond = [before, after].some(
				(other) => other !== undefined && secondOf(other.capturedAt) === secondOf(version.capturedAt)
			);
			const lastPage = versions.slice(0, index).findLast((other) => other.status === 'page');
			const unchanged = change === 'republished' && hash !== undefined && lastPage?.hash === hash;
			return {
				...fields,
				change,
				...(after ? { until: after.capturedAt } : {}),
				time: timeInUrl(version.capturedAt, sameSecond),
				...(unchanged ? { unchanged: true } : {}),
			};
		})
		.reverse();

/**
 * Finds the entry that a URL asks for: the one that was in force at a time, the one that was on the site when a date
 * ended in Norway, or the newest one.
 *
 * A time in whole seconds means the whole second, so a time finds the newest entry from that second or earlier. A
 * time with decimals is taken exactly. A page can change during a day, and for a date this returns what the page was
 * at the end of that day.
 *
 * @example
 * With entries 1 to 3 from `2026-01-01T10:00:00.100Z`, `2026-01-01T10:00:00.900Z` and `2026-01-01T10:00:01.000Z`:
 *
 * `shownEntry(entries, { time: '2026-01-01T10:00:00Z' })` → entry 2
 *
 * `shownEntry(entries, { time: '2026-01-01T10:00:00.500Z' })` → entry 1
 *
 * `shownEntry(entries, { time: '2026-01-01T09:59:59Z' })` → undefined, and so for `{ time: '14' }`
 *
 * `shownEntry(entries, { on: '2026-01-01' })` → entry 3, the newest from before 2026-01-01T23:00:00.000Z
 *
 * `shownEntry(entries, {})` → entry 3, which is `entries[0]`
 *
 * @param entries The history of the page, the newest first
 */
export const shownEntry = (entries: Entry[], { time, on }: { time?: string; on?: string }): Entry | undefined => {
	if (time !== undefined) {
		const last = lastMillisecondOf(time);
		return last === undefined ? undefined : entries.find((entry) => Date.parse(entry.capturedAt) <= last);
	}
	if (on !== undefined) {
		const end = startOfNextDay(on);
		return end === undefined ? undefined : entries.find((entry) => Date.parse(entry.capturedAt) < Date.parse(end));
	}
	return entries[0];
};
