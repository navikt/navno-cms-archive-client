// A sample archive for the tests: the documents of nine pages, in the form that the sink of the ingester stores them
// (`src/ingest/openSearchSink.ts` in navno-cms-archive-ingestion at 62cd20c, with the fields of 2026-12-04). The form
// was compared with the documents that the sink stored in OpenSearch 2.19.6 on 2026-12-06. The content of the pages is
// made up here, and short.
//
// - `aap`: /aap with 39 snapshots from May 2021 to November 2026. The page was edited at 17 of them, and shared
//   content on it changed at 22.
// - `article`: an article from 2019 with one snapshot, which links to six files. The archive has five of them.
// - `table`: a statistics table with four snapshots: two versions, then removed, then on the site again.
// - `removed`: a page with two versions that is removed now.
// - `moved`: a page with one version whose URL redirects now.
// - `live`: a page in nynorsk at the URL that `moved` redirects to, with two snapshots that the ingester alone stored.
// - `renamed`: a page with a version at an old URL and a later version at a new URL.
// - `linking`: a page whose URL has a query string, and whose versions 1 and 3 link to the old URL of `renamed`, and
//   version 2 doesn't.
// - `cycle`: a page whose first entry is a removal, then a version that is an article, a redirect to a URL that no page
//   in the archive has had, a version without a type, and a redirect to its own URL now.
//
// Five of the pages link to /aap at some time, each in another way, for the tests of "Linked from".
import { createHash } from 'node:crypto';

/** A document as it is stored in OpenSearch: the `_source` of it. */
export type Document = Record<string, unknown>;

/** The documents of an archive: for each index, the documents by their ids. */
export type Documents = Record<string, Record<string, Document>>;

/** The keys of the pages in the sample archive. */
export const KEYS = {
	aap: 'baf59cae-6de9-48fb-b8fb-4d873a275112:no',
	article: 'f4254f88-919a-40c0-b416-d0f45c4cf607:no',
	table: 'b9d9573f-5ca4-46e0-aad6-d1e0b3d17a0a:no',
	removed: '3f0a6f6e-8c1d-4a53-9b7e-2d5c1e0f4a10:no',
	moved: '7b9d2c41-5e6f-4a0b-8c3d-9e1f2a3b4c5d:nn',
	live: 'c2f1a6b0-7d3e-4f58-9a1b-6e4d2c8f0a37:nn',
	renamed: 'e1a7c3d5-2b4f-4c6e-8a9d-0f1e2d3c4b5a:no',
	linking: 'a5b6c7d8-9e0f-4a1b-8c2d-3e4f5a6b7c8d:no',
	cycle: 'd4e5f6a7-b8c9-4d0e-9f1a-2b3c4d5e6f70:no',
};

/** The stylesheet that the sample archive has for archived pages. */
export const SAMPLE_CSS = '/* The stylesheet of the sample archive */\nmain { max-width: 42rem; }';

// The last time the nightly full sweep checked /aap and the article, in the sample archive
const LAST_CHECK = '2026-12-05T01:11:00.000Z';

const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');

// Makes an id in the form of a version id in XP, from a name.
//
// `versionId('aap-1')` → `'5a0c6e0a-7d0f-4f2c-9b61-3c1e5f0e8a11'` (the digits depend on the name)
const versionId = (name: string) => {
	const hex = sha256(name);
	return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
};

/**
 * What changes in the sample history of /aap. `updated` is on the page itself, and changes when the page is edited.
 * The other three are shared content in the CMS: the amount and the number of days are global values, and the opening
 * hours are in the contact information.
 */
export type AapState = { updated: string; name: 'NAV' | 'Nav'; amount: string; answerDays: number; hours: string };

// A change in the sample history of /aap: the page was edited, or shared content on it changed
type AapEvent = { at: string; edited?: Partial<AapState>; shared?: Partial<AapState> };

