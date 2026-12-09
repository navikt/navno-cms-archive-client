// node:test's test() returns a promise the runner tracks itself
/* oxlint-disable typescript/no-floating-promises */
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { createArchive } from '../src/archive.ts';
import { createUrlLookup } from '../src/openByUrl.ts';
import { createOpenSearch } from '../src/openSearch.ts';
import { describeArchive } from './archiveCases.ts';
import { fakeOpenSearch } from './fakeOpenSearch.ts';
import { documentsOf, KEYS, pageSnapshot, SAMPLE_CSS, sampleDocuments } from './sampleArchive.ts';

const URL_OF_FAKE = 'http://opensearch.test';

const setUp = (documents = sampleDocuments(), indexPrefix = '') => {
	const openSearch = fakeOpenSearch(documents, indexPrefix);
	const archive = createArchive({
		url: URL_OF_FAKE,
		username: 'user',
		password: 'password',
		fetch: openSearch.fetch,
		indexPrefix,
	});
	return { archive, ...openSearch };
};

// Makes the document of a snapshot of a page at /<key> that links to /aap
const linking = (key: string, number: number, capturedAt: string) =>
	pageSnapshot({
		key,
		number,
		capturedAt,
		cause: 'sweep',
		url: `https://www.nav.no/${key}`,
		title: key,
		body: '<p>Se /aap</p>',
		links: ['https://www.nav.no/aap'],
	});

// A fetch that answers nothing, and rejects when the request is given up
const neverAnswers: typeof fetch = (_input, init) =>
	new Promise((_resolve, reject) => {
		init?.signal?.addEventListener('abort', () => reject(init.signal?.reason as Error));
	});

describeArchive('the reader of the archive, against the fake OpenSearch', () => setUp().archive);

