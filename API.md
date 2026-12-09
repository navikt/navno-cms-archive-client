# API

## @navikt/navno-archive-client

### `createArchive(options)`

Makes a reader of the archive in OpenSearch.

```ts
import { createArchive } from '@navikt/navno-archive-client';

const archive = createArchive({
	url: process.env.OPEN_SEARCH_URI,
	username: process.env.OPEN_SEARCH_USERNAME,
	password: process.env.OPEN_SEARCH_PASSWORD,
	fetch: globalThis.fetch, // optional, the default
	timeout: 20_000, // optional, the default, in milliseconds
	indexPrefix: '', // optional, the default; 'replay-test-' reads 'replay-test-ingestion-pages-v1' and so on
	periodFilter: 'on-site', // optional, the default; or 'changed'
	siteOrigin: 'https://www.nav.no', // optional, the default; the origin of the URLs in the archive
});
createArchive({ ...options, siteOrigin: 'https://www.nav.no/aap' }); // throws RangeError: Not an origin, such as https://www.nav.no: "https://www.nav.no/aap"
```

### `archive.siteOrigin`

Returns the origin that the URLs in the archive have.

```ts
archive.siteOrigin; // 'https://www.nav.no'
createArchive({ ...options, siteOrigin: 'https://www.ekstern.dev.nav.no/' }).siteOrigin; // 'https://www.ekstern.dev.nav.no'
```

### `archive.page(key)`

Returns the document of a page: its newest snapshot, the time it was last checked and the URL it was last seen at.

```ts
await archive.page('baf59cae-6de9-48fb-b8fb-4d873a275112:no');
// {
//   key: 'baf59cae-6de9-48fb-b8fb-4d873a275112:no',
//   number: 39,
//   status: 'page',
//   capturedAt: '2026-11-03T15:07:37.045Z',
//   checkedAt: '2026-12-05T01:11:00.000Z',
//   lastSeenUrl: 'https://www.nav.no/aap',
//   title: 'Arbeidsavklaringspenger (AAP) - nav.no',
// }
await archive.page('finnes-ikke:no'); // undefined
```

### `archive.title(key)`

Returns the title of the newest snapshot of a page that is a page.

```ts
await archive.title('baf59cae-6de9-48fb-b8fb-4d873a275112:no'); // 'Arbeidsavklaringspenger (AAP) - nav.no'
await archive.title('finnes-ikke:no'); // undefined
```

### `archive.versions(key)`

Returns the snapshots of a page without their content, the oldest first.

```ts
await archive.versions('baf59cae-6de9-48fb-b8fb-4d873a275112:no');
// [
//   {
//     key: 'baf59cae-6de9-48fb-b8fb-4d873a275112:no',
//     number: 1,
//     status: 'page',
//     capturedAt: '2021-05-10T11:03:55.468Z',
//     cause: 'replay',
//     url: 'https://www.nav.no/aap',
//     version: { id: 'f5ee6308-dde5-6d47-5a28-557ecc24e471' },
//     hash: '1:0d932ecae75f0a4f7d58814a871275827182dcfdeeafd66739407b0a9de22c8b',
//     lang: 'no',
//     type: 'no.nav.navno:content-page-with-sidemenus',
//   },
//   { key: 'baf59cae-…:no', number: 2, status: 'page', capturedAt: '2021-05-21T06:00:00.000Z', … },
//   …
//   { key: 'baf59cae-…:no', number: 39, status: 'page', capturedAt: '2026-11-03T15:07:37.045Z', … },
// ]
await archive.versions('finnes-ikke:no'); // []
```

### `archive.snapshot(key, number)`

Returns one snapshot of a page with its content.

```ts
await archive.snapshot('baf59cae-6de9-48fb-b8fb-4d873a275112:no', 1);
// {
//   key: 'baf59cae-6de9-48fb-b8fb-4d873a275112:no',
//   number: 1,
//   status: 'page',
//   capturedAt: '2021-05-10T11:03:55.468Z',
//   cause: 'replay',
//   url: 'https://www.nav.no/aap',
//   version: { id: 'f5ee6308-dde5-6d47-5a28-557ecc24e471', time: '2021-05-10T11:03:55.468Z' },
//   hash: '1:0d932eca…',
//   lang: 'no',
//   title: 'Arbeidsavklaringspenger (AAP) - nav.no',
//   html: '<main><article><header><p>Pengestøtte</p>…',
//   files: [],
// }
await archive.snapshot('baf59cae-6de9-48fb-b8fb-4d873a275112:no', 9999); // undefined
```

### `archive.stylesheet()`

Returns the stylesheet for archived pages, as CSS text.

```ts
await archive.stylesheet(); // '/*\n * The stylesheet for archived pages. …', 13 373 characters
```

### `archive.file(id)`

Returns the record of a file that the archive has stored.

