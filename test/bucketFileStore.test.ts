// node:test's test() returns a promise the runner tracks itself
/* oxlint-disable typescript/no-floating-promises */
// The store in a bucket is tested against a `fetch` of the test's own, which answers as the documentation of Cloud
// Storage and of the metadata server says. It has not been tried against either.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { createBucketFileStore } from '../src/bucketFileStore.ts';

const OBJECT = `files/${'a'.repeat(64)}.pdf`;
const BYTES = new TextEncoder().encode('%PDF-1.4 the bytes of a PDF');
const TOKEN_URL = 'http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token';

type Recorded = { url: string; headers: Headers };

// A fake of the metadata server and of Cloud Storage. `token` is what the metadata server answers, and `object` what
// the bucket answers. Each request is recorded.
const fakeGoogle = ({
	token = () => Response.json({ access_token: 'ya29.token', expires_in: 3600 }),
	object = () => new Response(BYTES),
}: { token?: () => Response; object?: () => Response } = {}) => {
	const requests: Recorded[] = [];
	let tokens = 0;
	const fetch = (async (url: string | URL, init?: RequestInit) => {
		requests.push({ url: String(url), headers: new Headers(init?.headers) });
		if (String(url) === TOKEN_URL) {
			tokens += 1;
			return token();
		}
		return object();
	}) as typeof globalThis.fetch;
	return { fetch, requests, tokens: () => tokens };
};