// The sample history of /aap, the oldest event first: 17 times the page was edited, and 22 times shared content on it
// changed.
//
// `aapEvents()[0]` → `{ at: '2021-05-10T11:03:55.468Z', edited: { updated: '10.05.2021' } }`
const aapEvents = (): AapEvent[] => {
	const events: AapEvent[] = [
		{ at: '2021-05-10T11:03:55.468Z', edited: { updated: '10.05.2021' } },
		{ at: '2021-10-04T07:30:00.000Z', edited: { updated: '04.10.2021' } },
		{ at: '2024-03-05T09:12:00.000Z', edited: { updated: '05.03.2024', name: 'Nav' } },
		{ at: '2026-11-03T15:07:37.045Z', edited: { updated: '03.11.2026' } },
		// The time it takes to get a written answer
		{ at: '2022-01-12T09:12:00.000Z', shared: { answerDays: 5 } },
		{ at: '2022-09-12T08:12:00.000Z', shared: { answerDays: 3 } },
		{ at: '2024-02-12T09:12:00.000Z', shared: { answerDays: 2 } },
		{ at: '2025-10-13T08:12:00.000Z', shared: { answerDays: 3 } },
	];
	// 66 percent of 6 G, which changes when G is adjusted in May
	const amounts = ['421 340', '441 449', '469 735', '491 151', '515 434', '540 734'];
	for (const [index, amount] of amounts.entries()) {
		const year = 2021 + index;
		events.push({ at: `${year}-05-21T06:00:00.000Z`, shared: { amount } });
		// Shorter opening hours on the phone in the summer
		events.push({ at: `${year}-07-01T05:00:00.000Z`, shared: { hours: '10–14' } });
		events.push({ at: `${year}-08-15T05:00:00.000Z`, shared: { hours: '9–15' } });
		// The page is edited three times a year
		for (const [month, day] of [
			['02', '02'],
			['06', '14'],
			['10', '02'],
		] as const) {
			const at = `${year}-${month}-${day}T08:30:00.000Z`;
			const inHistory = at > '2021-10-04' && at < '2026-10-01' && !at.startsWith('2024-02');
			if (inHistory) events.push({ at, edited: { updated: `${day}.${month}.${year}` } });
		}
	}
	return events.toSorted((a, b) => a.at.localeCompare(b.at));
};

/** The fields of a `page` snapshot that `pageSnapshot()` is given. */
export type PageFields = {
	key: string;
	number: number;
	capturedAt: string;
	cause: string;
	url: string;
	title: string;
	/** The archived content, which is written inside `<main>` */
	body: string;
	version?: { id: string; time: string };
	files?: Document[];
	/** The type of the content in the CMS, as `meta.type`. With `null`, the snapshot has no type. */
	type?: string | null;
	/** The URLs that the page links to, as the parser of the ingester resolves them */
	links?: string[];
};

/**
 * Makes the document of a `page` snapshot, with the fields that the ingester stores. The `text` is made from the
 * `body`, and the `lang` is the layer in the key. Each of the `links` is written as the parser writes a link: a link to
 * a place on the page itself has the kind `anchor`, and a link to another URL on www.nav.no the kind `page`.
 *
 * @example
 * ```ts
 * const snapshot = pageSnapshot({
 * 	key: 'aaaa:en',
 * 	number: 1,
 * 	capturedAt: '2026-01-01T00:00:00.000Z',
 * 	cause: 'replay',
 * 	url: 'https://www.nav.no/en/home',
 * 	title: 'Home - nav.no',
 * 	body: '<h1>Home</h1><p>Welcome</p>',
 * 	links: ['#news', 'https://www.nav.no/aap'],
 * });
 * snapshot.links;
 * // [{ href: '#news', text: '#news', kind: 'anchor' }, { href: 'https://www.nav.no/aap', text: 'https://www.nav.no/aap', kind: 'page' }]
 * snapshot.text; // 'Home Welcome'
 * snapshot.lang; // 'en'
 * snapshot.meta.type; // 'no.nav.navno:content-page-with-sidemenus'
 * ```
 */
