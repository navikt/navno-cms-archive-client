// Reads pages and their snapshots from the archive: the OpenSearch indices that navno-cms-archive-ingestion stores in.
//
// The reader sends its requests with the client in `openSearch.ts`, and checks each answer against a schema here. The
// search, the lookup of a URL and what the archive covers are in files of their own, `search.ts`, `openByUrl.ts` and
// `coverage.ts`, and so are the links between pages, in `linkedFrom.ts`. `createArchive()` puts them together with the
// functions here. Everything the file uses from outside is passed in as an
// option, as in the ingester.
import * as s from '@itsy/speck';
import { type Coverage, createCoverage } from './coverage.ts';
import { createUrlLookup, type UrlAnswer, type UrlQuestion } from './openByUrl.ts';
import { createLinkLookup, type LinkingPage, type SnapshotTitle } from './linkedFrom.ts';
import { createOpenSearch, type OpenSearchOptions } from './openSearch.ts';
import { createSearch, type FilterValues, type PeriodFilter, type SearchQuery, type SearchResult } from './search.ts';
import { SITE_ORIGIN, siteOriginOf } from './siteUrl.ts';

/**
 * The options of `createArchive()`: the options of the client of OpenSearch, the way of the period filter, and the
 * origin of the URLs in the archive.
 */
export type ArchiveOptions = OpenSearchOptions & {
	/**
	 * How `search()` reads the filter "On the site between". `on-site`: the versions that were on the site at some time
	 * in the period. `changed`: the versions that started in it.
	 * @default DEFAULT_PERIOD_FILTER of `search.ts`
	 */
	periodFilter?: PeriodFilter;
	/**
	 * The origin that the URLs in the archive have, such as `https://www.ekstern.dev.nav.no` in dev. `openByUrl()` and
	 * the filter `urlPrefix` of `search()` read a URL on nav.no as the same path on it. `createArchive()` throws a
	 * `RangeError` for a value that is not an origin.
	 * @default SITE_ORIGIN of `siteUrl.ts`
	 */
	siteOrigin?: string;
};

const statusSchema = s.literal('page', 'gone', 'redirect');

const pageSchema = s.standard(
	s.object({
		key: s.string(),
		number: s.number(),
		status: statusSchema,
		capturedAt: s.string(),
		checkedAt: s.string(),
		lastSeenUrl: s.string(),
		title: s.optional(s.string()),
	})
);

/**
 * What the archive has about a page, apart from its snapshots: the document of the page in `ingestion-pages-v1`.
 *
 * @example
 * `{ key: 'baf59cae-…:no', number: 44, status: 'page', capturedAt: '2026-11-03T15:07:37.045Z', checkedAt: '2026-12-05T01:11:00.000Z', lastSeenUrl: 'https://www.nav.no/aap', title: 'Arbeidsavklaringspenger (AAP) - nav.no' }`
 */
export type PageSummary = s.Infer<typeof pageSchema>;

const versionSchema = s.object({
	key: s.string(),
	number: s.number(),
	status: statusSchema,
	capturedAt: s.string(),
	cause: s.string(),
	url: s.string(),
	location: s.optional(s.string()),
	version: s.optional(s.object({ id: s.string() })),
	hash: s.optional(s.string()),
	lang: s.optional(s.string()),
	type: s.optional(s.string()),
});

/**
 * The fields of a snapshot that the history of a page is made from. `version` has the id of the version in the CMS
 * that the snapshot was made from: a snapshot of a page that was fetched from the site has none. `hash` is the
 * checksum of the content, `lang` its language and `type` its type of content in the CMS: a removal and a redirect
 * have none of the three.
 *
 * @example
 * `{ key: 'baf59cae-…:no', number: 2, status: 'page', capturedAt: '2021-05-21T06:00:00.000Z', cause: 'replay', url: 'https://www.nav.no/aap', version: { id: 'f5ee6308-…' }, hash: '1:0d932eca…', lang: 'no', type: 'no.nav.navno:content-page-with-sidemenus' }`,
 * in the local archive
 */
export type Version = s.Infer<typeof versionSchema>;

// The fields of `Version`, as OpenSearch names them. Each one is indexed, so OpenSearch can return it from the index
// without reading the document. A document of a snapshot has the whole page in it: 108 kB for /aap.
const VERSION_FIELDS = [
	'key',
	'number',
	'status',
	'capturedAt',
	'cause',
	'url',
	'location',
	'version.id',
	'hash',
	'lang',
	'meta.type',
];

// What OpenSearch answers for the fields that it reads from the index: each field has a list of values, also when it
// has one value, and a field that the document doesn't have is left out.
const indexedFieldsSchema = s.record(s.string(), s.array(s.unknown()));