describe('the store in a bucket', () => {
	test('reads the object with alt=media, with the token of the metadata server', async () => {
		const google = fakeGoogle();
		const store = createBucketFileStore({ bucket: 'navno-cms-archive-ingestion-dev', fetch: google.fetch });

		assert.deepEqual(await store.read(OBJECT), BYTES);
		assert.equal(google.requests[0]?.url, TOKEN_URL);
		assert.equal(google.requests[0]?.headers.get('metadata-flavor'), 'Google');
		assert.equal(
			google.requests[1]?.url,
			`https://storage.googleapis.com/storage/v1/b/navno-cms-archive-ingestion-dev/o/files%2F${'a'.repeat(64)}.pdf?alt=media`
		);
		assert.equal(google.requests[1]?.headers.get('authorization'), 'Bearer ya29.token');
	});

	test('asks the origin and the token URL it is given', async () => {
		const google = fakeGoogle();
		const store = createBucketFileStore({
			bucket: 'b-test',
			fetch: google.fetch,
			tokenUrl: TOKEN_URL,
			storageOrigin: 'http://storage.test',
		});

		await store.read(OBJECT);
		assert.match(google.requests[1]?.url ?? '', /^http:\/\/storage\.test\/storage\/v1\/b\/b-test\/o\//);
	});

	test('keeps the token until a minute before it ends', async () => {
		const google = fakeGoogle();
		let time = 0;
		const store = createBucketFileStore({ bucket: 'b-test', fetch: google.fetch, now: () => time });

		await store.read(OBJECT);
		time = 3_539_999;
		await store.read(OBJECT);
		assert.equal(google.tokens(), 1);

		time = 3_540_000;
		await store.read(OBJECT);
		assert.equal(google.tokens(), 2);
	});

	test('reads the time from the clock of the machine when it is given no clock', async () => {
		// A token that has a minute and 50 milliseconds left, so it has to be asked for again after 50 milliseconds
		const google = fakeGoogle({ token: () => Response.json({ access_token: 'ya29.token', expires_in: 60.05 }) });
		const store = createBucketFileStore({ bucket: 'b-test', fetch: google.fetch });

		await store.read(OBJECT);
		await new Promise((done) => setTimeout(done, 100));
		await store.read(OBJECT);
		assert.equal(google.tokens(), 2);
	});

	test('returns undefined when the bucket answers 404', async () => {
		const google = fakeGoogle({ object: () => new Response('Not Found', { status: 404 }) });
		assert.equal(await createBucketFileStore({ bucket: 'b-test', fetch: google.fetch }).read(OBJECT), undefined);
	});

	test('throws when the bucket answers 403 or 500', async () => {
		for (const status of [403, 500]) {
			const google = fakeGoogle({ object: () => new Response('Error', { status }) });
			// oxlint-disable-next-line no-await-in-loop -- one status at a time, so a failure names its status
			await assert.rejects(
				createBucketFileStore({ bucket: 'b-test', fetch: google.fetch }).read(OBJECT),
				new RegExp(`The bucket b-test answered ${status} for ${OBJECT}`)
			);
		}
	});

	test('throws when the metadata server gives no token, and asks the bucket nothing', async () => {
		for (const [token, message] of [
			[() => Response.json({ access_token: 'ya29.token', expires_in: 3600 }, { status: 403 }), /answered 403/],
			[() => Response.json({ expires_in: 3600 }), /access_token/],
			[() => Response.json({ access_token: '', expires_in: 3600 }), /access_token/],
		] as const) {
			const google = fakeGoogle({ token });
			// oxlint-disable-next-line no-await-in-loop -- one answer at a time
			await assert.rejects(createBucketFileStore({ bucket: 'b-test', fetch: google.fetch }).read(OBJECT), message);
			assert.equal(google.requests.length, 1);
		}
	});

	// Without the rule, the request of this test never ends, and the test is ended by its own timeout
	test('gives up a request after the timeout', { timeout: 2000 }, async () => {
		// A bucket that never answers, until the request is given up
		const fetch = (async (url: string | URL, init?: RequestInit) =>
			String(url) === TOKEN_URL
				? Response.json({ access_token: 'ya29.token', expires_in: 3600 })
				: new Promise<Response>((_, reject) => {
						init?.signal?.addEventListener('abort', () => reject(init.signal?.reason));
					})) as typeof globalThis.fetch;

		await assert.rejects(createBucketFileStore({ bucket: 'b-test', fetch, timeout: 50 }).read(OBJECT), {
			name: 'TimeoutError',
		});
	});

	test('gives the metadata server and the bucket 60 seconds each when it is given no timeout', async (t) => {
		// Records the time of each signal that gives up a request, and makes the signal as Node does
		const make = AbortSignal.timeout.bind(AbortSignal);
		const timeouts = t.mock.method(AbortSignal, 'timeout', (milliseconds: number) => make(milliseconds));

		await createBucketFileStore({ bucket: 'b-test', fetch: fakeGoogle().fetch }).read(OBJECT);
		assert.deepEqual(
			timeouts.mock.calls.map((call) => call.arguments[0]),
			[60_000, 60_000]
		);
	});

	// Without the rule, the request of this test never ends, and the test is ended by its own timeout
	test(
		'gives up the request for a token after the timeout, and asks the bucket nothing',
		{ timeout: 2000 },
		async () => {
			// A metadata server that never answers, until the request is given up
			const urls: string[] = [];
			const fetch = (async (url: string | URL, init?: RequestInit) => {
				urls.push(String(url));
				return new Promise<Response>((_, reject) => {
					init?.signal?.addEventListener('abort', () => reject(init.signal?.reason));
				});
			}) as typeof globalThis.fetch;

			await assert.rejects(createBucketFileStore({ bucket: 'b-test', fetch, timeout: 50 }).read(OBJECT), {
				name: 'TimeoutError',
			});
			assert.deepEqual(urls, [TOKEN_URL]);
		}
	);

	test('throws for a name that is not the name of an object, and asks nothing', async () => {
		const google = fakeGoogle();
		const store = createBucketFileStore({ bucket: 'b-test', fetch: google.fetch });
		for (const object of [
			`files/${'a'.repeat(64)}./../..`,
			`files/${'a'.repeat(64)}.pdf/../x`,
			`files/${'a'.repeat(64)}..pdf`,
			`files/${'a'.repeat(64)}.`,
			`files/${'a'.repeat(64)}.pd\\f`,
			`files/${'a'.repeat(64)}.p\0f`,
			'secret.txt',
		]) {
			// oxlint-disable-next-line no-await-in-loop -- one name at a time, so a failure names its name
			await assert.rejects(store.read(object), RangeError, object);
		}
		assert.deepEqual(google.requests, []);
	});
});
