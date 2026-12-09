// node:test's test() returns a promise the runner tracks itself
/* oxlint-disable typescript/no-floating-promises */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { navUrlsOf, SITE_ORIGIN, siteOriginOf, urlPrefixOf } from '../src/siteUrl.ts';

const AAP = ['https://www.nav.no/aap'];

test('returns a URL of the archive as it is', () => {
	assert.equal(SITE_ORIGIN, 'https://www.nav.no');
	assert.deepEqual(navUrlsOf('https://www.nav.no/aap'), AAP);
	assert.deepEqual(navUrlsOf('https://www.nav.no/no/person/arbeid'), ['https://www.nav.no/no/person/arbeid']);
});

test('reads a URL without https, without www, and as a path', () => {
	assert.deepEqual(navUrlsOf('www.nav.no/aap'), AAP);
	assert.deepEqual(navUrlsOf('nav.no/aap'), AAP);
	assert.deepEqual(navUrlsOf('/aap'), AAP);
	assert.deepEqual(navUrlsOf('http://www.nav.no/aap'), AAP);
	assert.deepEqual(navUrlsOf('https://nav.no/aap'), AAP);
	assert.deepEqual(navUrlsOf('  https://www.nav.no/aap  '), AAP);
});

test('reads a URL whose scheme is in upper case', () => {
	assert.deepEqual(navUrlsOf('HTTPS://www.nav.no/aap'), AAP);
	assert.deepEqual(navUrlsOf('Http://nav.no/aap'), AAP);
	assert.equal(urlPrefixOf('HTTPS://www.nav.no/no/'), 'https://www.nav.no/no/');
});

test('leaves out the fragment, and every slash at the end of the path', () => {
	assert.deepEqual(navUrlsOf('http://www.nav.no/aap/'), AAP);
	assert.deepEqual(navUrlsOf('https://www.nav.no/aap//'), AAP);
	assert.deepEqual(navUrlsOf('https://www.nav.no/aap#hvem'), AAP);
});

test('keeps the slash of the front page', () => {
	assert.deepEqual(navUrlsOf('https://www.nav.no'), ['https://www.nav.no/']);
	assert.deepEqual(navUrlsOf('https://www.nav.no/'), ['https://www.nav.no/']);
	assert.deepEqual(navUrlsOf('nav.no//'), ['https://www.nav.no/']);
});

test('returns a URL with a query string both with it and without it, the one with it first', () => {
	assert.deepEqual(navUrlsOf('https://www.nav.no/aap?utm_source=x'), [
		'https://www.nav.no/aap?utm_source=x',
		'https://www.nav.no/aap',
	]);
	assert.deepEqual(navUrlsOf('https://www.nav.no/sok?ord=aap#treff'), [
		'https://www.nav.no/sok?ord=aap',
		'https://www.nav.no/sok',
	]);
});

test('keeps the case of the path, and writes a character outside ASCII as the archive has it', () => {
	assert.deepEqual(navUrlsOf('WWW.NAV.NO/AAP'), ['https://www.nav.no/AAP']);
	assert.deepEqual(navUrlsOf('https://www.nav.no/no/person/søk'), ['https://www.nav.no/no/person/s%C3%B8k']);
});

test('returns nothing for another host, for a port, and for a text that is not a URL', () => {
	for (const typed of [
		'https://example.com/aap',
		'https://www.dev.nav.no/aap',
		'https://www.nav.no:8080/aap',
		'https://bruker:passord@www.nav.no/aap',
		'https://bruker@www.nav.no/aap',
		'https://:passord@www.nav.no/aap',
		'aap',
		'',
		'  ',
		'https://',
	]) {
		assert.deepEqual(navUrlsOf(typed), [], typed);
	}
});

test('returns the start of a URL as the archive has it, for the filter', () => {
	assert.equal(urlPrefixOf('www.nav.no/no/nav-og-samfunn'), 'https://www.nav.no/no/nav-og-samfunn');
	assert.equal(urlPrefixOf('www.nav.no/no/nav-og-samfunn/'), 'https://www.nav.no/no/nav-og-samfunn/');
	assert.equal(urlPrefixOf('/no/'), 'https://www.nav.no/no/');
	assert.equal(urlPrefixOf('https://www.nav.no/aap'), 'https://www.nav.no/aap');
	assert.equal(urlPrefixOf('http://nav.no/sok?ord='), 'https://www.nav.no/sok?ord=');
	assert.equal(urlPrefixOf('nav.no/søk'), 'https://www.nav.no/s%C3%B8k');
});

test('returns the front page with a query string as the start of a URL', () => {
	assert.equal(urlPrefixOf('www.nav.no/?x=1'), 'https://www.nav.no/?x=1');
});

test('has no start for an empty text, and for the whole site', () => {
	for (const typed of ['www.nav.no/', 'nav.no', 'https://www.nav.no', '', '  ']) {
		assert.equal(urlPrefixOf(typed), undefined, typed);
	}
});

test('returns a text that is not a URL on nav.no as it is, for the filter', () => {
	assert.equal(urlPrefixOf('https://example.com/'), 'https://example.com/');
	assert.equal(urlPrefixOf('  aap '), 'aap');
	assert.equal(urlPrefixOf('https://www.nav.no:8080/aap'), 'https://www.nav.no:8080/aap');
});

