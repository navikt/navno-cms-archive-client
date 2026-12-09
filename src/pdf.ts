// Sends an HTML document to the PDF app, navno-cms-archive-pdf-generator, and gets the PDF back. The PDF app is
// Gotenberg, and the fields of the request are the ones that "Call it" in its README has. Everything the file uses from
// outside is passed in as an option, as in the reader of the archive. The request is sent with a client of
// `@itsy/corgi`.
import { corgi, isHttpError, isTimeoutError } from '@itsy/corgi';
// The build of `withTimeout()` that gives each request the signal of `AbortSignal.timeout()`
import { withTimeout } from '@itsy/corgi/timeout-modern';

/** The path of Gotenberg's route that converts an HTML document with Chromium. */
export const CONVERT_PATH = '/forms/chromium/convert/html';

/**
 * The time a request to the PDF app is given up after, in milliseconds. The PDF app ends a conversion after 30 seconds
 * (`API_TIMEOUT`), and queues a request while it converts others.
 */
export const PDF_TIMEOUT = 45_000;

/**
 * The fields of the request, apart from the document. Print media, because the stylesheet of the archive prints a
 * closed `<details>` with its content. A4, because Gotenberg's default is Letter. The backgrounds, which Gotenberg
 * leaves out by default, such as the grey behind the head of a table. And the wait until the network is idle, so that
 * the font from `cdn.nav.no` is loaded before the page is printed.
 */
export const PDF_FIELDS = {
	emulatedMediaType: 'print',
	paperWidth: '8.27in',
	paperHeight: '11.69in',
	printBackground: 'true',
	skipNetworkIdleEvent: 'false',
};

/**
 * The fields that make the PDF a PDF/A-2b. That is how team fager gets PDF/A-2b from their Gotenberg app, as the README
 * of the PDF app has it.
 */
export const PDFA_FIELDS = { stages: '[{"op":"remediate","profile":"PDF/A-2b"}]' };

/**
 * Why the PDF app gave no PDF. `answered`: it answered with another status than 200. `unreachable`: it could not be
 * reached, or the connection failed. `timeout`: it had not answered when `PDF_TIMEOUT` had passed.
 */
export type PdfFailure = 'answered' | 'unreachable' | 'timeout';

/**
 * The error that `pdfOf()` throws when it gets no PDF. `status` is the status that the PDF app answered with.
 */
export type PdfError = Error & { name: 'PdfError'; reason: PdfFailure; status?: number };

// Makes a `PdfError`. The message is for the log, and the user never reads it.
//
// `pdfError('answered', 'The PDF app answered 500: Internal Server Error', { status: 500 })`
// → an `Error` with `name: 'PdfError'`, `reason: 'answered'` and `status: 500`
const pdfError = (reason: PdfFailure, message: string, fields: { status?: number } = {}, cause?: unknown): PdfError =>
	Object.assign(new Error(message, cause === undefined ? {} : { cause }), {
		name: 'PdfError' as const,
		reason,
		...fields,
	});

// Makes the `PdfError` of an answer with another status than 200. Gotenberg answers an error with a line of text, which
// goes to the log, cut at 300 characters.
//
// `answered(503, 'Service Unavailable')` → a `PdfError` with `reason: 'answered'`, `status: 503` and the message
// `'The PDF app answered 503: Service Unavailable'`
const answered = (status: number, text: string): PdfError =>
	pdfError('answered', `The PDF app answered ${status}: ${text.slice(0, 300)}`, { status });

/**
 * Tells whether a value is the error that `pdfOf()` throws when it gets no PDF.
 *
 * @example
 * `isPdfError(await pdf.pdfOf(document, { pdfa: false }).catch((error) => error))` → `true`, when the PDF app answered 500
 *
 * `isPdfError(new TypeError('fetch failed'))` → `false`
 */
export const isPdfError = (value: unknown): value is PdfError =>
	value instanceof Error && value.name === 'PdfError' && 'reason' in value;

/** The options of `createPdfMaker()`. */
export type PdfOptions = {
	/** The URL of the PDF app, such as `http://navno-cms-archive-pdf-generator` inside the cluster. */
	url: string;
	/** @default globalThis.fetch */
	fetch?: typeof globalThis.fetch;
	/** @default PDF_TIMEOUT */
	timeout?: number;
};

/** What `createPdfMaker()` returns. */
export type PdfMaker = {
	/**
	 * Makes the PDF of an HTML document. With `pdfa`, the PDF is a PDF/A-2b. Throws a `PdfError` when the PDF app gives
	 * no PDF.
	 */
	pdfOf: (document: string, options: { pdfa: boolean }) => Promise<Uint8Array<ArrayBuffer>>;
	/** The milliseconds that a request to the PDF app is given up after. The sentence of a timeout has it. */
	timeout: number;
};

/**
 * Makes the client of the PDF app. It sends the document as the file `index.html`, with the fields `PDF_FIELDS`, and
 * with `PDFA_FIELDS` for a PDF/A.
 *
 * @example
 * ```ts
 * const pdf = createPdfMaker({ url: 'http://navno-cms-archive-pdf-generator' });
 * await pdf.pdfOf('<!doctype html><html lang="no">…</html>', { pdfa: false });
 * // the bytes of the PDF, which start with `%PDF-`
 * ```
 */
export const createPdfMaker = ({ url, fetch = globalThis.fetch, timeout = PDF_TIMEOUT }: PdfOptions): PdfMaker => {
	// corgi joins the base URL and the path with one slash, whatever slashes the URL of the PDF app ends with
	const client = corgi.create({ baseURL: url, fetch, plugins: [withTimeout(timeout)] });
	const endpoint = `${url.replace(/\/+$/, '')}${CONVERT_PATH}`;

	const pdfOf = async (document: string, { pdfa }: { pdfa: boolean }): Promise<Uint8Array<ArrayBuffer>> => {
		const form = new FormData();
		form.append('files', new Blob([document], { type: 'text/html' }), 'index.html');
		for (const [name, value] of Object.entries({ ...PDF_FIELDS, ...(pdfa ? PDFA_FIELDS : {}) })) {
			form.append(name, value);
		}
		try {
			// corgi sends the form as it is, and `fetch` writes its `content-type` with the boundary
			return await client.post(CONVERT_PATH, {
				body: form,
				responseType: 'arrayBuffer',
				// corgi throws for a status that is not 2xx. Any other status than 200 is an error too, and its text is the
				// bytes that were read.
				transform: (bytes, response) => {
					if (response.status !== 200) {
						throw answered(response.status, new TextDecoder().decode(bytes as ArrayBuffer));
					}
					return new Uint8Array(bytes as ArrayBuffer);
				},
			});
		} catch (error) {
			if (isPdfError(error)) throw error;
			// corgi has read a copy of the answer, and the answer itself is unread
			if (isHttpError(error)) throw answered(error.status, await error.response.text().catch(() => ''));
			// The timeout also ends the reading of the answer, so a PDF app that stops in the middle of it is given up too
			throw isTimeoutError(error)
				? pdfError('timeout', `The PDF app had not answered after ${timeout} ms`, {}, error)
				: pdfError('unreachable', `The PDF app could not be reached at ${endpoint}`, {}, error);
		}
	};

	return { pdfOf, timeout };
};