// Makes a `Version` from the fields of one hit.
//
// `versionOf({ key: ['baf59cae-…:no'], number: [2], status: ['page'], capturedAt: ['2021-05-21T06:00:00.000Z'], cause: ['replay'], url: ['https://www.nav.no/aap'], 'version.id': ['f5ee6308-…'], hash: ['1:0d932eca…'], lang: ['no'], 'meta.type': ['no.nav.navno:content-page-with-sidemenus'] })`
// → `{ key: 'baf59cae-…:no', number: 2, status: 'page', capturedAt: '2021-05-21T06:00:00.000Z', cause: 'replay', url: 'https://www.nav.no/aap', version: { id: 'f5ee6308-…' }, hash: '1:0d932eca…', lang: 'no', type: 'no.nav.navno:content-page-with-sidemenus' }`
const versionOf = (fields: s.Infer<typeof indexedFieldsSchema>): Version => {
	const first = (name: string) => fields[name]?.[0];
	const versionId = first('version.id');
	return s.parse(versionSchema, {
		key: first('key'),
		number: first('number'),
		status: first('status'),
		capturedAt: first('capturedAt'),
		cause: first('cause'),
		url: first('url'),
		...(first('location') === undefined ? {} : { location: first('location') }),
		...(versionId === undefined ? {} : { version: { id: versionId } }),
		...(first('hash') === undefined ? {} : { hash: first('hash') }),
		...(first('lang') === undefined ? {} : { lang: first('lang') }),
		// The type of content is `meta.type` in the archive
		...(first('meta.type') === undefined ? {} : { type: first('meta.type') }),
	});
};

// The document of a snapshot has its type of content as `meta.type`, and no field `type`
const snapshotSchema = s.standard(
	s.object({
		...s.omit(versionSchema, ['type']),
		title: s.optional(s.string()),
		hash: s.optional(s.string()),
		version: s.optional(s.object({ id: s.string(), time: s.optional(s.string()) })),
		html: s.optional(s.string()),
		lang: s.optional(s.string()),
		files: s.optional(
			s.array(s.object({ url: s.string(), name: s.string(), id: s.optional(s.string()), text: s.string() }))
		),
	})
);

/** A snapshot as the archive stores it, with the fields that the reader returns. A `gone` or a `redirect` has no `html`. */
export type Snapshot = s.Infer<typeof snapshotSchema>;

const fileSchema = s.standard(
	s.object({
		id: s.string(),
		sha256: s.string(),
		name: s.string(),
		mediaType: s.optional(s.string()),
		size: s.number(),
		url: s.string(),
		storedAt: s.string(),
		// The name of the object in the bucket with the bytes of the file. The sink of the ingester has stored it since
		// 2026-12-02. `objectNameOf()` makes the name for a record without it.
		object: s.optional(s.string()),
	})
);

/** The record of a file that the archive has stored. */
export type StoredFile = s.Infer<typeof fileSchema>;

// What OpenSearch answers to a search. `_source` of each hit is the document as it was written, and `fields` has
// the fields that the search asked for from the index. A hit has no `_source` when the search asked for none.
const searchAnswerSchema = s.standard(
	s.object({
		hits: s.object({
			hits: s.array(s.object({ _source: s.optional(s.unknown()), fields: s.optional(indexedFieldsSchema) })),
		}),
	})
);

// The document of the stylesheet in the index of the state
const stylesheetSchema = s.standard(s.object({ css: s.string() }));

// The most hits that OpenSearch returns for one search, unless `index.max_result_window` of the index is changed
const MOST_HITS = 10_000;

/** What `createArchive()` returns. */
export type Archive = {
	/** Returns what the archive has about a page, or undefined if it has no snapshot of the page. */
	page: (key: string) => Promise<PageSummary | undefined>;
	/**
	 * Returns the title that a page had in its newest snapshot that is a page, or undefined if it has no such snapshot.
	 * The document of a page has the title of its newest snapshot, and the snapshot of a removal or a redirect has no
	 * title. So this is how a page that is removed now gets its name.
	 */
	title: (key: string) => Promise<string | undefined>;
	/** Lists every snapshot of a page without its content, the oldest first. */
	versions: (key: string) => Promise<Version[]>;
	/** Returns one snapshot of a page with its content, or undefined if the page has no snapshot with that number. */
	snapshot: (key: string, number: number) => Promise<Snapshot | undefined>;
	/** Returns the record of a stored file, or undefined if the archive doesn't have the file. */
	file: (id: string) => Promise<StoredFile | undefined>;
	/** Returns the stylesheet for archived pages, as CSS text. The sink stores it each time the ingester starts. */
	stylesheet: () => Promise<string>;
	/**
	 * Searches the text of every version, and returns one page of hits, with one hit for each page. A hit shows the
	 * newest version of the page that matches, and the page as it is today. Throws a `RangeError` for a `from` or a `to`
	 * that is not a date written as `yyyy-mm-dd`.
	 */
	search: (query: SearchQuery) => Promise<SearchResult>;
	/** Lists the types and the languages that the versions of the archive have, the most used first. */
	filterValues: () => Promise<FilterValues>;
	/**
	 * Finds the page that a nav.no URL belonged to on a date, or why there is none. Throws a `RangeError` for an `on`
	 * that is not a date written as `yyyy-mm-dd`.
	 */
	openByUrl: (question: UrlQuestion) => Promise<UrlAnswer>;
	/**
	 * Returns what the archive covers: the time of its oldest snapshot, and the oldest time a page that is on the site
	 * now was last checked.
	 */
	coverage: () => Promise<Coverage>;
	/**
	 * Lists the pages that linked to a URL when the time `before` began, the oldest link first. A link to the URL with
	 * a fragment or a query string counts. The page with the key `except` is left out.
	 */
	linkedFrom: (url: string, options: { before: string; except: string }) => Promise<LinkingPage[]>;
	/** Returns the URL and the title of each snapshot that the archive has, in the order they are given. */
	snapshotTitles: (snapshots: { key: string; number: number }[]) => Promise<SnapshotTitle[]>;
	/**
	 * Returns the key of the page that had a URL in its newest snapshot with the URL from before a time. The fragment of
	 * the URL is left out, and so is its query string when no snapshot has the URL with it.
	 */
	pageWithUrl: (url: string, before: string) => Promise<string | undefined>;
	/** The origin that the URLs in the archive have: the option `siteOrigin`, without a slash at the end. */
	siteOrigin: string;
};