```ts
await archive.file('dd43500e-b26c-4b88-bdaf-1038b63c7ef4:17abb5180c9ca9ecc0b5b2dbb5908b8ed115ae7d');
// {
//   id: 'dd43500e-b26c-4b88-bdaf-1038b63c7ef4:17abb5180c9ca9ecc0b5b2dbb5908b8ed115ae7d',
//   sha256: 'faaa005a2ca53360e989d6b9be54758f4dd13af3200060de95b2f7df339d91bb',
//   name: '201908-arbs050-mottakere-av-dagpenger-tiltakspenger-ventelonn.en-maaned.pdf',
//   mediaType: 'application/pdf',
//   size: 676,
//   url: 'https://www.nav.no/_/attachment/download/dd43500e-…:17abb518…/201908-arbs050-….pdf',
//   storedAt: '2019-12-01T19:46:03.057Z',
//   object: 'files/faaa005a2ca53360e989d6b9be54758f4dd13af3200060de95b2f7df339d91bb.pdf',
// }
await archive.file('finnes-ikke'); // undefined
```

### `archive.linkedFrom(url, { before, except })`

Returns the pages that linked to a URL when the time `before` began, leaving out the page `except`.

```ts
await archive.linkedFrom('https://www.nav.no/aap', {
	before: '2026-12-08T23:00:00.000Z',
	except: 'baf59cae-6de9-48fb-b8fb-4d873a275112:no',
});
// [{ key: 'b9d9573f-5ca4-46e0-aad6-d1e0b3d17a0a:no', number: 4, since: '2026-12-05T07:30:00.000Z', unbroken: true }]
await archive.linkedFrom('https://www.nav.no/aap', { before: '2020-01-01T00:00:00.000Z', except: 'x' }); // []
```

### `archive.snapshotTitles(snapshots)`

Returns the URL and the title of each snapshot that the archive has, in the order they are given.

```ts
await archive.snapshotTitles([
	{ key: 'b9d9573f-5ca4-46e0-aad6-d1e0b3d17a0a:no', number: 4 },
	{ key: 'finnes-ikke:no', number: 1 },
]);
// [
//   {
//     key: 'b9d9573f-5ca4-46e0-aad6-d1e0b3d17a0a:no',
//     number: 4,
//     url: 'https://www.nav.no/no/nav-og-samfunn/statistikk/…/tabell-8.personer-med-avgang-fra-status-nedsatt-arbeidsevne-…',
//     title: 'Tabell 8. Personer med avgang fra status nedsatt arbeidsevne … (rettet) - nav.no',
//   },
// ]
await archive.snapshotTitles([]); // [], without a request
```

### `archive.pageWithUrl(url, before)`

Returns the key of the page that had a URL in its newest snapshot from before a time.

```ts
await archive.pageWithUrl('https://www.nav.no/aap?kilde=tabell#hvem', '2026-12-08T23:00:00.000Z');
// 'baf59cae-6de9-48fb-b8fb-4d873a275112:no'
await archive.pageWithUrl('https://www.nav.no/aap', '2019-01-01T00:00:00.000Z'); // undefined
```

### `archive.search(query)`

Searches the text of every version, and returns one page of hits, with one hit for each page.

```ts
await archive.search({ text: 'arbeidsavklaringspenger' });
// {
//   matchingPages: 23,
//   hits: [
//     {
//       key: 'baf59cae-6de9-48fb-b8fb-4d873a275112:no',
//       url: 'https://www.nav.no/aap',
//       version: { number: 39, capturedAt: '2026-11-03T15:07:37.045Z' },
//       excerpt: [
//         [
//           { text: 'Pengestøtte\n', marked: false },
//           { text: 'Arbeidsavklaringspenger', marked: true },
//           { text: ' (AAP)\nSikrer deg inntekt i perioder …', marked: false },
//         ],
//         [{ text: 'Folketrygdloven kapittel 11, ', marked: false }, { text: 'arbeidsavklaringspenger', marked: true }, …],
//       ],
//       matchingVersions: 39,
//       firstMatchAt: '2021-05-10T11:03:55.468Z',
//       title: 'Arbeidsavklaringspenger (AAP) - nav.no',
//       type: 'no.nav.navno:content-page-with-sidemenus',
//       lang: 'no',
//       today: { status: 'page', number: 39, capturedAt: '2026-11-03T15:07:37.045Z', lastSeenUrl: 'https://www.nav.no/aap' },
//     },
//     …
//   ],
//   page: 1,
//   lastPage: 3,
// }
await archive.search({
	text: 'dagpenger',
	sort: 'newest', // 'best' (the default), 'newest' or 'oldest'
	page: 1,
	from: '2025-01-01',
	to: '2026-12-31',
	statuses: ['page'], // 'page', 'gone' or 'redirect'
	types: ['no.nav.navno:main-article'],
	languages: ['no'],
	urlPrefix: 'nav.no/no/',
});
// { matchingPages: 6, hits: [{ key: '4d31067d-07e8-47e2-8bd7-60412527caf5:no', … }, …], page: 1, lastPage: 1 }
await archive.search({ text: 'xyzzyqqq' }); // { matchingPages: 0, hits: [], page: 1, lastPage: 1 }
await archive.search({ text: 'aap', from: '2026-02-30' }); // throws RangeError: 2026-02-30 is not a date written as yyyy-mm-dd
```

