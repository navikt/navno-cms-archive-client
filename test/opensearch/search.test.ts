// node:test's test() returns a promise the runner tracks itself
/* oxlint-disable typescript/no-floating-promises */
// The tests of the search, against a real OpenSearch: the one that OPEN_SEARCH_URI names. `pnpm test:opensearch` runs
// them against the OpenSearch on this machine. `pnpm test` doesn't run them.
//
// The tests store the archive of `searchArchive.ts` in four indices of their own, with the prefix
// `viewer-test-search-`, and an archive of twelve pages that are all on the site with the prefix
// `viewer-test-search-small-`. They delete those indices when they are done. `pnpm seed` has to have run first: each
// index is made with the mapping of the archive in the same OpenSearch.
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { createOpenSearch, documentId } from '../../src/openSearch.ts';
import { createSearch, type PeriodFilter, type SearchHit, type SearchQuery } from '../../src/search.ts';
import { deleteArchive, openSearchOptions, storeArchive } from './setUp.ts';
import {
	DEFAULT_TYPE,
	KEYS,
	MIDNIGHT_KEYS,
	PERIOD_KEYS,
	QUARTERLY_KEYS,
	quarterlyDocuments,
	SAME_TIME_KEYS,
	searchDocuments,
	THREE_IN_PERIOD_KEY,
} from './searchArchive.ts';

const PREFIX = 'viewer-test-search-';
const SMALL_PREFIX = 'viewer-test-search-small-';

// An answer of OpenSearch as JSON
type Answer = Record<string, Record<string, Record<string, number>>>;

// Makes the search of an archive, and records the requests it sends to OpenSearch: the path of each in `requests`, and
// its filter path and its body in `bodies`. `change` changes the answer to a request whose filter path has `answering`
// in it, as OpenSearch would answer for an archive larger than the one of the tests, and its status when it has one.
const setUp = ({
	prefix = PREFIX,
	periodFilter,
	change,
}: {
	prefix?: string;
	periodFilter?: PeriodFilter;
	change?: { answering: string; answer?: (answer: Answer) => void; status?: number };
} = {}) => {
	const requests: string[] = [];
	const bodies: { filterPath: string; body: unknown }[] = [];
	const fetch: typeof globalThis.fetch = async (input, init) => {
		const url = new URL(input instanceof Request ? input.url : input);
		requests.push(url.pathname);
		bodies.push({
			filterPath: url.searchParams.get('filter_path') ?? '',
			body: typeof init?.body === 'string' ? (JSON.parse(init.body) as unknown) : undefined,
		});
		const response = await globalThis.fetch(input, init);
		if (!change || !(url.searchParams.get('filter_path') ?? '').includes(change.answering)) return response;
		const answer = (await response.json()) as Answer;
		change.answer?.(answer);
		return Response.json(answer, { status: change.status ?? response.status });
	};
	const openSearch = createOpenSearch({ ...openSearchOptions, indexPrefix: prefix, fetch });
	return { ...createSearch(openSearch, periodFilter ? { periodFilter } : {}), requests, bodies };
};

// Searches the archive of the tests, and returns the result
const search = (query: SearchQuery, periodFilter?: PeriodFilter) => setUp({ periodFilter }).search(query);

// Searches, and returns the keys of the hits in their order
const keysOf = async (query: SearchQuery, periodFilter?: PeriodFilter) =>
	(await search(query, periodFilter)).hits.map((hit) => hit.key);

// Searches, and returns the keys of the hits in the order of the keys
const sortedKeysOf = async (query: SearchQuery, periodFilter?: PeriodFilter) =>
	(await keysOf(query, periodFilter)).sort();

// Searches, and returns the one hit for a page
const hitOf = async (query: SearchQuery, key: string): Promise<SearchHit> => {
	const hit = (await search(query)).hits.find((each) => each.key === key);
	assert.ok(hit, `No hit for ${key}`);
	return hit;
};

// The text of the marked parts of the excerpt of a hit
const markedOf = (hit: SearchHit) =>
	hit.excerpt.flatMap((parts) => parts.filter((part) => part.marked).map((part) => part.text));

const sorted = (keys: string[]) => [...keys].sort();

// The two paths of a page of hits: the search, and the request for the versions that match on its pages
const SEARCH_AND_VERSIONS = [`/${PREFIX}ingestion-snapshots-v1/_search`, `/${PREFIX}ingestion-snapshots-v1/_search`];

// The clauses of the filter of the request for the versions that match, from the bodies that `setUp()` recorded
const versionsFilterOf = (bodies: { filterPath: string; body: unknown }[]) => {
	const request = bodies.find((each) => each.filterPath.includes('aggregations.matching'));
	assert.ok(request, 'No request for the versions that match');
	return (request.body as { query: { bool: { filter: Record<string, unknown>[] } } }).query.bool.filter;
};

before(async () => {
	await Promise.all([storeArchive(PREFIX, searchDocuments()), storeArchive(SMALL_PREFIX, quarterlyDocuments())]);
});

after(() => Promise.all([deleteArchive(PREFIX), deleteArchive(SMALL_PREFIX)]));

