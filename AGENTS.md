# AGENTS.md

This package has the calls that a viewer of the CMS archive makes to OpenSearch, to the bucket of files and to the PDF
app. [README.md](README.md) shows the three entries and the commands. The code was moved from
navno-cms-archive-viewer on 2026-12-08. The viewer is one app that uses the package: it imports the reader in its
server code, and the functions without a request in its screens too.

The screens that this file names are the screens of the viewer, numbered as in the viewer's `AGENTS.md`. The plans are
in the folder `~/Nav/navno-cms-archive-supplemental` on the developer's machine: `PLAN-archive-client.md` has the plan
and the record of the package. The local archive is the archive that `pnpm seed` of the viewer stores in the OpenSearch
on the developer's machine.

## Commands

| Command                | What it does                                                                                                                                  |
| ---------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm test`            | Runs `node --test` on every `test/*.test.ts`. It makes no requests: OpenSearch, the PDF app and the bucket are fakes in memory.               |
| `pnpm test:opensearch` | Runs every `test/opensearch/*.test.ts` against the OpenSearch that `.env.development` names. `pnpm seed` of the viewer has to have run first. |
| `pnpm lint`            | Runs `oxfmt --check`, oxlint and `tsc --noEmit`. Run it before you call a change done.                                                        |
| `pnpm format`          | Formats the files with oxfmt, including Markdown.                                                                                             |
| `pnpm build`           | Builds `dist/` with tsdown. The viewer imports the package from `dist/`, so run it after a change that the viewer is to get.                  |

## Structure

The package has three entries, one for each service that is called. `tsdown.config.ts` lists them, and `package.json`
has them in `exports`:

- `src/index.ts` is the main entry, `@navikt/navno-archive-client`. It exports every name of `archive.ts`,
  `coverage.ts`, `excerpt.ts`, `format.ts`, `history.ts`, `linkedFrom.ts`, `openAnswer.ts`, `openByUrl.ts`,
  `openSearch.ts`, `search.ts`, `searchBody.ts`, `searchText.ts` and `siteUrl.ts`.
- `src/files.ts` is `@navikt/navno-archive-client/files`: `createBucketFileStore()` and `BucketFileStoreOptions` of
  `bucketFileStore.ts`, and `FileStore`, `OBJECT_NAME` and `objectNameOf()` of `fileStore.ts`.
- `src/pdf.ts` is `@navikt/navno-archive-client/pdf`, and is the client of the PDF app itself.

The files in `src/`:

- `archive.ts`: `createArchive()`, with the options `ArchiveOptions`. It returns an `Archive`, with `page()`, `title()`,
  `versions()`, `snapshot()`, `file()` and `stylesheet()`. `pages()`, which listed the first 100 pages for the start
  page of steps 1 to 3 of the viewer, was removed on 2026-12-08. The types `PageSummary`, `Version`, `Snapshot` and
  `StoredFile` are what those return. An `Archive` also has the seven functions of the four files `search.ts`,
  `openByUrl.ts`, `coverage.ts` and `linkedFrom.ts`, and `siteOrigin`, the origin of the URLs in the archive.
- `openSearch.ts`: `createOpenSearch()`. The client that every file here sends its requests to OpenSearch with:
  `request()`, `readDocument()`, `search()`, and the names of the four indices. `documentId()`, which makes the id of a
  document.
- `search.ts`: `createSearch()`, with `search()` and `filterValues()`. The types `SearchQuery`, `SearchHit`,
  `SearchResult`, `Sort`, `PeriodFilter` and `FilterValues`, and `DEFAULT_PERIOD_FILTER`.
- `searchBody.ts`: the bodies of the requests of the search, as functions that send nothing: `searchBody()`,
  `matchingVersionsBody()`, `statusKeysBody()`, `newestAtBody()`, `filterValuesBody()` and `filterClauses()`. The
  numbers of the search are constants in this file, such as `HITS_PER_PAGE` and `TITLE_WEIGHT`.
- `openByUrl.ts`: `createUrlLookup()`, with `openByUrl()`: the page that a nav.no URL belongs to on a date. The types
  `UrlQuestion`, `UrlAnswer` and `UrlLookupOptions`.
- `coverage.ts`: `createCoverage()`, with `coverage()`: the time of the oldest snapshot, and the time that every page
  on the site has been checked since. The type `Coverage`.
- `linkedFrom.ts`: `createLinkLookup()`, with `linkedFrom()`: the pages that linked to a URL on a date;
  `snapshotTitles()`: the URL and the title of some snapshots; and `pageWithUrl()`: the page that had a URL before a
  time. The types `LinkingPage` and `SnapshotTitle`.
- `checked.ts`: `checkedBy()`, which checks an answer against a Standard Schema, and throws the `ValidationError` of
  `@itsy/speck`.
- `history.ts`: `entriesOf()` makes the history of a page from its snapshots, and gives each entry its `change` and the
  `time` of its URL. `shownEntry()` finds the entry that a time or a date asks for. The types `Entry` and `Change`.
- `format.ts`: `startOfDay()` and `startOfNextDay()`, the start and the end of a date in Norway.
  `lastMillisecondOf()` reads the time in the URL of an entry, and `timeInUrl()` writes it.
- `searchText.ts`: `parseSearchText()`, which reads what a user typed in the search field into words and phrases, and
  `MAX_TERMS`.
- `excerpt.ts`: `excerptOf()` and `markedPartsOf()`. They make the excerpt of a hit from what OpenSearch marked: parts
  of text, each one marked or not.
- `siteUrl.ts`: `navUrlsOf()`, which reads a nav.no URL as a user types it, in the forms that the archive can have it
  in. `urlPrefixOf()` does the same for the start of a URL. Both take the origin of the URLs in the archive, and
  `siteOriginOf()` checks such an origin. `SITE_ORIGIN` is the origin of nav.no, and the default.
- `openAnswer.ts`: `openAnswerOf()`, which chooses the answer of "Open a historical page" from the pages that have had
  a URL.
- `fileStore.ts`: the type `FileStore`, with `read()`. `objectNameOf()` and `OBJECT_NAME`, the name of the object
  that the bytes of a file are in.
- `bucketFileStore.ts`: `createBucketFileStore()`, which reads an object from Cloud Storage with a token from the
  metadata server of the pod.
- `pdf.ts`: `createPdfMaker()`, with `pdfOf()`: the client of the PDF app. `PdfError` and `isPdfError()`, `PDF_FIELDS`,
  `PDFA_FIELDS`, `PDF_TIMEOUT` and `CONVERT_PATH`.

`files.ts` and `pdf.ts` are entries of their own, so that an app that reads only OpenSearch doesn't get the code of the
bucket and of the PDF app. `API.md` has every export.

## Rules

- **The package adds no behaviour of its own.** A function returns what it returned in the viewer, and throws what it
  threw there. A change in what a function does is made in a new version, with a test that failed before it.
- **A caller never gets an error of corgi.** corgi throws `HttpError` for a status that is not 2xx, and
  `ValidationError` when an answer fails its schema. Each function turns them into the error it had before corgi:
  `OpenSearch answered 500 for GET …`, a `PdfError`, and the `ValidationError` of `@itsy/speck` (`checkedBy()` in
  `src/checked.ts`). Both libraries name their error `ValidationError`: speck's has the path in its message, as in
  `access_token: Expected string`, and `instanceof` tells the two apart. A
  timeout is the `TimeoutError` of `AbortSignal.timeout()`, as before.
- **Each factory makes one corgi client.** The base URL, the headers, the `fetch` and `withTimeout()` are given to
  `corgi.create()`. The timeout is `withTimeout()` of `@itsy/corgi/timeout-modern`, which gives each request the
  signal of `AbortSignal.timeout()`. The tests read the time from that call.
- **Everything from outside is passed in as an option**, `fetch` too, as in the ingester. For the reader that is the
  URL, the username, the password, `fetch`, the timeout and the prefix of the indices. No request is made when a
  module is imported, and no file imports anything from SvelteKit.
- **Every export has a JSDoc comment with an `@example` that was run.** "Names and comments" has the rest.
- **Each file in `src` is a file of its own in `dist`** (`unbundle` in `tsdown.config.ts`), and `package.json` has
  `sideEffects: false`. A viewer imports the functions without a request into the browser, and a bundler then leaves
  out speck, corgi and `node:crypto`. Vite still warns that `node:crypto` is externalized, because it resolves the files
  before it leaves them out.
- **Every version in `package.json` is exact.** pnpm installs only releases that are at least three days old.
- **`README.md` and `API.md` describe the package as it is, and have no history.** They say what a thing does and show
  it by example. Where the code came from, what was tried and when, and what has not been tried are written here, and
  not there. [API.md](API.md) has every export with one example and at most one sentence. A new export gets its section
  there, with an example that was run.
- **The code follows the style of the ingester and of the viewer.** That means arrow functions, factory functions, no
  classes, `type` instead of `interface`, the `.ts` extension in imports, and a comment where the code doesn't show the
  reason for something.
- **Two rules of oxlint are off.** `unicorn/no-array-sort` and `unicorn/no-array-reverse` ask for `toSorted()` and
  `toReversed()`, which need Chrome 110. Nav's supported browsers go back to Chrome 108
  (`@navikt/browserslist-config`), and the functions without a request run in the browser of the viewer. `no-console`
  is an error: nothing in the package writes to the console.
- **`format.ts` asks `Intl` only for the numbers of a time in `Europe/Oslo`, and puts each string together itself,** as
  the viewer's `format.ts` does. A server and a browser then make the same strings.

## Schemas

- **The schemas are made with `@itsy/speck`, imported as `import * as s from '@itsy/speck';`.** speck has no methods
  and no chains: every kind, wrapper and check is a function of `s`. Its guide for coding agents is
  `node_modules/@itsy/speck/AGENTS.md`. What zod wrote one way is written this way:
  - `x.optional()` is `s.optional(x)`, and `x.optional().default(v)` is `s.withDefault(x, v)`. A default that is an
    object or a list is given as a function, `() => []`, so that no two answers share it.
  - `z.enum(['page', 'gone'])` is `s.literal('page', 'gone')`, and `z.enum(STATUSES)` is `s.literal(...STATUSES)`.
  - `z.union([a, b])` is `s.union(a, b)`, `z.string().min(1)` is `s.string(s.minLength(1))`, and
    `a.omit({ type: true }).extend({ … })` is `s.object({ ...s.omit(a, ['type']), … })`.
  - `z.infer<typeof x>` is `s.Infer<typeof x>`, `x.parse(v)` is `s.parse(x, v)`, and a generic schema is
    `S extends s.AnySchema`.
- **A schema that is checked through corgi is made a Standard Schema where it is defined.** That is each schema that
  goes to `checkedBy()`, `readDocument()` or `search()`: `const pageSchema = s.standard(s.object({ … }));`. corgi's
  `schema()` reads `~standard`, and a schema of speck has it only after `s.standard()`. `s.standard()` adds it to the
  schema it is given and returns that schema with the type of a Standard Schema, so the value it returns is the one
  that is used, and it is never called as a statement. The schema still works with `s.Infer`, `s.parse` and
  `s.omit`.
- **`readDocument()` and `search()` take a Standard Schema, and not a schema of speck.** speck can't check a value
  against a schema that another copy of speck made: for a valid value it answers, and for one that is not valid it
  throws a `TypeError`. A viewer that has speck as a dependency of its own has another copy. A Standard Schema is
  checked by the copy that made it. `checkedBy()` makes speck's `ValidationError` from the issues of any Standard
  Schema: an issue of another library can have no `path`, and parts of a path that are `{ key }` objects.
- **A caller can bring zod.** A schema of zod is a Standard Schema as it is, so `readDocument()` and `search()` take
  one without `s.standard()`. On 2026-12-09 that was tried with zod 4.6.7, with a script outside the package. The types
  accept the schema and give the result its output type, also with a default and a transform in it. A document that
  fails the schema throws speck's `ValidationError` with the issues of zod:
  `number: Invalid input: expected string, received number`. The package has no test with zod, because zod is not one
  of its dependencies. The tests with a Standard Schema that is written by hand go the same way through `checkedBy()`.
  `API.md` shows a schema of each library.
- On 2026-12-08 zod was replaced by `@itsy/speck` 0.0.1. All 257 tests of `pnpm test` and 179 of
  `pnpm test:opensearch` passed unchanged, apart from the two files that named zod: `test/openSearch.test.ts` and
  `test/searchRequests.test.ts` expect speck's `ValidationError` where they expected the `ZodError`.
  Four tests were added to `test/openSearch.test.ts`, with a Standard Schema written by hand, for the rule above.

## Names and comments

The rules are the ones of the ingester and of the viewer:

- A name says what the thing is or does: `shownEntry`, not `current`; `startOfNextDay`, not `boundary`.
- Every export has a JSDoc comment. Its first sentence says what the export does, in plain words and with the ordinary
  technical term. A function also gets an `@example` with concrete input and output.
- An internal function that isn't trivial gets the same, as a `//` comment.
- An example has to be true. Run it against the code before writing it down.
- No metaphors: an element doesn't "hold", a link doesn't "land", a page doesn't "say". Write "URL", not "address", and
  "removed", not "gone".
- A comment that explains why sits next to the line it explains.

## The reader

- **The reader checks every document against a schema, and a schema has only the fields that the viewer reads.**
  `s.object()` of speck leaves the other fields out. A document without a field that the viewer reads throws where it is read, and not in a
  component. When a screen of the viewer needs one more field, add it to the schema, with a test. On 2026-12-06 five
  fields that nothing read were removed from the schemas: the `location` of a page, and the `layer`, the `type`, the
  `build` and the warnings of a snapshot. On 2026-12-08 `meta` was removed from the schema of a snapshot: the content id
  is read from the key with `contentIdOf()`, because a removal has no snapshot with a content id in it.
- **The list of versions is read from the index, and not from the documents.** The document of a snapshot has the whole
  page in it: 108 kB for /aap. `versions()` asks with `_source: false` and `docvalue_fields`, and OpenSearch then
  returns the fields from the index. On 2026-12-06, for the 39 snapshots of /aap in OpenSearch 2.19.6 on a laptop,
  OpenSearch took 6 ms that way, and 17 ms when it picked the same fields out of each document. Only a field that is
  indexed as a keyword, a number or a date can be read that way: OpenSearch answers 400 for a text field, such as
  `title`. The list therefore has no title and no time the version was saved. They come from the snapshot of the
  version that is shown. Since 2026-12-08 the list also has the checksum, the language and the type of content of each
  snapshot (`hash`, `lang` and `meta.type`), which are keywords: for the 39 snapshots of /aap, OpenSearch took 7 to 8
  ms with the eleven fields and 8 to 11 ms with the eight before, on 2026-12-07.
- **An id of more than 512 bytes is replaced by its SHA-256.** OpenSearch allows no longer id. A file that is not an
  attachment in the CMS has its URL as its id, and a URL can be longer. The rule is `documentId()` in
  `src/ingest/openSearchSink.ts` of the ingester, which doesn't export it, so `src/openSearch.ts` has a copy. If the
  rule changes there, change it here.

## The search

Step 2 of the viewer built the functions of the search, and step 4 built its screens. `PLAN-viewer-step-2.md` in the
folder of the plans has each request as JSON, with what OpenSearch returned for it on 2026-12-07.

- **Each function that reads the archive is a method of the reader, in a file of its own.** A route of the viewer gets
  `search()`, `filterValues()`, `openByUrl()` and `coverage()` from `locals.archive`, as it gets the rest, and a test of
  a route gives its load function a reader that returns what the test wrote. Each file has a factory that takes the
  client of `openSearch.ts`, and `createArchive()` puts them together. With all of it, `archive.ts` would be too long to
  read.
- **The bodies of the requests are made in `searchBody.ts`, which sends nothing.** A test without OpenSearch then
  checks a body, and `scripts/measure.ts` of the viewer sends the same bodies as the reader does.
- **The search finds versions, and returns pages.** The words are in the snapshots, and a page is found when at least
  one of its versions has them. `collapse` on `key` gives one hit for each page. The pages are in the order of the
  version of each page that sorts first: the best match, the newest version that matches, or the oldest one. A hit
  shows the newest version of its page that matches, with every sorting: screen 2 draws "An excerpt from the newest
  version that has the word".
- **A version matches when it is a page, has every word and every phrase, and passes every filter.**
  `matchingVersions` and `firstMatchAt` of a hit are about those versions only. With a period, the N of "The word is in
  N of M versions" is the versions in the period that have the word. M is every snapshot of the page, with its removals
  and redirects: `today.number`.
- **A word is asked for in four fields, and a phrase in two.** `title` and `text` have a word as it is written. Their
  copies `title.norwegian` and `text.norwegian` have it without its ending, so `dagpenger` also finds `dagpengene`.
  The copies leave out the most common words, such as `er`, which are found in the fields themselves: in the local
  archive, `er` was in 153 versions in `text`, and in none in `text.norwegian`. A phrase is asked for in `title` and
  `text` only, in the form that was typed. Each word is one clause, and a version has to match them all.
- **A word is split at every sign that OpenSearch always splits a word at.** `parseSearchText()` splits at a hyphen,
  a slash, a `+`, a bracket, a comma that is not between two digits, and at every other character that OpenSearch
  can't keep inside a word. Each part is a word with a clause of its own: `ikke-vestlige` is `ikke` and `vestlige`.
  OpenSearch splits a word at those signs too, and it asks for the parts in each field on its own. The Norwegian copies
  leave out `ikke`, so in them the word was only `vestlige`. On 2026-12-07, in the local archive, `ikke-vestlige` as
  one clause found the 46 pages that have `vestlige`. As two words it finds the 10 pages that have both. A first
  correction split at a hyphen, a dash and a slash only. A second review then found that `ikke+vestlige` still found
  the 46 pages, and so did 33 other signs between the two words. A phrase in quotes is not split.
- **A word is never split where OpenSearch keeps it whole.** The index then has one word, the search would ask for
  two, and a page that has only the one word would not be found. OpenSearch keeps a full stop, an apostrophe and a
  colon between two letters, a full stop and a comma between two digits, and an underscore: `nav.no`, `f.eks`, `NAV's`,
  `3,5` and `a_b` are one word. `IN_WORD` and `MID_NUM` in `searchText.ts` have the characters.
  `test/opensearch/searchText.test.ts` asks OpenSearch how it splits each character of the Basic Multilingual Plane,
  between two letters, between two digits, and between a letter and a digit: wherever `parseSearchText()` splits,
  OpenSearch splits too. Where it doesn't split and OpenSearch does, as at the full stop of `kap.5`, the clause has
  `operator: and`, so a version has to have every part. A part that is a common word is then not asked for in the
  Norwegian copies, as it was for `ikke-vestlige`.
- **The package reads the search text itself, and OpenSearch gets each word as plain text.** `parseSearchText()` makes
  the words and the phrases. A sign that a user types is then never a syntax error: `aap*`, `(aap` and `side:1` were
  all answered with status 200. A word without a letter or a digit, such as a full stop on its own, is left out:
  OpenSearch finds no version for it, so the whole search would find nothing. A title that is pasted,
  `Arbeidsavklaringspenger (AAP) - nav.no`, is the three words `Arbeidsavklaringspenger`, `AAP` and `nav.no`. A search
  has at most 32 words and 32 phrases (`MAX_TERMS`), and the parts of a word that is split count as words: OpenSearch
  allows 1024 clauses in a search, and a word is one clause for each part in each of the four fields.
- **The search text is normalized as the text of a page is.** The parser of the ingester normalizes the text of every
  page to NFC, and removes the characters that are never visible: the soft hyphen, the zero-width space, the
  zero-width joiner and non-joiner, the word joiner and the byte order mark (`normalizeCharacters()` in its
  `src/parser/text.ts`). `parseSearchText()` does the same to the search text, first. Without it, a word that is pasted
  with a soft hyphen in it found nothing. And `år` typed as an `a` and a combining ring, as macOS writes a file name,
  found none of the 77 pages of the local archive that have the word (2026-12-07).
- **A search without words finds every version that is a page.** With filters, that is "every page that had a version
  of this type in this period". The clause `status: page` is always in the filter: a removal and a redirect have no
  text, and would match a search without words.
- **The count of pages is the number of buckets of an aggregation, and not `cardinality`.** `cardinality` is an
  estimate. On 2026-12-08, in a made-up archive of 17 000 pages, it differed from the number of buckets by 1 page at the
  most, in 25 of 80 searches with 58 578 snapshots and in 17 of 80 with 221 533, with its highest precision
  (`precision_threshold: 40000`). The aggregation `byKey` has one bucket for each page that matches, `stats_bucket`
  counts them, and the filter path leaves the buckets out of the answer. It lists at most 65 535 pages (`MOST_PAGES`),
  and `search()` throws when more match. The archive has about 16 000 pages.
- **The versions that match on the pages of a page of hits are a request of their own, and not inner hits.** A hit
  shows the newest version that matches, how many versions match, and the time of the first one. `collapse` can return
  them as `inner_hits`, and OpenSearch then runs two more searches for each hit, each with the whole query. With the
  keys of 16 000 pages or the ids of 17 000 snapshots in the filter, as the two filters below have, that is the filter
  21 times for a page of ten hits. The search therefore asks for the key of each hit only, and `matchingVersionsBody()`
  asks for the rest with the ten keys in its filter: one aggregation by key, with the newest and the oldest version
  that match in each bucket. On 2026-12-07, in a made-up archive of 17 000 pages and 221 533 snapshots, the search for
  `er` with both filters took 717 ms with the inner hits. Without them it took 83 ms, and the request for the ten pages
  13 ms. Both ways returned the same ten hits.
- **The page today, and the time each shown version was on the site until, are read with one `_mget`.** The document
  of a page has its status now and the number of its newest snapshot. The snapshot after the shown version has the id
  `<key>:<number + 1>`, and its `capturedAt` is the time the shown version was replaced. The newest snapshot of a page
  has none after it, so its hit has no `until`.
- **A page of hits takes three requests, and each of the two filters below adds one.** A search without hits takes one.
  On 2026-12-08 the three took 6 to 11 ms as the median in the local archive, and 13 to 69 ms in a made-up archive of
  221 533 snapshots ("The measurement" in the viewer's `AGENTS.md`).
- **The excerpt is parts of text, and not HTML.** The search asks OpenSearch to write the characters U+E000 and U+E001
  around each word it marks. They are in the Private Use Area of Unicode, where no character has a meaning.
  `excerptOf()` splits each fragment at them, into parts that are marked or not. A component writes each part as text,
  so the rule that nothing is written as markup from a string holds for an excerpt too.
- **The excerpt is from `text.norwegian`, and from `text` when the search has a phrase.** `text.norwegian` marks every
  form of a word: for `arbeidsevne` it marked `arbeidsevnen` too, and `text` marked only the form that was typed. A
  phrase and the most common words are found in `text` only, so only `text` marks them. When nothing in the text is
  marked, as when the word is only in the title, the excerpt is the first 200 characters of the text.
- **`max_analyzer_offset` keeps one long page from failing a whole search.** OpenSearch analyzes at most 1 000 000
  characters of a text to mark the words in it. Without the option, a search that has one longer text among its hits
  is answered with status 400 (tried on 2026-12-07, with a text of 1 240 077 characters). With it, a word after the
  first 1 000 000 characters is not marked, and the page is still found.
- **"The page today" asks twice.** The status of a page now is in the document of the page, and the words are in the
  snapshots. OpenSearch has no join between two indices. `search()` first asks for the keys of the pages that have the
  chosen statuses now, and puts them in the filter of the search. The count is then exact, as of the first request. No
  such request is sent when no status or every status is chosen: a form sends nothing for a box that is not ticked, so
  none means that the filter is not there.
- **"On the site between" has two ways, and one option chooses.** It is `periodFilter` of `createArchive()`, and its
  default is `DEFAULT_PERIOD_FILTER` in `search.ts`. The way `changed` finds the versions that started in the period.
  The way `on-site` finds the versions that were on the site at some time in it, as the filter is drawn. Example: /aap
  has a version from 3 November 2026. A search for `arbeidsevne` between 10 and 20 November finds /aap in the way
  `on-site`, and nothing in the way `changed`.
- **The way `on-site` asks twice too.** A version was on the site in a period if it started in the period, or if it
  was the newest snapshot of its page when the period started. A snapshot has no field for the time it was replaced,
  and OpenSearch can't compare a document with the next one. `search()` therefore first asks for the highest `number`
  of the snapshots of each page from the start of the period or before, which is one aggregation by key. The search
  then takes the versions that started in the period, and the snapshots with those ids. A removal or a redirect can be
  the newest snapshot of a page at the start: its id is in the list, and `status: page` leaves it out, because the
  page was not on the site then. With only an end, no ids are asked for: every version that started before the end
  was on the site in the period.
- **A period is whole days in Norway.** It starts at `startOfDay(from)` and ends at `startOfNextDay(to)`, which is what
  a date means on screen 4. A period that ends before it starts has no versions, and no request is sent for it.
  `search()` throws a `RangeError` for a `from` or a `to` that is not a date: a route of the viewer reads what the user
  typed with its `dateOf()` first.
- **The filters on type, language and URL are on the version, and not on the page.** A page that has changed its type
  is found by the type that the version with the words had. `urlPrefixOf()` reads what the user typed after "URL
  starts with" into the form that the archive has, on the origin of the archive: with
  `siteOrigin: 'https://www.ekstern.dev.nav.no'`, `www.nav.no/no/` is `https://www.ekstern.dev.nav.no/no/`. The whole
  site, on nav.no or on that origin, is no filter.
- **A page of hits has ten hits, and page 1000 is the last.** OpenSearch returns the first 10 000 hits of a search and
  no more: on 2026-12-07, `from: 9991` with `size: 10` was answered with status 400. For a later page, `search()` asks
  for no hits, and returns the count.
- **A search is one value, so that a search can be a URL.** `SearchQuery` has only strings, a number and lists of
  strings. In the viewer, `searchOf()` reads a query string into one, and `queryStringOf()` writes one back ("Finding a
  page" in its `AGENTS.md`). The export of many (D13) can then run the same function without the paging.

## Opening a page by its URL

- **`openByUrl()` finds the pages that have had a URL, and `openAnswerOf()` chooses among them.** Every snapshot has
  the URL it was captured at, so a URL that a page had at any time finds the page. The document of a page has
  `lastSeenUrl`, which is the only place a URL is when the page moved without a change to its content: the ingester
  stores no snapshot for that. `openByUrl()` sends one search for each of the two, at the same time, and then reads
  the document and the versions of each page they found. `openAnswerOf()` makes no request, so its tests run without
  OpenSearch.
- **The answer is one of four.** `page`: open the page, on the date when one was given. `never`: no page in the
  archive has had the URL. `before-first`: the date is before the first snapshot of the page. `other-url`: the page had
  the URL at another time, and was on the site at another URL on the date. It has `until` when the page moved away
  from the URL before the date, and `since` when it got the URL after the date. Screen 3 draws the last three.
- **`other-url` is answered only for a date on which the page was on the site.** When the version of the date is a
  removal or a redirect, the answer is `page` with the date, and the screen of the page shows that the page was not on
  the site then, with what the archive has before and after. Example: a page was at /gammel in 2020, was removed in
  2021, and is at /ny since 2024. For /ny on 1 June 2022 the answer is `page`. Screen 3 would have said "the page was
  at another URL" for it.
- **A date means the same as on screen 4.** `openAnswerOf()` finds the version of a date with `shownEntry()`, which
  the page with its history uses: the version that was on the site when the date ended in Norway.
- **Of two pages that have had a URL, the answer is the one that had it last before the date ended.** "Open a
  historical page" asks what was at the URL then. Without a date, it is the page that had the URL last.
- **A page had the URL at the time it was last checked, when it was last seen there and its newest snapshot is a
  page.** The newest snapshot of such a page counts as from that check, and not from its own time, when two pages are
  compared. With a date, that holds when the check is from before the date ended. Example: P was at /flyttet-til from
  2021, and was removed in 2022. Q has one snapshot, from 2020 at another URL, and was last seen at /flyttet-til on 5
  December 2026: it moved without a change to its content. Without a date the answer is Q, and by the times of the
  snapshots it would be P, which is removed. `openByUrl()` reads the `checkedAt` of the pages that were last seen at
  the URL for this.
- **The check of a page that is removed or redirects now doesn't count.** It says that the URL answered the same
  again, and that this page was the last one fetched there. Example: A was at /x from 2020 and was removed in 2022,
  and the ingester checked /x for it again in June 2024. B was at /x from 2023, and moved to /y in May 2024. Without a
  date the answer is B, which had the URL last. With the check of A counted, it was A, which is removed.
- **For a date, a page that was only last seen at the URL counts when it was checked there before the date ended.** Its
  snapshots have another URL, and the archive has no time for the move: it knows only that the page was at the URL at
  its last check. Example: A has /x in its snapshots from 2020 and from 2023. B has one snapshot, from 2021 at /y, and
  was last seen at /x on 5 December 2026. For /x on 1 June 2022 the answer is A, and for 6 December 2026 it is B. For
  B alone on 1 June 2022 the answer is `other-url`, without `until` and `since`.
- **A URL is read as a user types it.** `navUrlsOf()` reads `nav.no/aap/`, `http://www.nav.no/aap#hvem` and `/aap` as
  `https://www.nav.no/aap`. A text that is not a URL on nav.no is answered with `never`, without a request.
- **A URL on nav.no is read as the same path on the origin of the archive.** That origin is the option `siteOrigin` of
  `createArchive()`, `https://www.nav.no` when it is not given. The hosts that are read as the site are `www.nav.no` and
  `nav.no`, always, and the host of the origin, with its port. With `siteOrigin: 'https://www.ekstern.dev.nav.no'`,
  `/aap`, `www.nav.no/aap/` and `http://www.ekstern.dev.nav.no/aap` are all `https://www.ekstern.dev.nav.no/aap`, and
  `www.ansatt.dev.nav.no/aap` is no URL on the site. nav.no is read always, because the form asks for the URL of the
  page on nav.no, the field of the filter starts with `www.nav.no/`, and a page in dev has the path that it has on
  nav.no. A list of more hosts is not an option.
- **An origin that is not an origin throws a `RangeError` when the archive is made.** `siteOriginOf()` takes `http:`
  or `https:`, a host and a port, and a `/` at the end, and nothing else: no path, no query string, no fragment, no
  username and no password. Without the check, a wrong value would answer `never` for every URL.
- **A URL with a query string is looked up with it, and then without it.** A pasted link often has a query string that
  the page never had. `navUrlsOf()` returns both URLs, the one as it was typed first, and the answer is from the pages
  that have had the first of them that any page has had. A page whose key is made from its path and its query string,
  such as `path:/sok?ord=aap`, is then chosen over the page at /sok.
- **A date that is not a date throws a `RangeError`, before a request is sent.** `openAnswerOf()` checks the date only
  when a page has had the URL, and would answer `never` for such a date when none has.
- **One URL is looked up for at most 100 pages.** More than two is not expected.

## What the archive covers

- **`coverage()` returns two times, for the line at the bottom of screen 1.** `from` is the `capturedAt` of the oldest
  snapshot. `checkedSince` is the time that every page on the site has been checked since.
- **A page counts as checked when its URL was checked.** That is the rule of a full sweep in the ingester
  (`targetsNotCheckedSince()`): the latest check of any page that was last seen at a URL counts for the URL. Without
  the rule, one page could stop `checkedSince` at an old time for good. Example: content A is at /x. A is unpublished,
  and content B is published at /x before the next capture. The ingester stores B, and A keeps `page` as its latest
  snapshot (the `AGENTS.md` of the ingester has that under "Not implemented"). Each full sweep then fetches /x once,
  for B, and the `checkedAt` of A stays as it was.
- **It reads the pages that were checked the longest ago, 100 at a time, with the latest check of the URL of each.**
  A round asks for 101 pages, and then for the latest check of the URLs of the first 100. The oldest of those checks
  is `checkedSince` when there is no 101st page, or when that page was itself checked at that time or later: every
  page after it was checked later still, and the check of a URL is never older than the check of a page that was last
  seen at it. Otherwise the next round starts after the 100th page. With no page as A in the example, that is one
  round, and three requests with the one for the oldest snapshot. The first version looked up the URLs of ten pages
  and stopped: from the eleventh page as A, the answer was the old check of that page for good, and the ingester never
  corrects such a page. After ten rounds the answer is the check of the next page, which is older than the true time.
  That takes more than 1000 pages as A. One request for the latest check of every URL took 70 to 200 ms for 17 000
  pages on 2026-12-07, which is too slow for a start page.
- **`checkedSince` is not the time a full sweep was requested.** The ingester stores that time as the document `sweep`
  in `ingestion-state-v1`. Only the app stores it, and neither `pnpm seed` nor the replay does. It is the time a sweep
  was asked for, and the archive doesn't store that a sweep was completed. The oldest check is true whatever happened
  to a sweep. While the nightly sweep runs, it is the time of a page that the sweep has not reached yet. A page that
  is removed now is left out, because a full sweep doesn't check it again.

## The bucket and the PDF app

- **The name of an object is `files/`, the SHA-256 in 64 lower-case hex digits, and nothing or one ending, and no other
  name is read.** The ending is a full stop and at least one character that is not a full stop, a slash, a backslash or
  a control character (`OBJECT_NAME` in `src/fileStore.ts`). The ingester gives an object the ending that `extname()`
  returns for the name of the file, in lower case, and a file in the CMS can have any name, so the ending can have any
  length and any letter, digit, space or sign: `Handlingsplan.2020-2024` has `.2020-2024`, and `tabell.årsgjennomsnitt`
  has `.årsgjennomsnitt`. Until the review of 2026-12-08, an ending had to be one to ten letters or digits, and such
  files were answered as having no bytes. The ending has no `/`, `\` or second full stop, so a record can never name
  `..`, a path outside `files/` or another object. A file whose name ends with a full stop, or has a backslash or a
  control character in its ending, opens in the viewer as having no bytes. The directory store of the viewer and the
  bucket store both check the name, the bucket store before it asks the metadata server or the bucket anything.
- **The request to the PDF app is `POST <url>/forms/chromium/convert/html`,** where `url` is the option of
  `createPdfMaker()` (`PDF_GENERATOR_URL` in the viewer), with the document as `index.html` and the fields of
  `PDF_FIELDS`: print media, A4, the backgrounds, and a wait for the font from `cdn.nav.no`. A PDF/A adds `PDFA_FIELDS`,
  the `stages` that the README of the PDF app has. No token: inside the cluster the access policy of the PDF app
  decides.

## What the package assumes about the archive

The package depends on what the ingester stores. A change in navno-cms-archive-ingestion to one of these can break it:

- **The names of the four indices**: `ingestion-pages-v1`, `ingestion-snapshots-v1`, `ingestion-files-v1` and
  `ingestion-state-v1`, each with the prefix that the reader is given.
- **The ids of the documents.** A page has its key, a snapshot has `<key>:<number>`, a file has its id or its URL, and
  the stylesheet is `stylesheet`. An id of more than 512 bytes is `sha256:` and the SHA-256 of the value.
- **The fields that the schemas in `archive.ts` list.**
- **The fields that the search asks in.** In a snapshot: `title` and `text` with their copies `title.norwegian` and
  `text.norwegian`, and `status`, `key`, `number`, `capturedAt`, `url`, `lang` and `meta.type`. In the document of a
  page: `status`, `key`, `lastSeenUrl` and `checkedAt`. The copies `norwegian` were added to the ingester on
  2026-12-04. In an index from before that, the search finds only the exact word, and an excerpt is from `text`.
- **The record of a file has the SHA-256 of its bytes, and the bucket has the bytes under `files/<sha256><ending>`.**
  The ingester names an object so (`putFile()` in `openSearchSink.ts`), and stores the name in the record as `object`
  since 2026-12-02. `objectNameOf()` makes the name from `sha256` and the name of the file for a record without it, and
  the viewer reads the object by that name, and checks the SHA-256 of the bytes before it sends them.
- **`links.href` of a snapshot is indexed as a keyword.** Linked from searches in it, with `term` and `prefix`. It was
  added to the ingester on 2026-12-04. In an index from before that, Linked from finds no page.
- **The document of a page that redirects has `location`,** stored and not indexed. A hit has it as `today.location`.
- **The snapshots of a page are numbered from 1, without a gap.** The search reads `<key>:<number + 1>` as the
  snapshot after a version, and takes the number in the document of a page as how many snapshots the page has. Linked
  from takes a page to have linked without a break when as many of its snapshots have the link as there are numbers
  between the lowest and the highest of them. The ingester gives a snapshot the number of the latest one plus 1, and
  its sink rejects a number that the page has.
- **No two snapshots of a page have the same time.** The URL of an entry is its time, and `shownEntry()` finds an entry
  by it: of two entries with the same time, only the newer one could be opened. The ingester stores a snapshot with the
  time of the one before it only if two captures of the page start in the same millisecond.
- **No snapshot is stored with a time before a snapshot that the archive has.** The filter "On the site between" asks
  for the newest snapshot of each page at the start of the period, and then for the versions. A snapshot that was
  stored between the two requests, with a time before that start, would not be in the answer. The app stores a
  snapshot with the time it fetched the page, and the replay runs before the app is started.
- **The URLs of the archive start with one origin, which the reader is given as `siteOrigin`.** The replay makes the
  URL of a snapshot from `PUBLIC_ORIGIN`, and the app from `SITE_ORIGIN` or `PUBLIC_ORIGIN`. In prod that is
  `https://www.nav.no`, the default. The test archive of the replay in dev has `https://www.ekstern.dev.nav.no`
  (`publicOrigin` in the ingester's `.nais/vars-dev.yml`). An archive whose URLs have two origins is read on one.
- **Four limits of OpenSearch are the defaults.** A search returns its first 10 000 hits (`index.max_result_window`).
  An aggregation returns at most 65 535 buckets (`search.max_buckets`), and a query takes 65 536 terms
  (`index.max_terms_count`): the keys of every page fit in both. At most 1 000 000 characters of a text are analyzed
  for an excerpt (`index.highlight.max_analyzed_offset`). The ingester changes none of them. On 2026-12-07 the local
  OpenSearch had these values: `search.max_buckets` in `GET /_cluster/settings?include_defaults=true`, and the other
  three in `GET /ingestion-snapshots-v1/_settings?include_defaults=true`. What `cms-archive-prototype`, the instance on
  Nais, has is not known.
- **The fields that the list of versions reads from the index**: `key`, `number`, `status`, `capturedAt`, `cause`,
  `url`, `location`, `version.id`, `hash`, `lang` and `meta.type`. The checksum tells whether a page came back unchanged
  after a removal, and the type and the language are for the line under the title in the viewer. An index gets its
  fields only when it is made, and `version.id` was added to the ingester on 2026-12-04. In an index from before that,
  `version.id` is not indexed. The list of versions then has no version, and every snapshot is shown as captured from
  the site.
- **The snapshots of a page are in the order of their times.** The ingester never stores a snapshot before one that the
  page already has. `versions()` sorts by `capturedAt`, and the time of the next snapshot is taken as the time a
  version was on the site until.
- **A snapshot that shares its `version.id` with the snapshot before it is a change to shared content.** The replay
  stores one snapshot for each change, and a page gets no new version in the CMS when a fragment on it changes. A
  snapshot without a version is one that the app captured from the site. A removal and a redirect have no version.

## Tests

- **The tests are in `test/`, with titles in plain words, and make no request to another machine.** The tests in
  `test/opensearch/` run against the OpenSearch on this machine only, each file with indices of its own.
- `test/sampleArchive.ts` has the documents of a small archive of nine pages, written by hand in the form that the sink
  stores. The comment at the top of the file lists them. `test/fakeOpenSearch.ts` has a `fetch` that answers from such
  documents, as OpenSearch does, and throws for a request that it doesn't know. The viewer has the same two files for
  the tests of its routes, and its `AGENTS.md` has what they do.
- `test/archiveCases.ts` has the tests of what the reader returns for the sample archive. They run twice: against the
  fake in `test/archive.test.ts`, and against a real OpenSearch in `test/opensearch/archive.test.ts`. A test that
  passes against the fake and fails against the real one shows where the fake is wrong.
- **What the search finds is tested against a real OpenSearch only.** The fake finds no words: the analysis of words,
  the excerpts, `collapse` and the aggregations are OpenSearch's own. The tests are in `test/opensearch/`, and
  `pnpm test:opensearch` runs them: `search.test.ts`, `searchText.test.ts`, `openByUrl.test.ts`, `coverage.test.ts` and
  `siteOrigin.test.ts`, next to the cases of the reader in `archive.test.ts`.
- **The requests of `search()`, `filterValues()` and `coverage()` are tested without OpenSearch too.**
  `test/searchRequests.test.ts` and `test/coverage.test.ts` give the client a `fetch` of the test's own, which records
  each request and answers in the form that the local OpenSearch answered in on 2026-12-08. They test what no answer
  of the local OpenSearch shows: a part of a request that only saves OpenSearch work, an answer that only a larger or
  a broken archive gives, such as more pages than an aggregation lists or an index that is removed between two
  requests, and the rounds of `coverage()`.
- **Each of those files stores documents that are written for its tests.** `searchArchive.ts` has the pages of the
  tests of the search, each with the words that one test searches for. A word is in no other page, so a test lists
  every page that a search finds. `urlArchive.ts` has the pages of the tests of `openByUrl()`: pages that share a URL,
  a page that moved, and a page that was last seen at a URL that none of its snapshots has. `setUp.ts` stores such
  documents in indices with a prefix, and deletes them. `test/sampleArchive.ts` exports the functions that make a
  document in the form of the sink, `pageSnapshot()`, `otherSnapshot()`, `pageDocument()` and `documentsOf()`.
- **What makes no request is tested without OpenSearch.** `pnpm test` runs the tests of `parseSearchText()`, of the
  excerpt, of `navUrlsOf()` and `urlPrefixOf()`, of `openAnswerOf()`, of the bodies in `searchBody.ts`, and of the
  client in `openSearch.ts` with a `fetch` of the test's own. `test/history.test.ts` tests `entriesOf()` and
  `shownEntry()`, and `test/format.test.ts` the four functions of the times.
- **The PDF app and the bucket are tested with fakes, without a request.** `test/fakePdfApp.ts` answers as the README
  of the PDF app says the PDF app does, and records what it was sent. `test/pdf.test.ts` tests the request.
  `test/bucketFileStore.test.ts` tests the store of the bucket with a `fetch` that the test passes in, as Cloud Storage
  and the metadata server, and `test/fileStore.test.ts` the name of an object.
- **Each test file against OpenSearch has a prefix of its own**, such as `viewer-test-search-`. `node --test` runs the
  files at the same time, and two files with one prefix would delete each other's indices. An index is deleted by its
  whole name, and never with a `*`: `viewer-test-` is the start of `viewer-test-search-`. A test index gets the mapping
  that the archive in the same OpenSearch has, so `pnpm seed` of the viewer has to have run first. The tests make and
  delete indices, so `setUp.ts` throws when the host in `OPEN_SEARCH_URI` is not `localhost`, `127.0.0.1` or `[::1]`.
- A test file starts with the two lines that the test files of
  the ingester start with: `test()` of `node:test` returns a promise that the runner tracks itself, and oxlint would
  report each one.
- **A removal that only the type check stops needs no test.** `coverage()` has one: `oldest === undefined` in the
  condition that ends its rounds. It is never true there, and the type check reports the line without it.
- The tests of this code were written in the viewer, and the rounds that removed one behaviour at a time, on
  2026-12-06 and 2026-12-08, were run there. Their records are in the viewer's `AGENTS.md`, under "Tests". Do the same
  for a new rule: remove the rule, and check that its test fails.
- On 2026-12-08, `pnpm test` ran 257 tests and `pnpm test:opensearch` 179.
- **The viewer in dev found on 2026-12-09 that every URL was answered with `never`.** "Open a historical page" said
  that the archive has no page that has had the URL, for every URL, and the filter "URL starts with" found no page.
  Every URL in the test archive in dev starts with `https://www.ekstern.dev.nav.no`, and the package read what a user
  typed as a URL on `https://www.nav.no` only: `www.nav.no/aap` was looked up as `https://www.nav.no/aap`, and
  `https://www.ekstern.dev.nav.no/aap` was no URL on the site. The origin is the option `siteOrigin` since then. No test
  had found it, because every archive in the tests had URLs on `https://www.nav.no`, and so did the local archive. The
  tests for it follow the comment `Found in the viewer in dev on 2026-12-09`, and `test/opensearch/siteOrigin.test.ts`
  stores an archive with URLs on the origin in dev (prefix `viewer-test-origin-`). 21 behaviours of the change were removed
  from `src/` one at a time, and a test failed for 20. The one left changes nothing: the origin that a text that
  starts with `/` is read on, because `www.nav.no` is always a host of the site and the URL that is returned has the
  origin of the archive. After the change, `pnpm test` ran 278 tests and `pnpm test:opensearch` 184.

## What differs from the code in the viewer

- **A path in the URL of OpenSearch is kept.** corgi joins the base URL and the path of a request. With the URL
  `http://localhost:9200/a`, a search is sent to `http://localhost:9200/a/<index>/_search`. The viewer's code had
  `new URL(path, url)`, which sent it to `http://localhost:9200/<index>/_search`. A URL without a path gives the same
  requests.

## Not implemented

- **The hits after the first 10 000, and more than 65 535 pages** that match a search or that have a status. For the
  first, `search()` returns the count and no hits. For the second, it throws.
- **A cache of the keys and the ids of the two filters with two requests.** Each search asks for them again.
- **A field for the time a version was replaced.** With it, "On the site between" would be one request and no ids. The
  ingester would have to change each snapshot once after it is stored, when the next one comes. Section 15 of
  `PLAN-viewer-step-2.md` has what that costs, and "The measurement" in the viewer's `AGENTS.md` has what it would
  save.
- **An order by best match that someone has judged.** It is what OpenSearch scores, with the title three times the
  text (`TITLE_WEIGHT`). OpenSearch scores each snapshot, and not each page.
- **A search that OpenSearch splits into more than 256 parts at signs that the package doesn't split at.** OpenSearch
  asks for each part in four fields, and allows 1024 clauses in a search. On 2026-12-08 one word of 256 parts with a
  colon between a letter and a digit was answered, and for one of 258 parts OpenSearch answered 500. `search()` throws
  what the client throws. A search of 32 words of 9 parts with commas or with `+` between the parts is read as its
  first 32 parts, and is answered.
- **Linked from for a page that more than 10 000 pages have linked to, and for a link that writes the URL another
  way.** The first request lists at most 10 000 pages, and such a page gets a number that is too low. A link with
  `http://` or with a slash at the end is not found.
- **A page with more than 10 000 snapshots.** `versions()` asks for 10 000, which is the most that OpenSearch returns
  for one search. More would need `search_after`.

## What has not been tried

- An OpenSearch other than the one on the developer's machine.
- The bucket in Cloud Storage and the metadata server. `createBucketFileStore()` is tested against a fake `fetch` only.
- The PDF app. `createPdfMaker()` is tested against a fake of it only. Nobody has tried `PDFA_FIELDS` with the PDF app:
  the fields are the ones that its README says another team gets a PDF/A-2b with.
- The three workflows in `.github/workflows/`, and publishing.