### `archive.filterValues()`

Returns the types and the languages that the versions have, the most used first.

```ts
await archive.filterValues();
// {
//   types: ['no.nav.navno:large-table', 'no.nav.navno:main-article', 'no.nav.navno:content-page-with-sidemenus', …],
//   languages: ['no', 'en', 'nn'],
// }
```

### `archive.openByUrl({ url, on })`

Finds the page that a nav.no URL belonged to on a date, or why there is none.

```ts
await archive.openByUrl({ url: 'www.nav.no/aap' });
// { answer: 'page', key: 'baf59cae-6de9-48fb-b8fb-4d873a275112:no' }
await archive.openByUrl({ url: 'www.nav.no/aap', on: '2020-03-01' });
// {
//   answer: 'before-first',
//   key: 'baf59cae-6de9-48fb-b8fb-4d873a275112:no',
//   on: '2020-03-01',
//   first: { number: 1, capturedAt: '2021-05-10T11:03:55.468Z' },
//   title: 'Arbeidsavklaringspenger (AAP) - nav.no',
// }
await archive.openByUrl({ url: 'aap' }); // { answer: 'never' }, without a request
await archive.openByUrl({ url: 'nav.no/aap', on: '2026-02-30' }); // throws RangeError: Not a date written as yyyy-mm-dd: 2026-02-30
```

### `archive.coverage()`

Returns the time of the oldest snapshot, and the oldest time a page on the site now was last checked.

```ts
await archive.coverage(); // { from: '2019-12-01T19:46:03.057Z', checkedSince: '2026-12-05T01:11:00.000Z' }
```

### `entriesOf(versions)`

Makes the history of a page from its snapshots, the newest first.

```ts
const entries = entriesOf(await archive.versions('baf59cae-6de9-48fb-b8fb-4d873a275112:no'));
// [
//   {
//     key: 'baf59cae-6de9-48fb-b8fb-4d873a275112:no',
//     number: 39,
//     status: 'page',
//     capturedAt: '2026-11-03T15:07:37.045Z',
//     cause: 'replay',
//     url: 'https://www.nav.no/aap',
//     version: { id: 'abbee0cd-0582-d8f3-8b86-ebc418ce2315' },
//     change: 'edited',
//     time: '2026-11-03T15:07:37Z',
//   },
//   { number: 38, capturedAt: '2026-08-15T05:00:00.000Z', change: 'shared', until: '2026-11-03T15:07:37.045Z', time: '2026-08-15T05:00:00Z', … },
//   …
//   { number: 1, capturedAt: '2021-05-10T11:03:55.468Z', change: 'first', until: '2021-05-21T06:00:00.000Z', time: '2021-05-10T11:03:55Z', … },
// ]
```

### `shownEntry(entries, { time, on })`

Finds the entry that was on the site at a time, at the end of a date in Norway, or now.

```ts
shownEntry(entries, { time: '2021-05-21T06:00:00Z' }); // { key: 'baf59cae-…:no', number: 2, … }
shownEntry(entries, { on: '2022-01-01' }); // { key: 'baf59cae-…:no', number: 5, … }
shownEntry(entries, {}); // { key: 'baf59cae-…:no', number: 39, … }
shownEntry(entries, { time: '2020-01-01T00:00:00Z' }); // undefined
```

### `openAnswerOf(urls, on, candidates)`

Chooses the answer of `openByUrl()` from the pages that have had a URL, without a request.

```ts
const key = 'baf59cae-6de9-48fb-b8fb-4d873a275112:no';
const candidates = [{ page: await archive.page(key), versions: await archive.versions(key) }];
openAnswerOf(navUrlsOf('nav.no/aap'), '2022-06-01', candidates);
// { answer: 'page', key: 'baf59cae-6de9-48fb-b8fb-4d873a275112:no', on: '2022-06-01' }
openAnswerOf(navUrlsOf('nav.no/aap'), '2020-03-01', candidates);
// { answer: 'before-first', key: 'baf59cae-…:no', on: '2020-03-01', first: { number: 1, capturedAt: '2021-05-10T11:03:55.468Z' } }
openAnswerOf(navUrlsOf('nav.no/finnes-ikke'), undefined, candidates); // { answer: 'never' }
openAnswerOf(navUrlsOf('nav.no/aap'), '2022-02-30', candidates); // throws RangeError: Not a date written as yyyy-mm-dd: 2022-02-30
```