describe('the words', () => {
	test('finds a version that has the word', async () => {
		const result = await search({ text: 'ventetiden' });

		assert.deepEqual(
			result.hits.map((hit) => ({ key: hit.key, number: hit.version.number, matching: hit.matchingVersions })),
			[{ key: KEYS.dagpenger, number: 1, matching: 1 }]
		);
	});

	test('finds a version that has the word in another form', async () => {
		// The first and the third version have `dagpenger`, and the second has `Dagpengene`
		const [dagpengene] = (await search({ text: 'dagpengene' })).hits;
		const [dagpenger] = (await search({ text: 'dagpenger' })).hits;

		assert.equal(dagpengene?.matchingVersions, 3);
		assert.equal(dagpenger?.matchingVersions, 3);
	});

	test('finds one of the most common words, which the Norwegian copy leaves out', async () => {
		assert.deepEqual(await keysOf({ text: 'ved' }), [KEYS.common]);
	});

	test('finds only the versions that have every word', async () => {
		const [hit] = (await search({ text: 'dagpenger ventetiden' })).hits;

		assert.deepEqual([hit?.version.number, hit?.matchingVersions], [1, 1]);
		assert.deepEqual(await keysOf({ text: 'ventetiden kontaktskjema' }), []);
	});

	test('finds a word that is only in the title', async () => {
		assert.ok((await keysOf({ text: 'kontaktskjema' })).includes(KEYS.titleOnly));
	});

	test('takes a word with a hyphen as all of its parts, also when one is one of the most common words', async () => {
		assert.deepEqual(await keysOf({ text: 'e-post' }), [KEYS.email]);
		assert.deepEqual(await sortedKeysOf({ text: 'post' }), sorted([KEYS.email, KEYS.post]));
		// The Norwegian copy leaves out `ikke`, so there the word was only `vestlige`
		assert.deepEqual(await keysOf({ text: 'ikke-vestlige' }), [KEYS.notWestern]);
		assert.deepEqual(await keysOf({ text: 'ikke\u2013vestlige' }), [KEYS.notWestern]);
		assert.deepEqual(await sortedKeysOf({ text: 'vestlige' }), sorted([KEYS.notWestern, KEYS.western]));
	});

	test('takes a word with any other sign that OpenSearch splits at as all of its parts', async () => {
		// The Norwegian copy leaves out `ikke`, so there `ikke+vestlige` as one word was only `vestlige`
		assert.deepEqual(await keysOf({ text: 'ikke+vestlige' }), [KEYS.notWestern]);
		assert.deepEqual(await keysOf({ text: 'ikke,vestlige' }), [KEYS.notWestern]);
		assert.deepEqual(await keysOf({ text: '(ikke)vestlige' }), [KEYS.notWestern]);
	});

	test('finds a word that is typed with a letter and a combining mark, as the text has it as one letter', async () => {
		// `a` and the combining ring above, as macOS writes a file name
		assert.deepEqual(await keysOf({ text: 'pa\u030Ameldingsfrist' }), [KEYS.composed]);
		assert.deepEqual(await keysOf({ text: '"pa\u030Ameldingsfrist er"' }), [KEYS.composed]);
	});

	test('takes a word with a slash as all of its parts', async () => {
		// The Norwegian copy leaves out `ja`
		assert.deepEqual(await keysOf({ text: 'ja/nei' }), [KEYS.yesNo]);
		assert.deepEqual(await sortedKeysOf({ text: 'nei' }), sorted([KEYS.yesNo, KEYS.no]));
	});

	test('finds a word that is typed with a soft hyphen or a zero-width space in it', async () => {
		assert.deepEqual(await keysOf({ text: 'arbeids\u00ADevne' }), [KEYS.bothForms]);
		assert.deepEqual(await keysOf({ text: 'arbeids\u200Bevne' }), [KEYS.bothForms]);
	});

	test('finds a word that is only in the title in another form', async () => {
		// Only the Norwegian copy of the title has `barnetrygd`: the title has `barnetrygden`
		assert.deepEqual(await keysOf({ text: 'barnetrygd' }), [KEYS.titleOtherForm]);
	});

	test('finds one of the most common words when it is only in the title', async () => {
		// The Norwegian copy of the title leaves out `korleis`
		assert.deepEqual(await keysOf({ text: 'korleis' }), [KEYS.titleCommonWord]);
	});

	test('finds a title as it is pasted, with a sign between two of its words', async () => {
		const result = await search({ text: 'Dagpenger - nav.no' });

		assert.deepEqual(
			result.hits.map((hit) => [hit.key, hit.matchingVersions]),
			[[KEYS.dagpenger, 3]]
		);
	});

	test('finds every version that is a page for a text without words', async () => {
		const documents = searchDocuments();
		const snapshots = Object.values(documents['ingestion-snapshots-v1']);
		const pageKeys = new Set(snapshots.filter((each) => each.status === 'page').map((each) => each.key));

		const texts = ['', '  ', '?', '""'];
		const results = await Promise.all(texts.map((text) => search({ text })));

		assert.deepEqual(
			results.map((result) => result.matchingPages),
			texts.map(() => pageKeys.size)
		);
		// The page was removed in its second snapshot, and it is not counted
		const removed = await hitOf({ text: '', urlPrefix: '/side-008-no' }, KEYS.removed);
		assert.equal(removed.matchingVersions, 1);
	});

	test('reads AND and * as text', async () => {
		assert.deepEqual(await keysOf({ text: 'dagpenger AND ventetiden' }), []);
		// As a wildcard, `vente*` would find `ventetiden`
		assert.deepEqual(await keysOf({ text: 'vente*' }), []);
	});
});

