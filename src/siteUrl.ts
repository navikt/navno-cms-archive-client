// Reads a nav.no URL as the user typed or pasted it, into the form that the archive has. The ingester makes the URL of
// a snapshot with `new URL(path, origin).href`: `https://www.nav.no` and the path, with no slash at the end, no
// fragment, and a character outside ASCII percent-encoded.

/** The origin that every URL in the archive has. An archive in dev can have another. */
export const SITE_ORIGIN = 'https://www.nav.no';

const SITE_HOSTS = new Set(['www.nav.no', 'nav.no']);

// Reads a text as a URL on nav.no, or returns undefined. A text that starts with `/` is a path on nav.no, and a text
// without `http://` or `https://` gets `https://` before it.
//
// `siteUrlOf('nav.no/aap#hvem')?.pathname` → `'/aap'`
//
// `siteUrlOf('https://www.nav.no:8080/aap')` → `undefined`
const siteUrlOf = (typed: string): URL | undefined => {
	const text = typed.trim();
	const absolute = text.startsWith('/')
		? `${SITE_ORIGIN}${text}`
		: /^https?:\/\//iu.test(text)
			? text
			: `https://${text}`;
	let url: URL;
	// `URL.canParse()` needs Chrome 120, and Nav's supported browsers go back to Chrome 108
	try {
		url = new URL(absolute);
	} catch {
		return undefined;
	}
	const onSite = SITE_HOSTS.has(url.hostname) && url.port === '' && url.username === '' && url.password === '';
	return onSite ? url : undefined;
};

/**
 * Returns the URLs that the archive can have for a nav.no URL as the user typed it, the most exact first. `nav.no` is
 * read as `www.nav.no`, `http` as `https`, and a text that starts with `/` as a path. The fragment and every slash at
 * the end of the path are left out, except the slash of the front page. A URL with a query string gives two URLs: with
 * the query string, and without it. A text that is not a URL on nav.no gives none.
 *
 * @example
 * `navUrlsOf('nav.no/aap/')` → `['https://www.nav.no/aap']`
 *
 * `navUrlsOf('https://www.nav.no/sok?ord=aap#treff')` → `['https://www.nav.no/sok?ord=aap', 'https://www.nav.no/sok']`
 *
 * `navUrlsOf('https://www.nav.no/no/person/søk')` → `['https://www.nav.no/no/person/s%C3%B8k']`
 *
 * `navUrlsOf('https://example.com/aap')` → `[]`
 */
export const navUrlsOf = (typed: string): string[] => {
	const url = siteUrlOf(typed);
	if (!url) return [];
	const withoutQuery = `${SITE_ORIGIN}${url.pathname.replace(/\/+$/u, '') || '/'}`;
	return url.search === '' ? [withoutQuery] : [`${withoutQuery}${url.search}`, withoutQuery];
};

/**
 * Returns what the URL of a version has to start with, for the filter "URL starts with". The host is read as
 * `navUrlsOf()` reads it. The path and the query string keep the case they are typed in, and a slash at the end, and a
 * character outside ASCII is percent-encoded, as the archive has it. A text that is not a URL on nav.no is returned as
 * it is, without the spaces around it: no URL in the archive starts with it. An empty text, and the whole site without
 * a query string, is no filter.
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
 */
export const urlPrefixOf = (typed: string): string | undefined => {
	const text = typed.trim();
	if (text === '') return undefined;
	const url = siteUrlOf(text);
	if (!url) return text;
	if (url.pathname === '/' && url.search === '') return undefined;
	return `${SITE_ORIGIN}${url.pathname}${url.search}`;
};
