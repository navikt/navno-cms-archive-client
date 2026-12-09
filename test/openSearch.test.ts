// node:test's test() returns a promise the runner tracks itself
/* oxlint-disable typescript/no-floating-promises */
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import * as s from '@itsy/speck';
import type { StandardSchemaV1 } from '@itsy/corgi/schema';
import { createOpenSearch } from '../src/openSearch.ts';

// Makes a client with a `fetch` that answers every request with one status and one JSON, and records the URL of each
// request.
const setUp = (status: number, answer: unknown, indexPrefix?: string) => {
	const urls: string[] = [];
	const fetch: typeof globalThis.fetch = async (input) => {
		urls.push(new URL(input instanceof Request ? input.url : input).href);
		return new Response(JSON.stringify(answer), { status, headers: { 'content-type': 'application/json' } });
	};
	const openSearch = createOpenSearch({
		url: 'http://opensearch.test',
		username: 'user',
		password: 'password',
		fetch,
		...(indexPrefix === undefined ? {} : { indexPrefix }),
	});
	return { openSearch, urls };
};

const tookSchema = s.standard(s.object({ took: s.number() }));

// A Standard Schema written by hand, as another library than speck makes one. It refuses a value with an issue that has
// no `path`, which an issue of speck always has.
const handWrittenSchema = {
	'~standard': {
		version: 1,
		vendor: 'test',
		validate: (value: unknown) =>
			typeof value === 'object' && value !== null && 'css' in value && typeof value.css === 'string'
				? { value: { css: value.css } }
				: { issues: [{ message: 'Not a stylesheet' }] },
	},
} satisfies StandardSchemaV1<unknown, { css: string }>;

describe('createOpenSearch', () => {
	test('writes the filter path in the URL of a search', async () => {
		const { openSearch, urls } = setUp(200, { took: 3 });

		await openSearch.search('ingestion-snapshots-v1', { size: 0 }, tookSchema, ['took', 'hits.hits']);

		assert.deepEqual(urls, ['http://opensearch.test/ingestion-snapshots-v1/_search?filter_path=took,hits.hits']);
	});

	test('sends a search without a filter path to the index as it is', async () => {
		const { openSearch, urls } = setUp(200, { took: 3 });

		await openSearch.search('ingestion-snapshots-v1', { size: 0 }, tookSchema);

		assert.deepEqual(urls, ['http://opensearch.test/ingestion-snapshots-v1/_search']);
	});

	test('returns the whole answer of a search, as its schema reads it', async () => {
		const { openSearch } = setUp(200, { took: 3, timed_out: false, hits: { hits: [] } });

		assert.deepEqual(await openSearch.search('ingestion-snapshots-v1', { size: 0 }, tookSchema), { took: 3 });
	});

	test('returns undefined for a search in an index that is not there', async () => {
		const { openSearch } = setUp(404, { error: { type: 'index_not_found_exception' }, status: 404 });

		assert.equal(await openSearch.search('ingestion-snapshots-v1', { size: 0 }, tookSchema), undefined);
	});

	test('checks the answer of a search against its schema', async () => {
		const { openSearch } = setUp(200, { took: 'three' });

		await assert.rejects(openSearch.search('ingestion-snapshots-v1', { size: 0 }, tookSchema), s.ValidationError);
	});

	test('checks a document against a Standard Schema of another library', async () => {
		const { openSearch } = setUp(200, { _source: { css: 'main {}' } });

		assert.deepEqual(await openSearch.readDocument('ingestion-state-v1', 'stylesheet', handWrittenSchema), {
			css: 'main {}',
		});
	});

	test('throws the ValidationError of speck for a document that a Standard Schema of another library refuses', async () => {
		const { openSearch } = setUp(200, { _source: { css: 3 } });

		await assert.rejects(openSearch.readDocument('ingestion-state-v1', 'stylesheet', handWrittenSchema), (error) => {
			assert.ok(error instanceof s.ValidationError);
			assert.equal(error.message, 'Not a stylesheet');
			assert.deepEqual(error.issues, [{ code: 'custom', message: 'Not a stylesheet', path: [] }]);
			return true;
		});
	});

	test('checks the answer of a search against a Standard Schema of another library', async () => {
		const { openSearch } = setUp(200, { css: 'main {}', took: 3 });

		assert.deepEqual(await openSearch.search('ingestion-state-v1', { size: 0 }, handWrittenSchema), { css: 'main {}' });
	});

	test('throws the ValidationError of speck for an answer that a Standard Schema of another library refuses', async () => {
		const { openSearch } = setUp(200, { took: 3 });

		await assert.rejects(openSearch.search('ingestion-state-v1', { size: 0 }, handWrittenSchema), (error) => {
			assert.ok(error instanceof s.ValidationError);
			assert.equal(error.message, 'Not a stylesheet');
			assert.deepEqual(error.issues, [{ code: 'custom', message: 'Not a stylesheet', path: [] }]);
			return true;
		});
	});

	// The fake timers of `node:test` don't move the timer of `AbortSignal.timeout()` (tried on 2026-12-08), so the test
	// reads the time that the client asks for, instead of waiting 20 seconds. `test/archive.test.ts` tests that a request
	// is given up after the time.
	test('gives a request up after 20 seconds when it is given no timeout', async (context) => {
		const timeout = context.mock.method(AbortSignal, 'timeout');
		const { openSearch } = setUp(200, { took: 3 });

		await openSearch.search('ingestion-snapshots-v1', { size: 0 }, tookSchema);

		assert.deepEqual(
			timeout.mock.calls.map((call) => call.arguments),
			[[20_000]]
		);
	});

	test('has the names of the four indices with the prefix', () => {
		assert.deepEqual(setUp(200, {}, 'viewer-test-').openSearch.indices, {
			pages: 'viewer-test-ingestion-pages-v1',
			snapshots: 'viewer-test-ingestion-snapshots-v1',
			files: 'viewer-test-ingestion-files-v1',
			state: 'viewer-test-ingestion-state-v1',
		});
	});

	test('has the names of the four indices without a prefix when it is given none', () => {
		assert.deepEqual(setUp(200, {}).openSearch.indices, {
			pages: 'ingestion-pages-v1',
			snapshots: 'ingestion-snapshots-v1',
			files: 'ingestion-files-v1',
			state: 'ingestion-state-v1',
		});
	});
});