describe('the phrases', () => {
	test('finds a phrase only where the words are next to each other', async () => {
		assert.deepEqual(await keysOf({ text: '"rett til"' }), [KEYS.dagpenger]);
		assert.deepEqual(await sortedKeysOf({ text: 'rett til' }), sorted([KEYS.dagpenger, KEYS.apart]));
	});

	test('finds a phrase only in the form that was typed', async () => {
		assert.deepEqual(await keysOf({ text: '"dagpengene blir"' }), [KEYS.dagpenger]);
		assert.deepEqual(await keysOf({ text: '"dagpenger blir"' }), []);
	});

	test('finds a phrase with one of the most common words', async () => {
		assert.deepEqual(await keysOf({ text: '"ved sykdom"' }), [KEYS.common]);
	});

	test('finds a phrase that is only in the title', async () => {
		assert.deepEqual(await keysOf({ text: '"skjema for flytting"' }), [KEYS.titlePhrase]);
	});

	test('finds a single word in quotes in that form only', async () => {
		const [hit] = (await search({ text: '"dagpengene"' })).hits;

		assert.deepEqual([hit?.version.number, hit?.matchingVersions], [2, 1]);
	});

	test('finds only the versions that have every phrase', async () => {
		// The first version of the page has the first phrase, and not the second
		const [hit] = (await search({ text: '"mister jobben" "rett til"' })).hits;

		assert.deepEqual([hit?.key, hit?.version.number, hit?.matchingVersions], [KEYS.dagpenger, 3, 1]);
	});

	test('finds a version that has both a word and a phrase', async () => {
		const [hit] = (await search({ text: 'opplæring "rett til"' })).hits;

		assert.deepEqual([hit?.key, hit?.version.number], [KEYS.dagpenger, 3]);
		assert.deepEqual(await keysOf({ text: 'ventetiden "rett til"' }), []);
	});
});

describe('one hit for each page', () => {
	test('has one hit for a page with several versions that match', async () => {
		assert.deepEqual(await keysOf({ text: 'dagpengene' }), [KEYS.dagpenger]);
		// The two versions are at two URLs
		assert.deepEqual(await keysOf({ text: 'flyttetside' }), [KEYS.twoUrls]);
	});

	test('counts the pages, and not the versions', async () => {
		assert.equal((await search({ text: 'dagpengene' })).matchingPages, 1);
		assert.equal((await search({ text: 'flyttetside' })).matchingPages, 1);
		assert.equal((await search({ text: 'kvartalstall' })).matchingPages, 12);
	});

	test('shows the newest version that matches, with each sorting', async () => {
		const sorts = ['best', 'newest', 'oldest'] as const;
		const results = await Promise.all(sorts.map((sort) => search({ text: 'dagpengene', sort })));

		assert.deepEqual(
			results.map((result) => result.hits[0]?.version),
			sorts.map(() => ({ number: 3, capturedAt: '2023-01-10T09:00:00.000Z' }))
		);
	});

	test("shows an older version when the newest one doesn't match", async () => {
		const [hit] = (await search({ text: 'ventetiden' })).hits;

		assert.deepEqual(hit?.version, {
			number: 1,
			capturedAt: '2021-01-10T09:00:00.000Z',
			until: '2022-01-10T09:00:00.000Z',
		});
	});

	test('has no end for a shown version that is the newest snapshot of the page', async () => {
		const [hit] = (await search({ text: 'dagpengene' })).hits;

		assert.equal(hit?.version.until, undefined);
	});

	test('has how many versions match, and the time of the oldest of them', async () => {
		const hit = (await search({ text: 'jobben' })).hits.find((each) => each.key === KEYS.dagpenger);

		assert.deepEqual([hit?.matchingVersions, hit?.firstMatchAt], [2, '2021-01-10T09:00:00.000Z']);
	});
});

describe('the sortings', () => {
	test('sorts by best match when no sorting is given', async () => {
		// The page with the word in its title is the older one, so the order is not by time
		assert.deepEqual(await keysOf({ text: 'kontaktskjema' }), [KEYS.titleOnly, KEYS.contact]);
	});

	test('sorts the pages that match as well by the newest version, when the search has no words', async () => {
		// The twelve pages with `kvartalstall` have URLs that start with this, and one version each
		assert.deepEqual(await keysOf({ text: '', urlPrefix: '/side-10' }), QUARTERLY_KEYS.toReversed().slice(0, 10));
	});

	test('sorts pages with versions from the same time by their keys, with each sorting', async () => {
		const sorts = ['best', 'newest', 'oldest'] as const;
		const results = await Promise.all(sorts.map((sort) => keysOf({ text: 'samtidig', sort })));

		assert.deepEqual(
			results,
			sorts.map(() => SAME_TIME_KEYS)
		);
	});

	test('sorts by the newest version that matches, the newest first', async () => {
		assert.deepEqual(await keysOf({ text: 'kontaktskjema', sort: 'newest' }), [KEYS.contact, KEYS.titleOnly]);
		// `dagpenger` has `jobben` in 2021 and 2023, and the other page in 2022
		assert.deepEqual(await keysOf({ text: 'jobben', sort: 'newest' }), [KEYS.dagpenger, KEYS.job]);
		assert.deepEqual(await keysOf({ text: 'kvartalstall', sort: 'newest' }), QUARTERLY_KEYS.toReversed().slice(0, 10));
	});

	test('sorts by the oldest version that matches, the oldest first', async () => {
		assert.deepEqual(await keysOf({ text: 'jobben', sort: 'oldest' }), [KEYS.dagpenger, KEYS.job]);
		assert.deepEqual(await keysOf({ text: 'kvartalstall', sort: 'oldest' }), QUARTERLY_KEYS.slice(0, 10));
	});
});

