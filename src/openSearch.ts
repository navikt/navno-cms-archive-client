// Sends the requests of the reader of the archive to OpenSearch: the request with its authorization, its timeout and
// its error, the read of a document by its id, and the search. The requests are sent with one client of `@itsy/corgi`.
//
// Everything the file uses from outside is passed in as an option, as in the ingester.
import { createHash } from 'node:crypto';
import { corgi, isHttpError } from '@itsy/corgi';
// The build of `withTimeout()` that gives each request the signal of `AbortSignal.timeout()`. It needs
// `AbortSignal.any()`, which Node has from 20.3.
import { withTimeout } from '@itsy/corgi/timeout-modern';
import type { StandardSchemaV1 } from '@itsy/corgi/schema';
import * as s from '@itsy/speck';
import { checkedBy } from './checked.ts';

/** The options of `createOpenSearch()`. */
export type OpenSearchOptions = {
	/** The URI of the OpenSearch instance. Nais sets it as `OPEN_SEARCH_URI`. */
	url: string;
	/** The username for basic authentication. Nais sets it as `OPEN_SEARCH_USERNAME`. */
	username: string;
	/** The password for basic authentication. Nais sets it as `OPEN_SEARCH_PASSWORD`. */
	password: string;
	/** @default globalThis.fetch */
	fetch?: typeof globalThis.fetch;
	/**
	 * @default 20_000
	 * How long to wait for OpenSearch to answer, in milliseconds
	 */
	timeout?: number;
	/**
	 * @default ''
	 * Written before the name of each index, as the `indexPrefix` of the sink in the ingester
	 */
	indexPrefix?: string;
};

/** What `createOpenSearch()` returns. */
export type OpenSearch = {
	/** The names of the four indices of the archive, each with the prefix. */
	indices: { pages: string; snapshots: string; files: string; state: string };
	/** Sends one request, and returns the status and the JSON of the answer. Throws if the status is not 2xx and not 404. */
	request: (method: 'GET' | 'POST', path: string, body?: unknown) => Promise<{ status: number; json: unknown }>;
	// The schema of a caller is a Standard Schema, and not a schema of speck: speck can't check a value against a schema
	// that another copy of speck made. For a valid value it answers, and for one that is not valid it throws a
	// `TypeError`. A Standard Schema is checked by the copy that made it. A caller passes `s.standard(schema)`, or a
	// schema of any library that implements Standard Schema.
	/** Reads a document by its id, and checks it against a Standard Schema. Undefined if there is no such document. */
	readDocument: <Source extends StandardSchemaV1>(
		index: string,
		id: string,
		schema: Source
	) => Promise<StandardSchemaV1.InferOutput<Source> | undefined>;
	/**
	 * Searches an index, and checks the whole answer against a Standard Schema. Undefined if the index doesn't exist. With
	 * `filterPath`, OpenSearch returns only those parts of the answer, and leaves out a part that is empty.
	 */
	search: <Answer extends StandardSchemaV1>(
		index: string,
		body: unknown,
		schema: Answer,
		filterPath?: string[]
	) => Promise<StandardSchemaV1.InferOutput<Answer> | undefined>;
};

// What OpenSearch answers when a document is read by its id
const documentSchema = s.standard(s.object({ _source: s.unknown() }));

/**
 * Returns the id of the document of a page key, a snapshot id or a file id. It is the rule that the sink in the
 * ingester has, and that sink doesn't export it: OpenSearch allows an id of at most 512 bytes, so a longer value is
 * replaced by its SHA-256.
 *
 * @example
 * `documentId('baf59cae-6de9-48fb-b8fb-4d873a275112:no:2')` → `'baf59cae-6de9-48fb-b8fb-4d873a275112:no:2'`
 *
 * `documentId('ø'.repeat(300))` → `'sha256:d814e1cb…'` (600 bytes, so the SHA-256 of the value)
 */
export const documentId = (value: string): string =>
	Buffer.byteLength(value) <= 512 ? value : `sha256:${createHash('sha256').update(value).digest('hex')}`;

/**
 * Makes a client of OpenSearch, which sends each request with the username and the password, and gives it up after
 * the timeout.
 *
 * @example
 * ```ts
 * const openSearch = createOpenSearch({ url: 'http://localhost:9200', username: 'user', password: 'password' });
 * openSearch.indices.pages; // 'ingestion-pages-v1'
 * const answer = await openSearch.search(
 * 	openSearch.indices.snapshots,
 * 	{ size: 0 },
 * 	s.standard(s.object({ took: s.number() })),
 * 	['took']
 * );
 * answer; // { took: 0 }, from POST /ingestion-snapshots-v1/_search?filter_path=took
 * ```
 */
export const createOpenSearch = ({
	url,
	username,
	password,
	fetch = globalThis.fetch,
	timeout = 20_000,
	indexPrefix = '',
}: OpenSearchOptions): OpenSearch => {
	const authorization = `Basic ${Buffer.from(`${username}:${password}`).toString('base64')}`;
	const client = corgi.create({ baseURL: url, headers: { authorization }, fetch, plugins: [withTimeout(timeout)] });

	// Sends one request, and returns what `read` makes of the JSON of the answer and its status. corgi writes a body as
	// JSON with `content-type: application/json`, and a request without a body has no `content-type`. The answer is
	// read as JSON whatever its `content-type` is. A 404 is an answer: a document or an index that is not there.
	//
	// `await send('GET', '/ingestion-state-v1/_doc/stylesheet', undefined, (json, status) => status)` → `200`
	const send = async <Read>(
		method: 'GET' | 'POST',
		path: string,
		body: unknown,
		read: (json: unknown, status: number) => Read | Promise<Read>
	): Promise<Read> => {
		try {
			return await client(path, {
				method,
				body,
				responseType: 'json',
				throwOnError: (status) => status !== 404,
				transform: (json, response) => read(json, response.status),
			});
		} catch (error) {
			// oxlint-disable-next-line preserve-caught-error -- a caller gets this error, and not corgi's
			if (isHttpError(error)) throw new Error(`OpenSearch answered ${error.status} for ${method} ${path}`);
			throw error;
		}
	};

	const request: OpenSearch['request'] = (method, path, body) =>
		send(method, path, body, (json, status) => ({ status, json }));

	return {
		indices: {
			pages: `${indexPrefix}ingestion-pages-v1`,
			snapshots: `${indexPrefix}ingestion-snapshots-v1`,
			files: `${indexPrefix}ingestion-files-v1`,
			state: `${indexPrefix}ingestion-state-v1`,
		},

		request,

		readDocument: (index, id, schema) =>
			send('GET', `/${index}/_doc/${encodeURIComponent(documentId(id))}`, undefined, async (json, status) =>
				status === 404 ? undefined : checkedBy(schema)((await checkedBy(documentSchema)(json))._source)
			),

		// The commas of the filter path are written as they are, so the path in an error is easy to read. OpenSearch
		// reads `took,hits.total` and `took%2Chits.total` the same way (tried on 2026-12-07). The filter path is therefore
		// in the path, and not in corgi's `query`, which would write each comma as `%2C`.
		search: (index, body, schema, filterPath) => {
			const query = filterPath === undefined ? '' : `?filter_path=${filterPath.join(',')}`;
			return send('POST', `/${index}/_search${query}`, body, (json, status) =>
				status === 404 ? undefined : checkedBy(schema)(json)
			);
		},
	};
};
