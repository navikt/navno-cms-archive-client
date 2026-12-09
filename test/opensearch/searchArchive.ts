// The archive that the tests of the search store in OpenSearch: pages made for those tests, each with the words that
// one test searches for. A word is in no other page than the ones named here, so a test can list every page that it
// finds.
import {
	type ArchivePage,
	documentId,
	type Documents,
	documentsOf,
	otherSnapshot,
	pageSnapshot,
} from '../sampleArchive.ts';

// Makes a key from a number, in the form of a content id in the CMS and a layer.
//
// `keyOf(1)` → `'a0000000-0000-4000-8000-000000000001:no'`
const keyOf = (number: number, layer = 'no') =>
	`a0000000-0000-4000-8000-${number.toString(16).padStart(12, '0')}:${layer}`;

/** The keys of the pages of the archive, by what each page is for. */
export const KEYS = {
	/** Three versions: the first has `ventetiden`, the second has `Dagpengene` and not `dagpenger` */
	dagpenger: keyOf(1),
	/** `ved`, one of the words that the Norwegian copy leaves out, and the phrase `ved sykdom` */
	common: keyOf(2),
	/** `Kontaktskjema` in its title only, from 2020 */
	titleOnly: keyOf(3),
	/** `kontaktskjema` in its text only, from 2024 */
	contact: keyOf(4),
	/** `e-post` */
	email: keyOf(5),
	/** `post`, without `e` */
	post: keyOf(6),
	/** `rett` and `til`, not next to each other */
	apart: keyOf(7),
	/** `søknadsfrist`, and removed now */
	removed: keyOf(8),
	/** `søknadsfrist` and `stønad`, in nynorsk, and a redirect now */
	moved: keyOf(9, 'nn'),
	/** `søknadsfrist`, and on the site now */
	onSite: keyOf(10),
	/** `stønad`, in English and of the type `main-article` */
	english: keyOf(11, 'en'),
	/** `stønad`, of the type `large-table`, at a URL under `/no/` */
	table: keyOf(12),
	/** `stønad`, of the type `main-article` in its first version and of the default type in its second */
	typeChanged: keyOf(13),
	/** `begynnelsesord` at the start of a text of more than 1 000 000 characters, and `sluttord` at its end */
	long: keyOf(14),
	/** `fravær` five times, far from each other */
	manyMatches: keyOf(15),
	/** `jobben`, from 2022: between the first and the last version of `dagpenger` that have it */
	job: keyOf(16),
	/** `foreldreløs`, in a snapshot whose page has no document */
	noDocument: keyOf(17),
	/** `ikke-vestlige`. `ikke` is one of the words that the Norwegian copy leaves out. */
	notWestern: keyOf(18),
	/** `vestlige`, without `ikke` */
	western: keyOf(19),
	/** `ja/nei`. `ja` is one of the words that the Norwegian copy leaves out. */
	yesNo: keyOf(20),
	/** `nei`, without `ja` */
	no: keyOf(21),
	/** `flyttetside` in two versions, at two URLs */
	twoUrls: keyOf(22),
	/** `arbeidsevne` and `Arbeidsevnen` in the same text */
	bothForms: keyOf(23),
	/** `Barnetrygden` in its title only, which only the Norwegian copy of the title finds by `barnetrygd` */
	titleOtherForm: keyOf(24),
	/** `Korleis` in its title only, one of the words that the Norwegian copy leaves out */
	titleCommonWord: keyOf(25),
	/** The phrase `Skjema for flytting` in its title only */
	titlePhrase: keyOf(26),
	/** `fragmentord` at the start of a text of 511 characters without a full stop */
	longSentence: keyOf(27),
	/** One version without a title, a type, a language and a text, at the URL `https://www.nav.no/uten-felt` */
	bare: keyOf(28),
	/** `påmeldingsfrist`, with the `å` as one character, as the ingester writes the text of every page */
	composed: keyOf(29),
};

