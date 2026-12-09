// Reads the bytes of a file from the bucket in Google Cloud Storage that the ingester stores them in, as the service
// account of the pod. The token is got as `createBucket()` in the ingester's `src/ingest/bucket.ts` gets it. The
// requests are sent with one client of `@itsy/corgi`.
import { corgi, isHttpError } from '@itsy/corgi';
// The build of `withTimeout()` that gives each request the signal of `AbortSignal.timeout()`
import { withTimeout } from '@itsy/corgi/timeout-modern';
import * as s from '@itsy/speck';
import { checkedBy } from './checked.ts';
import { type FileStore, OBJECT_NAME } from './fileStore.ts';

/** The options of `createBucketFileStore()`. */
export type BucketFileStoreOptions = {
	/** The name of the bucket, such as `navno-cms-archive-ingestion-dev` */
	bucket: string;
	/** @default globalThis.fetch */
	fetch?: typeof globalThis.fetch;
	/**
	 * @default 60_000
	 * How long to wait for the metadata server or the bucket to answer, in milliseconds
	 */
	timeout?: number;
	/**
	 * @default the metadata server of Google Kubernetes Engine
	 * The URL that answers with an access token for the service account of the pod
	 */
	tokenUrl?: string;
	/** @default 'https://storage.googleapis.com' */
	storageOrigin?: string;
	/**
	 * @default Date.now
	 * The clock that tells when a token has to be asked for again
	 */
	now?: () => number;
};

// On Nais, a pod gets the access token of the app's own Google service account from this URL. Nais gives that service
// account access to the buckets in `gcp.buckets`.
const METADATA_TOKEN_URL = 'http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token';

const tokenSchema = s.standard(s.object({ access_token: s.string(s.minLength(1)), expires_in: s.number() }));

/**
 * Makes a `FileStore` that reads the objects of a bucket in Google Cloud Storage, with the JSON API of Cloud Storage
 * (`GET /storage/v1/b/<bucket>/o/<object>?alt=media`), and signs in with the access token that the metadata server
 * gives the pod. `read()` returns undefined when the bucket answers 404, and throws for any other status than 200, when
 * the metadata server gives no token, and when an answer takes longer than `timeout`. It throws a `RangeError` for a
 * name that is not in the form of `OBJECT_NAME`, before it asks the metadata server or the bucket anything.
 *
 * @example
 * ```ts
 * const store = createBucketFileStore({ bucket: 'navno-cms-archive-ingestion-dev' });
 * // GET https://storage.googleapis.com/storage/v1/b/navno-cms-archive-ingestion-dev/o/files%2Ffaaa005a….pdf?alt=media
 * await store.read('files/faaa005a….pdf'); // Uint8Array(676), or undefined when the bucket has no such object
 * ```
 */
export const createBucketFileStore = ({
	bucket,
	fetch = globalThis.fetch,
	timeout = 60_000,
	tokenUrl = METADATA_TOKEN_URL,
	storageOrigin = 'https://storage.googleapis.com',
	now = Date.now,
}: BucketFileStoreOptions): FileStore => {
	let cachedToken: { token: string; expiresAt: number } | undefined;
	// One client for both: the token URL is a whole URL, which corgi sends as it is, without the base URL
	const client = corgi.create({ baseURL: storageOrigin, fetch, plugins: [withTimeout(timeout)] });

	// Returns an access token for the service account of the pod. A token is valid for about an hour. It is asked for
	// again when the one from last time has less than a minute left.
	//
	// `await accessToken()` → `'ya29.…'`, from the metadata server the first time, and from memory for the next 59 minutes
	const accessToken = async (): Promise<string> => {
		if (cachedToken && now() < cachedToken.expiresAt) return cachedToken.token;

		let answer: s.Infer<typeof tokenSchema>;
		try {
			// The answer is read as JSON whatever its `content-type` is
			answer = await client.get(tokenUrl, {
				headers: { 'metadata-flavor': 'Google' },
				responseType: 'json',
				transform: checkedBy(tokenSchema),
			});
		} catch (error) {
			// oxlint-disable-next-line preserve-caught-error -- a caller gets this error, and not corgi's
			if (isHttpError(error)) throw new Error(`The metadata server answered ${error.status} for an access token`);
			throw error;
		}

		const { access_token: token, expires_in: secondsLeft } = answer;
		cachedToken = { token, expiresAt: now() + (secondsLeft - 60) * 1000 };
		return token;
	};

	return {
		read: async (object) => {
			if (!OBJECT_NAME.test(object)) throw new RangeError(`Not the name of an object with a file: ${object}`);
			// The object name has a slash, which the JSON API takes encoded, as `files%2F…`
			const path = `/storage/v1/b/${encodeURIComponent(bucket)}/o/${encodeURIComponent(object)}?alt=media`;
			const authorization = `Bearer ${await accessToken()}`;
			try {
				return await client.get(path, {
					headers: { authorization },
					responseType: 'arrayBuffer',
					// A 404 is an answer: the bucket has no such object
					throwOnError: (status) => status !== 404,
					transform: (bytes, response) => (response.status === 404 ? undefined : new Uint8Array(bytes as ArrayBuffer)),
				});
			} catch (error) {
				// oxlint-disable-next-line preserve-caught-error -- a caller gets this error, and not corgi's
				if (isHttpError(error)) throw new Error(`The bucket ${bucket} answered ${error.status} for ${object}`);
				throw error;
			}
		},
	};
};
