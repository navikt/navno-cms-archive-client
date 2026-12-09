// A fake of the PDF app, navno-cms-archive-pdf-generator, for the tests. Its `fetch` answers a request as the README of
// the PDF app says Gotenberg does, and records what it was sent. No real answer of the PDF app has been seen: on
// 2026-12-08 the app in dev did not answer from the developer's machine. `scripts/fakePdfApp.ts` serves it on a port,
// for a check by hand.
import { CONVERT_PATH } from '../src/pdf.ts';

/** The bytes that the fake answers with. They start as a PDF does, and open in no PDF reader. */
export const FAKE_PDF = '%PDF-1.7\n%fake\n%%EOF\n';

/**
 * How the fake answers. `pdf`: 200 with `FAKE_PDF`. `{ status, text }`: that status, with the text. `hang`: no answer,
 * until the signal of the request aborts. `unreachable`: it rejects as Node's `fetch` does when nothing listens.
 */
export type FakePdfAnswer = 'pdf' | { status: number; text: string } | 'hang' | 'unreachable';

/** A request that the fake got: its URL, its fields, and the text of the file `index.html`. */
export type PdfRequest = {
	url: string;
	fields: Record<string, string>;
	document: string;
	/** The name and the type of each file in the request */
	files: { name: string; type: string }[];
};

/**
 * Makes a fake of the PDF app. Its `fetch` takes a `POST` to `…/forms/chromium/convert/html`, and throws for any other
 * request. `requests` lists what it got, also for an answer that is not a PDF.
 *
 * @example
 * ```ts
 * const app = fakePdfApp({ answer: { status: 500, text: 'Internal Server Error' } });
 * const pdf = createPdfMaker({ url: 'http://pdf.test', fetch: app.fetch });
 * await pdf.pdfOf('<!doctype html>…', { pdfa: false }); // throws a PdfError with the reason 'answered' and the status 500
 * app.requests[0]?.fields.paperWidth; // '8.27in'
 * ```
 */
export const fakePdfApp = ({ answer = 'pdf' }: { answer?: FakePdfAnswer } = {}) => {
	const requests: PdfRequest[] = [];

	const fetch = async (input: string | URL | Request, init: RequestInit = {}): Promise<Response> => {
		const request = new Request(input, init);
		if (request.method !== 'POST' || !new URL(request.url).pathname.endsWith(CONVERT_PATH)) {
			throw new Error(`The fake of the PDF app got ${request.method} ${request.url}`);
		}
		const form = await request.formData();
		const fields: Record<string, string> = {};
		const files: PdfRequest['files'] = [];
		let document = '';
		for (const [name, value] of form) {
			if (typeof value === 'string') {
				fields[name] = value;
			} else {
				files.push({ name: value.name, type: value.type });
				// oxlint-disable-next-line no-await-in-loop -- a request has one file
				if (name === 'files' && value.name === 'index.html') document = await value.text();
			}
		}
		requests.push({ url: request.url, fields, document, files });

		if (answer === 'unreachable') throw new TypeError('fetch failed');
		if (answer === 'hang') {
			const { signal } = init;
			return new Promise((_resolve, reject) => {
				// The timer of `AbortSignal.timeout()` doesn't keep Node running, and a real request has a socket that
				// does. Without this timer, Node would end the test before the signal aborts.
				const open = setInterval(() => {}, 1000);
				signal?.addEventListener(
					'abort',
					() => {
						clearInterval(open);
						reject(signal.reason);
					},
					{ once: true }
				);
			});
		}
		if (answer === 'pdf') {
			return new Response(FAKE_PDF, { status: 200, headers: { 'content-type': 'application/pdf' } });
		}
		return new Response(answer.text, { status: answer.status, headers: { 'content-type': 'text/plain' } });
	};

	return { fetch, requests };
};
