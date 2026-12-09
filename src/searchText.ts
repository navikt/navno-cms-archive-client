// Reads what the user typed into the search field. The text is read here, and OpenSearch gets each word and each
// phrase as plain text: `AND`, `+`, `-`, `*` and `~` are not operators.
//
// A word is split at each sign that OpenSearch always splits a word at, and each part is a word of its own.
// OpenSearch asks for the parts of a word in each field on its own, and the Norwegian copies leave out the most common
// words, so a common word in a word that OpenSearch splits is left out there: `ikke+vestlige` as one word found the
// pages that have `vestlige` without `ikke`. A word is never split where OpenSearch keeps it whole, such as at the full
// stop of `nav.no`: the index then has one word, and the search would ask for two.

/** What a search text has: the words, and the phrases that were in double quotes. */
export type SearchText = { words: string[]; phrases: string[] };

/**
 * The most words, and the most phrases, that a search has. OpenSearch asks for each word in four fields, and the parts
 * of a word that `parseSearchText()` splits count as words.
 */
export const MAX_TERMS = 32;

// The soft hyphen, the zero-width space, the zero-width non-joiner and joiner, the word joiner and the byte order mark.
// The parser of the ingester removes exactly these from the text of every page (`INVISIBLE_CHARACTERS` in
// `src/parser/text.ts`), so a word that is pasted with one of them in it would find nothing.
const INVISIBLE_CHARACTERS = /[\u00AD\u200B-\u200D\u2060\uFEFF]/gu;

// The quotes of a phone and of a word processor are read as `"`
const QUOTES = /[“”„«»]/gu;

// The characters that OpenSearch keeps inside a word: a mark, a number, a connector such as the underscore, a format
// character, a letter, and the signs below. The standard tokenizer of OpenSearch follows the word break rules of
// Unicode (UAX #29). It is OpenSearch 2.19.6, tried on 2026-12-08 for every character of the Basic Multilingual Plane
// in `ab<c>cd`, `12<c>34` and `ab<c>12` (`test/opensearch/searchText.test.ts`). It split at some of the characters in
// this list too, at a letter of a version of Unicode after its own, and at an ideograph, which is a word of its own: a
// word is not split at them here.
const IN_WORD = [
	'\\p{M}\\p{N}\\p{Pc}\\p{Cf}',
	// The letters: every letter of `\p{L}`, and the letters that are not in it, such as the circled letter `Ⓐ`. Then the
	// modifier symbols that UAX #29 counts as letters.
	'\\p{Alphabetic}',
	'\\u02C2-\\u02C5\\u02D2-\\u02D7\\u02DE\\u02DF\\u02E5-\\u02EB\\u02ED\\u02EF-\\u02FF\\u055A-\\u055C\\u055E\\u058A\\u05F3',
	'\\uA708-\\uA716\\uA720\\uA721\\uA789\\uA78A\\uAB5B\\uAB6A\\uAB6B',
	// The Arabic decimal separator, which UAX #29 counts as a digit
	'\\u066B',
	// MidLetter and MidNumLet in UAX #29, and the apostrophe. OpenSearch keeps them between two letters, and MidNumLet and
	// the apostrophe between two digits too: `nav.no`, `f.eks`, `NAV's` and `10.000` are one word. U+0387 is not in the
	// list, because NFC writes it as U+00B7.
	':\\u00B7\\u055F\\u05F4\\u2027\\uFE13\\uFE55\\uFF1A',
	".\\u2018\\u2019\\u2024\\uFE52\\uFF07\\uFF0E'",
].join('');

// The signs that OpenSearch keeps between two digits, and splits at anywhere else: MidNum in UAX #29. `3,5` is one
// word, and `ikke,vestlige` is two. U+037E is not in the list, because NFC writes it as a semicolon.
const MID_NUM = ',;\\u0589\\u060C\\u060D\\u066C\\u07F8\\u2044\\uFE10\\uFE14\\uFE50\\uFE54\\uFF0C\\uFF1B';

