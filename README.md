# @navikt/navno-archive-client

Reads the CMS archive of nav.no: pages and their versions from OpenSearch, files from a bucket in Cloud Storage, and
PDFs from the PDF app. Requests are sent with [`@itsy/corgi`](https://www.npmjs.com/package/@itsy/corgi).

## Install

```sh
pnpm add @navikt/navno-archive-client
```

## Entry points

| import                               | exports                                                                                                       |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------- |
| `@navikt/navno-archive-client`       | `createArchive`, `createOpenSearch`, `entriesOf`/`shownEntry`, `openAnswerOf`, `navUrlsOf`, `parseSearchText` |
| `@navikt/navno-archive-client/files` | `createBucketFileStore`, `objectNameOf`, `OBJECT_NAME`                                                        |
| `@navikt/navno-archive-client/pdf`   | `createPdfMaker`, `isPdfError`, `PDF_TIMEOUT`                                                                 |

```ts
import { createArchive } from '@navikt/navno-archive-client';

const archive = createArchive({
	url: process.env.OPEN_SEARCH_URI,
	username: process.env.OPEN_SEARCH_USERNAME,
	password: process.env.OPEN_SEARCH_PASSWORD,
});
await archive.versions('baf59cae-6de9-48fb-b8fb-4d873a275112:no');
// [{ key: 'baf59cae-…:no', number: 1, status: 'page', capturedAt: '2021-05-10T11:03:55.468Z', … }, …]
await archive.page('finnes-ikke:no'); // undefined
```

```ts
import { createBucketFileStore, objectNameOf } from '@navikt/navno-archive-client/files';

const store = createBucketFileStore({ bucket: 'navno-cms-archive-ingestion-dev' });
const sha256 = 'faaa005a2ca53360e989d6b9be54758f4dd13af3200060de95b2f7df339d91bb';
const object = objectNameOf({ sha256, name: 'x.PDF' }); // 'files/faaa005a…91bb.pdf'
await store.read(object); // Uint8Array(676), or undefined when the bucket has no such object
```

```ts
import { createPdfMaker, isPdfError } from '@navikt/navno-archive-client/pdf';

const pdf = createPdfMaker({ url: 'http://navno-cms-archive-pdf-generator' });
const bytes = await pdf.pdfOf('<!doctype html><html lang="no">…</html>', { pdfa: false }); // Uint8Array, '%PDF-…'
const error = await pdf.pdfOf('<!doctype html>…', { pdfa: false }).catch((e) => e);
isPdfError(error); // true when the PDF app gave no PDF, with error.reason 'answered', 'unreachable' or 'timeout'
```

Everything else: [API.md](API.md).

## Develop

```sh
pnpm test             # the tests, without a request to another machine
pnpm test:opensearch  # the tests against the OpenSearch at the URL in .env.development
pnpm lint             # oxfmt --check, oxlint and tsc --noEmit
pnpm format           # formats the files with oxfmt
pnpm build            # builds dist/ with tsdown
```