describe('createArchive', () => {
	test('sends the username and the password with each request', async () => {
		const { archive, requests } = setUp();

		await archive.page(KEYS.aap);
		await archive.versions(KEYS.aap);

		assert.deepEqual(
			requests.map((request) => request.authorization),
			Array.from({ length: 2 }, () => `Basic ${Buffer.from('user:password').toString('base64')}`)
		);
	});

	test('says that the body of a search is JSON', async () => {
		const { archive, requests } = setUp();

		await archive.versions(KEYS.aap);
		await archive.page(KEYS.aap);

		// OpenSearch answers 406 for a body that is not said to be JSON
		assert.deepEqual(
			requests.map((request) => request.contentType),
			['application/json', null]
		);
	});

	test('reads a document by its id, with the id written for a path', async () => {
		const { archive, requests } = setUp();

		await archive.snapshot(KEYS.aap, 2);

		assert.equal(requests.length, 1);
		assert.equal(requests[0]?.method, 'GET');
		assert.equal(requests[0]?.path, '/ingestion-snapshots-v1/_doc/baf59cae-6de9-48fb-b8fb-4d873a275112%3Ano%3A2');
	});

	test('replaces an id of more than 512 bytes by its SHA-256, as the sink of the ingester does', async () => {
		const { archive, requests } = setUp();

		await archive.file('a'.repeat(512));
		// 300 characters, which are 600 bytes
		await archive.file('ø'.repeat(300));

		assert.equal(requests[0]?.path, `/ingestion-files-v1/_doc/${'a'.repeat(512)}`);
		assert.match(requests[1]?.path ?? '', /^\/ingestion-files-v1\/_doc\/sha256%3A[0-9a-f]{64}$/);
	});

	test('asks for the fields of the versions from the index, and not for the documents', async () => {
		const { archive, requests } = setUp();

		await archive.versions(KEYS.aap);

		assert.deepEqual(requests[0]?.body, {
			size: 10_000,
			query: { term: { key: KEYS.aap } },
			sort: [{ capturedAt: 'asc' }],
			_source: false,
			docvalue_fields: [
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
			],
		});
	});

	test('asks for one document, and only its title, to find the title a page had last', async () => {
		const { archive, requests } = setUp();

		await archive.title(KEYS.removed);

		assert.deepEqual(requests[0]?.body, {
			size: 1,
			query: { bool: { filter: [{ term: { key: KEYS.removed } }, { term: { status: 'page' } }] } },
			sort: [{ capturedAt: 'desc' }],
			_source: ['title'],
		});
	});

	test('reads the indices with the prefix it is given', async () => {
		const documents = Object.fromEntries(
			Object.entries(sampleDocuments()).map(([index, inIndex]) => [`replay-test-${index}`, inIndex])
		);
		const { archive, requests } = setUp(documents, 'replay-test-');

		assert.equal((await archive.versions(KEYS.aap)).length, 39);
		assert.equal((await archive.page(KEYS.aap))?.number, 39);
		assert.equal(await archive.stylesheet(), SAMPLE_CSS);
		const [file] = (await archive.snapshot(KEYS.article, 1))?.files ?? [];
		assert.equal((await archive.file(file?.id ?? ''))?.name, '201908-mottakere.pdf');
		assert.deepEqual(
			requests.map((request) => request.path.split('/')[1]),
			[
				'replay-test-ingestion-snapshots-v1',
				'replay-test-ingestion-pages-v1',
				'replay-test-ingestion-state-v1',
				'replay-test-ingestion-snapshots-v1',
				'replay-test-ingestion-files-v1',
			]
		);
	});

	test('has no pages, no versions and an empty stylesheet when the indices are not made yet', async () => {
		const { archive } = setUp({});

		assert.equal(await archive.page(KEYS.aap), undefined);
		assert.deepEqual(await archive.versions(KEYS.aap), []);
		assert.equal(await archive.title(KEYS.aap), undefined);
		assert.equal(await archive.stylesheet(), '');
	});

	test('throws when OpenSearch answers with an error', async () => {
		const { archive, failWith } = setUp();
		failWith(500);

		await assert.rejects(archive.page(KEYS.aap), /OpenSearch answered 500 for GET \/ingestion-pages-v1\/_doc\//);
		await assert.rejects(
			archive.versions(KEYS.aap),
			/OpenSearch answered 500 for POST \/ingestion-snapshots-v1\/_search/
		);
	});

	// Without a time to give the request up after, the request of this test never ends. The test then fails after two
	// seconds, because of its own `timeout`.
	test('gives up a request that OpenSearch does not answer in time', { timeout: 2000 }, async () => {
		const archive = createArchive({
			url: URL_OF_FAKE,
			username: 'user',
			password: 'password',
			fetch: neverAnswers,
			timeout: 20,
		});

		await assert.rejects(archive.page(KEYS.aap), { name: 'TimeoutError' });
	});

	test('asks for the pages that linked to a URL, and then for the newest snapshot of each of them', async () => {
		const { archive, requests } = setUp();

		await archive.linkedFrom('https://www.nav.no/aap', { before: '2026-12-06T23:00:00.000Z', except: KEYS.aap });

		const beforeTime = { range: { capturedAt: { lt: '2026-12-06T23:00:00.000Z' } } };
		assert.deepEqual(
			requests.map((request) => [request.method, request.path]),
			[
				['POST', '/ingestion-snapshots-v1/_search'],
				['POST', '/ingestion-snapshots-v1/_search'],
			]
		);
		assert.deepEqual(requests[0]?.body, {
			size: 0,
			query: {
				bool: {
					filter: [
						beforeTime,
						{
							bool: {
								should: [
									{ term: { 'links.href': 'https://www.nav.no/aap' } },
									{ prefix: { 'links.href': 'https://www.nav.no/aap#' } },
									{ prefix: { 'links.href': 'https://www.nav.no/aap?' } },
								],
								minimum_should_match: 1,
							},
						},
					],
					must_not: [{ term: { key: KEYS.aap } }],
				},
			},
			aggs: {
				pages: {
					terms: { field: 'key', size: 10_000 },
					aggs: {
						newest: { max: { field: 'number' } },
						oldest: { min: { field: 'number' } },
						since: { min: { field: 'capturedAt' } },
					},
				},
			},
		});
		assert.deepEqual(requests[1]?.body, {
			size: 0,
			// Every page that has linked to /aap before the time, also the two that link no more, in the order of the buckets
			query: {
				bool: { filter: [{ terms: { key: [KEYS.removed, KEYS.table, KEYS.live, KEYS.moved] } }, beforeTime] },
			},
			aggs: { pages: { terms: { field: 'key', size: 10_000 }, aggs: { newest: { max: { field: 'number' } } } } },
		});
	});

	test('sends one request when no page has linked to the URL', async () => {
		const { archive, requests } = setUp();

		assert.deepEqual(
			await archive.linkedFrom('https://www.nav.no/finnes-ikke', { before: '2026-12-06T23:00:00.000Z', except: '' }),
			[]
		);
		assert.equal(requests.length, 1);
	});

	test('lists the pages by the time of their oldest link, and two from the same time by key', async () => {
		const at = '2026-01-01T10:00:00.000Z';
		// OpenSearch lists the page with the most snapshots with the link first, and then by key: bbbb, aaaa and cccc
		const { archive } = setUp(
			documentsOf([
				{ snapshots: [linking('bbbb:no', 1, at), linking('bbbb:no', 2, '2026-02-01T10:00:00.000Z')] },
				{ snapshots: [linking('aaaa:no', 1, at)] },
				{ snapshots: [linking('cccc:no', 1, '2025-12-01T10:00:00.000Z')] },
			])
		);

		const pages = await archive.linkedFrom('https://www.nav.no/aap', {
			before: '2026-12-01T00:00:00.000Z',
			except: '',
		});

		assert.deepEqual(
			pages.map((page) => [page.key, page.since]),
			[
				['cccc:no', '2025-12-01T10:00:00.000Z'],
				['aaaa:no', at],
				['bbbb:no', at],
			]
		);
	});

	test('lists no page when the index is deleted between the two requests', async () => {
		const documents = sampleDocuments();
		const { requests, fetch } = setUp(documents);
		const deletesAfterFirst: typeof globalThis.fetch = async (input, init) => {
			const response = await fetch(input, init);
			if (requests.length === 1) delete documents['ingestion-snapshots-v1'];
			return response;
		};
		const archive = createArchive({
			url: URL_OF_FAKE,
			username: 'user',
			password: 'password',
			fetch: deletesAfterFirst,
		});

		assert.deepEqual(
			await archive.linkedFrom('https://www.nav.no/aap', { before: '2026-12-06T23:00:00.000Z', except: KEYS.aap }),
			[]
		);
		assert.equal(requests.length, 2);
	});

	test('asks for the URL and the title of the snapshots by the ids of their documents', async () => {
		const { archive, requests } = setUp();

		await archive.snapshotTitles([
			{ key: KEYS.live, number: 2 },
			{ key: KEYS.aap, number: 39 },
		]);

		assert.deepEqual(requests[0]?.body, {
			size: 2,
			query: { ids: { values: [`${KEYS.live}:2`, `${KEYS.aap}:39`] } },
			_source: ['key', 'number', 'url', 'title'],
		});
	});

	test('sends no request for the titles of no snapshots', async () => {
		const { archive, requests } = setUp();

		await archive.snapshotTitles([]);

		assert.equal(requests.length, 0);
	});

	test('finds the title of a snapshot whose id is longer than an id in OpenSearch can be', async () => {
		const key = `path:/${'lang/'.repeat(110)}:no`;
		const snapshot = pageSnapshot({
			key,
			number: 1,
			capturedAt: '2026-01-01T10:00:00.000Z',
			cause: 'sweep',
			url: 'https://www.nav.no/lang',
			title: 'Lang - nav.no',
			body: '<p>Lang</p>',
		});
		const { archive } = setUp(documentsOf([{ snapshots: [snapshot] }]));

		assert.deepEqual(await archive.snapshotTitles([{ key, number: 1 }]), [
			{ key, number: 1, url: 'https://www.nav.no/lang', title: 'Lang - nav.no' },
		]);
	});

	test('asks for the key of the newest snapshot with a URL before a time, from the index', async () => {
		const { archive, requests } = setUp();

		await archive.pageWithUrl('https://www.nav.no/aap', '2026-12-06T23:00:00.000Z');

		assert.deepEqual(requests[0]?.body, {
			size: 1,
			query: {
				bool: {
					filter: [
						{ term: { url: 'https://www.nav.no/aap' } },
						{ range: { capturedAt: { lt: '2026-12-06T23:00:00.000Z' } } },
					],
				},
			},
			sort: [{ capturedAt: 'desc' }],
			_source: false,
			docvalue_fields: ['key'],
		});
	});

	test('asks for a URL without its fragment, in one request', async () => {
		const { archive, requests } = setUp();

		await archive.pageWithUrl('https://www.nav.no/hjelpemidler/nn#sok', '2025-02-03T23:00:00.000Z');
		// A URL without a query string that no snapshot has is asked for once too
		await archive.pageWithUrl('https://www.nav.no/finnes-ikke#sok', '2025-02-03T23:00:00.000Z');

		assert.deepEqual(
			requests.map((request) => (request.body as { query: { bool: { filter: unknown[] } } }).query.bool.filter[0]),
			[{ term: { url: 'https://www.nav.no/hjelpemidler/nn' } }, { term: { url: 'https://www.nav.no/finnes-ikke' } }]
		);
	});

	test('asks for a URL with its query string, and without it only when no snapshot has it with it', async () => {
		const { archive, requests } = setUp();
		const urlsAskedFor = () =>
			requests.map((request) => (request.body as { query: { bool: { filter: unknown[] } } }).query.bool.filter[0]);

		await archive.pageWithUrl('https://www.nav.no/lenkeside?visning=alle', '2026-12-06T23:00:00.000Z');
		assert.deepEqual(urlsAskedFor(), [{ term: { url: 'https://www.nav.no/lenkeside?visning=alle' } }]);

		requests.length = 0;
		await archive.pageWithUrl('https://www.nav.no/hjelpemidler/nn?x=1#sok', '2025-02-03T23:00:00.000Z');
		assert.deepEqual(urlsAskedFor(), [
			{ term: { url: 'https://www.nav.no/hjelpemidler/nn?x=1' } },
			{ term: { url: 'https://www.nav.no/hjelpemidler/nn' } },
		]);
	});

	test('has no linking pages, no titles and no page for a URL when the indices are not made yet', async () => {
		const { archive } = setUp({});

		assert.deepEqual(
			await archive.linkedFrom('https://www.nav.no/aap', { before: '2026-12-06T23:00:00.000Z', except: '' }),
			[]
		);
		assert.deepEqual(await archive.snapshotTitles([{ key: KEYS.aap, number: 1 }]), []);
		assert.equal(await archive.pageWithUrl('https://www.nav.no/aap', '2026-12-06T23:00:00.000Z'), undefined);
	});

	test('throws when a document does not have the form of the archive', async () => {
		const documents = sampleDocuments();
		documents['ingestion-pages-v1'] = { [KEYS.aap]: { key: KEYS.aap, number: 'thirty-nine' } };
		const { archive } = setUp(documents);

		await assert.rejects(archive.page(KEYS.aap));
	});

	test('has the origin of nav.no as the origin of its URLs when it is given none', () => {
		assert.equal(setUp().archive.siteOrigin, 'https://www.nav.no');
	});

	test('has the origin that it is given, without the slash at the end', () => {
		const archive = createArchive({
			url: URL_OF_FAKE,
			username: 'user',
			password: 'password',
			siteOrigin: 'https://www.ekstern.dev.nav.no/',
		});

		assert.equal(archive.siteOrigin, 'https://www.ekstern.dev.nav.no');
	});

	test('throws a RangeError with the value for an origin that is not an origin, before any request', () => {
		const { fetch, requests } = fakeOpenSearch(sampleDocuments());
		const options = { url: URL_OF_FAKE, username: 'user', password: 'password', fetch };

		assert.throws(() => createArchive({ ...options, siteOrigin: 'https://www.ekstern.dev.nav.no/aap' }), {
			name: 'RangeError',
			message: 'Not an origin, such as https://www.nav.no: "https://www.ekstern.dev.nav.no/aap"',
		});
		assert.throws(() => createArchive({ ...options, siteOrigin: '' }), { name: 'RangeError' });
		assert.deepEqual(requests, []);
	});

	// Found in the viewer in dev on 2026-12-09: every URL in the archive there starts with
	// https://www.ekstern.dev.nav.no, and `openByUrl()` and the filter `urlPrefix` looked up https://www.nav.no
	test('looks up a URL on nav.no, and a URL on the origin, as the path on the origin that it is given', async () => {
		const asked: unknown[] = [];
		// The fake doesn't know the searches of `openByUrl()`, so this `fetch` records the URLs that each one asks for,
		// and answers as OpenSearch does for a URL that no page has had
		const recording: typeof fetch = async (_input, init) => {
			const body = JSON.parse(typeof init?.body === 'string' ? init.body : '') as {
				query: { terms: Record<string, unknown> };
			};
			asked.push(body.query.terms);
			return Response.json({ took: 0 });
		};
		const options = { url: URL_OF_FAKE, username: 'user', password: 'password', fetch: recording };
		const dev = createArchive({ ...options, siteOrigin: 'https://www.ekstern.dev.nav.no' });

		assert.deepEqual(await dev.openByUrl({ url: 'www.nav.no/aap' }), { answer: 'never' });
		await dev.openByUrl({ url: 'https://www.ekstern.dev.nav.no/aap' });
		await createArchive(options).openByUrl({ url: 'www.nav.no/aap' });

		const devUrls = ['https://www.ekstern.dev.nav.no/aap'];
		assert.deepEqual(asked, [
			{ url: devUrls },
			{ lastSeenUrl: devUrls },
			{ url: devUrls },
			{ lastSeenUrl: devUrls },
			{ url: ['https://www.nav.no/aap'] },
			{ lastSeenUrl: ['https://www.nav.no/aap'] },
		]);
	});

	test('answers never without a request for a URL on the origin in dev, when it is not given that origin', async () => {
		const { archive, requests } = setUp();

		assert.deepEqual(await archive.openByUrl({ url: 'https://www.ekstern.dev.nav.no/aap' }), { answer: 'never' });
		assert.deepEqual(requests, []);
	});

	test('filters the search on the start of a URL on the origin that it is given', async () => {
		const prefixes: string[] = [];
		const recording: typeof fetch = async (_input, init) => {
			prefixes.push(...((typeof init?.body === 'string' ? init.body : '').match(/"prefix":\{"url":"[^"]*"\}/gu) ?? []));
			// As OpenSearch answers a search for the keys of the hits when no version matches
			return Response.json({ took: 0, aggregations: { byKey: { sum_other_doc_count: 0 }, pages: { count: 0 } } });
		};
		const archive = createArchive({
			url: URL_OF_FAKE,
			username: 'user',
			password: 'password',
			fetch: recording,
			siteOrigin: 'https://www.ekstern.dev.nav.no',
		});

		await archive.search({ text: 'aap', urlPrefix: 'www.nav.no/no/' });

		assert.deepEqual(prefixes, ['"prefix":{"url":"https://www.ekstern.dev.nav.no/no/"}']);
	});
});

test('createUrlLookup() throws a RangeError for an origin that is not an origin, when the lookup is made', () => {
	const options = { url: URL_OF_FAKE, username: 'user', password: 'password' };

	assert.throws(
		() => createUrlLookup(createOpenSearch(options), createArchive(options), { siteOrigin: 'https://www.nav.no/aap' }),
		{ name: 'RangeError', message: 'Not an origin, such as https://www.nav.no: "https://www.nav.no/aap"' }
	);
});