describe('the excerpt', () => {
	test('marks the form of the word that is in the text', async () => {
		// The newest version that matches has `dagpenger`, and not `dagpengene`
		const [hit] = (await search({ text: 'dagpengene' })).hits;

		assert.deepEqual(hit && markedOf(hit), ['Dagpenger', 'dagpenger']);
	});

	test('marks every form of the word in the text, and not only the form that was typed', async () => {
		const [hit] = (await search({ text: 'arbeidsevne' })).hits;

		assert.deepEqual(hit && markedOf(hit), ['arbeidsevne', 'Arbeidsevnen']);
	});

	test('marks a phrase in the text itself', async () => {
		const [hit] = (await search({ text: '"rett til"' })).hits;

		assert.deepEqual(hit && markedOf(hit), ['rett', 'til']);
		// The Norwegian copy marks the word and not the phrase, so the excerpt is from the text itself
		const [withWord] = (await search({ text: 'opplæring "rett til"' })).hits;
		assert.deepEqual(withWord && markedOf(withWord), ['rett', 'til', 'opplæring']);
	});

	test('has at most two fragments', async () => {
		// The page has the word five times, each in a fragment of its own
		const [hit] = (await search({ text: 'fravær' })).hits;

		assert.equal(hit?.excerpt.length, 2);
		assert.deepEqual(hit && markedOf(hit), ['fravær', 'fravær']);
	});

	test('has the start of the text when the words are only in the title', async () => {
		const hit = await hitOf({ text: 'kontaktskjema' }, KEYS.titleOnly);

		assert.deepEqual(hit.excerpt, [[{ text: 'Skriv til oss Send en melding.', marked: false }]]);
	});

	test('answers when a text is longer than OpenSearch analyzes for an excerpt', async () => {
		const [hit] = (await search({ text: 'begynnelsesord' })).hits;

		assert.equal(hit?.key, KEYS.long);
		assert.deepEqual(markedOf(hit), ['begynnelsesord']);
	});

	test('has the start of the text when the word is only after the part that is analyzed', async () => {
		const [hit] = (await search({ text: 'sluttord' })).hits;

		assert.equal(hit?.key, KEYS.long);
		assert.equal(hit.excerpt.length, 1);
		assert.deepEqual(markedOf(hit), []);
		const start = hit.excerpt[0]?.[0]?.text ?? '';
		assert.match(start, /^begynnelsesord fyll fyll /u);
		// 200 characters, to the end of the word: 204 on 2026-12-07
		assert.ok(start.length >= 200 && start.length <= 205, String(start.length));
	});

	test('has fragments of about 160 characters', async () => {
		const [hit] = (await search({ text: 'fragmentord' })).hits;
		const fragment = hit?.excerpt[0]?.map((part) => part.text).join('') ?? '';

		assert.equal(hit?.key, KEYS.longSentence);
		// 160 characters, to the end of the word: 161 on 2026-12-07
		assert.ok(fragment.length >= 160 && fragment.length <= 165, String(fragment.length));
		assert.match(fragment, /^fragmentord fyll /u);
	});
});

describe('the paging', () => {
	test('has ten hits on a page, and the rest on the next', async () => {
		const first = await keysOf({ text: 'kvartalstall', page: 1 });
		const second = await keysOf({ text: 'kvartalstall', page: 2 });

		assert.equal(first.length, 10);
		assert.equal(second.length, 2);
		assert.deepEqual(sorted([...first, ...second]), sorted(QUARTERLY_KEYS));
	});

	test('has the last page of hits', async () => {
		assert.equal((await search({ text: 'kvartalstall' })).lastPage, 2);
		assert.equal((await search({ text: 'finnesikke' })).lastPage, 1);
	});

	test('has no hits and the count for a page after the last', async () => {
		const result = await search({ text: 'kvartalstall', page: 3 });

		assert.deepEqual(result, { matchingPages: 12, hits: [], page: 3, lastPage: 2 });
	});

	test('asks for no hits past the first 10 000', async () => {
		const result = await search({ text: 'kvartalstall', page: 1001 });

		assert.deepEqual(result, { matchingPages: 12, hits: [], page: 1001, lastPage: 2 });
	});

	test('takes a page that is not a whole number above zero as the first', async () => {
		const first = await keysOf({ text: 'kvartalstall', sort: 'oldest' });
		const pages = [0, -1, 1.5, Number.NaN];
		const results = await Promise.all(pages.map((page) => search({ text: 'kvartalstall', sort: 'oldest', page })));

		assert.deepEqual(
			results.map((result) => [result.page, result.hits.map((hit) => hit.key)]),
			pages.map(() => [1, first])
		);
	});
});

