// Checks an answer against a Standard Schema with `schema()` of `@itsy/corgi/schema`, and throws the `ValidationError`
// of `@itsy/speck`, and not corgi's `ValidationError`.
import { isValidationError, schema, type StandardSchemaV1 } from '@itsy/corgi/schema';
import * as s from '@itsy/speck';

// Makes an issue of speck from an issue of Standard Schema. An issue of speck is one already, and keeps its fields. An
// issue of another library can have no `path`, and parts of a path that are `{ key }` objects, and no `code`.
//
// `issueOf({ message: 'Too short', path: [{ key: 'hits' }, 0] })` → `{ code: 'custom', message: 'Too short', path: ['hits', 0] }`
//
// `issueOf({ message: 'Not a page' })` → `{ code: 'custom', message: 'Not a page', path: [] }`
const issueOf = (issue: StandardSchemaV1.Issue): s.Issue => {
	const path = (issue.path ?? []).map((part) => {
		const key = typeof part === 'object' ? part.key : part;
		return typeof key === 'symbol' ? String(key) : key;
	});
	return { code: 'custom', ...issue, path };
};

// Makes a `transform` of corgi that checks a value against a Standard Schema, such as a schema of speck that
// `s.standard()` has been called on. It returns the output of the schema, and throws speck's `ValidationError` with
// the issues of the schema.
//
// `await checkedBy(s.standard(s.object({ took: s.number() })))({ took: 3, timed_out: false })` → `{ took: 3 }`
//
// `await checkedBy(s.standard(s.object({ took: s.number() })))({ took: 'three' })` throws a `ValidationError` with the
// message `took: Expected number`
export const checkedBy = <Schema extends StandardSchemaV1>(spec: Schema) => {
	const check = schema(spec);
	return async (value: unknown): Promise<StandardSchemaV1.InferOutput<Schema>> => {
		try {
			return await check(value);
		} catch (error) {
			if (!isValidationError(error)) throw error;
			// Standard Schema has no failure without an issue, and speck's error needs one
			const [first = { message: 'The answer failed its schema' }, ...rest] = error.issues;
			throw new s.ValidationError([issueOf(first), ...rest.map(issueOf)]);
		}
	};
};