/**
 * Makes a reader of the archive. Throws a `RangeError` for a `siteOrigin` that is not an origin, before any request.
 *
 * @example
 * ```ts
 * const archive = createArchive({
 * 	url: process.env.OPEN_SEARCH_URI,
 * 	username: process.env.OPEN_SEARCH_USERNAME,
 * 	password: process.env.OPEN_SEARCH_PASSWORD,
 * });
 * const versions = await archive.versions('baf59cae-6de9-48fb-b8fb-4d873a275112:no');
 * versions[0]; // { key: 'baf59cae-…:no', number: 1, status: 'page', capturedAt: '2021-05-10T11:03:55.468Z', … }
 * archive.siteOrigin; // 'https://www.nav.no'
 *
 * createArchive({ ...options, siteOrigin: 'https://www.ekstern.dev.nav.no/' }).siteOrigin; // 'https://www.ekstern.dev.nav.no'
 * ```
 */
export const createArchive = ({ periodFilter, siteOrigin = SITE_ORIGIN, ...options }: ArchiveOptions): Archive => {
	// Checked here, so that a wrong value fails when the archive is made, and not as `never` for every URL
	const origin = siteOriginOf(siteOrigin);
	const openSearch = createOpenSearch(options);
	const { readDocument } = openSearch;
	const { pages: pagesIndex, snapshots: snapshotsIndex, files: filesIndex, state: stateIndex } = openSearch.indices;

	// Searches an index, and returns the hits. An index that doesn't exist has no hits.
	const search = async (index: string, body: unknown) =>
		(await openSearch.search(index, body, searchAnswerSchema))?.hits.hits ?? [];

	const reader = {
		page: (key) => readDocument(pagesIndex, key, pageSchema),

		title: async (key) => {
			const [newest] = await search(snapshotsIndex, {
				size: 1,
				query: { bool: { filter: [{ term: { key } }, { term: { status: 'page' } }] } },
				sort: [{ capturedAt: 'desc' }],
				_source: ['title'],
			});
			return s.parse(s.optional(s.object({ title: s.optional(s.string()) })), newest?._source)?.title;
		},

		// The snapshots of a page are stored in the order of their times, so the order by `capturedAt` is the order by
		// `number`. A page with more than 10 000 snapshots would need `search_after`.
		//
		// With `_source: false` and `docvalue_fields`, OpenSearch reads the fields from the index and not from the
		// documents. On 2026-12-06, for the 39 snapshots of /aap in OpenSearch 2.19.6 on a laptop, it took 6 ms that way,
		// and 17 ms when it picked the same fields out of each document.
		versions: async (key) => {
			const hits = await search(snapshotsIndex, {
				size: MOST_HITS,
				query: { term: { key } },
				sort: [{ capturedAt: 'asc' }],
				_source: false,
				docvalue_fields: VERSION_FIELDS,
			});
			return hits.map((hit) => versionOf(hit.fields ?? {}));
		},

		snapshot: (key, number) => readDocument(snapshotsIndex, `${key}:${number}`, snapshotSchema),

		file: (id) => readDocument(filesIndex, id, fileSchema),

		stylesheet: async () => (await readDocument(stateIndex, 'stylesheet', stylesheetSchema))?.css ?? '',
	} satisfies Partial<Archive>;

	return {
		...reader,
		...createSearch(openSearch, { ...(periodFilter === undefined ? {} : { periodFilter }), siteOrigin: origin }),
		// `openByUrl()` reads each page that has had the URL with `page()`, `versions()` and `title()` above
		...createUrlLookup(openSearch, reader, { siteOrigin: origin }),
		...createCoverage(openSearch),
		...createLinkLookup(openSearch),
		siteOrigin: origin,
	};
};