describe('what a hit shows', () => {
	test('has the title, the URL, the type and the language of the shown version', async () => {
		const hit = await hitOf({ text: 'stønad' }, KEYS.english);

		assert.deepEqual(
			[hit.title, hit.url, hit.type, hit.lang],
			['Benefits - nav.no', 'https://www.nav.no/en/benefits', 'no.nav.navno:main-article', 'en']
		);
	});

	test('has the status of the page today: on the site, removed with the time, and a redirect with the time and where to', async () => {
		const result = await search({ text: 'søknadsfrist' });
		const todayOf = (key: string) => result.hits.find((hit) => hit.key === key)?.today;

		assert.deepEqual(todayOf(KEYS.onSite), {
			status: 'page',
			number: 1,
			capturedAt: '2024-05-01T09:00:00.000Z',
			lastSeenUrl: 'https://www.nav.no/side-00a-no',
		});
		assert.deepEqual(todayOf(KEYS.removed), {
			status: 'gone',
			number: 2,
			capturedAt: '2022-09-01T06:00:00.000Z',
			lastSeenUrl: 'https://www.nav.no/side-008-no',
		});
		assert.deepEqual(todayOf(KEYS.moved), {
			status: 'redirect',
			number: 2,
			capturedAt: '2025-02-03T08:00:00.000Z',
			lastSeenUrl: 'https://www.nav.no/nn/hjelpemiddel',
			location: 'https://www.nav.no/hjelpemidler/nn',
		});
	});

	test('has the number of the newest snapshot of the page', async () => {
		const [hit] = (await search({ text: 'ventetiden' })).hits;

		assert.deepEqual([hit?.version.number, hit?.today?.number], [1, 3]);
	});

	test('has a hit without the page today when the page has no document', async () => {
		const [hit] = (await search({ text: 'foreldreløs' })).hits;

		assert.equal(hit?.key, KEYS.noDocument);
		assert.ok(!('today' in hit));
		assert.equal(hit.version.number, 1);
	});

	test('has a hit of a version without a title, a type, a language and a text, without those keys', async () => {
		const { hits } = await search({ text: '', urlPrefix: 'https://www.nav.no/uten-felt' });

		assert.deepEqual(hits, [
			{
				key: KEYS.bare,
				url: 'https://www.nav.no/uten-felt',
				version: { number: 1, capturedAt: '2025-09-05T09:00:00.000Z' },
				excerpt: [],
				matchingVersions: 1,
				firstMatchAt: '2025-09-05T09:00:00.000Z',
				today: {
					status: 'page',
					number: 1,
					capturedAt: '2025-09-05T09:00:00.000Z',
					lastSeenUrl: 'https://www.nav.no/uten-felt',
				},
			},
		]);
	});

	test('sends three requests for a page of hits, and one when there are none', async () => {
		const withHits = setUp();
		await withHits.search({ text: 'dagpenger' });
		const withoutHits = setUp();
		await withoutHits.search({ text: 'finnesikke' });

		assert.deepEqual(withHits.requests, [...SEARCH_AND_VERSIONS, '/_mget']);
		assert.deepEqual(withoutHits.requests, [`/${PREFIX}ingestion-snapshots-v1/_search`]);
	});

	test('keeps the order of the sorting when a page later in that order has more versions that match', async () => {
		// `typeChanged` has two versions with `stønad`, and the others one each. Its oldest version is the newest of the four.
		const result = await search({ text: 'stønad', sort: 'oldest' });

		assert.deepEqual(
			result.hits.map((hit) => [hit.key, hit.matchingVersions]),
			[
				[KEYS.moved, 1],
				[KEYS.english, 1],
				[KEYS.table, 1],
				[KEYS.typeChanged, 2],
			]
		);
	});

	test('throws, naming the key, when a page of a hit has no versions that match', async () => {
		const { search: searchWithout } = setUp({
			change: {
				answering: 'aggregations.matching',
				// As OpenSearch answers when no page has a version that matches: the filter path leaves out the empty list,
				// and the objects that are then empty
				answer: (answer) => {
					delete answer.aggregations;
				},
			},
		});

		await assert.rejects(searchWithout({ text: 'ventetiden' }), new RegExp(`The page ${KEYS.dagpenger} is a hit`, 'u'));
	});
});

describe('the filters', () => {
	test('filters on one type of content, and on two', async () => {
		assert.deepEqual(
			await sortedKeysOf({ text: 'stønad', types: ['no.nav.navno:main-article'] }),
			sorted([KEYS.english, KEYS.typeChanged])
		);
		assert.deepEqual(
			await sortedKeysOf({ text: 'stønad', types: ['no.nav.navno:main-article', 'no.nav.navno:large-table'] }),
			sorted([KEYS.english, KEYS.typeChanged, KEYS.table])
		);
	});

	test('filters on the language', async () => {
		assert.deepEqual(await keysOf({ text: 'stønad', languages: ['nn'] }), [KEYS.moved]);
		assert.deepEqual(
			await sortedKeysOf({ text: 'stønad', languages: ['nn', 'en'] }),
			sorted([KEYS.moved, KEYS.english])
		);
	});

	test('filters on what the URL starts with, as the user types it', async () => {
		assert.deepEqual(await keysOf({ text: 'stønad', urlPrefix: 'www.nav.no/no/' }), [KEYS.table]);
		assert.deepEqual(await keysOf({ text: 'stønad', urlPrefix: '/en/' }), [KEYS.english]);
		assert.deepEqual(await keysOf({ text: 'stønad', urlPrefix: 'www.nav.no/no/s' }), [KEYS.table]);
		assert.deepEqual(await keysOf({ text: 'stønad', urlPrefix: 'www.nav.no/no/x' }), []);
	});

	test('has no filter for an empty list, and for a URL that is the whole site', async () => {
		const all = await sortedKeysOf({ text: 'stønad' });

		assert.equal(all.length, 4);
		assert.deepEqual(await sortedKeysOf({ text: 'stønad', types: [], languages: [], urlPrefix: '' }), all);
		assert.deepEqual(await sortedKeysOf({ text: 'stønad', urlPrefix: 'www.nav.no/' }), all);
	});

	test('counts only the versions that pass the filters in how many match', async () => {
		const all = await hitOf({ text: 'stønad' }, KEYS.typeChanged);
		const filtered = await hitOf({ text: 'stønad', types: ['no.nav.navno:main-article'] }, KEYS.typeChanged);

		assert.deepEqual([all.matchingVersions, all.version.number], [2, 2]);
		assert.deepEqual(
			[filtered.matchingVersions, filtered.version.number, filtered.firstMatchAt, filtered.type],
			[1, 1, '2024-08-01T09:00:00.000Z', 'no.nav.navno:main-article']
		);
		assert.equal(all.type, DEFAULT_TYPE);
	});
});