export const pageSnapshot = ({
	key,
	number,
	capturedAt,
	cause,
	url,
	title,
	body,
	version,
	files = [],
	type = 'no.nav.navno:content-page-with-sidemenus',
	links = [],
}: PageFields) => {
	const text = body
		.replaceAll(/<[^>]+>/g, ' ')
		.replaceAll(/\s+/g, ' ')
		.trim();
	const [contentId, layer] = key.split(':');
	return {
		key,
		status: 'page',
		number,
		capturedAt,
		cause,
		url,
		...(version ? { version } : {}),
		html: `<main>${body}</main>`,
		text,
		hash: `1:${sha256(text)}`,
		title,
		lang: layer,
		headings: [],
		// The text of a link is made up here, and nothing reads it
		links: links.map((href) => ({ href, text: href, kind: href.startsWith('#') ? 'anchor' : 'page' })),
		files,
		media: [],
		meta: { contentId, layer, ...(type === null ? {} : { type }), path: new URL(url).pathname },
		diagnostics: { foundBy: 'id', components: [], warnings: [] },
	};
};

/**
 * Makes the document of a snapshot of a removal, or of a redirect when it has a `location`.
 *
 * @example
 * `otherSnapshot({ key: 'aaaa:no', number: 2, capturedAt: '2026-01-01T00:00:00.000Z', cause: 'sweep', url: 'https://www.nav.no/x' }).status` → `'gone'`
 *
 * `otherSnapshot({ …, location: 'https://www.nav.no/y' }).status` → `'redirect'`
 */
export const otherSnapshot = (fields: {
	key: string;
	number: number;
	capturedAt: string;
	cause: string;
	url: string;
	location?: string;
}) => ({
	...fields,
	status: fields.location === undefined ? 'gone' : 'redirect',
});

/** The document of a snapshot, as `pageSnapshot()` or `otherSnapshot()` makes it. */
export type SnapshotDocument = ReturnType<typeof pageSnapshot> | ReturnType<typeof otherSnapshot>;

/**
 * Makes the document of a page from its newest snapshot, as `pageDocumentOf()` in the sink of the ingester does. The
 * snapshot of a removal or a redirect has no title and no hash, so the document of such a page has none. `checkedAt`
 * is the time of the snapshot, and `lastSeenUrl` its URL, unless they are given.
 *
 * @example
 * `pageDocument(otherSnapshot({ key: 'aaaa:no', number: 2, capturedAt: '2026-01-01T00:00:00.000Z', cause: 'sweep', url: 'https://www.nav.no/x' }), { lastSeenUrl: 'https://www.nav.no/z' })`
 * → `{ key: 'aaaa:no', number: 2, status: 'gone', capturedAt: '2026-01-01T00:00:00.000Z', checkedAt: '2026-01-01T00:00:00.000Z', lastSeenUrl: 'https://www.nav.no/z' }`
 */
export const pageDocument = (
	snapshot: SnapshotDocument,
	{ checkedAt = snapshot.capturedAt, lastSeenUrl = snapshot.url }: { checkedAt?: string; lastSeenUrl?: string } = {}
) => ({
	key: snapshot.key,
	number: snapshot.number,
	status: snapshot.status,
	capturedAt: snapshot.capturedAt,
	checkedAt,
	lastSeenUrl,
	...('hash' in snapshot ? { hash: snapshot.hash } : {}),
	...('location' in snapshot && snapshot.location !== undefined ? { location: snapshot.location } : {}),
	...('title' in snapshot ? { title: snapshot.title } : {}),
});

/** A snapshot in the sample history of /aap: when it is from, what the page had then, and its version in the CMS. */
export type AapSnapshot = { number: number; at: string; state: AapState; version: { id: string; time: string } };

/**
 * Returns the sample history of /aap, the oldest snapshot first: 39 snapshots from May 2021 to November 2026. The page
 * was edited at 17 of them, and shared content on it changed at 22. The tests have this history with a short page, and
 * `pnpm seed` stores the same history in the local archive with the real page.
 *
 * @example
 * `aapHistory()[0]` → `{ number: 1, at: '2021-05-10T11:03:55.468Z', state: { updated: '10.05.2021', name: 'NAV', amount: '401 350', answerDays: 3, hours: '9–15' }, version: { id: 'f5ee6308-…', time: '2021-05-10T11:03:55.468Z' } }`
 *
 * `aapHistory().length` → `39`
 */