// A digit, as UAX #29 reads one: with the marks and the format characters after it, which the rules skip
const DIGIT_BEFORE = '\\p{Nd}[\\p{M}\\p{Cf}]*';
const DIGIT_AFTER = '[\\p{M}\\p{Cf}]*\\p{Nd}';

// What a word is split at: every character that is not in a word, and a MidNum sign that is not between two digits.
//
// `'ikke+vestlige 3,5 1,a nav.no'.split(WORD_SEPARATORS)` → `['ikke', 'vestlige', '3,5', '1', 'a', 'nav.no']`
const WORD_SEPARATORS = new RegExp(
	`(?:[^${IN_WORD}${MID_NUM}]|(?<!${DIGIT_BEFORE})[${MID_NUM}]|[${MID_NUM}](?!${DIGIT_AFTER}))+`,
	'u'
);

// OpenSearch finds no word in a text without a letter or a digit, such as `-`, `§` or `½`, and a search for such a
// text finds no version at all
const LETTER_OR_DIGIT = /[\p{L}\p{Nd}]/u;

// Leaves out a value without a letter or a digit, and a value that is in the list already, and keeps the first 32.
//
// `searchableTerms(['aap', '.', 'aap', '50'])` → `['aap', '50']`
const searchableTerms = (values: string[]): string[] =>
	[...new Set(values.filter((value) => LETTER_OR_DIGIT.test(value)))].slice(0, MAX_TERMS);

/**
 * Reads a search text into its words and its phrases. A phrase is what is between two double quotes. A word is
 * anything else between the signs that OpenSearch splits a word at: white space, a hyphen, a slash, a `+`, a comma
 * that is not between two digits, and every other sign that is not a letter, a digit, a mark, an underscore, or a
 * full stop, an apostrophe or a colon.
 *
 * The text is normalized to NFC first, as the ingester normalizes the text of a page: an `a` followed by a combining
 * ring is `å`. Then the characters that are never visible, such as the soft hyphen, are removed. A quote without an
 * end is not a quote. A phrase is not split. A word or a phrase without a letter or a digit is left out, and so is a
 * word or a phrase that is in the text twice. The words after the first 32, and the phrases after the first 32, are
 * left out.
 *
 * @example
 * `parseSearchText('dagpenger "rett til" arbeid')` → `{ words: ['dagpenger', 'arbeid'], phrases: ['rett til'] }`
 *
 * `parseSearchText('«nedsatt  arbeidsevne» ikke-vestlige ja/nei ikke+vestlige')`
 * → `{ words: ['ikke', 'vestlige', 'ja', 'nei'], phrases: ['nedsatt arbeidsevne'] }`
 *
 * `parseSearchText('folketrygdloven § 11-5 "e-post" "rett')`
 * → `{ words: ['folketrygdloven', '11', '5', 'rett'], phrases: ['e-post'] }`
 *
 * `parseSearchText('nav.no f.eks 3,5 G a_b (AAP)')` → `{ words: ['nav.no', 'f.eks', '3,5', 'G', 'a_b', 'AAP'], phrases: [] }`
 */
export const parseSearchText = (text: string): SearchText => {
	// The parts at odd places were between two quotes, except the last part when the last quote has no end
	const parts = text.normalize('NFC').replaceAll(INVISIBLE_CHARACTERS, '').replaceAll(QUOTES, '"').split('"');
	const words: string[] = [];
	const phrases: string[] = [];
	for (const [index, part] of parts.entries()) {
		if (index % 2 === 1 && index < parts.length - 1) {
			phrases.push(
				part
					.split(/\s+/u)
					.filter((word) => word !== '')
					.join(' ')
			);
		} else words.push(...part.split(WORD_SEPARATORS));
	}
	return { words: searchableTerms(words), phrases: searchableTerms(phrases) };
};