/** The keys of twelve pages with `kvartalstall`, each with one version, the oldest first: one a month in 2024. */
export const QUARTERLY_KEYS = Array.from({ length: 12 }, (_, index) => keyOf(256 + index));

/**
 * The keys of the pages with `periodeside`, for a period from 10 to 20 November 2026, which is from
 * 2026-11-09T23:00:00.000Z until 2026-11-20T23:00:00.000Z.
 */
export const PERIOD_KEYS = {
	/** Its version with the word started before the period, and was replaced in it */
	replacedIn: keyOf(48),
	/** Its version with the word started in the period */
	startedIn: keyOf(49),
	/** Its version with the word was replaced before the period */
	replacedBefore: keyOf(50),
	/** Its version with the word started after the period */
	startedAfter: keyOf(51),
	/** It was removed before the period */
	removedBefore: keyOf(52),
	/** Its version with the word was replaced at the moment the period starts */
	replacedAtStart: keyOf(53),
	/** It was removed in the period */
	removedIn: keyOf(54),
	/**
	 * Its key is longer than the 512 bytes that an id in OpenSearch can have. Its version with the word started before
	 * the period, and was replaced after it.
	 */
	longKey: `${'b'.repeat(600)}:no`,
};

/**
 * The key of a page with `periodetreff` in three versions: one from before the period from 10 to 20 November 2026 that
 * was on the site at its start, one from 2026-11-12T08:00:00.000Z in the period, and one from after the period.
 */
export const THREE_IN_PERIOD_KEY = keyOf(56);

/**
 * The keys of two pages with `samtidig`, each with one version from the same time and with the same text, so that
 * neither the time nor the score orders them. The second is stored first.
 */
export const SAME_TIME_KEYS = [keyOf(32), keyOf(33)];

/** The keys of the pages with `midnattside`, around midnight in Norway. */
export const MIDNIGHT_KEYS = {
	/** Its version with the word is from 2026-11-09T23:30:00.000Z, 10 November in Norway, and was replaced 15 minutes later */
	tenth: keyOf(64),
	/** Its version with the word is from 2026-11-20T23:00:00.000Z, 21 November in Norway */
	twentyFirst: keyOf(65),
	/** Its version with the word is from 2026-11-20T22:59:00.000Z, the last minute of 20 November in Norway */
	twentieth: keyOf(66),
	/** Its version with the word is from 2026-11-09T23:00:00.000Z, the moment 10 November starts in Norway */
	startOfTenth: keyOf(67),
};

/** The type that a version has when no other is given. */
export const DEFAULT_TYPE = 'no.nav.navno:content-page-with-sidemenus';

// Makes a `page` snapshot with a URL made from its key, unless it is given one
const version = (
	key: string,
	number: number,
	capturedAt: string,
	{ title, body, url, type }: { title: string; body: string; url?: string; type?: string }
) =>
	pageSnapshot({
		key,
		number,
		capturedAt,
		cause: 'replay',
		url: url ?? `https://www.nav.no/side-${key.slice(-6).replace(':', '-')}`,
		title,
		body,
		...(type === undefined ? {} : { type }),
	});

// A removal of a page, with the URL that its versions have
const removal = (key: string, number: number, capturedAt: string) =>
	otherSnapshot({
		key,
		number,
		capturedAt,
		cause: 'sweep',
		url: `https://www.nav.no/side-${key.slice(-6).replace(':', '-')}`,
	});

