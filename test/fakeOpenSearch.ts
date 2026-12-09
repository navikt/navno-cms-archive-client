// A `fetch` that answers the requests of the viewer as OpenSearch answers them, from documents that it has in memory.
//
// It knows the two kinds of request that the reader sends: a document by its id, and a search. A search can have the
// queries `term`, `terms`, `prefix`, `range` with `lt`, `ids` and `bool`, one field to sort by, a size, the fields to
// return, and an aggregation by `terms` with `max` and `min` in it. It throws for anything else, so that a test fails
// when the viewer sends something that this file doesn't answer as OpenSearch does. It finds no words: the search of
// `search.ts` is tested against a real OpenSearch only. The answers have the form that OpenSearch 2.19.6 gave on
// 2026-12-06 and 2026-12-07, and `test/opensearch/` runs the same tests of the reader against a real OpenSearch.
//
// The archive has its indices with `dynamic: false`: a field that the ingester doesn't list is stored in the document
// and is not indexed. OpenSearch then finds nothing by that field, and returns nothing for it from the index. The
// fields below are the indexed ones, from `src/ingest/openSearchSink.ts` in navno-cms-archive-ingestion.
import type { Document, Documents } from './sampleArchive.ts';

const INDEXED: Record<string, { values: string[]; dates: string[]; text: string[] }> = {
	'ingestion-pages-v1': {
		values: ['key', 'number', 'status', 'lastSeenUrl'],
		dates: ['capturedAt', 'checkedAt'],
		text: ['title'],
	},
	'ingestion-snapshots-v1': {
		// prettier-ignore
		values: [
			'key', 'number', 'status', 'cause', 'url', 'location', 'hash', 'lang', 'rawHtmlObject', 'version.id',
			'meta.contentId', 'meta.layer', 'meta.type', 'meta.articleType', 'meta.path',
			'files.id', 'files.url', 'links.href',
		],
		dates: ['capturedAt'],
		text: ['title', 'text'],
	},
	'ingestion-files-v1': {
		values: ['id', 'sha256', 'name', 'mediaType', 'size', 'url'],
		dates: ['storedAt'],
		text: [],
	},
	'ingestion-state-v1': { values: [], dates: ['requestedAt'], text: [] },
};

/** A request that the fake has received. */
export type FakeRequest = {
	method: string;
	path: string;
	body?: unknown;
	authorization: string | null;
	contentType: string | null;
};

// Reads the values of a field of a document by its name in OpenSearch, where a dot goes into an object. A field in a
// list of objects has one value for each object, as OpenSearch indexes it. A field that the document doesn't have has
// no values.
//
// `valuesOf({ version: { id: 'a' } }, 'version.id')` → `['a']`
//
// `valuesOf({ links: [{ href: 'x' }, { href: 'y' }] }, 'links.href')` → `['x', 'y']`
const valuesOf = (document: Document, field: string): unknown[] =>
	field
		.split('.')
		.reduce<unknown[]>(
			(values, part) =>
				values.flatMap((value) => {
					const inner = (value as Document | undefined)?.[part];
					return Array.isArray(inner) ? (inner as unknown[]) : [inner];
				}),
			[document]
		)
		.filter((value) => value !== undefined);

const json = (body: unknown, status = 200) =>
	new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json; charset=UTF-8' } });

// A query of a search, such as `{ term: { key: 'aaaa:no' } }`
type Query = Record<string, unknown>;

// An aggregation of a search, such as `{ terms: { field: 'key', size: 10 }, aggs: { … } }`
type Aggregation = {
	terms?: { field: string; size?: number };
	max?: { field: string };
	min?: { field: string };
	aggs?: Record<string, Aggregation>;
};

type Body = {
	size?: number;
	query?: Query;
	sort?: Record<string, 'asc' | 'desc'>[];
	_source?: false | string[];
	docvalue_fields?: string[];
	aggs?: Record<string, Aggregation>;
};

// Returns the one name and the one value of an object such as `{ term: { key: 'a' } }`, and throws for another form.
//
// `onlyEntryOf({ term: { key: 'a' } }, 'query')` → `['term', { key: 'a' }]`
const onlyEntryOf = (object: unknown, what: string): [string, unknown] => {
	const entries = Object.entries(object as Record<string, unknown>);
	const [entry] = entries;
	if (entries.length !== 1 || entry === undefined) {
		throw new Error(`The fake OpenSearch doesn't know the ${what} ${JSON.stringify(object)}`);
	}
	return entry;
};

