// node:test's test() returns a promise the runner tracks itself
/* oxlint-disable typescript/no-floating-promises */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { excerptOf, MARK_END, MARK_START, markedPartsOf } from '../src/excerpt.ts';

// A word as OpenSearch marks it. The marks are written with their names, because an editor shows them as nothing.
const markedWord = (word: string) => `${MARK_START}${word}${MARK_END}`;

test('marks with two characters of the Private Use Area', () => {
	assert.equal(MARK_START.codePointAt(0), 0xe0_00);
	assert.equal(MARK_START.length, 1);
	assert.equal(MARK_END.codePointAt(0), 0xe0_01);
	assert.equal(MARK_END.length, 1);
});

test('splits a fragment into its marked and unmarked parts', () => {
	assert.deepEqual(markedPartsOf(`året før ${markedWord('arbeidsevnen')} din ble nedsatt`), [
		{ text: 'året før ', marked: false },
		{ text: 'arbeidsevnen', marked: true },
		{ text: ' din ble nedsatt', marked: false },
	]);
});

test('has a part for each of two marked words, and for the space between them', () => {
	assert.deepEqual(markedPartsOf(`ha ${markedWord('rett')} ${markedWord('til')} AAP`), [
		{ text: 'ha ', marked: false },
		{ text: 'rett', marked: true },
		{ text: ' ', marked: false },
		{ text: 'til', marked: true },
		{ text: ' AAP', marked: false },
	]);
});

test('starts with a marked part when the fragment starts with a mark', () => {
	assert.deepEqual(markedPartsOf(`${markedWord('Arbeidsevnen')} din`), [
		{ text: 'Arbeidsevnen', marked: true },
		{ text: ' din', marked: false },
	]);
});

test('has one unmarked part for a fragment without a mark, and none for an empty fragment', () => {
	assert.deepEqual(markedPartsOf('Meld om frivillig skattetrekk'), [
		{ text: 'Meld om frivillig skattetrekk', marked: false },
	]);
	assert.deepEqual(markedPartsOf(''), []);
});

const BOTH = {
	'text.norwegian': [`før ${markedWord('arbeidsevnen')} din`],
	text: [`en ${markedWord('arbeidsevne')} på`],
};

test('takes the excerpt from the copy that has every form of a word', () => {
	assert.deepEqual(excerptOf(BOTH, { exactFirst: false }), [
		[
			{ text: 'før ', marked: false },
			{ text: 'arbeidsevnen', marked: true },
			{ text: ' din', marked: false },
		],
	]);
});

test('takes the excerpt from the text itself when the search has a phrase', () => {
	assert.deepEqual(excerptOf(BOTH, { exactFirst: true }), [
		[
			{ text: 'en ', marked: false },
			{ text: 'arbeidsevne', marked: true },
			{ text: ' på', marked: false },
		],
	]);
});

test('takes the other field when the first one has no marked part', () => {
	assert.deepEqual(
		excerptOf({ 'text.norwegian': [`om ${markedWord('dagpengene')}`], text: ['En kort side'] }, { exactFirst: true }),
		[
			[
				{ text: 'om ', marked: false },
				{ text: 'dagpengene', marked: true },
			],
		]
	);
	assert.deepEqual(
		excerptOf({ 'text.norwegian': ['En kort side'], text: [`${markedWord('er')} ved`] }, { exactFirst: false }),
		[
			[
				{ text: 'er', marked: true },
				{ text: ' ved', marked: false },
			],
		]
	);
});

test('takes the start of the text when nothing is marked', () => {
	assert.deepEqual(excerptOf({ text: ['Meld om frivillig skattetrekk'] }, { exactFirst: false }), [
		[{ text: 'Meld om frivillig skattetrekk', marked: false }],
	]);
	assert.deepEqual(excerptOf({ 'text.norwegian': [], text: ['Starten'] }, { exactFirst: false }), [
		[{ text: 'Starten', marked: false }],
	]);
});

test('keeps the fragments in the order OpenSearch returned them', () => {
	assert.deepEqual(
		excerptOf({ 'text.norwegian': [markedWord('En'), `to ${markedWord('tre')}`] }, { exactFirst: false }).map(
			(fragment) => fragment.map((part) => part.text).join('')
		),
		['En', 'to tre']
	);
});

test('has no excerpt for a hit without a highlight', () => {
	assert.deepEqual(excerptOf(undefined, { exactFirst: false }), []);
	assert.deepEqual(excerptOf({}, { exactFirst: true }), []);
	assert.deepEqual(excerptOf({ text: [''] }, { exactFirst: false }), []);
});
