// The name of the object with the bytes of a file. The ingester stores the bytes in a bucket in Google Cloud Storage,
// each one as the object `files/<sha256><ending>`, and the record of the file in OpenSearch names the object.
// `FileStore` reads one object. The bucket store is in `bucketFileStore.ts`, and an app can implement `FileStore` to
// read from another place, such as a directory.
import { extname } from 'node:path';

/** Reads the bytes of a file from where the archive stores them. */
export type FileStore = {
	/**
	 * Returns the bytes of an object, such as `files/faaa005a….pdf`. Undefined when there is no such object. Throws when
	 * the store can't be read.
	 */
	read: (object: string) => Promise<Uint8Array<ArrayBuffer> | undefined>;
};

/**
 * The form of the name of an object with the bytes of a file: `files/`, the SHA-256 of the bytes in 64 lower-case hex
 * digits, and then nothing, or one ending: a full stop and at least one character that is not a full stop, a slash, a
 * backslash or a control character. `putFile()` in the sink of the ingester names an object `files/<sha256>` and the
 * ending that `extname()` returns for the name of the file, in lower case. A file in the CMS can have any name, so the
 * ending can have any length and any letter, digit, space or sign. A name in any other form is never read, so a record
 * can't name a path outside `files/` or another object: the ending has no `/`, `\` or second full stop, so it is never
 * `..` or a path, and no NUL. `extname()` returns `.` for a name that ends with a full stop, and a name with a backslash
 * or a control character in its ending. The pattern refuses those three, and a file with such a name opens as having no
 * bytes.
 *
 * @example
 * `OBJECT_NAME.test('files/faaa005a…91bb.pdf')` → `true`, and `true` for the endings `.2020-2024`, `.rev_a`,
 * `.årsgjennomsnitt` and `.verylongext1`, which `extname()` returns for `Handlingsplan.2020-2024`, `Vedlegg.Rev_A`,
 * `tabell.årsgjennomsnitt` and `x.verylongext1`, and for `files/faaa005a…91bb` with no ending
 *
 * `OBJECT_NAME.test('files/faaa005a…91bb./../..')` → `false`, and `false` for the endings `.pdf/../x`, `..pdf`, `.`
 * and `.pd\f`
 */
export const OBJECT_NAME = /^files\/[0-9a-f]{64}(\.[^./\\\p{Cc}]+)?$/u;

/**
 * Returns the name of the object with the bytes of a file: `object` of the record, or, for a record without it, the
 * name that the ingester gives the object. Undefined when the name is not in the form of `OBJECT_NAME`.
 *
 * @example
 * `objectNameOf({ sha256: 'faaa005a…91bb', name: 'x.PDF' })` → `'files/faaa005a…91bb.pdf'`
 *
 * `objectNameOf({ sha256: 'faaa005a…91bb', name: 'Handlingsplan.2020-2024' })` → `'files/faaa005a…91bb.2020-2024'`
 *
 * `objectNameOf({ sha256: 'faaa005a…91bb', name: 'x.pdf', object: '../x' })` → `undefined`
 */
export const objectNameOf = (record: {
	sha256: string;
	name: string;
	object?: string | undefined;
}): string | undefined => {
	const name = record.object ?? `files/${record.sha256}${extname(record.name).toLowerCase()}`;
	return OBJECT_NAME.test(name) ? name : undefined;
};