export const aapHistory = (): AapSnapshot[] => {
	let state: AapState = { updated: '', name: 'NAV', amount: '401 350', answerDays: 3, hours: '9–15' };
	let version = { id: '', time: '' };
	return aapEvents().map((event, index) => {
		state = { ...state, ...event.edited, ...event.shared };
		// A change to shared content gives the page no new version in the CMS
		if (event.edited) version = { id: versionId(`aap-${index}`), time: event.at };
		return { number: index + 1, at: event.at, state, version };
	});
};

const aapSnapshots = () =>
	aapHistory().map(({ number, at, state, version }) =>
		pageSnapshot({
			key: KEYS.aap,
			number,
			capturedAt: at,
			cause: 'replay',
			url: 'https://www.nav.no/aap',
			title: 'Arbeidsavklaringspenger (AAP) - nav.no',
			body:
				'<h1>Arbeidsavklaringspenger (AAP)</h1>' +
				`<p>Sikrer deg inntekt i perioder du har behov for hjelp fra ${state.name} på grunn av sykdom eller skade.</p>` +
				`<p>Du kan få 66 prosent av inntekten din inntil 6G, det tilsvarer ${state.amount} kroner.</p>` +
				'<details open=""><summary><h2>Hvor lang tid tar det?</h2></summary>' +
				`<p>Du får svar innen ${state.answerDays} arbeidsdager. Åpent hverdager kl. ${state.hours}.</p></details>` +
				`<p>Oppdatert ${state.updated}</p>`,
			version,
			// Every snapshot of /aap in the local archive links to `https://www.nav.no/aap#`
			links: ['#hva', 'https://www.nav.no/aap#', 'https://www.nav.no/sykepenger'],
		})
	);

const ATTACHMENTS = 'https://www.nav.no/_/attachment/download';

// The six files that the article links to. The fifth is not an attachment in the CMS, so it has no id, and the archive
// identifies it by its URL, which is longer than an id in OpenSearch can be.
const articleFiles = (): Document[] => [
	...['201908-mottakere.pdf', '201908-mottakere.xlsx', '2019-januar-august.pdf', '1965-2018.xls'].map((name, index) => {
		const id = `dd43500e-b26c-4b88-bdaf-1038b63c7ef${index}:${sha256(name).slice(0, 40)}`;
		// The link to the fourth file has only the kind of the file as its text
		const text = index === 3 ? '(xls)' : `${name} (${name.split('.').at(-1)})`;
		return { url: `${ATTACHMENTS}/${id}/${name}`, name, id, text };
	}),
	{ url: `https://www.nav.no/filer/${'statistikk/'.repeat(50)}tall.pdf`, name: 'tall.pdf', text: 'Tall (pdf)' },
	{
		url: `${ATTACHMENTS}/dd43500e-b26c-4b88-bdaf-1038b63c7ef9:${sha256('mangler.pdf').slice(0, 40)}/mangler.pdf`,
		name: 'mangler.pdf',
		id: `dd43500e-b26c-4b88-bdaf-1038b63c7ef9:${sha256('mangler.pdf').slice(0, 40)}`,
		text: 'Mangler (pdf)',
	},
];

const MEDIA_TYPES: Record<string, string> = {
	pdf: 'application/pdf',
	xls: 'application/vnd.ms-excel',
	xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
};

// The record of a file that the archive has stored
const fileDocument = (file: Document) => {
	const name = String(file.name);
	return {
		id: String(file.id ?? file.url),
		sha256: sha256(`Sample bytes in place of ${name}`),
		name,
		mediaType: MEDIA_TYPES[name.split('.').at(-1) ?? ''] ?? 'application/octet-stream',
		size: `Sample bytes in place of ${name}`.length,
		url: String(file.url),
		storedAt: '2019-12-01T19:46:03.057Z',
	};
};

/**
 * Returns the id of the document of a page key, a snapshot id or a file id: the value itself, or its SHA-256 when it
 * is longer than the 512 bytes that OpenSearch allows. It is the rule of the sink of the ingester.
 *
 * @example
 * `documentId('baf59cae-6de9-48fb-b8fb-4d873a275112:no:2')` → `'baf59cae-6de9-48fb-b8fb-4d873a275112:no:2'`
 */
export const documentId = (value: string): string =>
	Buffer.byteLength(value) <= 512 ? value : `sha256:${sha256(value)}`;

