// Makes the excerpt of a hit of the search from what OpenSearch returns. An excerpt is a list of parts of text, each
// marked or not, so that a caller can write a marked part in a `<mark>` without writing markup from a string.

/**
 * The character that the search asks OpenSearch to write before each word it marks: U+E000. It is in the Private Use
 * Area of Unicode, where no character has a meaning. On 2026-12-07 none of the 243 snapshots of the archive on the
 * developer's machine had it, or U+E001, in its title, its text or its HTML: the documents themselves were read. A
 * search can't show it, because OpenSearch leaves both characters out of the words that it indexes. The archive on
 * Nais was not looked at.
 */
// Made from its number, because an editor shows the character itself as nothing
export const MARK_START = String.fromCodePoint(0xe0_00);

/** The character that the search asks OpenSearch to write after each word it marks: U+E001. */
export const MARK_END = String.fromCodePoint(0xe0_01);

const MARKS = new RegExp(`([${MARK_START}${MARK_END}])`, 'u');

/** A part of a fragment of an excerpt: a run of text that is marked, or that is not. */
export type Part = { text: string; marked: boolean };

/**
 * Splits a fragment from OpenSearch into its marked and unmarked parts, at the marks. A part without a character is
 * left out.
 *
 * @example
 * `markedPartsOf(`året før ${MARK_START}arbeidsevnen${MARK_END} din`)`
 * → `[{ text: 'året før ', marked: false }, { text: 'arbeidsevnen', marked: true }, { text: ' din', marked: false }]`
 *
 * `markedPartsOf('')` → `[]`
 */
export const markedPartsOf = (fragment: string): Part[] => {
	const parts: Part[] = [];
	let marked = false;
	for (const piece of fragment.split(MARKS)) {
		if (piece === MARK_START) marked = true;
		else if (piece === MARK_END) marked = false;
		else if (piece !== '') parts.push({ text: piece, marked });
	}
	return parts;
};

// The field with the words without their endings, which marks every form of a word, and the field with the text
// itself, which marks a phrase and the most common words
const FIELDS = ['text.norwegian', 'text'];

/**
 * Makes the excerpt of a hit from its highlight: the fragments of `text.norwegian`, or of `text` when the search has a
 * phrase. When that field has no marked part, the other field is used. When neither has one, the excerpt is from the
 * first that has a fragment, which is the start of the text. A hit without a highlight has no excerpt.
 *
 * @example
 * `excerptOf({ 'text.norwegian': [`før ${MARK_START}arbeidsevnen${MARK_END}`], text: [`${MARK_START}arbeidsevne${MARK_END} på`] }, { exactFirst: false })`
 * → `[[{ text: 'før ', marked: false }, { text: 'arbeidsevnen', marked: true }]]`
 *
 * `excerptOf({ text: ['Meld om frivillig skattetrekk'] }, { exactFirst: true })`
 * → `[[{ text: 'Meld om frivillig skattetrekk', marked: false }]]`
 *
 * `excerptOf(undefined, { exactFirst: false })` → `[]`
 *
 * @param highlight The `highlight` of a hit, as OpenSearch returns it
 * @param options.exactFirst Whether the search has a phrase
 * @returns The fragments, in the order of the text
 */
export const excerptOf = (
	highlight: Record<string, string[]> | undefined,
	{ exactFirst }: { exactFirst: boolean }
): Part[][] => {
	const fields = exactFirst ? [...FIELDS].reverse() : FIELDS;
	const excerpts = fields
		.map((field) => (highlight?.[field] ?? []).map(markedPartsOf).filter((parts) => parts.length > 0))
		.filter((fragments) => fragments.length > 0);
	return (
		excerpts.find((fragments) => fragments.some((parts) => parts.some((part) => part.marked))) ?? excerpts[0] ?? []
	);
};
