// node:test's test() returns a promise the runner tracks itself
/* oxlint-disable typescript/no-floating-promises */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseSearchText } from '../src/searchText.ts';

const NOTHING = { words: [], phrases: [] };

test('reads a search text into its words', () => {
	assert.deepEqual(parseSearchText('arbeidsevne'), { words: ['arbeidsevne'], phrases: [] });
	assert.deepEqual(parseSearchText('aap AND dagpenger'), { words: ['aap', 'AND', 'dagpenger'], phrases: [] });
	assert.deepEqual(parseSearchText('aap* +dagpenger ~arbeid'), { words: ['aap', 'dagpenger', 'arbeid'], phrases: [] });
	assert.deepEqual(parseSearchText(' aap\tdagpenger\n'), { words: ['aap', 'dagpenger'], phrases: [] });
});

test('reads what is in quotes as a phrase, and not as words', () => {
	assert.deepEqual(parseSearchText('dagpenger "rett til" arbeid'), {
		words: ['dagpenger', 'arbeid'],
		phrases: ['rett til'],
	});
});

test('reads the quotes of a phone and of a word processor as quotes', () => {
	assert.deepEqual(parseSearchText('«nedsatt arbeidsevne»'), { words: [], phrases: ['nedsatt arbeidsevne'] });
	assert.deepEqual(parseSearchText('“nedsatt arbeidsevne” AAP'), { words: ['AAP'], phrases: ['nedsatt arbeidsevne'] });
	assert.deepEqual(parseSearchText('„rett til“'), { words: [], phrases: ['rett til'] });
});

test('takes a quote without an end as no quote', () => {
	assert.deepEqual(parseSearchText('dagpenger "rett'), { words: ['dagpenger', 'rett'], phrases: [] });
	assert.deepEqual(parseSearchText('"rett til" "arbeid nå'), { words: ['arbeid', 'nå'], phrases: ['rett til'] });
});

test('has no words and no phrases for spaces, and for empty quotes', () => {
	assert.deepEqual(parseSearchText('  '), NOTHING);
	assert.deepEqual(parseSearchText(''), NOTHING);
	assert.deepEqual(parseSearchText('""'), NOTHING);
	assert.deepEqual(parseSearchText('"  "'), NOTHING);
});

test('writes one space between the words of a phrase', () => {
	assert.deepEqual(parseSearchText('" rett  til\t"'), { words: [], phrases: ['rett til'] });
});

test('lists a word and a phrase once', () => {
	assert.deepEqual(parseSearchText('aap aap'), { words: ['aap'], phrases: [] });
	assert.deepEqual(parseSearchText('"rett  til" "rett til"'), { words: [], phrases: ['rett til'] });
});

test('splits a word at a hyphen, and takes each part as a word', () => {
	assert.deepEqual(parseSearchText('ikke-vestlige'), { words: ['ikke', 'vestlige'], phrases: [] });
	assert.deepEqual(parseSearchText('AAP-kalkulatoren e-post'), {
		words: ['AAP', 'kalkulatoren', 'e', 'post'],
		phrases: [],
	});
	assert.deepEqual(parseSearchText('-arbeid'), { words: ['arbeid'], phrases: [] });
});

test('splits a word at each of the other hyphens and dashes, from U+2010 to U+2015', () => {
	for (const sign of ['\u2010', '\u2011', '\u2012', '\u2013', '\u2014', '\u2015']) {
		assert.deepEqual(parseSearchText(`ikke${sign}vestlige`), { words: ['ikke', 'vestlige'], phrases: [] }, sign);
	}
});

test('splits a word at a slash', () => {
	assert.deepEqual(parseSearchText('ja/nei'), { words: ['ja', 'nei'], phrases: [] });
	assert.deepEqual(parseSearchText('nav.no/aap'), { words: ['nav.no', 'aap'], phrases: [] });
});