### `navUrlsOf(typed, siteOrigin)`

Returns the URLs that the archive can have for a nav.no URL as a user typed it, the most exact first.

```ts
navUrlsOf('nav.no/aap/'); // ['https://www.nav.no/aap']
navUrlsOf('https://www.nav.no/sok?ord=aap#treff'); // ['https://www.nav.no/sok?ord=aap', 'https://www.nav.no/sok']
navUrlsOf('https://www.nav.no/no/person/søk'); // ['https://www.nav.no/no/person/s%C3%B8k']
navUrlsOf('https://example.com/aap'); // []
navUrlsOf('www.nav.no/aap', 'https://www.ekstern.dev.nav.no'); // ['https://www.ekstern.dev.nav.no/aap']
navUrlsOf('http://www.ekstern.dev.nav.no/aap', 'https://www.ekstern.dev.nav.no'); // ['https://www.ekstern.dev.nav.no/aap']
navUrlsOf('www.ansatt.dev.nav.no/aap', 'https://www.ekstern.dev.nav.no'); // []
navUrlsOf('https://www.ekstern.dev.nav.no/aap'); // []
```

### `urlPrefixOf(typed, siteOrigin)`

Returns what the URL of a version has to start with, for the filter `urlPrefix`.

```ts
urlPrefixOf('www.nav.no/no/'); // 'https://www.nav.no/no/'
urlPrefixOf('nav.no/søk'); // 'https://www.nav.no/s%C3%B8k'
urlPrefixOf('https://example.com/'); // 'https://example.com/'
urlPrefixOf('nav.no'); // undefined
urlPrefixOf('www.nav.no/no/', 'https://www.ekstern.dev.nav.no'); // 'https://www.ekstern.dev.nav.no/no/'
urlPrefixOf('www.ekstern.dev.nav.no', 'https://www.ekstern.dev.nav.no'); // undefined
```

### `siteOriginOf(value)`

Returns an origin without the slash at the end, and throws a `RangeError` for a value that is not an origin.

```ts
siteOriginOf('https://www.ekstern.dev.nav.no/'); // 'https://www.ekstern.dev.nav.no'
siteOriginOf('http://localhost:8080'); // 'http://localhost:8080'
siteOriginOf('www.ekstern.dev.nav.no'); // throws RangeError: Not an origin, such as https://www.nav.no: "www.ekstern.dev.nav.no"
```

### `SITE_ORIGIN`

```ts
SITE_ORIGIN; // 'https://www.nav.no'
```

### `parseSearchText(text)`

Reads a search text into its words and its phrases.

```ts
parseSearchText('dagpenger "rett til" arbeid'); // { words: ['dagpenger', 'arbeid'], phrases: ['rett til'] }
parseSearchText('«nedsatt  arbeidsevne» ikke-vestlige ja/nei ikke+vestlige');
// { words: ['ikke', 'vestlige', 'ja', 'nei'], phrases: ['nedsatt arbeidsevne'] }
parseSearchText('nav.no f.eks 3,5 G a_b (AAP)'); // { words: ['nav.no', 'f.eks', '3,5', 'G', 'a_b', 'AAP'], phrases: [] }
```

### `MAX_TERMS`

```ts
MAX_TERMS; // 32, the most words and the most phrases in a search
```

### `excerptOf(highlight, { exactFirst })`

Makes the excerpt of a hit from the `highlight` that OpenSearch returns.

```ts
const highlight = {
	'text.norwegian': [`før ${MARK_START}arbeidsevnen${MARK_END}`],
	text: [`${MARK_START}arbeidsevne${MARK_END} på`],
};
excerptOf(highlight, { exactFirst: false }); // [[{ text: 'før ', marked: false }, { text: 'arbeidsevnen', marked: true }]]
excerptOf(highlight, { exactFirst: true }); // [[{ text: 'arbeidsevne', marked: true }, { text: ' på', marked: false }]]
excerptOf(undefined, { exactFirst: false }); // []
```

### `markedPartsOf(fragment)`

Splits a fragment from OpenSearch into its marked and unmarked parts.

```ts
markedPartsOf(`året før ${MARK_START}arbeidsevnen${MARK_END} din`);
// [{ text: 'året før ', marked: false }, { text: 'arbeidsevnen', marked: true }, { text: ' din', marked: false }]
markedPartsOf(''); // []
```

### `MARK_START`, `MARK_END`

```ts
MARK_START; // ''
MARK_END; // ''
```

### `startOfDay(date)`

Returns the time a date starts in Norway.

```ts
startOfDay('2023-06-01'); // '2023-05-31T22:00:00.000Z'
startOfDay('2023-01-15'); // '2023-01-14T23:00:00.000Z'
startOfDay('2023-02-30'); // undefined
```

### `startOfNextDay(date)`

Returns the time a date ends in Norway.