// The pages with `periodeside`
const periodPages = (): ArchivePage[] => {
	const withWord = { title: 'Periode - nav.no', body: '<p>En periodeside.</p>' };
	const without = { title: 'Periode - nav.no', body: '<p>En annen tekst.</p>' };
	const { replacedIn, startedIn, replacedBefore, startedAfter, removedBefore, replacedAtStart, removedIn, longKey } =
		PERIOD_KEYS;
	return [
		{
			snapshots: [
				version(replacedIn, 1, '2026-10-01T08:00:00.000Z', withWord),
				version(replacedIn, 2, '2026-11-15T08:00:00.000Z', without),
			],
		},
		{ snapshots: [version(startedIn, 1, '2026-11-12T08:00:00.000Z', withWord)] },
		{
			snapshots: [
				version(replacedBefore, 1, '2026-09-01T08:00:00.000Z', withWord),
				version(replacedBefore, 2, '2026-10-15T08:00:00.000Z', without),
			],
		},
		{ snapshots: [version(startedAfter, 1, '2026-11-25T08:00:00.000Z', withWord)] },
		{
			snapshots: [
				version(removedBefore, 1, '2026-08-01T08:00:00.000Z', withWord),
				removal(removedBefore, 2, '2026-10-01T08:00:00.000Z'),
			],
		},
		{
			snapshots: [
				version(replacedAtStart, 1, '2026-10-01T08:00:00.000Z', withWord),
				version(replacedAtStart, 2, '2026-11-09T23:00:00.000Z', without),
			],
		},
		{
			snapshots: [
				version(removedIn, 1, '2026-10-01T08:00:00.000Z', withWord),
				removal(removedIn, 2, '2026-11-15T08:00:00.000Z'),
			],
		},
		{
			snapshots: ['2026-10-01T08:00:00.000Z', '2026-11-12T08:00:00.000Z', '2026-11-25T08:00:00.000Z'].map(
				(capturedAt, index) =>
					version(THREE_IN_PERIOD_KEY, index + 1, capturedAt, {
						title: 'Periode - nav.no',
						body: `<p>Et periodetreff, nummer ${index + 1}.</p>`,
					})
			),
		},
		{
			snapshots: [
				version(longKey, 1, '2026-10-01T08:00:00.000Z', { ...withWord, url: 'https://www.nav.no/lang-nokkel' }),
				version(longKey, 2, '2026-11-25T08:00:00.000Z', { ...without, url: 'https://www.nav.no/lang-nokkel' }),
			],
		},
	];
};

// The text of a page that is longer than OpenSearch analyzes for an excerpt: 1 050 000 characters between the two words
const LONG_FILLER = 'fyll '.repeat(210_000);

// A sentence of more than 160 characters, the size of a fragment of the excerpt, without a word that a test searches for
const FILLER_SENTENCE =
	'Denne setningen er lang, slik at to treff i teksten havner i to ulike utdrag, og den har ingen av ordene som ' +
	'testene søker etter, bare vanlige ord om skjema, brev og frister. ';

/**
 * Returns the documents of the archive of the tests of the search, for each index by their ids.
 *
 * @example
 * ```ts
 * const documents = searchDocuments();
 * documents['ingestion-snapshots-v1'][`${KEYS.dagpenger}:2`].text; // 'Utbetaling Dagpengene blir utbetalt hver fjortende dag.'
 * documents['ingestion-pages-v1'][KEYS.noDocument]; // undefined
 * ```
 */
