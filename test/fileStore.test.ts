// node:test's test() returns a promise the runner tracks itself
/* oxlint-disable typescript/no-floating-promises */
// The tests of `objectNameOf()` and `OBJECT_NAME`, from `test/fileStore.test.ts` in the viewer
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { objectNameOf, OBJECT_NAME } from '../src/fileStore.ts';

const SHA = 'faaa005a2ca53360e989d6b9be54758f4dd13af3200060de95b2f7df339d91bb';
const OBJECT = `files/${SHA}.pdf`;
// Names that could name another file or another object, each with an ending that is not one ending
const NOT_OBJECTS = [
	`files/${SHA}./../..`,
	`files/${SHA}.pdf/../x`,
	`files/${SHA}..pdf`,
	`files/${SHA}.`,
	`files/${SHA}.pd\\f`,
	`files/${SHA}.pdf/`,
	`files/${SHA}.p\0f`,
	`files/${SHA}.pdf\n`,
];

describe('the name of an object', () => {
	test('is the object of the record, when it has one', () => {
		assert.equal(objectNameOf({ sha256: SHA, name: 'x.xlsx', object: `files/${SHA}.pdf` }), `files/${SHA}.pdf`);
	});

	test('is files/, the SHA-256 and the ending of the name in lower case, for a record without an object', () => {
		assert.equal(objectNameOf({ sha256: SHA, name: 'x.PDF' }), `files/${SHA}.pdf`);
		assert.equal(objectNameOf({ sha256: SHA, name: 'Søknad 2019.xlsx' }), `files/${SHA}.xlsx`);
		assert.equal(objectNameOf({ sha256: SHA, name: 'uten-ending' }), `files/${SHA}`);
	});

	// Found by a review of step 6: a name with another ending than up to 10 letters and digits had no object
	test('is the name the ingester gives the object, whatever the ending of the name of the file is', () => {
		for (const [name, ending] of [
			['Handlingsplan.2020-2024', '.2020-2024'],
			['Vedlegg.Rev_A', '.rev_a'],
			['tabell.årsgjennomsnitt', '.årsgjennomsnitt'],
			['x.verylongext1', '.verylongext1'],
			['Rapport 2019.Endelig versjon', '.endelig versjon'],
			['to.punktum.PDF', '.pdf'],
		]) {
			assert.equal(objectNameOf({ sha256: SHA, name }), `files/${SHA}${ending}`, name);
		}
	});

	test('is undefined when it is not in the form of a name of an object, so a record names no other path', () => {
		for (const object of [
			'../x',
			'files/abc',
			'/etc/passwd',
			`files/../${SHA}.pdf`,
			`../files/${SHA}.pdf`,
			`copy/files/${SHA}.pdf`,
			`/files/${SHA}.pdf`,
			`files/${SHA.toUpperCase()}.pdf`,
		]) {
			assert.equal(objectNameOf({ sha256: SHA, name: 'x.pdf', object }), undefined, object);
		}
		assert.equal(objectNameOf({ sha256: '../../etc/passwd', name: 'x.pdf' }), undefined);
	});

	test('is undefined when the ending has a slash, a backslash, a second full stop or a control character, or is empty', () => {
		for (const object of NOT_OBJECTS) {
			assert.equal(objectNameOf({ sha256: SHA, name: 'x.pdf', object }), undefined, object);
		}
		// The names whose ending extname() returns as `.`, with a backslash, and with a NUL
		for (const name of ['x.', 'x.pd\\f', 'x.p\0f']) {
			assert.equal(objectNameOf({ sha256: SHA, name }), undefined, name);
		}
	});

	test('has the form that the ingester names an object with', () => {
		assert.match(OBJECT, OBJECT_NAME);
		assert.match(`files/${SHA}`, OBJECT_NAME);
		assert.doesNotMatch(`pages/${SHA}.html.gz`, OBJECT_NAME);
	});
});