```ts
startOfNextDay('2023-06-01'); // '2023-06-01T22:00:00.000Z'
startOfNextDay('2023-02-30'); // undefined
```

### `lastMillisecondOf(time)`

Returns the last millisecond that a time in a URL covers.

```ts
lastMillisecondOf('2026-11-03T15:07:37Z'); // 1793718457999
lastMillisecondOf('2026-11-03T15:07:37.045Z'); // 1793718457045
lastMillisecondOf('2026-02-30T00:00:00Z'); // undefined
```

### `timeInUrl(time, withDecimals)`

```ts
timeInUrl('2026-11-03T15:07:37.045Z', false); // '2026-11-03T15:07:37Z'
timeInUrl('2026-11-03T15:07:37.045Z', true); // '2026-11-03T15:07:37.045Z'
```

### `documentId(value)`

Returns the id of the document in OpenSearch for a page key, a snapshot id or a file id.

```ts
documentId('baf59cae-6de9-48fb-b8fb-4d873a275112:no:2'); // 'baf59cae-6de9-48fb-b8fb-4d873a275112:no:2'
documentId('ø'.repeat(300)); // 'sha256:d814e1cb87f7c311f612ca7148b8b502277016c974232ef79a0ff3a08131e963'
```

### `createOpenSearch(options)`

Makes the client of OpenSearch that `createArchive()` sends its requests with.

```ts
import { createOpenSearch } from '@navikt/navno-archive-client';

const openSearch = createOpenSearch({
	url: process.env.OPEN_SEARCH_URI,
	username: process.env.OPEN_SEARCH_USERNAME,
	password: process.env.OPEN_SEARCH_PASSWORD,
	fetch: globalThis.fetch, // optional, the default
	timeout: 20_000, // optional, the default, in milliseconds
	indexPrefix: '', // optional, the default
});
```

### `openSearch.indices`

```ts
openSearch.indices;
// { pages: 'ingestion-pages-v1', snapshots: 'ingestion-snapshots-v1', files: 'ingestion-files-v1', state: 'ingestion-state-v1' }
createOpenSearch({ ...options, indexPrefix: 'replay-test-' }).indices.pages; // 'replay-test-ingestion-pages-v1'
```

### `openSearch.request(method, path, body)`

Sends one request, and returns the status and the JSON of the answer.

```ts
await openSearch.request('GET', '/ingestion-pages-v1/_count');
// { status: 200, json: { count: 204, _shards: { total: 1, successful: 1, skipped: 0, failed: 0 } } }
await openSearch.request('GET', '/finnes-ikke/_count');
// {
//   status: 404,
//   json: { error: { root_cause: […], type: 'index_not_found_exception', reason: 'no such index [finnes-ikke]', … }, status: 404 },
// }
await openSearch.request('POST', '/ingestion-pages-v1/_search', { size: 'x' });
// throws Error: OpenSearch answered 400 for POST /ingestion-pages-v1/_search
```

### `openSearch.readDocument(index, id, schema)`

Reads a document by its id, and checks it against a Standard Schema.

```ts
import * as s from '@itsy/speck';
import { z } from 'zod';

const key = 'baf59cae-6de9-48fb-b8fb-4d873a275112:no';
const pageSchema = s.standard(s.object({ lastSeenUrl: s.string() }));
await openSearch.readDocument(openSearch.indices.pages, key, pageSchema);
// { lastSeenUrl: 'https://www.nav.no/aap' }
await openSearch.readDocument(openSearch.indices.pages, key, z.object({ lastSeenUrl: z.string() }));
// { lastSeenUrl: 'https://www.nav.no/aap' }, checked by zod
await openSearch.readDocument(openSearch.indices.pages, 'finnes-ikke:no', pageSchema); // undefined
await openSearch.readDocument(openSearch.indices.pages, key, s.standard(s.object({ number: s.string() })));
// throws ValidationError of @itsy/speck: number: Expected string
await openSearch.readDocument(openSearch.indices.pages, key, z.object({ number: z.string() }));
// throws ValidationError of @itsy/speck, with the issues of zod: number: Invalid input: expected string, received number
```

### `openSearch.search(index, body, schema, filterPath)`

Searches an index, and checks the answer against a Standard Schema.

```ts
const body = { size: 0, query: { term: { key: 'baf59cae-6de9-48fb-b8fb-4d873a275112:no' } } };
await openSearch.search(
	openSearch.indices.snapshots,
	body,
	s.standard(s.object({ hits: s.object({ total: s.object({ value: s.number() }) }) })),
	['hits.total'] // optional
);
// { hits: { total: { value: 39 } } }
await openSearch.search(
	openSearch.indices.snapshots,
	body,
	z.object({ hits: z.object({ total: z.object({ value: z.number() }) }) }),
	['hits.total']
);
// { hits: { total: { value: 39 } } }, checked by zod
await openSearch.search('finnes-ikke', { size: 0 }, s.standard(s.object({ took: s.number() })), ['took']); // undefined
await openSearch.search(openSearch.indices.snapshots, { size: 0 }, s.standard(s.object({ took: s.string() })), [
	'took',
]);
// throws ValidationError of @itsy/speck: took: Expected string
```