export const searchDocuments = (): Documents => {
	const { dagpenger, common, titleOnly, contact, email, post, apart, removed, moved, onSite } = KEYS;
	const { english, table, typeChanged, long, manyMatches, job, noDocument } = KEYS;
	const { notWestern, western, yesNo, no, twoUrls, bothForms, titleOtherForm, titleCommonWord, titlePhrase } = KEYS;
	const { longSentence, bare, composed } = KEYS;
	const pages: ArchivePage[] = [
		{
			snapshots: [
				version(dagpenger, 1, '2021-01-10T09:00:00.000Z', {
					title: 'Dagpenger - nav.no',
					body: '<h1>Dagpenger</h1><p>Du kan få dagpenger hvis du mister jobben.</p><p>Det er tre dagers ventetiden.</p>',
				}),
				version(dagpenger, 2, '2022-01-10T09:00:00.000Z', {
					title: 'Utbetaling - nav.no',
					body: '<h1>Utbetaling</h1><p>Dagpengene blir utbetalt hver fjortende dag.</p>',
				}),
				version(dagpenger, 3, '2023-01-10T09:00:00.000Z', {
					title: 'Dagpenger - nav.no',
					body: '<h1>Dagpenger</h1><p>Du kan få dagpenger hvis du mister jobben, og rett til opplæring.</p>',
				}),
			],
		},
		{
			snapshots: [
				version(common, 1, '2021-04-01T09:00:00.000Z', {
					title: 'Sykepenger - nav.no',
					body: '<h1>Sykepenger</h1><p>Inntekt ved sykdom.</p>',
				}),
			],
		},
		{
			snapshots: [
				version(titleOnly, 1, '2020-03-01T09:00:00.000Z', {
					title: 'Kontaktskjema - nav.no',
					body: '<h1>Skriv til oss</h1><p>Send en melding.</p>',
				}),
			],
		},
		{
			snapshots: [
				version(contact, 1, '2024-03-01T09:00:00.000Z', {
					title: 'Kontakt oss - nav.no',
					body: '<h1>Kontakt oss</h1><p>Bruk kontaktskjema for å skrive.</p>',
				}),
			],
		},
		{
			snapshots: [
				version(email, 1, '2021-05-01T09:00:00.000Z', {
					title: 'Skriv - nav.no',
					body: '<p>Send e-post til saksbehandleren.</p>',
				}),
			],
		},
		{
			snapshots: [
				version(post, 1, '2021-05-02T09:00:00.000Z', { title: 'Brev - nav.no', body: '<p>Brev sendes med post.</p>' }),
			],
		},
		{
			snapshots: [
				version(apart, 1, '2021-05-03T09:00:00.000Z', {
					title: 'Svar - nav.no',
					body: '<p>Du har rett, og vi skriver til deg.</p>',
				}),
			],
		},
		{
			snapshots: [
				version(removed, 1, '2022-03-08T09:00:00.000Z', {
					title: 'Koronatiltak - nav.no',
					body: '<p>Søknadsfrist ut mars.</p>',
				}),
				removal(removed, 2, '2022-09-01T06:00:00.000Z'),
			],
		},
		{
			snapshots: [
				version(moved, 1, '2023-02-02T09:41:00.000Z', {
					title: 'Hjelpemiddel - nav.no',
					body: '<p>Søknadsfrist for stønad til hjelpemiddel.</p>',
					url: 'https://www.nav.no/nn/hjelpemiddel',
				}),
				otherSnapshot({
					key: moved,
					number: 2,
					capturedAt: '2025-02-03T08:00:00.000Z',
					cause: 'sweep',
					url: 'https://www.nav.no/nn/hjelpemiddel',
					location: 'https://www.nav.no/hjelpemidler/nn',
				}),
			],
		},
		{
			snapshots: [
				version(onSite, 1, '2024-05-01T09:00:00.000Z', {
					title: 'Frister - nav.no',
					body: '<p>Hver søknadsfrist står her.</p>',
				}),
			],
		},
		{
			snapshots: [
				version(english, 1, '2024-06-01T09:00:00.000Z', {
					title: 'Benefits - nav.no',
					body: '<p>Benefits, stønad in Norwegian.</p>',
					url: 'https://www.nav.no/en/benefits',
					type: 'no.nav.navno:main-article',
				}),
			],
		},
		{
			snapshots: [
				version(table, 1, '2024-07-01T09:00:00.000Z', {
					title: 'Tabell 1 - nav.no',
					body: '<table><caption>Mottakere av stønad</caption><tbody><tr><td>14</td></tr></tbody></table>',
					url: 'https://www.nav.no/no/statistikk/tabell-1',
					type: 'no.nav.navno:large-table',
				}),
			],
		},
		{
			snapshots: [
				version(typeChanged, 1, '2024-08-01T09:00:00.000Z', {
					title: 'Stønad - nav.no',
					body: '<p>Om stønad.</p>',
					type: 'no.nav.navno:main-article',
				}),
				version(typeChanged, 2, '2025-08-01T09:00:00.000Z', {
					title: 'Stønad - nav.no',
					body: '<p>Mer om stønad.</p>',
				}),
			],
		},
		{
			snapshots: [
				version(long, 1, '2025-01-01T09:00:00.000Z', {
					title: 'Lang side - nav.no',
					body: `<p>begynnelsesord ${LONG_FILLER}sluttord</p>`,
				}),
			],
		},
		{
			snapshots: [
				version(manyMatches, 1, '2025-02-01T09:00:00.000Z', {
					title: 'Fravær - nav.no',
					body: Array.from({ length: 5 }, () => `<p>${FILLER_SENTENCE}Meld fravær her. ${FILLER_SENTENCE}</p>`).join(
						''
					),
				}),
			],
		},
		{
			snapshots: [
				version(job, 1, '2022-06-01T09:00:00.000Z', { title: 'Ny jobb - nav.no', body: '<p>Ny i jobben.</p>' }),
			],
		},
		{
			snapshots: [
				version(noDocument, 1, '2025-03-01T09:00:00.000Z', {
					title: 'Uten side - nav.no',
					body: '<p>En foreldreløs versjon.</p>',
				}),
			],
		},
		{
			snapshots: [
				version(notWestern, 1, '2025-04-01T09:00:00.000Z', {
					title: 'Innvandring - nav.no',
					body: '<p>Tall for ikke-vestlige land.</p>',
				}),
			],
		},
		{
			snapshots: [
				version(western, 1, '2025-04-02T09:00:00.000Z', {
					title: 'Innvandring - nav.no',
					body: '<p>Tall for vestlige land.</p>',
				}),
			],
		},
		{
			snapshots: [
				version(yesNo, 1, '2025-04-03T09:00:00.000Z', {
					title: 'Spørsmål - nav.no',
					body: '<p>Svar ja/nei på spørsmålet.</p>',
				}),
			],
		},
		{
			snapshots: [
				version(no, 1, '2025-04-04T09:00:00.000Z', { title: 'Svar - nav.no', body: '<p>Svaret var nei.</p>' }),
			],
		},
		{
			snapshots: [
				version(twoUrls, 1, '2025-06-01T09:00:00.000Z', {
					title: 'Flyttet - nav.no',
					body: '<p>En flyttetside.</p>',
					url: 'https://www.nav.no/gammel-adresse',
				}),
				version(twoUrls, 2, '2025-07-01T09:00:00.000Z', {
					title: 'Flyttet - nav.no',
					body: '<p>En flyttetside, nå her.</p>',
					url: 'https://www.nav.no/ny-adresse',
				}),
			],
		},
		{
			snapshots: [
				version(bothForms, 1, '2025-08-01T09:00:00.000Z', {
					title: 'Vurdering - nav.no',
					body: '<p>Har du nedsatt arbeidsevne? Arbeidsevnen din vurderes.</p>',
				}),
			],
		},
		{
			snapshots: [
				version(titleOtherForm, 1, '2025-09-01T09:00:00.000Z', {
					title: 'Barnetrygden - nav.no',
					body: '<p>Les mer om pengene for barn.</p>',
				}),
			],
		},
		{
			snapshots: [
				version(titleCommonWord, 1, '2025-09-02T09:00:00.000Z', {
					title: 'Korleis søkje - nav.no',
					body: '<p>Send inn søknaden.</p>',
				}),
			],
		},
		{
			snapshots: [
				version(titlePhrase, 1, '2025-09-03T09:00:00.000Z', {
					title: 'Skjema for flytting - nav.no',
					body: '<p>Meld adressen din.</p>',
				}),
			],
		},
		{
			snapshots: [
				version(longSentence, 1, '2025-09-04T09:00:00.000Z', {
					title: 'Setning - nav.no',
					body: `<p>fragmentord ${'fyll '.repeat(99)}fyll</p>`,
				}),
			],
		},
		{
			snapshots: [
				version(bare, 1, '2025-09-05T09:00:00.000Z', {
					title: '',
					body: '',
					url: 'https://www.nav.no/uten-felt',
				}),
			],
		},
		{
			snapshots: [
				version(composed, 1, '2025-09-06T09:00:00.000Z', {
					title: 'Kurs - nav.no',
					body: '<p>Påmeldingsfrist er fredag.</p>',
				}),
			],
		},
		...SAME_TIME_KEYS.toReversed().map((key) => ({
			snapshots: [
				version(key, 1, '2025-05-05T09:00:00.000Z', { title: 'Samtidig - nav.no', body: '<p>Samtidig endret.</p>' }),
			],
		})),
		...QUARTERLY_KEYS.map((key, index) => ({
			snapshots: [
				version(key, 1, `2024-${String(index + 1).padStart(2, '0')}-15T09:00:00.000Z`, {
					title: `Kvartal ${index + 1} - nav.no`,
					body: '<p>Nye kvartalstall.</p>',
				}),
			],
		})),
		...periodPages(),
		{
			snapshots: [
				version(MIDNIGHT_KEYS.tenth, 1, '2026-11-09T23:30:00.000Z', {
					title: 'Midnatt - nav.no',
					body: '<p>En midnattside.</p>',
				}),
				version(MIDNIGHT_KEYS.tenth, 2, '2026-11-09T23:45:00.000Z', {
					title: 'Midnatt - nav.no',
					body: '<p>En annen tekst.</p>',
				}),
			],
		},
		{
			snapshots: [
				version(MIDNIGHT_KEYS.twentyFirst, 1, '2026-11-20T23:00:00.000Z', {
					title: 'Midnatt - nav.no',
					body: '<p>En midnattside.</p>',
				}),
			],
		},
		{
			snapshots: [
				version(MIDNIGHT_KEYS.twentieth, 1, '2026-11-20T22:59:00.000Z', {
					title: 'Midnatt - nav.no',
					body: '<p>En midnattside.</p>',
				}),
			],
		},
		{
			snapshots: [
				version(MIDNIGHT_KEYS.startOfTenth, 1, '2026-11-09T23:00:00.000Z', {
					title: 'Midnatt - nav.no',
					body: '<p>En midnattside.</p>',
				}),
			],
		},
	];

	const documents = documentsOf(pages);
	// A pod of the ingester that is stopped between the two writes leaves a snapshot without the document of its page
	delete documents['ingestion-pages-v1'][documentId(noDocument)];
	// A page without a `<title>` and without the metadata of the CMS, such as a page that another app than the frontend
	// serves under nav.no
	const bareSnapshot = documents['ingestion-snapshots-v1'][documentId(`${bare}:1`)];
	if (bareSnapshot) {
		delete bareSnapshot.title;
		delete bareSnapshot.lang;
		bareSnapshot.meta = { ...(bareSnapshot.meta as Record<string, unknown>), type: undefined };
	}
	return documents;
};

/**
 * Returns the documents of an archive whose pages are all on the site now: the twelve pages with `kvartalstall`.
 *
 * @example
 * `Object.keys(quarterlyDocuments()['ingestion-pages-v1']).length` → `12`
 */
export const quarterlyDocuments = (): Documents => {
	const documents = searchDocuments();
	const keep = new Set(QUARTERLY_KEYS);
	for (const inIndex of [documents['ingestion-pages-v1'], documents['ingestion-snapshots-v1']]) {
		for (const [id, document] of Object.entries(inIndex)) {
			if (!keep.has(String(document.key))) delete inIndex[id];
		}
	}
	return documents;
};
