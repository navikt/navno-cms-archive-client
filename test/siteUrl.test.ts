// node:test's test() returns a promise the runner tracks itself
/* oxlint-disable typescript/no-floating-promises */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { navUrlsOf, SITE_ORIGIN, urlPrefixOf } from '../src/siteUrl.ts';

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