// Found in the viewer in dev on 2026-12-09: every URL in the archive there starts with this origin
const DEV = 'https://www.ekstern.dev.nav.no';

test('reads a URL on nav.no, on the host of the origin, and a path, as the path on the origin that is given', () => {
	for (const typed of [
		'/aap',
		'www.nav.no/aap/',
		'nav.no/aap#hvem',
		'https://www.ekstern.dev.nav.no/aap',
		'http://www.ekstern.dev.nav.no/aap',
		'www.ekstern.dev.nav.no/aap',
		'HTTPS://WWW.EKSTERN.DEV.NAV.NO/aap',
	]) {
		assert.deepEqual(navUrlsOf(typed, DEV), ['https://www.ekstern.dev.nav.no/aap'], typed);
	}
	assert.deepEqual(navUrlsOf('https://www.ekstern.dev.nav.no/sok?ord=aap#treff', DEV), [
		'https://www.ekstern.dev.nav.no/sok?ord=aap',
		'https://www.ekstern.dev.nav.no/sok',
	]);
	assert.deepEqual(navUrlsOf('www.ekstern.dev.nav.no', DEV), ['https://www.ekstern.dev.nav.no/']);
});

test('returns nothing for a host that is neither nav.no nor the host of the origin', () => {
	for (const typed of [
		'www.ansatt.dev.nav.no/aap',
		'https://www.dev.nav.no/aap',
		'https://example.com/aap',
		'https://www.ekstern.dev.nav.no:8080/aap',
		'https://bruker@www.ekstern.dev.nav.no/aap',
		'https://www.nav.no:8080/aap',
	]) {
		assert.deepEqual(navUrlsOf(typed, DEV), [], typed);
	}
	// Without the origin, the host of the archive in dev is another host
	assert.deepEqual(navUrlsOf('https://www.ekstern.dev.nav.no/aap'), []);
});

test('reads the host of an origin with a port only with that port', () => {
	const local = 'http://localhost:8080';

	assert.deepEqual(navUrlsOf('localhost:8080/aap', local), ['http://localhost:8080/aap']);
	assert.deepEqual(navUrlsOf('https://localhost:8080/aap', local), ['http://localhost:8080/aap']);
	assert.deepEqual(navUrlsOf('nav.no/aap', local), ['http://localhost:8080/aap']);
	assert.deepEqual(navUrlsOf('http://localhost/aap', local), []);
	assert.deepEqual(navUrlsOf('localhost:8081/aap', local), []);
});

test('returns the start of a URL on the origin that is given, for the filter', () => {
	assert.equal(urlPrefixOf('www.nav.no/no/', DEV), 'https://www.ekstern.dev.nav.no/no/');
	assert.equal(urlPrefixOf('https://www.ekstern.dev.nav.no/no/', DEV), 'https://www.ekstern.dev.nav.no/no/');
	assert.equal(urlPrefixOf('/no/', DEV), 'https://www.ekstern.dev.nav.no/no/');
	assert.equal(urlPrefixOf('https://example.com/', DEV), 'https://example.com/');
	assert.equal(urlPrefixOf('www.ansatt.dev.nav.no/no/', DEV), 'www.ansatt.dev.nav.no/no/');
	// Without the origin, the host of the archive in dev is a text that no URL of the archive starts with
	assert.equal(urlPrefixOf('www.ekstern.dev.nav.no/no/'), 'www.ekstern.dev.nav.no/no/');
});

test('has no start for the whole site on the origin that is given, nor for nav.no', () => {
	for (const typed of ['www.ekstern.dev.nav.no', 'https://www.ekstern.dev.nav.no/', 'nav.no', 'www.nav.no/']) {
		assert.equal(urlPrefixOf(typed, DEV), undefined, typed);
	}
});

test('reads an origin with or without the slash at the end, as the origin', () => {
	assert.equal(siteOriginOf('https://www.ekstern.dev.nav.no/'), DEV);
	assert.equal(siteOriginOf(DEV), DEV);
	assert.equal(siteOriginOf('HTTPS://WWW.Ekstern.dev.nav.no'), DEV);
	assert.equal(siteOriginOf('http://localhost:8080'), 'http://localhost:8080');
	assert.equal(siteOriginOf('https://www.nav.no:443'), 'https://www.nav.no');
	assert.deepEqual(navUrlsOf('/aap', 'https://www.ekstern.dev.nav.no/'), ['https://www.ekstern.dev.nav.no/aap']);
});

test('throws a RangeError with the value for an origin that is not an origin', () => {
	for (const value of [
		'',
		'www.ekstern.dev.nav.no',
		'https://www.ekstern.dev.nav.no/aap',
		'https://www.ekstern.dev.nav.no?',
		'https://www.ekstern.dev.nav.no/?x=1',
		'https://www.ekstern.dev.nav.no#',
		'https://bruker@www.ekstern.dev.nav.no',
		'https://bruker:passord@www.ekstern.dev.nav.no',
		'ftp://www.ekstern.dev.nav.no',
		'https://',
	]) {
		const error = { name: 'RangeError', message: `Not an origin, such as https://www.nav.no: "${value}"` };
		assert.throws(() => siteOriginOf(value), error, value);
		assert.throws(() => navUrlsOf('/aap', value), error, value);
		assert.throws(() => urlPrefixOf('/aap', value), error, value);
	}
});