/**
 * Makes a `fetch` that answers from the documents it is given, as OpenSearch would.
 *
 * @example
 * ```ts
 * const openSearch = fakeOpenSearch(sampleDocuments());
 * const response = await openSearch.fetch('http://opensearch.test/ingestion-state-v1/_doc/stylesheet');
 * (await response.json())._source; // { css: '…' }
 * openSearch.requests;
 * // [{ method: 'GET', path: '/ingestion-state-v1/_doc/stylesheet', authorization: null, contentType: null }]
 * ```
 *
 * @param documents For each index, the documents by their ids
 * @param indexPrefix What the name of each index starts with, before `ingestion-`
 */
export const fakeOpenSearch = (documents: Documents, indexPrefix = '') => {
	const requests: FakeRequest[] = [];
	let failure: number | undefined;

	const read = (index: string, id: string) => {
		const source = documents[index]?.[id];
		return source === undefined
			? json({ _index: index, _id: id, found: false }, 404)
			: json({ _index: index, _id: id, _version: 1, _seq_no: 0, _primary_term: 1, found: true, _source: source });
	};

	const search = (index: string, body: Body) => {
		const inIndex = documents[index];
		if (inIndex === undefined) {
			return json(
				{ error: { type: 'index_not_found_exception', reason: `no such index [${index}]` }, status: 404 },
				404
			);
		}
		const unknown = Object.keys(body).filter(
			(name) => !['size', 'query', 'sort', '_source', 'docvalue_fields', 'aggs'].includes(name)
		);
		if (unknown.length > 0) throw new Error(`The fake OpenSearch doesn't know ${unknown.join(', ')} in a search`);

		const { values, dates, text } = INDEXED[index.slice(indexPrefix.length)] ?? { values: [], dates: [], text: [] };
		const isIndexed = (field: string) => values.includes(field) || dates.includes(field);
		// OpenSearch finds nothing by a field that is not indexed
		const indexedValuesOf = (document: Document, field: string) => (isIndexed(field) ? valuesOf(document, field) : []);

		// Whether a document matches a query. In a `bool`, a document has to match every `filter` and no `must_not`, and
		// as many of `should` as `minimum_should_match` says. Without it, that is none when the `bool` has a `filter`,
		// and one otherwise.
		const matches = (id: string, document: Document, query: Query): boolean => {
			const [kind, clause] = onlyEntryOf(query, 'query');
			if (kind === 'bool') {
				const {
					filter = [],
					should = [],
					must_not: mustNot = [],
					minimum_should_match: minimumShould,
					...rest
				} = clause as { filter?: Query[]; should?: Query[]; must_not?: Query[]; minimum_should_match?: number };
				if (Object.keys(rest).length > 0)
					throw new Error(`The fake OpenSearch doesn't know ${Object.keys(rest).join(', ')} in a bool`);
				const shouldMatch = should.filter((inner) => matches(id, document, inner)).length;
				return (
					filter.every((inner) => matches(id, document, inner)) &&
					!mustNot.some((inner) => matches(id, document, inner)) &&
					shouldMatch >= (minimumShould ?? (filter.length > 0 || should.length === 0 ? 0 : 1))
				);
			}
			if (kind === 'ids') return (clause as { values: string[] }).values.includes(id);
			const [field, value] = onlyEntryOf(clause, kind);
			const found = indexedValuesOf(document, field);
			if (kind === 'term') return found.includes(value);
			if (kind === 'terms') return found.some((each) => (value as unknown[]).includes(each));
			if (kind === 'prefix') return found.some((each) => typeof each === 'string' && each.startsWith(String(value)));
			if (kind === 'range') {
				const [bound, limit] = onlyEntryOf(value, 'range');
				if (bound !== 'lt' || !dates.includes(field)) {
					throw new Error(`The fake OpenSearch doesn't know a range with ${bound} on ${field}`);
				}
				return found.some((each) => Date.parse(String(each)) < Date.parse(String(limit)));
			}
			throw new Error(`The fake OpenSearch doesn't know the query ${kind}`);
		};

		const [sortBy] = Object.entries(body.sort?.[0] ?? {});
		if (sortBy && !isIndexed(sortBy[0])) throw new Error(`OpenSearch answers 400 for a sort on ${sortBy[0]}`);
		const sortValueOf = (document: Document) => valuesOf(document, sortBy?.[0] ?? '')[0];
		const compare = (a: Document, b: Document) => {
			if (!sortBy) return 0;
			const [first, second] = [sortValueOf(a), sortValueOf(b)];
			const order = typeof first === 'number' ? first - Number(second) : String(first).localeCompare(String(second));
			return sortBy[1] === 'desc' ? -order : order;
		};

		// Aggregates the documents. A `terms` aggregation has one bucket for each value of its field, the most documents
		// first and then by value, and a document with several values is in several buckets. A `max` or a `min` of a date
		// has the time in milliseconds as `value`, and as text in `value_as_string`.
		const aggregate = (found: Document[], aggs: Record<string, Aggregation>): Record<string, unknown> =>
			Object.fromEntries(
				Object.entries(aggs).map(([name, { aggs: inner, ...aggregation }]) => {
					const [kind, { field, size = 10 }] = onlyEntryOf(aggregation, 'aggregation') as [
						string,
						{ field: string; size?: number },
					];
					if (text.includes(field))
						throw new Error(`OpenSearch answers 400 for an aggregation of the text field ${field}`);
					if (kind === 'terms') {
						const byValue = new Map<unknown, Document[]>();
						for (const document of found) {
							for (const value of new Set(indexedValuesOf(document, field))) {
								byValue.set(value, [...(byValue.get(value) ?? []), document]);
							}
						}
						const buckets = [...byValue]
							.toSorted(([a, inA], [b, inB]) => inB.length - inA.length || String(a).localeCompare(String(b)))
							.slice(0, size)
							.map(([key, inBucket]) =>
								Object.assign({ key, doc_count: inBucket.length }, aggregate(inBucket, inner ?? {}))
							);
						return [name, { doc_count_error_upper_bound: 0, sum_other_doc_count: 0, buckets }];
					}
					if (kind === 'max' || kind === 'min') {
						const isDate = dates.includes(field);
						const numbers = found
							.flatMap((document) => indexedValuesOf(document, field))
							.map((value) => (isDate ? Date.parse(String(value)) : Number(value)));
						if (numbers.length === 0) return [name, { value: null }];
						const value = kind === 'max' ? Math.max(...numbers) : Math.min(...numbers);
						return [name, isDate ? { value, value_as_string: new Date(value).toISOString() } : { value }];
					}
					throw new Error(`The fake OpenSearch doesn't know the aggregation ${kind}`);
				})
			);

		// Every search that the tests send to the fake has a query. The one search without a query, the list of the
		// first 100 pages, was removed with the search screens.
		const { query } = body;
		if (query === undefined) throw new Error("The fake OpenSearch doesn't know a search without a query");
		const found = Object.entries(inIndex).filter(([id, document]) => matches(id, document, query));
		for (const field of body.docvalue_fields ?? []) {
			if (text.includes(field)) throw new Error(`OpenSearch answers 400 for the doc values of the text field ${field}`);
		}
		const hits = found
			.toSorted(([, a], [, b]) => compare(a, b))
			.slice(0, body.size ?? 10)
			.map(([id, document]) => {
				const source =
					body._source === undefined
						? document
						: body._source &&
							Object.fromEntries(
								body._source.filter((field) => field in document).map((field) => [field, document[field]])
							);
				const fields = Object.fromEntries(
					(body.docvalue_fields ?? [])
						.map((field) => [field, indexedValuesOf(document, field)] as const)
						.filter(([, each]) => each.length > 0)
				);
				const hit: Record<string, unknown> = { _index: index, _id: id, _score: null };
				if (source !== false) hit._source = source;
				if (body.docvalue_fields) hit.fields = fields;
				// OpenSearch returns the value that a hit was sorted by, and a time as milliseconds
				if (sortBy) {
					const sortValue = sortValueOf(document);
					hit.sort = [dates.includes(sortBy[0]) ? Date.parse(String(sortValue)) : sortValue];
				}
				return hit;
			});
		return json({
			took: 1,
			timed_out: false,
			_shards: { total: 1, successful: 1, skipped: 0, failed: 0 },
			hits: { total: { value: found.length, relation: 'eq' }, max_score: null, hits },
			...(body.aggs === undefined
				? {}
				: {
						aggregations: aggregate(
							found.map(([, document]) => document),
							body.aggs
						),
					}),
		});
	};

	const fetch: typeof globalThis.fetch = async (input, init) => {
		const url = new URL(input instanceof Request ? input.url : input);
		const method = init?.method ?? 'GET';
		const body = typeof init?.body === 'string' ? (JSON.parse(init.body) as Body) : undefined;
		requests.push({
			method,
			path: url.pathname,
			...(body === undefined ? {} : { body }),
			authorization: new Headers(init?.headers).get('authorization'),
			contentType: new Headers(init?.headers).get('content-type'),
		});
		if (failure !== undefined)
			return json({ error: { type: 'exception', reason: 'Asked to fail' }, status: failure }, failure);

		const [, index = '', action, id] = url.pathname.split('/').map(decodeURIComponent);
		if (method === 'GET' && action === '_doc' && id !== undefined) return read(index, id);
		if (method === 'POST' && action === '_search') return search(index, body ?? {});
		throw new Error(`The fake OpenSearch doesn't know ${method} ${url.pathname}`);
	};

	return {
		fetch,
		/** The requests that the fake has received, the oldest first */
		requests,
		/** Makes every request fail with this status, until it is called with undefined */
		failWith: (status: number | undefined) => {
			failure = status;
		},
	};
};