### `createSearch(openSearch, options)`

Makes `search()` and `filterValues()` of `createArchive()`.

```ts
import { createOpenSearch, createSearch } from '@navikt/navno-archive-client';

const { search, filterValues } = createSearch(createOpenSearch(options), {
	periodFilter: 'on-site', // optional, the default; or 'changed'
	siteOrigin: 'https://www.nav.no', // optional, the default
});
const result = await search({ text: '"10–14"' });
result.matchingPages; // 1
result.hits[0].version; // { number: 37, capturedAt: '2026-07-01T05:00:00.000Z', until: '2026-08-15T05:00:00.000Z' }
result.hits[0].matchingVersions; // 6
(await filterValues()).languages; // ['no', 'en', 'nn']
```

### `DEFAULT_PERIOD_FILTER`

```ts
DEFAULT_PERIOD_FILTER; // 'on-site'
```

### `createCoverage(openSearch)`

Makes `coverage()` of `createArchive()`.

```ts
const { coverage } = createCoverage(createOpenSearch(options));
await coverage(); // { from: '2019-12-01T19:46:03.057Z', checkedSince: '2026-12-05T01:11:00.000Z' }
```

### `createLinkLookup(openSearch)`

Makes `linkedFrom()`, `snapshotTitles()` and `pageWithUrl()` of `createArchive()`.

```ts
const { linkedFrom, snapshotTitles, pageWithUrl } = createLinkLookup(createOpenSearch(options));
await linkedFrom('https://www.nav.no/aap', {
	before: '2026-12-08T23:00:00.000Z',
	except: 'baf59cae-6de9-48fb-b8fb-4d873a275112:no',
});
// [{ key: 'b9d9573f-5ca4-46e0-aad6-d1e0b3d17a0a:no', number: 4, since: '2026-12-05T07:30:00.000Z', unbroken: true }]
await snapshotTitles([]); // []
await pageWithUrl('https://www.nav.no/aap', '2019-01-01T00:00:00.000Z'); // undefined
```

### `createUrlLookup(openSearch, reader, options)`

Makes `openByUrl()` of `createArchive()`, reading each page with `reader.page()`, `reader.versions()` and `reader.title()`.

```ts
const { openByUrl } = createUrlLookup(createOpenSearch(options), createArchive(options), {
	siteOrigin: 'https://www.nav.no', // optional, the default
});
await openByUrl({ url: 'https://www.nav.no/aap?x=1', on: '2024-01-01' });
// { answer: 'page', key: 'baf59cae-6de9-48fb-b8fb-4d873a275112:no', on: '2024-01-01' }
```

### `searchBody(text, { sort, page, filter })`

Makes the body of the search: one hit for each page, ten hits from the start of the page, and the count of the pages.

```ts
searchBody({ words: ['dagpenger'], phrases: ['rett til'] }, { sort: 'best', page: 2, filter: [] });
// {
//   from: 10,
//   size: 10,
//   track_total_hits: false,
//   _source: false,
//   query: {
//     bool: {
//       must: [
//         { multi_match: { query: 'dagpenger', fields: ['title^3', 'title.norwegian^3', 'text', 'text.norwegian'], operator: 'and' } },
//         { multi_match: { query: 'rett til', fields: ['title^3', 'text'], type: 'phrase' } },
//       ],
//       filter: [{ term: { status: 'page' } }],
//     },
//   },
//   collapse: { field: 'key' },
//   sort: [{ _score: 'desc' }, { capturedAt: 'desc' }, { key: 'asc' }],
//   aggs: {
//     byKey: { terms: { field: 'key', size: 65535 } },
//     pages: { stats_bucket: { buckets_path: 'byKey>_count' } },
//   },
// }
searchBody({ words: [], phrases: [] }, { sort: 'newest', page: 1001, filter: [] }); // { from: 0, size: 0, … }
```

### `matchingVersionsBody(text, filter)`

Makes the body of the request for the versions that match a search on the pages of one page of hits.

```ts
matchingVersionsBody({ words: ['dagpenger'], phrases: [] }, [{ terms: { key: ['aap:no'] } }]);
// {
//   size: 0,
//   track_total_hits: false,
//   query: { bool: { must: [{ multi_match: { query: 'dagpenger', … } }], filter: [{ term: { status: 'page' } }, { terms: { key: ['aap:no'] } }] } },
//   aggs: {
//     matching: {
//       terms: { field: 'key', size: 10 },
//       aggs: {
//         newest: { top_hits: { size: 1, sort: [{ capturedAt: 'desc' }], _source: ['title'], docvalue_fields: ['number', 'capturedAt', 'url', 'lang', 'meta.type'], highlight: { … } } },
//         oldest: { top_hits: { size: 1, sort: [{ capturedAt: 'asc' }], _source: false, docvalue_fields: ['capturedAt'] } },
//       },
//     },
//   },
// }
```