describe('the page today', () => {
	test('finds only pages that are on the site now', async () => {
		assert.deepEqual(await keysOf({ text: 'søknadsfrist', statuses: ['page'] }), [KEYS.onSite]);
	});

	test('finds only pages that are removed now', async () => {
		assert.deepEqual(await keysOf({ text: 'søknadsfrist', statuses: ['gone'] }), [KEYS.removed]);
	});

	test('finds pages that are removed or redirect now', async () => {
		assert.deepEqual(
			await sortedKeysOf({ text: 'søknadsfrist', statuses: ['gone', 'redirect'] }),
			sorted([KEYS.removed, KEYS.moved])
		);
	});

	test('asks for no keys when every status is chosen, and when none is', async () => {
		const choices: SearchQuery['statuses'][] = [['page', 'gone', 'redirect'], [], undefined];
		const searches = await Promise.all(
			choices.map(async (statuses) => {
				const { search: searchOnce, requests } = setUp();
				const { hits } = await searchOnce({ text: 'søknadsfrist', ...(statuses ? { statuses } : {}) });
				return { hits: hits.length, requests };
			})
		);

		assert.deepEqual(
			searches,
			choices.map(() => ({ hits: 3, requests: [...SEARCH_AND_VERSIONS, '/_mget'] }))
		);
	});

	test('finds nothing with a filter on the status when the archive has no index of pages', async () => {
		const { search: searchWithout } = setUp({ change: { answering: 'aggregations.keys', status: 404 } });

		assert.equal((await searchWithout({ text: 'søknadsfrist' })).matchingPages, 3);
		assert.deepEqual(await searchWithout({ text: 'søknadsfrist', statuses: ['page'] }), {
			matchingPages: 0,
			hits: [],
			page: 1,
			lastPage: 1,
		});
	});

	test('finds nothing when no page has the status', async () => {
		const { search: searchSmall } = setUp({ prefix: SMALL_PREFIX });

		assert.equal((await searchSmall({ text: '' })).matchingPages, 12);
		assert.deepEqual(await searchSmall({ text: '', statuses: ['gone', 'redirect'] }), {
			matchingPages: 0,
			hits: [],
			page: 1,
			lastPage: 1,
		});
	});
});

// The period from 10 to 20 November 2026 in Norway
const PERIOD = { from: '2026-11-10', to: '2026-11-20' };

// Searches for the pages with `periodeside` in a period, in the way `on-site`
const periodKeys = (query: Omit<SearchQuery, 'text'>) => sortedKeysOf({ text: 'periodeside', ...query }, 'on-site');