/**
 * A page of an archive that `documentsOf()` makes: its snapshots, the oldest first. `checkedAt` is the time it was last
 * checked, and `lastSeenUrl` the URL it was last seen at, when they are not the time and the URL of its newest
 * snapshot.
 */
export type ArchivePage = { snapshots: SnapshotDocument[]; checkedAt?: string; lastSeenUrl?: string };

/**
 * Makes the documents of the four indices of an archive, for each index by their ids, from its pages. `files` are the
 * files, as a snapshot lists them, that the archive has a record of. `css` is the stylesheet for archived pages.
 *
 * @example
 * ```ts
 * const documents = documentsOf([{ snapshots: [snapshot], lastSeenUrl: 'https://www.nav.no/z' }]);
 * Object.keys(documents); // ['ingestion-pages-v1', 'ingestion-snapshots-v1', 'ingestion-files-v1', 'ingestion-state-v1']
 * documents['ingestion-pages-v1'][snapshot.key].lastSeenUrl; // 'https://www.nav.no/z'
 * documents['ingestion-snapshots-v1'][`${snapshot.key}:1`] === snapshot; // true
 * documents['ingestion-state-v1'].stylesheet; // { css: SAMPLE_CSS }
 * ```
 */
export const documentsOf = (pages: ArchivePage[], files: Document[] = [], css = SAMPLE_CSS): Documents => ({
	'ingestion-pages-v1': Object.fromEntries(
		pages.map(({ snapshots, checkedAt, lastSeenUrl }) => {
			const newest = snapshots.at(-1)!;
			return [documentId(newest.key), pageDocument(newest, { checkedAt, lastSeenUrl })];
		})
	),
	'ingestion-snapshots-v1': Object.fromEntries(
		pages.flatMap(({ snapshots }) =>
			snapshots.map((snapshot) => [documentId(`${snapshot.key}:${snapshot.number}`), snapshot])
		)
	),
	'ingestion-files-v1': Object.fromEntries(
		files.map((file) => {
			const record = fileDocument(file);
			return [documentId(record.id), record];
		})
	),
	'ingestion-state-v1': { stylesheet: { css } },
});

/**
 * Returns the documents of the sample archive, for each index by their ids.
 *
 * @example
 * ```ts
 * const documents = sampleDocuments();
 * Object.keys(documents['ingestion-pages-v1']).length; // 9
 * documents['ingestion-snapshots-v1'][`${KEYS.aap}:1`].capturedAt; // '2021-05-10T11:03:55.468Z'
 * ```
 */
