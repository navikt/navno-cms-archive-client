// node:test's test() returns a promise the runner tracks itself
/* oxlint-disable typescript/no-floating-promises */
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { createPdfMaker, isPdfError, PDF_TIMEOUT, type PdfError } from '../src/pdf.ts';
import { FAKE_PDF, type FakePdfAnswer, fakePdfApp } from './fakePdfApp.ts';

const DOCUMENT =
	'<!doctype html><html lang="no"><head><title>AAP</title></head><body><main><p>Æ ø å</p></main></body></html>';

// Makes a PDF with a fake of the PDF app, and returns what the fake got and what came back
const convert = async ({
	answer,
	pdfa = false,
	url = 'http://pdf.test',
	timeout,
}: { answer?: FakePdfAnswer; pdfa?: boolean; url?: string; timeout?: number } = {}) => {
	const app = fakePdfApp(answer === undefined ? {} : { answer });
	const pdf = createPdfMaker({ url, fetch: app.fetch, ...(timeout === undefined ? {} : { timeout }) });
	const result = await pdf.pdfOf(DOCUMENT, { pdfa }).catch((error: unknown) => error);
	return { request: app.requests[0], result };
};

// Asserts that a value is a `PdfError`, and returns it
const assertPdfError = (value: unknown): PdfError => {
	assert.ok(isPdfError(value), 'expected a PdfError');
	return value;
};

describe('createPdfMaker', () => {
	test('returns the bytes that the PDF app answers with', async () => {
		const { result } = await convert();

		assert.ok(result instanceof Uint8Array);
		assert.equal(new TextDecoder().decode(result), FAKE_PDF);
	});

	test('sends the document as the file index.html, of the type text/html', async () => {
		const { request } = await convert();

		assert.deepEqual(request?.files, [{ name: 'index.html', type: 'text/html' }]);
		assert.equal(request?.document, DOCUMENT);
	});

	test('posts to the route of Gotenberg that converts HTML with Chromium', async () => {
		assert.equal((await convert()).request?.url, 'http://pdf.test/forms/chromium/convert/html');
	});

	test('posts to the same route when the URL of the PDF app ends with a slash', async () => {
		assert.equal(
			(await convert({ url: 'http://pdf.test/' })).request?.url,
			'http://pdf.test/forms/chromium/convert/html'
		);
	});

	test('asks for print media, A4, the backgrounds, and a wait until the network is idle', async () => {
		const { request } = await convert();

		assert.deepEqual(request?.fields, {
			emulatedMediaType: 'print',
			paperWidth: '8.27in',
			paperHeight: '11.69in',
			printBackground: 'true',
			skipNetworkIdleEvent: 'false',
		});
	});

	test('asks for PDF/A-2b with the stage of team fager, and only when a PDF/A is asked for', async () => {
		const { request } = await convert({ pdfa: true });

		assert.equal(request?.fields.stages, '[{"op":"remediate","profile":"PDF/A-2b"}]');
		assert.equal(request?.fields.paperWidth, '8.27in');
		assert.equal((await convert({ pdfa: false })).request?.fields.stages, undefined);
	});

	test('throws a PdfError with the reason answered and the status, when the PDF app answers with an error', async () => {
		const { result } = await convert({ answer: { status: 503, text: 'Service Unavailable' } });

		const error = assertPdfError(result);
		assert.equal(error.reason, 'answered');
		assert.equal(error.status, 503);
		assert.equal(error.message, 'The PDF app answered 503: Service Unavailable');
	});

	test('cuts the text that the PDF app answers with at 300 characters', async () => {
		const { result } = await convert({ answer: { status: 500, text: `${'x'.repeat(300)}and more` } });

		assert.equal(assertPdfError(result).message, `The PDF app answered 500: ${'x'.repeat(300)}`);
	});

	test('takes any other status than 200 to be an error', async () => {
		const { result } = await convert({ answer: { status: 201, text: 'Created' } });

		assert.equal(assertPdfError(result).reason, 'answered');
	});

	test('throws a PdfError with the reason unreachable, when the PDF app could not be reached', async () => {
		const { result } = await convert({ answer: 'unreachable' });

		const error = assertPdfError(result);
		assert.equal(error.reason, 'unreachable');
		assert.equal(error.status, undefined);
		assert.ok(error.cause instanceof TypeError);
	});

	test('gives up after the timeout, and throws a PdfError with the reason timeout', async () => {
		const started = Date.now();
		const { result } = await convert({ answer: 'hang', timeout: 50 });

		const error = assertPdfError(result);
		assert.equal(error.reason, 'timeout');
		assert.equal(error.message, 'The PDF app had not answered after 50 ms');
		assert.ok(Date.now() - started < 5000);
	});

	test('gives up after 45 seconds when no timeout is given, and tells the time it gives up after', () => {
		assert.equal(PDF_TIMEOUT, 45_000);
		assert.equal(createPdfMaker({ url: 'http://pdf.test' }).timeout, 45_000);
		assert.equal(createPdfMaker({ url: 'http://pdf.test', timeout: 50 }).timeout, 50);
	});

	test('tells a PdfError from another error', () => {
		assert.equal(isPdfError(new TypeError('fetch failed')), false);
		assert.equal(isPdfError('PdfError'), false);
		assert.equal(isPdfError(Object.assign(new Error('Other'), { reason: 'timeout' })), false);
	});
});