describe('the period, in the way on-site', () => {
	test('is the way when none is given', async () => {
		const { search: searchDefault } = setUp();

		assert.deepEqual(
			(await searchDefault({ text: 'periodeside', ...PERIOD })).hits.map((hit) => hit.key).sort(),
			await periodKeys(PERIOD)
		);
	});

	test('finds a version that started before the period and was on the site in it', async () => {
		const hit = (await search({ text: 'periodeside', ...PERIOD }, 'on-site')).hits.find(
			(each) => each.key === PERIOD_KEYS.replacedIn
		);

		assert.deepEqual(hit?.version, {
			number: 1,
			capturedAt: '2026-10-01T08:00:00.000Z',
			until: '2026-11-15T08:00:00.000Z',
		});
	});

	test('finds a version that started in the period', async () => {
		assert.ok((await periodKeys(PERIOD)).includes(PERIOD_KEYS.startedIn));
	});

	test('does not find a version that was replaced before the period started', async () => {
		assert.ok(!(await periodKeys(PERIOD)).includes(PERIOD_KEYS.replacedBefore));
	});

	test('does not find a version that started after the period ended', async () => {
		assert.ok(!(await periodKeys(PERIOD)).includes(PERIOD_KEYS.startedAfter));
	});

	test('does not find a page that was removed before the period started', async () => {
		assert.ok(!(await periodKeys(PERIOD)).includes(PERIOD_KEYS.removedBefore));
	});

	test('takes a snapshot from the moment the period starts as the version that was on the site then', async () => {
		assert.ok(!(await periodKeys(PERIOD)).includes(PERIOD_KEYS.replacedAtStart));
	});

	test('finds the pages that were on the site in the period, and no other', async () => {
		const { replacedIn, startedIn, removedIn, longKey } = PERIOD_KEYS;

		assert.deepEqual(await periodKeys(PERIOD), sorted([replacedIn, startedIn, removedIn, longKey]));
	});

	test('finds every version from before the end when the period has no start, and asks for no ids', async () => {
		const { search: searchOnce, requests } = setUp({ periodFilter: 'on-site' });
		const { hits } = await searchOnce({ text: 'periodeside', to: PERIOD.to });
		const beforeTheEnd = Object.values(PERIOD_KEYS).filter((key) => key !== PERIOD_KEYS.startedAfter);

		assert.deepEqual(hits.map((hit) => hit.key).sort(), sorted(beforeTheEnd));
		assert.deepEqual(requests, [...SEARCH_AND_VERSIONS, '/_mget']);
	});

	test('finds every version from before the end when the period starts before the first snapshot', async () => {
		// No snapshot is from before the start, so OpenSearch answers the request for the newest snapshots without buckets
		const beforeTheEnd = Object.values(PERIOD_KEYS).filter((key) => key !== PERIOD_KEYS.startedAfter);

		assert.deepEqual(await periodKeys({ from: '2000-01-01', to: PERIOD.to }), sorted(beforeTheEnd));
	});

	test('finds what was on the site at the start, and everything after it, when the period has no end', async () => {
		const { replacedIn, startedIn, startedAfter, removedIn, longKey } = PERIOD_KEYS;

		assert.deepEqual(
			await periodKeys({ from: PERIOD.from }),
			sorted([replacedIn, startedIn, startedAfter, removedIn, longKey])
		);
	});

	test('counts only the versions that were on the site in the period, and shows the newest of them', async () => {
		const [hit] = (await search({ text: 'periodetreff', ...PERIOD }, 'on-site')).hits;

		assert.deepEqual(
			[hit?.key, hit?.matchingVersions, hit?.firstMatchAt, hit?.version],
			[
				THREE_IN_PERIOD_KEY,
				2,
				'2026-10-01T08:00:00.000Z',
				{ number: 2, capturedAt: '2026-11-12T08:00:00.000Z', until: '2026-11-25T08:00:00.000Z' },
			]
		);
	});

	test('asks for the versions with only the keys of the hits, and only the ids of their newest snapshots', async () => {
		const { search: searchOnce, bodies } = setUp({ periodFilter: 'on-site' });
		const { hits } = await searchOnce({ text: 'periodeside', ...PERIOD, statuses: ['page', 'gone'] });
		const { replacedIn, startedIn, removedIn, longKey } = PERIOD_KEYS;

		assert.deepEqual(hits.map((hit) => hit.key).sort(), sorted([replacedIn, startedIn, removedIn, longKey]));
		const [, keysClause, , periodClause] = versionsFilterOf(bodies);
		assert.deepEqual(
			sorted((keysClause as { terms: { key: string[] } }).terms.key),
			sorted(hits.map((hit) => hit.key))
		);
		// `startedIn` has no snapshot from before the period
		const { should } = (periodClause as { bool: { should: [unknown, { ids: { values: string[] } }] } }).bool;
		assert.deepEqual(
			sorted(should[1].ids.values),
			sorted([`${replacedIn}:1`, `${removedIn}:1`, `${longKey}:1`].map(documentId))
		);
		// The search itself had the keys of every page that is on the site or removed now
		const pageDocuments = Object.values(searchDocuments()['ingestion-pages-v1']);
		const searchRequest = bodies.find((each) => each.filterPath.includes('byKey'));
		assert.ok(searchRequest);
		const searchFilter = (searchRequest.body as { query: { bool: { filter: { terms: { key: string[] } }[] } } }).query
			.bool.filter;
		assert.equal(
			searchFilter[1]?.terms.key.length,
			pageDocuments.filter((each) => each.status === 'page' || each.status === 'gone').length
		);
	});

	test('finds a version of a page whose key is longer than an id in OpenSearch can be, with the time it was replaced', async () => {
		const hit = (await search({ text: 'periodeside', ...PERIOD }, 'on-site')).hits.find(
			(each) => each.key === PERIOD_KEYS.longKey
		);

		assert.deepEqual(hit?.version, {
			number: 1,
			capturedAt: '2026-10-01T08:00:00.000Z',
			until: '2026-11-25T08:00:00.000Z',
		});
		assert.equal(hit.today?.number, 2);
	});
});

describe('the period, in the way changed', () => {
	test('finds only the versions that started in the period', async () => {
		assert.deepEqual(await keysOf({ text: 'periodeside', ...PERIOD }, 'changed'), [PERIOD_KEYS.startedIn]);
		assert.deepEqual(
			await sortedKeysOf({ text: 'periodeside', from: PERIOD.from }, 'changed'),
			sorted([PERIOD_KEYS.startedIn, PERIOD_KEYS.startedAfter])
		);
		assert.deepEqual(
			await sortedKeysOf({ text: 'periodeside', to: '2026-09-30' }, 'changed'),
			sorted([PERIOD_KEYS.replacedBefore, PERIOD_KEYS.removedBefore])
		);
	});

	test('asks for no ids', async () => {
		const { search: searchOnce, requests } = setUp({ periodFilter: 'changed' });
		await searchOnce({ text: 'periodeside', ...PERIOD });

		assert.deepEqual(requests, [...SEARCH_AND_VERSIONS, '/_mget']);
	});

	test('counts only the versions that started in the period', async () => {
		const [hit] = (await search({ text: 'periodetreff', ...PERIOD }, 'changed')).hits;

		assert.deepEqual(
			[hit?.key, hit?.matchingVersions, hit?.firstMatchAt, hit?.version.number],
			[THREE_IN_PERIOD_KEY, 1, '2026-11-12T08:00:00.000Z', 2]
		);
	});

	test('asks for the versions with only the keys of the hits', async () => {
		const { search: searchOnce, bodies } = setUp({ periodFilter: 'changed' });
		const { hits } = await searchOnce({ text: 'stønad', statuses: ['page', 'redirect'] });

		assert.deepEqual(
			hits.map((hit) => hit.key).sort(),
			sorted([KEYS.moved, KEYS.english, KEYS.table, KEYS.typeChanged])
		);
		assert.deepEqual(versionsFilterOf(bodies), [
			{ term: { status: 'page' } },
			{ terms: { key: hits.map((hit) => hit.key) } },
		]);
	});
});