export const sampleDocuments = (): Documents => {
	const tableUrl = 'https://www.nav.no/no/nav-og-samfunn/statistikk/tabell-8.personer-med-nedsatt-arbeidsevne';
	// Versions 1 and 4 of the table link to /aap, and version 2 doesn't
	const table = (number: number, capturedAt: string, period: string, version?: string) =>
		pageSnapshot({
			key: KEYS.table,
			number,
			capturedAt,
			cause: version ? 'replay' : 'invalidation',
			url: tableUrl,
			title: 'Tabell 8. Personer med nedsatt arbeidsevne - nav.no',
			body: `<h1>Tabell 8. Personer med nedsatt arbeidsevne</h1><table><caption>${period}</caption><tbody><tr><td>14</td></tr></tbody></table>`,
			...(version ? { version: { id: versionId(version), time: capturedAt } } : {}),
			...(number === 2 ? {} : { links: ['https://www.nav.no/aap?kilde=tabell'] }),
		});

	// Versions 1 and 3 of the page with a query string in its URL link to the old URL of `renamed`, and version 2
	// doesn't
	const linkingTimes = ['2022-11-01T09:00:00.000Z', '2022-12-01T09:00:00.000Z', '2023-01-05T09:00:00.000Z'];
	const linkingSnapshot = (number: number) =>
		pageSnapshot({
			key: KEYS.linking,
			number,
			capturedAt: linkingTimes[number - 1],
			cause: 'replay',
			url: 'https://www.nav.no/lenkeside?visning=alle',
			title: 'Lenkeside - nav.no',
			body: `<h1>Lenkeside</h1><p>Utgave ${number}.</p>`,
			version: { id: versionId(`linking-${number}`), time: linkingTimes[number - 1] },
			...(number === 2 ? {} : { links: ['https://www.nav.no/gammel-side'] }),
		});

	const cycleUrl = 'https://www.nav.no/runde';
	const cycleSnapshots = (): SnapshotDocument[] => [
		otherSnapshot({
			key: KEYS.cycle,
			number: 1,
			capturedAt: '2024-01-15T09:00:00.000Z',
			cause: 'sweep',
			url: cycleUrl,
		}),
		pageSnapshot({
			key: KEYS.cycle,
			number: 2,
			capturedAt: '2024-02-01T09:00:00.000Z',
			cause: 'sweep',
			url: cycleUrl,
			title: 'Runde - nav.no',
			body: '<h1>Runde</h1><p>Første runde.</p>',
			type: 'no.nav.navno:main-article',
		}),
		otherSnapshot({
			key: KEYS.cycle,
			number: 3,
			capturedAt: '2024-03-01T09:00:00.000Z',
			cause: 'sweep',
			url: cycleUrl,
			location: 'https://www.nav.no/finnes-ikke',
		}),
		pageSnapshot({
			key: KEYS.cycle,
			number: 4,
			capturedAt: '2024-04-01T09:00:00.000Z',
			cause: 'sweep',
			url: cycleUrl,
			title: 'Runde - nav.no',
			body: '<h1>Runde</h1><p>Andre runde.</p>',
			type: null,
		}),
		// The site answered with a redirect without a `location` header, which the ingester stores as a redirect to the
		// URL itself
		otherSnapshot({
			key: KEYS.cycle,
			number: 5,
			capturedAt: '2024-05-01T09:00:00.000Z',
			cause: 'sweep',
			url: cycleUrl,
			location: cycleUrl,
		}),
	];

	const files = articleFiles();
	const pages: ArchivePage[] = [
		{ snapshots: aapSnapshots(), checkedAt: LAST_CHECK },
		{
			snapshots: [
				pageSnapshot({
					key: KEYS.article,
					number: 1,
					capturedAt: '2019-12-01T19:46:03.057Z',
					cause: 'replay',
					url: 'https://www.nav.no/no/nav-og-samfunn/statistikk/stonader-til-arbeidssokere45',
					title: 'Arkiv - Stønader til arbeidssøkere - nav.no',
					body: '<h1>Arkiv - Stønader til arbeidssøkere</h1><p>Mottakere av dagpenger, tiltakspenger og ventelønn.</p>',
					version: { id: versionId('article-1'), time: '2019-12-01T19:46:03.057Z' },
					files,
					// A URL that only starts with the URL of /aap
					links: ['https://www.nav.no/aap/kalkulator'],
				}),
			],
			checkedAt: LAST_CHECK,
		},
		{
			snapshots: [
				table(1, '2020-08-14T12:19:09.859Z', '201901 til 201912', 'table-1'),
				table(2, '2021-06-03T14:01:31.995Z', '201901 til 202003', 'table-2'),
				otherSnapshot({
					key: KEYS.table,
					number: 3,
					capturedAt: '2026-12-04T09:15:00.000Z',
					cause: 'invalidation',
					url: tableUrl,
				}),
				// The app found the page on the site again. It fetches from the site, so the snapshot has no version.
				table(4, '2026-12-05T07:30:00.000Z', '201901 til 202003 (rettet)'),
			],
		},
		{
			snapshots: [
				pageSnapshot({
					key: KEYS.removed,
					number: 1,
					capturedAt: '2022-03-08T09:00:00.000Z',
					cause: 'replay',
					url: 'https://www.nav.no/koronatiltak',
					title: 'Midlertidige koronatiltak - nav.no',
					body: '<h1>Midlertidige koronatiltak</h1><p>Ordningen gjelder ut mars.</p>',
					version: { id: versionId('removed-1'), time: '2022-03-08T09:00:00.000Z' },
					links: ['https://www.nav.no/aap'],
				}),
				pageSnapshot({
					key: KEYS.removed,
					number: 2,
					capturedAt: '2022-04-01T07:00:00.000Z',
					cause: 'replay',
					url: 'https://www.nav.no/koronatiltak',
					title: 'Koronatiltakene er avsluttet - nav.no',
					body: '<h1>Koronatiltakene er avsluttet</h1><p>Ordningen gjaldt ut mars.</p>',
					version: { id: versionId('removed-2'), time: '2022-04-01T07:00:00.000Z' },
					links: ['https://www.nav.no/aap'],
				}),
				otherSnapshot({
					key: KEYS.removed,
					number: 3,
					capturedAt: '2022-09-01T06:00:00.000Z',
					cause: 'replay',
					url: 'https://www.nav.no/koronatiltak',
				}),
			],
		},
		{
			snapshots: [
				pageSnapshot({
					key: KEYS.moved,
					number: 1,
					capturedAt: '2023-02-02T09:41:00.000Z',
					cause: 'replay',
					url: 'https://www.nav.no/nn/hjelpemiddel',
					title: 'Hjelpemiddel - nav.no',
					body: '<h1>Hjelpemiddel</h1><p>Du kan søkje om hjelpemiddel.</p>',
					version: { id: versionId('moved-1'), time: '2023-02-02T09:41:00.000Z' },
					links: ['https://www.nav.no/aap'],
				}),
				otherSnapshot({
					key: KEYS.moved,
					number: 2,
					capturedAt: '2025-02-03T08:00:00.000Z',
					cause: 'sweep',
					url: 'https://www.nav.no/nn/hjelpemiddel',
					location: 'https://www.nav.no/hjelpemidler/nn',
				}),
			],
		},
		// Only the ingester has stored this page, so its snapshots have no version. It was not checked after its newest
		// snapshot.
		{
			snapshots: [
				pageSnapshot({
					key: KEYS.live,
					number: 1,
					capturedAt: '2025-02-03T08:00:05.000Z',
					cause: 'sweep',
					url: 'https://www.nav.no/hjelpemidler/nn',
					title: 'Hjelpemiddel - nav.no',
					body: '<h1>Hjelpemiddel</h1><p>Du kan søkje om hjelpemiddel. Sjå kva du kan søkje om.</p>',
					links: ['https://www.nav.no/aap#sok'],
				}),
				pageSnapshot({
					key: KEYS.live,
					number: 2,
					capturedAt: '2026-12-05T08:14:00.000Z',
					cause: 'invalidation',
					url: 'https://www.nav.no/hjelpemidler/nn',
					title: 'Hjelpemiddel og tilrettelegging - nav.no',
					body: '<h1>Hjelpemiddel og tilrettelegging</h1><p>Du kan søkje om hjelpemiddel og tilrettelegging.</p>',
					links: ['https://www.nav.no/aap#sok'],
				}),
			],
		},
		{
			snapshots: [
				pageSnapshot({
					key: KEYS.renamed,
					number: 1,
					capturedAt: '2023-01-10T09:00:00.000Z',
					cause: 'replay',
					url: 'https://www.nav.no/gammel-side',
					// The page had another title at its old URL
					title: 'Gammel side - nav.no',
					body: '<h1>Gammel side</h1><p>Denne siden ligger på den gamle adressen.</p>',
					version: { id: versionId('renamed-1'), time: '2023-01-10T09:00:00.000Z' },
				}),
				pageSnapshot({
					key: KEYS.renamed,
					number: 2,
					capturedAt: '2024-01-10T09:00:00.000Z',
					cause: 'replay',
					url: 'https://www.nav.no/ny-side',
					title: 'Flyttet side - nav.no',
					body: '<h1>Flyttet side</h1><p>Denne siden ligger på den nye adressen.</p>',
					version: { id: versionId('renamed-2'), time: '2024-01-10T09:00:00.000Z' },
				}),
			],
			// The nightly full sweep checked this page and the next with /aap
			checkedAt: LAST_CHECK,
		},
		{ snapshots: [1, 2, 3].map((number) => linkingSnapshot(number)), checkedAt: LAST_CHECK },
		{ snapshots: cycleSnapshots() },
	];

	// The archive has the five first files, and not the sixth
	return documentsOf(pages, files.slice(0, -1));
};
