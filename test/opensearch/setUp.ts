// What the tests against a real OpenSearch share: the options of the OpenSearch that OPEN_SEARCH_URI names, and the
// functions that store an archive in indices of a test's own and delete them.
//
// Each test file has a prefix of its own. `node --test` runs the files at the same time, and two files with one prefix
// would delete each other's indices.
import type { Documents } from '../sampleArchive.ts';

/** The URL, the username and the password of the OpenSearch that the tests run against, from the environment. */
export const openSearchOptions = {
	url: process.env.OPEN_SEARCH_URI ?? '',
	username: process.env.OPEN_SEARCH_USERNAME ?? '',
	password: process.env.OPEN_SEARCH_PASSWORD ?? '',
};

// The four indices of the archive, without a prefix
const INDICES = ['ingestion-pages-v1', 'ingestion-snapshots-v1', 'ingestion-files-v1', 'ingestion-state-v1'];

const authorization = `Basic ${Buffer.from(`${openSearchOptions.username}:${openSearchOptions.password}`).toString('base64')}`;

// Sends a request to OpenSearch, and returns the answer. Throws for a status that is not 2xx and not in `allowed`,
// and for an OpenSearch that is not on this machine: the tests make and delete indices.
const send = async (method: string, path: string, body?: string, allowed: number[] = []) => {
	const { url } = openSearchOptions;
	if (!['localhost', '127.0.0.1', '[::1]'].includes(new URL(url).hostname)) {
		throw new Error(`The tests make and delete indices, so they only run against this machine, and not ${url}`);
	}
	const response = await fetch(new URL(path, url), {
		method,
		headers: { authorization, ...(body === undefined ? {} : { 'content-type': 'application/x-ndjson' }) },
		...(body === undefined ? {} : { body }),
	});
	if (!response.ok && !allowed.includes(response.status)) {
		throw new Error(`OpenSearch answered ${response.status} for ${method} ${path}: ${await response.text()}`);
	}
	return response;
};

/**
 * Stores the documents of an archive in the four indices of the archive with a prefix, and waits until a search finds
 * them. Each index is made anew, with the mapping that the archive in the same OpenSearch has, so it has the fields
 * that the ingester defines. Throws when that archive is not there: `pnpm seed` makes it.
 *
 * @example
 * ```ts
 * await storeArchive('viewer-test-', sampleDocuments());
 * // GET /ingestion-pages-v1/_mapping, DELETE and PUT /viewer-test-ingestion-pages-v1, and so on for the other three,
 * // then POST /_bulk?refresh=true with every document
 * ```
 */
export const storeArchive = async (prefix: string, documents: Documents) => {
	for (const index of Object.keys(documents)) {
		if (!INDICES.includes(index)) throw new Error(`The archive has no index ${index}`);
	}

	// Every mapping is read before an index is made, so an archive without one of them leaves no index of the test
	// behind.
	const mappings = await Promise.all(
		INDICES.map(async (index) => {
			const response = await send('GET', `/${index}/_mapping`, undefined, [404]);
			if (response.status === 404) throw new Error(`OpenSearch has no index ${index}. Run \`pnpm seed\` first.`);
			return ((await response.json()) as Record<string, { mappings: unknown }>)[index]?.mappings;
		})
	);
	await Promise.all(
		INDICES.map(async (index, position) => {
			await send('DELETE', `/${prefix}${index}`, undefined, [404]);
			await send('PUT', `/${prefix}${index}`, JSON.stringify({ mappings: mappings[position] }));
		})
	);

	const lines = Object.entries(documents).flatMap(([index, inIndex]) =>
		Object.entries(inIndex).flatMap(([id, document]) => [
			JSON.stringify({ index: { _index: `${prefix}${index}`, _id: id } }),
			JSON.stringify(document),
		])
	);
	// OpenSearch answers a `_bulk` without a line with 400: "Validation Failed: 1: no requests added"
	if (lines.length === 0) return;

	// One request stores every document. `refresh` makes OpenSearch wait until a search finds them.
	const answer = (await (await send('POST', '/_bulk?refresh=true', `${lines.join('\n')}\n`)).json()) as {
		errors: boolean;
	};
	if (answer.errors) throw new Error(`OpenSearch could not store the archive: ${JSON.stringify(answer)}`);
};

/**
 * Deletes the four indices of the archive with a prefix, each by its name. An index that is not there is left out.
 *
 * @example
 * `await deleteArchive('viewer-test-')` sends `DELETE /viewer-test-ingestion-pages-v1`, and the same for the other
 * three indices.
 */
export const deleteArchive = async (prefix: string) => {
	// Never with a `*`: the prefix of one test file is the start of the prefix of another, as `viewer-test-` is of
	// `viewer-test-search-`.
	await Promise.all(INDICES.map((index) => send('DELETE', `/${prefix}${index}`, undefined, [404])));
};