describe('the period, in both ways', () => {
	for (const way of ['on-site', 'changed'] as const) {
		test(`takes the dates as days in Norway, from the start of the first day to the end of the last (${way})`, async () => {
			const { startOfTenth, tenth, twentieth } = MIDNIGHT_KEYS;

			// From 23:00 UTC on 9 November, which is the start of the period, from 23:30 UTC on 9 November, and from 22:59
			// UTC on 20 November. The fourth page is from 23:00 UTC on 20 November, which is the end of the period.
			assert.deepEqual(
				await sortedKeysOf({ text: 'midnattside', ...PERIOD }, way),
				sorted([startOfTenth, tenth, twentieth])
			);
		});

		test(`has the last day in a period of one day (${way})`, async () => {
			const { startOfTenth, twentieth } = MIDNIGHT_KEYS;
			// The page from the start of 10 November has no later version, so it was on the site on 20 November too
			const expected = way === 'on-site' ? [startOfTenth, twentieth] : [twentieth];

			assert.deepEqual(
				await sortedKeysOf({ text: 'midnattside', from: '2026-11-20', to: '2026-11-20' }, way),
				sorted(expected)
			);
		});

		test(`has no hits, and sends no request, for a period that ends before it starts (${way})`, async () => {
			const periods = [
				{ from: '2026-11-20', to: '2026-11-10' },
				// The day after the last day: the period starts at the moment it ends
				{ from: '2026-11-11', to: '2026-11-10' },
			];
			const searches = await Promise.all(
				periods.map(async (period) => {
					const { search: searchOnce, requests } = setUp({ periodFilter: way });
					return { result: await searchOnce({ text: 'periodeside', ...period, page: 3 }), requests };
				})
			);

			assert.deepEqual(
				searches,
				periods.map(() => ({ result: { matchingPages: 0, hits: [], page: 3, lastPage: 1 }, requests: [] }))
			);
		});

		test(`throws for a date that is not a date (${way})`, async () => {
			const { search: searchOnce, requests } = setUp({ periodFilter: way });

			await assert.rejects(searchOnce({ text: 'periodeside', from: '2026-02-30' }), RangeError);
			await assert.rejects(searchOnce({ text: 'periodeside', to: 'i går' }), RangeError);
			assert.deepEqual(requests, []);
		});
	}

	test('filters on the status and on the period at once', async () => {
		// The other page that is removed now was removed before the period
		assert.deepEqual(await keysOf({ text: 'periodeside', ...PERIOD, statuses: ['gone'] }, 'on-site'), [
			PERIOD_KEYS.removedIn,
		]);
		assert.deepEqual(await keysOf({ text: 'periodeside', ...PERIOD, statuses: ['gone'] }, 'changed'), []);
		assert.deepEqual(
			await sortedKeysOf({ text: 'periodeside', statuses: ['gone'] }),
			sorted([PERIOD_KEYS.removedBefore, PERIOD_KEYS.removedIn])
		);
	});
});

describe('an archive larger than the one of the tests', () => {
	test('has page 1000 as the last page of hits when more than 10 000 pages match', async () => {
		const { search: searchMany } = setUp({
			change: { answering: 'byKey', answer: (answer) => (answer.aggregations.pages.count = 16_000) },
		});

		assert.equal((await searchMany({ text: 'kvartalstall' })).lastPage, 1000);
	});

	test('throws when more pages match than the search counts', async () => {
		const { search: searchMany } = setUp({
			change: { answering: 'byKey', answer: (answer) => (answer.aggregations.byKey.sum_other_doc_count = 1) },
		});

		await assert.rejects(searchMany({ text: 'kvartalstall' }), /More pages match the search than the 12/u);
	});

	test('throws when more pages have the statuses than are listed', async () => {
		const { search: searchMany } = setUp({
			change: { answering: 'keys', answer: (answer) => (answer.aggregations.keys.sum_other_doc_count = 1) },
		});

		await assert.rejects(searchMany({ text: 'søknadsfrist', statuses: ['gone'] }), /pages have the statuses gone/u);
	});

	test('throws when more pages have a snapshot from the start of the period than are listed', async () => {
		const { search: searchMany } = setUp({
			periodFilter: 'on-site',
			change: { answering: 'newest', answer: (answer) => (answer.aggregations.pages.sum_other_doc_count = 1) },
		});

		await assert.rejects(searchMany({ text: 'periodeside', ...PERIOD }), /pages have a snapshot from/u);
	});
});

describe('the rest', () => {
	test('lists the types and the languages of the versions, the most used first', async () => {
		assert.deepEqual(await setUp().filterValues(), {
			types: [DEFAULT_TYPE, 'no.nav.navno:main-article', 'no.nav.navno:large-table'],
			languages: ['no', 'en', 'nn'],
		});
	});

	const NO_INDEX = 'viewer-test-search-none-';

	test('has no types and no languages when the indices are not made yet', async () => {
		assert.deepEqual(await setUp({ prefix: NO_INDEX }).filterValues(), { types: [], languages: [] });
	});

	test('has no pages when the indices are not made yet', async () => {
		const { search: searchNone } = setUp({ prefix: NO_INDEX });

		assert.deepEqual(await searchNone({ text: 'dagpenger', ...PERIOD, statuses: ['gone'], page: 2 }), {
			matchingPages: 0,
			hits: [],
			page: 2,
			lastPage: 1,
		});
	});
});