test('splits a word at each sign that the review found OpenSearch to split at', () => {
	// Each of them was found on 2026-12-07 between `ikke` and `vestlige`, where `ikke+vestlige` as one word found the
	// pages that have `vestlige` without `ikke`
	const signs = [
		...'!#$%&()*+,;<=>?@[\\]^`{|}~'.split(''),
		'\u2212',
		'\u2022',
		'\u2026',
		'§',
		'°',
		'\u2044',
		'\uFF0D',
		'\u2043',
		'×',
	];
	for (const sign of signs) {
		assert.deepEqual(parseSearchText(`ikke${sign}vestlige`), { words: ['ikke', 'vestlige'], phrases: [] }, sign);
	}
});

test('splits a word at a comma or a semicolon that is not between two digits', () => {
	assert.deepEqual(parseSearchText('ikke,vestlige'), { words: ['ikke', 'vestlige'], phrases: [] });
	assert.deepEqual(parseSearchText('ja;nei 1,a b;2 3,'), {
		words: ['ja', 'nei', '1', 'a', 'b', '2', '3'],
		phrases: [],
	});
	// The fraction slash, the Arabic comma and the full-width comma are commas to OpenSearch as well
	assert.deepEqual(parseSearchText('a\u2044b 1\u20442 c\u060Cd e\uFF0C3'), {
		words: ['a', 'b', '1\u20442', 'c', 'd', 'e', '3'],
		phrases: [],
	});
});

test('keeps a word whole where OpenSearch keeps it whole', () => {
	assert.deepEqual(parseSearchText("nav.no f.eks 3,5 1;2 a_b side:1 NAV's d\u2019Artagnan 10.000 kap.5"), {
		words: ['nav.no', 'f.eks', '3,5', '1;2', 'a_b', 'side:1', "NAV's", 'd\u2019Artagnan', '10.000', 'kap.5'],
		phrases: [],
	});
	// A comma between two digits that have a combining mark after them, which the word break rules of Unicode skip
	assert.deepEqual(parseSearchText('1\u0301,2'), { words: ['1\u0301,2'], phrases: [] });
	// A circled letter, and a modifier symbol that Unicode counts as a letter in a word
	assert.deepEqual(parseSearchText('a\u24B6b a\u02C2b'), { words: ['a\u24B6b', 'a\u02C2b'], phrases: [] });
});

test('keeps a comma between two digits in the word when a combining mark comes after the comma', () => {
	// The word break rules of Unicode skip a mark after any character: OpenSearch 2.19.6 has `1,\u03012` as one word
	assert.deepEqual(parseSearchText('1,\u03012'), { words: ['1,\u03012'], phrases: [] });
});

test('splits a word at a comma next to a number that is not a decimal digit', () => {
	// A half is a number and no digit. OpenSearch 2.19.6 has only `5` for each of these.
	assert.deepEqual(parseSearchText('\u00BD,5'), { words: ['5'], phrases: [] });
	assert.deepEqual(parseSearchText('5,\u00BD'), { words: ['5'], phrases: [] });
});

test('keeps a word whole at the signs that a later version of Unicode counts as part of a word', () => {
	// The word break rules of Unicode count the tone letters, the Armenian hyphen and two modifier letters as letters,
	// and keep the Armenian abbreviation mark between two letters. OpenSearch 2.19.6 has an earlier version of the
	// rules and splits at them. An OpenSearch with the rules of today keeps them, and the viewer must not split there.
	for (const sign of ['\u02E5', '\u02EB', '\u058A', '\uA708', '\uA716', '\uAB6A', '\uAB6B', '\u055F']) {
		assert.deepEqual(parseSearchText(`ab${sign}cd`), { words: [`ab${sign}cd`], phrases: [] });
	}
});

test('leaves out a part without a letter or a digit, and a part that is there twice', () => {
	assert.deepEqual(parseSearchText('§-11/(5)-§'), { words: ['11', '5'], phrases: [] });
	assert.deepEqual(parseSearchText('aap-aap/aap aap'), { words: ['aap'], phrases: [] });
	assert.deepEqual(parseSearchText('a\u2014b b-a'), { words: ['a', 'b'], phrases: [] });
});

test('splits no phrase, and changes no phrase', () => {
	assert.deepEqual(parseSearchText('"ikke-vestlige ja/nei" ikke-vestlige'), {
		words: ['ikke', 'vestlige'],
		phrases: ['ikke-vestlige ja/nei'],
	});
	assert.deepEqual(parseSearchText('"10\u201314"'), { words: [], phrases: ['10\u201314'] });
});

