// node:test's test() returns a promise the runner tracks itself
/* oxlint-disable typescript/no-floating-promises */
// The tests of what the reader of the archive returns for the sample archive. They run twice: against the fake
// OpenSearch in `test/archive.test.ts`, and against a real OpenSearch in `test/opensearch/archive.test.ts`. A test that
// passes against the fake and fails against the real one shows where the fake is wrong.
import assert from 'node:assert/strict';
import { before, describe, test } from 'node:test';
import type { Archive } from '../src/archive.ts';
import { KEYS, SAMPLE_CSS, sampleDocuments } from './sampleArchive.ts';

/**
 * Describes what a reader returns for the sample archive.
 *
 * @example
 * `describeArchive('the reader, against the fake OpenSearch', () => createArchive({ …, fetch: fakeOpenSearch(sampleDocuments()).fetch }))`
 *
 * @param makeArchive Makes a reader of an archive that has the documents of `sampleDocuments()`
 */
export const describeArchive = (title: string, makeArchive: () => Archive | Promise<Archive>) => {
	describe(title, () => {
		let archive: Archive;

		before(async () => {
			archive = await makeArchive();
		});

		test('returns what the archive has about a page', async () => {
			assert.deepEqual(await archive.page(KEYS.moved), {
				key: KEYS.moved,
				number: 2,
				status: 'redirect',
				capturedAt: '2025-02-03T08:00:00.000Z',
				checkedAt: '2025-02-03T08:00:00.000Z',
				lastSeenUrl: 'https://www.nav.no/nn/hjelpemiddel',
			});
		});

		test('returns undefined for a page the archive has no snapshot of', async () => {
			assert.equal(await archive.page('finnes-ikke:no'), undefined);
		});

		test('lists every snapshot of a page, the oldest first', async () => {
			const versions = await archive.versions(KEYS.aap);

			assert.equal(versions.length, 39);
			assert.deepEqual(
				versions.map((version) => version.number),
				Array.from({ length: 39 }, (_, index) => index + 1)
			);
			assert.equal(versions[0]?.capturedAt, '2021-05-10T11:03:55.468Z');
			assert.equal(versions.at(-1)?.capturedAt, '2026-11-03T15:07:37.045Z');
		});

		test('lists a snapshot with the fields of the history, and without its content', async () => {
			const [first] = await archive.versions(KEYS.aap);
			const stored = sampleDocuments()['ingestion-snapshots-v1']?.[`${KEYS.aap}:1`] as {
				version: { id: string };
				hash: string;
				lang: string;
				meta: { type: string };
			};

			assert.deepEqual(first, {
				key: KEYS.aap,
				number: 1,
				status: 'page',
				capturedAt: '2021-05-10T11:03:55.468Z',
				cause: 'replay',
				url: 'https://www.nav.no/aap',
				version: { id: stored.version.id },
				hash: stored.hash,
				lang: stored.lang,
				type: stored.meta.type,
			});
		});

		test('lists a snapshot of a page that was fetched from the site without a version, and a removal as a removal', async () => {
			const versions = await archive.versions(KEYS.table);

			assert.deepEqual(
				versions.map((version) => [version.status, version.cause, version.version !== undefined]),
				[
					['page', 'replay', true],
					['page', 'replay', true],
					['gone', 'invalidation', false],
					['page', 'invalidation', false],
				]
			);
		});

		test('lists a removal and a redirect without a checksum, a language and a type', async () => {
			const removal = (await archive.versions(KEYS.table))[2];
			const redirect = (await archive.versions(KEYS.moved))[1];

			assert.equal(removal?.status, 'gone');
			assert.equal(redirect?.status, 'redirect');
			for (const version of [removal, redirect]) {
				assert.ok(version);
				// No field at all, and not a field that is undefined
				assert.deepEqual(
					['hash', 'lang', 'type'].filter((field) => field in version),
					[]
				);
			}
		});

		test('lists a version without a type without the field type', async () => {
			const versions = await archive.versions(KEYS.cycle);

			assert.equal(versions[1]?.type, 'no.nav.navno:main-article');
			assert.equal(versions[3]?.status, 'page');
			assert.equal('type' in versions[3], false);
		});

		test('lists a redirect with the URL it goes to', async () => {
			const versions = await archive.versions(KEYS.moved);

			assert.equal(versions[1]?.status, 'redirect');
			assert.equal(versions[1]?.location, 'https://www.nav.no/hjelpemidler/nn');
			assert.equal(versions[0]?.location, undefined);
		});

		test('lists no snapshots for a page the archive does not have', async () => {
			assert.deepEqual(await archive.versions('finnes-ikke:no'), []);
		});

		test('returns one snapshot with its content', async () => {
			const snapshot = await archive.snapshot(KEYS.aap, 1);

			assert.equal(snapshot?.capturedAt, '2021-05-10T11:03:55.468Z');
			assert.match(snapshot?.html ?? '', /^<main>.*401 350 kroner/s);
			assert.equal(snapshot?.title, 'Arbeidsavklaringspenger (AAP) - nav.no');
			assert.equal(snapshot?.version?.time, '2021-05-10T11:03:55.468Z');
			assert.match(snapshot?.hash ?? '', /^1:[0-9a-f]{64}$/);
		});

		test('returns a snapshot of a removal without content', async () => {
			const snapshot = await archive.snapshot(KEYS.table, 3);

			assert.equal(snapshot?.status, 'gone');
			assert.equal(snapshot?.html, undefined);
		});

		test('returns undefined for a number the page has no snapshot with', async () => {
			assert.equal(await archive.snapshot(KEYS.aap, 40), undefined);
		});

		test('returns the title a page had in its newest snapshot that is a page', async () => {
			// The newest snapshot of the page is a removal, and the document of the page has no title
			assert.equal((await archive.page(KEYS.removed))?.title, undefined);
			assert.equal(await archive.title(KEYS.removed), 'Koronatiltakene er avsluttet - nav.no');
			assert.equal(await archive.title(KEYS.moved), 'Hjelpemiddel - nav.no');
			assert.equal(await archive.title(KEYS.aap), 'Arbeidsavklaringspenger (AAP) - nav.no');
		});

		test('returns no title for a page the archive does not have', async () => {
			assert.equal(await archive.title('finnes-ikke:no'), undefined);
		});

		test('returns the record of a stored file', async () => {
			const snapshot = await archive.snapshot(KEYS.article, 1);
			const [first] = snapshot?.files ?? [];
			assert.ok(first?.id);

			const stored = await archive.file(first.id);

			assert.equal(stored?.id, first.id);
			assert.equal(stored?.name, '201908-mottakere.pdf');
			assert.equal(stored?.mediaType, 'application/pdf');
			assert.equal(stored?.size, 45);
			assert.match(stored?.sha256 ?? '', /^[0-9a-f]{64}$/);
		});

		test('returns the record of a file whose id is longer than an id in OpenSearch can be', async () => {
			const snapshot = await archive.snapshot(KEYS.article, 1);
			const file = snapshot?.files?.[4];
			assert.ok(file && file.id === undefined && Buffer.byteLength(file.url) > 512);

			assert.equal((await archive.file(file.url))?.name, 'tall.pdf');
		});

		test('returns undefined for a file the archive does not have', async () => {
			const snapshot = await archive.snapshot(KEYS.article, 1);
			const missing = snapshot?.files?.[5];
			assert.ok(missing?.id);

			assert.equal(await archive.file(missing.id), undefined);
		});

		test('returns the stylesheet for archived pages', async () => {
			assert.equal(await archive.stylesheet(), SAMPLE_CSS);
		});

		// Lists the pages that linked to /aap when the time began, and leaves out /aap itself unless told otherwise
		const linkedToAap = (time: string, except = KEYS.aap) =>
			archive.linkedFrom('https://www.nav.no/aap', { before: time, except });

		describe('linkedFrom', () => {
			test('finds no page before the first link to the URL, and not a URL that only starts with it', async () => {
				// The article links to https://www.nav.no/aap/kalkulator from 2019
				assert.deepEqual(await linkedToAap('2020-01-01T23:00:00.000Z'), []);
			});

			test('finds a link to the URL with a query string', async () => {
				assert.deepEqual(await linkedToAap('2021-01-01T23:00:00.000Z'), [
					{ key: KEYS.table, number: 1, since: '2020-08-14T12:19:09.859Z', unbroken: true },
				]);
			});

			test('leaves out a page whose snapshot on the date has no link to the URL', async () => {
				// The second version of the table has no link
				assert.deepEqual(await linkedToAap('2021-12-31T23:00:00.000Z'), []);
			});

			test('finds a link to the URL itself, with the time of the oldest snapshot that has it', async () => {
				assert.deepEqual(await linkedToAap('2022-06-01T22:00:00.000Z'), [
					{ key: KEYS.removed, number: 2, since: '2022-03-08T09:00:00.000Z', unbroken: true },
				]);
			});

			test('leaves out a page that was removed, and then a page that redirects', async () => {
				assert.deepEqual(await linkedToAap('2024-01-01T23:00:00.000Z'), [
					{ key: KEYS.moved, number: 1, since: '2023-02-02T09:41:00.000Z', unbroken: true },
				]);
				assert.deepEqual(await linkedToAap('2025-06-01T22:00:00.000Z'), [
					{ key: KEYS.live, number: 1, since: '2025-02-03T08:00:05.000Z', unbroken: true },
				]);
			});

			test('leaves out a snapshot from the time it is asked for', async () => {
				// The first snapshot of the page that only the ingester has stored is from this time
				assert.deepEqual(await linkedToAap('2025-02-03T08:00:05.000Z'), []);
			});

			test('finds a link to the URL with a fragment, and tells a page with a break in its links', async () => {
				assert.deepEqual(await linkedToAap('2026-12-06T23:00:00.000Z'), [
					{ key: KEYS.table, number: 4, since: '2020-08-14T12:19:09.859Z', unbroken: false },
					{ key: KEYS.live, number: 2, since: '2025-02-03T08:00:05.000Z', unbroken: true },
				]);
			});

			test('lists the pages by the time of their oldest link, and leaves out only the page it is told to', async () => {
				assert.deepEqual(await linkedToAap('2026-12-06T23:00:00.000Z', ''), [
					{ key: KEYS.table, number: 4, since: '2020-08-14T12:19:09.859Z', unbroken: false },
					{ key: KEYS.aap, number: 39, since: '2021-05-10T11:03:55.468Z', unbroken: true },
					{ key: KEYS.live, number: 2, since: '2025-02-03T08:00:05.000Z', unbroken: true },
				]);
			});
		});

		describe('linkedFrom, for a page that moved, and for a link with a gap', () => {
			test('finds the page that linked to the old URL of a page, and tells the gap in its links', async () => {
				assert.deepEqual(
					await archive.linkedFrom('https://www.nav.no/gammel-side', {
						before: '2023-01-10T23:00:00.000Z',
						except: KEYS.renamed,
					}),
					[{ key: KEYS.linking, number: 3, since: '2022-11-01T09:00:00.000Z', unbroken: false }]
				);
			});

			test('finds no page that linked to the new URL of the page', async () => {
				assert.deepEqual(
					await archive.linkedFrom('https://www.nav.no/ny-side', {
						before: '2026-12-06T23:00:00.000Z',
						except: KEYS.renamed,
					}),
					[]
				);
			});

			test('leaves out the page in the version without the link', async () => {
				assert.deepEqual(
					await archive.linkedFrom('https://www.nav.no/gammel-side', {
						before: '2022-12-01T23:00:00.000Z',
						except: KEYS.renamed,
					}),
					[]
				);
			});
		});

		describe('snapshotTitles', () => {
			test('returns the URL and the title of each snapshot, in the order it was asked for', async () => {
				assert.deepEqual(
					await archive.snapshotTitles([
						{ key: KEYS.live, number: 2 },
						{ key: KEYS.table, number: 1 },
						{ key: KEYS.aap, number: 39 },
					]),
					[
						{
							key: KEYS.live,
							number: 2,
							url: 'https://www.nav.no/hjelpemidler/nn',
							title: 'Hjelpemiddel og tilrettelegging - nav.no',
						},
						{
							key: KEYS.table,
							number: 1,
							url: 'https://www.nav.no/no/nav-og-samfunn/statistikk/tabell-8.personer-med-nedsatt-arbeidsevne',
							title: 'Tabell 8. Personer med nedsatt arbeidsevne - nav.no',
						},
						{
							key: KEYS.aap,
							number: 39,
							url: 'https://www.nav.no/aap',
							title: 'Arbeidsavklaringspenger (AAP) - nav.no',
						},
					]
				);
			});

			test('returns a snapshot without a title without one, and leaves out a snapshot the archive does not have', async () => {
				assert.deepEqual(
					await archive.snapshotTitles([
						{ key: KEYS.aap, number: 40 },
						{ key: KEYS.table, number: 3 },
					]),
					[
						{
							key: KEYS.table,
							number: 3,
							url: 'https://www.nav.no/no/nav-og-samfunn/statistikk/tabell-8.personer-med-nedsatt-arbeidsevne',
						},
					]
				);
			});

			test('returns nothing for no snapshots', async () => {
				assert.deepEqual(await archive.snapshotTitles([]), []);
			});
		});

		describe('pageWithUrl', () => {
			test('returns the page that had the URL before the time', async () => {
				assert.equal(
					await archive.pageWithUrl('https://www.nav.no/hjelpemidler/nn', '2025-02-03T23:00:00.000Z'),
					KEYS.live
				);
			});

			test('returns nothing when the first snapshot with the URL is from the time or later', async () => {
				assert.equal(
					await archive.pageWithUrl('https://www.nav.no/hjelpemidler/nn', '2025-02-03T08:00:05.000Z'),
					undefined
				);
			});

			test('leaves out the fragment of the URL', async () => {
				assert.equal(
					await archive.pageWithUrl('https://www.nav.no/hjelpemidler/nn#sok', '2025-02-03T23:00:00.000Z'),
					KEYS.live
				);
			});

			test('looks for a URL with a query string without it, when no snapshot has it with it', async () => {
				assert.equal(
					await archive.pageWithUrl('https://www.nav.no/hjelpemidler/nn?x=1', '2025-02-03T23:00:00.000Z'),
					KEYS.live
				);
				assert.equal(
					await archive.pageWithUrl('https://www.nav.no/hjelpemidler/nn?x=1#sok', '2025-02-03T23:00:00.000Z'),
					KEYS.live
				);
			});

			test('finds a page whose URL has the query string as it is', async () => {
				assert.equal(
					await archive.pageWithUrl('https://www.nav.no/lenkeside?visning=alle#topp', '2026-12-06T23:00:00.000Z'),
					KEYS.linking
				);
				// A page with the URL without the query string is not in the archive
				assert.equal(await archive.pageWithUrl('https://www.nav.no/lenkeside', '2026-12-06T23:00:00.000Z'), undefined);
			});

			test('returns nothing for a URL that no page has had, with or without a query string', async () => {
				assert.equal(
					await archive.pageWithUrl('https://www.nav.no/finnes-ikke?x=1#y', '2026-12-06T23:00:00.000Z'),
					undefined
				);
			});

			test('returns nothing for a URL that no page has had', async () => {
				assert.equal(
					await archive.pageWithUrl('https://www.nav.no/finnes-ikke', '2026-12-06T23:00:00.000Z'),
					undefined
				);
			});
		});
	});
};