### `statusKeysBody(statuses)`

Makes the body of the request for the keys of the pages that have one of the statuses now.

```ts
statusKeysBody(['gone', 'redirect']);
// {
//   size: 0,
//   track_total_hits: false,
//   query: { terms: { status: ['gone', 'redirect'] } },
//   aggs: { keys: { terms: { field: 'key', size: 65535 } } },
// }
```

### `newestAtBody(time)`

Makes the body of the request for the newest snapshot of each page at a time.

```ts
newestAtBody('2026-11-09T23:00:00.000Z');
// {
//   size: 0,
//   track_total_hits: false,
//   query: { range: { capturedAt: { lte: '2026-11-09T23:00:00.000Z' } } },
//   aggs: { pages: { terms: { field: 'key', size: 65535 }, aggs: { newest: { max: { field: 'number' } } } } },
// }
```

### `filterValuesBody`

The body of the request for the types and the languages that the versions have.

```ts
filterValuesBody;
// {
//   size: 0,
//   track_total_hits: false,
//   aggs: { types: { terms: { field: 'meta.type', size: 1000 } }, languages: { terms: { field: 'lang', size: 1000 } } },
// }
```

### `filterClauses(filters)`

Makes the clauses of the filters of a search.

```ts
filterClauses({ types: ['no.nav.navno:large-table'], languages: [], urlPrefix: 'https://www.nav.no/no/' });
// [{ terms: { 'meta.type': ['no.nav.navno:large-table'] } }, { prefix: { url: 'https://www.nav.no/no/' } }]
filterClauses({ onSite: { start: '2026-11-09T23:00:00.000Z', end: '2026-11-20T23:00:00.000Z', ids: ['aap:no:39'] } });
// [
//   { range: { capturedAt: { lt: '2026-11-20T23:00:00.000Z' } } },
//   { bool: { should: [{ range: { capturedAt: { gte: '2026-11-09T23:00:00.000Z' } } }, { ids: { values: ['aap:no:39'] } }], minimum_should_match: 1 } },
// ]
filterClauses({ changed: { start: '2026-11-09T23:00:00.000Z', end: '2026-11-20T23:00:00.000Z' } });
// [{ range: { capturedAt: { gte: '2026-11-09T23:00:00.000Z', lt: '2026-11-20T23:00:00.000Z' } } }]
filterClauses({ changed: {} }); // []
```

### Search constants

```ts
HITS_PER_PAGE; // 10
MOST_HITS; // 10000
LAST_PAGE; // 1000
MOST_PAGES; // 65535
TITLE_WEIGHT; // 3
WORD_FIELDS; // ['title^3', 'title.norwegian^3', 'text', 'text.norwegian']
PHRASE_FIELDS; // ['title^3', 'text']
EXCERPT_FRAGMENTS; // 2
FRAGMENT_SIZE; // 160
START_OF_TEXT_SIZE; // 200
MOST_ANALYZED_CHARACTERS; // 1000000
SEARCH_FILTER_PATH; // ['took', 'hits.hits.fields', 'aggregations.pages.count', 'aggregations.byKey.sum_other_doc_count']
MATCHING_VERSIONS_FILTER_PATH;
// [
//   'took',
//   'aggregations.matching.buckets.key',
//   'aggregations.matching.buckets.doc_count',
//   'aggregations.matching.buckets.newest.hits.hits._source',
//   'aggregations.matching.buckets.newest.hits.hits.fields',
//   'aggregations.matching.buckets.newest.hits.hits.highlight',
//   'aggregations.matching.buckets.oldest.hits.hits.fields',
// ]
STATUS_KEYS_FILTER_PATH; // ['took', 'aggregations.keys.buckets.key', 'aggregations.keys.sum_other_doc_count']
NEWEST_AT_FILTER_PATH;
// ['took', 'aggregations.pages.buckets.key', 'aggregations.pages.buckets.newest.value', 'aggregations.pages.sum_other_doc_count']
FILTER_VALUES_FILTER_PATH; // ['took', 'aggregations.types.buckets.key', 'aggregations.languages.buckets.key']
```

### Types

```ts
import type {
	Archive,
	ArchiveOptions,
	Candidate,
	Change,
	Coverage,
	Entry,
	Filters,
	FilterValues,
	LinkingPage,
	OpenAnswer,
	OpenSearch,
	OpenSearchOptions,
	PageSummary,
	Part,
	PeriodFilter,
	Search,
	SearchHit,
	SearchOptions,
	SearchQuery,
	SearchResult,
	SearchText,
	Snapshot,
	SnapshotTitle,
	Sort,
	StoredFile,
	UrlAnswer,
	UrlLookupOptions,
	UrlLookupReader,
	UrlQuestion,
	Version,
} from '@navikt/navno-archive-client';
```