test('removes the characters that are never visible, before it reads the text', () => {
	// The soft hyphen, the zero-width space, the zero-width non-joiner and joiner, the word joiner and the byte order mark
	for (const sign of ['\u00AD', '\u200B', '\u200C', '\u200D', '\u2060', '\uFEFF']) {
		assert.deepEqual(
			parseSearchText(`arbeids${sign}avklarings${sign}penger "rett${sign} til"`),
			{ words: ['arbeidsavklaringspenger'], phrases: ['rett til'] },
			sign
		);
	}
	// A text of only such characters has no words
	assert.deepEqual(parseSearchText('\u00AD \u200B'), NOTHING);
});

test('leaves out a word without a letter or a digit, and such a phrase', () => {
	assert.deepEqual(parseSearchText('folketrygdloven § 11'), { words: ['folketrygdloven', '11'], phrases: [] });
	assert.deepEqual(parseSearchText('Arbeidsavklaringspenger (AAP) - nav.no'), {
		words: ['Arbeidsavklaringspenger', 'AAP', 'nav.no'],
		phrases: [],
	});
	assert.deepEqual(parseSearchText('50% ½ ²'), { words: ['50'], phrases: [] });
	for (const text of ['?', '"–"', '"?" - /', '§ & –']) assert.deepEqual(parseSearchText(text), NOTHING, text);
});

test('leaves out a sign that is next to a letter or a digit', () => {
	assert.deepEqual(parseSearchText('(AAP) §11 50%'), { words: ['AAP', '11', '50'], phrases: [] });
	assert.deepEqual(parseSearchText('folketrygdloven §11-5'), { words: ['folketrygdloven', '11', '5'], phrases: [] });
});

test('normalizes the text to NFC, as the ingester normalizes the text of a page', () => {
	// `a` and the combining ring above, as macOS writes a file name
	assert.deepEqual(parseSearchText('a\u030Ar "pa\u030A tide"'), { words: ['\u00E5r'], phrases: ['p\u00E5 tide'] });
});

test('leaves out the words after the first 32, and the phrases after the first 32', () => {
	const numbers = Array.from({ length: 40 }, (_, index) => index + 1);
	const words = numbers.map((number) => `ord${number}`);
	const phrases = numbers.map((number) => `"to ord${number}"`);

	const parsed = parseSearchText(`${words.join(' ')} ${phrases.join(' ')}`);

	assert.equal(parsed.words.length, 32);
	assert.equal(parsed.words.at(-1), 'ord32');
	assert.equal(parsed.phrases.length, 32);
	assert.equal(parsed.phrases.at(-1), 'to ord32');
});

test('counts the 32 words after it has left out a word that is there twice, or that has no letter', () => {
	const words = Array.from({ length: 32 }, (_, index) => `ord${index + 1}`);

	assert.equal(parseSearchText(`- ord1 ${words.join(' ')}`).words.at(-1), 'ord32');
});

test('counts the parts of the words in the 32 words', () => {
	// Five words of nine parts each: 45 parts
	for (const sign of ['-', ',', '+']) {
		const words = [1, 2, 3, 4, 5].map((word) =>
			[1, 2, 3, 4, 5, 6, 7, 8, 9].map((part) => `o${word}d${part}`).join(sign)
		);

		const parsed = parseSearchText(words.join(' '));

		assert.equal(parsed.words.length, 32, sign);
		assert.deepEqual(parsed.words.slice(-2), ['o4d4', 'o4d5'], sign);
	}
});

test('keeps a word of one letter outside a to z', () => {
	assert.deepEqual(parseSearchText('å ø æ'), { words: ['å', 'ø', 'æ'], phrases: [] });
});

test('counts no word without a letter or a digit in the 32 words', () => {
	// 33 words, and the 17th is `§`
	const words = Array.from({ length: 32 }, (_, index) => `ord${index + 1}`);
	words.splice(16, 0, '§');

	const parsed = parseSearchText(words.join(' '));

	assert.equal(parsed.words.length, 32);
	assert.equal(parsed.words.at(-1), 'ord32');
});
