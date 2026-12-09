// Reads a nav.no URL as the user typed or pasted it, into the form that the archive has. The ingester makes the URL of
// a snapshot with `new URL(path, origin).href`: the origin that it is given and the path, with no slash at the end, no
// fragment, and a character outside ASCII percent-encoded. That origin is `https://www.nav.no` in prod, and is the
// `siteOrigin` of the functions here. The replay in dev was given `https://www.ekstern.dev.nav.no`.

/**
 * The origin of nav.no, which the URLs of an archive in prod have, and the `siteOrigin` of an archive when none is
 * given. An archive in dev has another, such as `https://www.ekstern.dev.nav.no`.
 */
export const SITE_ORIGIN = 'https://www.nav.no';

// The hosts of nav.no. A URL on them is read as the same path on the origin of the archive, whatever that origin is: the
// form "Open a historical page" asks for the URL of the page on nav.no, and a page in dev has the path it has there.
const NAV_HOSTS = new Set(['www.nav.no', 'nav.no']);

/**
 * Returns an origin without the slash at the end: `http:` or `https:`, a host and a port, and nothing else. Throws a
 * `RangeError` for a value that is not such an origin, with the value in the message.
 *
 * @example
 * `siteOriginOf('https://www.ekstern.dev.nav.no/')` → `'https://www.ekstern.dev.nav.no'`
 *
 * `siteOriginOf('http://localhost:8080')` → `'http://localhost:8080'`
 *
 * `siteOriginOf('https://www.nav.no/aap')` throws `RangeError: Not an origin, such as https://www.nav.no: "https://www.nav.no/aap"`
 */
export const siteOriginOf = (value: string): string => {
	let url: URL | undefined;
	// `URL.canParse()` needs Chrome 120, and Nav's supported browsers go back to Chrome 108
	try {
		url = new URL(value);
	} catch {
		url = undefined;
	}
	// `href` has the user, the password, the path, a `?` and a `#` that the value has, also an empty query or fragment
	if (url === undefined || !['https:', 'http:'].includes(url.protocol) || url.href !== `${url.origin}/`) {
		throw new RangeError(`Not an origin, such as ${SITE_ORIGIN}: "${value}"`);
	}
	return url.origin;
};

// Reads a text as a URL on the site, or returns undefined. The site is nav.no and the host of the origin. A text that
// starts with `/` is a path on the site, and a text without `http://` or `https://` gets `https://` before it.
//
// `siteUrlOf('nav.no/aap#hvem', 'https://www.nav.no')?.pathname` → `'/aap'`
//
// `siteUrlOf('https://www.nav.no:8080/aap', 'https://www.nav.no')` → `undefined`
//
// `siteUrlOf('http://www.ekstern.dev.nav.no/aap', 'https://www.ekstern.dev.nav.no')?.pathname` → `'/aap'`
const siteUrlOf = (typed: string, origin: string): URL | undefined => {
	const text = typed.trim();
	const absolute = text.startsWith('/') ? `${origin}${text}` : /^https?:\/\//iu.test(text) ? text : `https://${text}`;
	let url: URL;
	try {
		url = new URL(absolute);
	} catch {
		return undefined;
	}
	const site = new URL(origin);
	// `http` and `https` are both read as the protocol of the origin, so a port is compared as it is written
	const onNav = NAV_HOSTS.has(url.hostname) && url.port === '';
	const onOrigin = url.hostname === site.hostname && url.port === site.port;
	return (onNav || onOrigin) && url.username === '' && url.password === '' ? url : undefined;
};

/**
 * Returns the URLs that the archive can have for a nav.no URL as the user typed it, the most exact first. `nav.no`,
 * `www.nav.no` and the host of `siteOrigin` are read as `siteOrigin`, `http` as `https`, and a text that starts with
 * `/` as a path. The fragment and every slash at the end of the path are left out, except the slash of the front page.
 * A URL with a query string gives two URLs: with the query string, and without it. A text that is not a URL on the
 * site gives none. Throws a `RangeError` for a `siteOrigin` that is not an origin.
 *
 * @example
 * `navUrlsOf('nav.no/aap/')` → `['https://www.nav.no/aap']`
 *
 * `navUrlsOf('https://www.nav.no/sok?ord=aap#treff')` → `['https://www.nav.no/sok?ord=aap', 'https://www.nav.no/sok']`
 *
 * `navUrlsOf('https://www.nav.no/no/person/søk')` → `['https://www.nav.no/no/person/s%C3%B8k']`
 *
 * `navUrlsOf('https://example.com/aap')` → `[]`
 *
 * `navUrlsOf('www.nav.no/aap/', 'https://www.ekstern.dev.nav.no')` → `['https://www.ekstern.dev.nav.no/aap']`, and the
 * same for `'/aap'` and `'http://www.ekstern.dev.nav.no/aap'`
 *
 * `navUrlsOf('www.ansatt.dev.nav.no/aap', 'https://www.ekstern.dev.nav.no')` → `[]`
 *
 * @param siteOrigin The origin of the URLs in the archive
 */
export const navUrlsOf = (typed: string, siteOrigin: string = SITE_ORIGIN): string[] => {
	const origin = siteOriginOf(siteOrigin);
	const url = siteUrlOf(typed, origin);
	if (!url) return [];
	const withoutQuery = `${origin}${url.pathname.replace(/\/+$/u, '') || '/'}`;
	return url.search === '' ? [withoutQuery] : [`${withoutQuery}${url.search}`, withoutQuery];
};

/**
 * Returns what the URL of a version has to start with, for the filter "URL starts with". The host is read as
 * `navUrlsOf()` reads it. The path and the query string keep the case they are typed in, and a slash at the end, and a
 * character outside ASCII is percent-encoded, as the archive has it. A text that is not a URL on the site is returned
 * as it is, without the spaces around it: no URL in the archive starts with it. An empty text, and the whole site
 * without a query string, is no filter. Throws a `RangeError` for a `siteOrigin` that is not an origin.
 *
 * @example
 * `urlPrefixOf('www.nav.no/no/')` → `'https://www.nav.no/no/'`
 *
 * `urlPrefixOf('nav.no/søk')` → `'https://www.nav.no/s%C3%B8k'`
 *
 * `urlPrefixOf('www.nav.no/?x=1')` → `'https://www.nav.no/?x=1'`
 *
 * `urlPrefixOf('nav.no')` → `undefined`
 *
 * `urlPrefixOf('https://example.com/')` → `'https://example.com/'`
 *
 * `urlPrefixOf('www.nav.no/no/', 'https://www.ekstern.dev.nav.no')` → `'https://www.ekstern.dev.nav.no/no/'`
 *
 * `urlPrefixOf('www.ekstern.dev.nav.no', 'https://www.ekstern.dev.nav.no')` → `undefined`
 *
 * @param siteOrigin The origin of the URLs in the archive
 */
export const urlPrefixOf = (typed: string, siteOrigin: string = SITE_ORIGIN): string | undefined => {
	const origin = siteOriginOf(siteOrigin);
	const text = typed.trim();
	if (text === '') return undefined;
	const url = siteUrlOf(text, origin);
	if (!url) return text;
	if (url.pathname === '/' && url.search === '') return undefined;
	return `${origin}${url.pathname}${url.search}`;
};