## @navikt/navno-archive-client/files

### `createBucketFileStore(options)`

Makes a store that reads files from a bucket in Cloud Storage, signed in as the service account of the pod.

```ts
import { createBucketFileStore } from '@navikt/navno-archive-client/files';

const store = createBucketFileStore({
	bucket: 'navno-cms-archive-ingestion-dev',
	fetch: globalThis.fetch, // optional, the default
	timeout: 60_000, // optional, the default, in milliseconds
	tokenUrl: 'http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token', // optional, the default
	storageOrigin: 'https://storage.googleapis.com', // optional, the default
	now: Date.now, // optional, the default
});
```

### `store.read(object)`

Returns the bytes of an object in the bucket.

```ts
const object = 'files/faaa005a2ca53360e989d6b9be54758f4dd13af3200060de95b2f7df339d91bb.pdf';
await store.read(object);
// Uint8Array(676) […], from GET https://storage.googleapis.com/storage/v1/b/navno-cms-archive-ingestion-dev/o/files%2Ffaaa005a….pdf?alt=media
await store.read(object); // undefined, when the bucket answers 404
await store.read(object); // throws Error: The bucket navno-cms-archive-ingestion-dev answered 403 for files/faaa005a….pdf
await store.read('../x'); // throws RangeError: Not the name of an object with a file: ../x
```

### `objectNameOf(record)`

Returns the name of the object with the bytes of a file.

```ts
const sha256 = 'faaa005a2ca53360e989d6b9be54758f4dd13af3200060de95b2f7df339d91bb';
objectNameOf({ sha256, name: 'x.pdf', object: `files/${sha256}.pdf` }); // 'files/faaa005a…91bb.pdf'
objectNameOf({ sha256, name: 'x.PDF' }); // 'files/faaa005a…91bb.pdf'
objectNameOf({ sha256, name: 'x.pdf', object: '../x' }); // undefined
```

### `OBJECT_NAME`

```ts
OBJECT_NAME; // /^files\/[0-9a-f]{64}(\.[^./\\\p{Cc}]+)?$/u
OBJECT_NAME.test(`files/${sha256}.pdf`); // true
OBJECT_NAME.test(`files/${sha256}./../..`); // false
```

### Types

```ts
import type { BucketFileStoreOptions, FileStore } from '@navikt/navno-archive-client/files';
```

## @navikt/navno-archive-client/pdf

### `createPdfMaker(options)`

Makes the client of the PDF app.

```ts
import { createPdfMaker } from '@navikt/navno-archive-client/pdf';

const pdf = createPdfMaker({
	url: 'http://navno-cms-archive-pdf-generator',
	fetch: globalThis.fetch, // optional, the default
	timeout: 45_000, // optional, the default (PDF_TIMEOUT), in milliseconds
});
```

### `pdf.pdfOf(document, { pdfa })`

Makes the PDF of an HTML document.

```ts
await pdf.pdfOf('<!doctype html><html lang="no"><title>AAP</title><main>…</main></html>', { pdfa: false });
// Uint8Array(21) [37, 80, 68, 70, 45, …], which is '%PDF-…'
await pdf.pdfOf('<!doctype html>…', { pdfa: true }); // a PDF/A-2b
await pdf.pdfOf('<!doctype html>…', { pdfa: false });
// throws PdfError: The PDF app answered 503: Service Unavailable, with reason 'answered' and status 503
// throws PdfError: The PDF app could not be reached at http://navno-cms-archive-pdf-generator/forms/chromium/convert/html, with reason 'unreachable'
// throws PdfError: The PDF app had not answered after 45000 ms, with reason 'timeout'
```

### `pdf.timeout`

```ts
pdf.timeout; // 45000
```

### `isPdfError(value)`

Tells whether a value is the error that `pdfOf()` throws when it gets no PDF.

```ts
isPdfError(await pdf.pdfOf('<!doctype html>…', { pdfa: false }).catch((e) => e)); // true, when the PDF app answered 503
isPdfError(new TypeError('fetch failed')); // false
```

### PDF constants

```ts
CONVERT_PATH; // '/forms/chromium/convert/html'
PDF_TIMEOUT; // 45000
PDF_FIELDS;
// {
//   emulatedMediaType: 'print',
//   paperWidth: '8.27in',
//   paperHeight: '11.69in',
//   printBackground: 'true',
//   skipNetworkIdleEvent: 'false',
// }
PDFA_FIELDS; // { stages: '[{"op":"remediate","profile":"PDF/A-2b"}]' }
```

### Types

```ts
import type { PdfError, PdfFailure, PdfMaker, PdfOptions } from '@navikt/navno-archive-client/pdf';
```
