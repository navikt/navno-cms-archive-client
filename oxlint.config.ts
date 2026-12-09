import { defineConfig } from 'oxlint';

export default defineConfig({
	plugins: ['typescript', 'unicorn', 'oxc', 'promise'],
	categories: { correctness: 'error', suspicious: 'error', perf: 'error' },
	options: { reportUnusedDisableDirectives: 'warn', typeAware: true },
	rules: {
		'no-console': 'error',
		'typescript/no-explicit-any': 'error',
		// It would flag every deliberate cast, as in navno-search-frontend
		'typescript/no-unsafe-type-assertion': 'off',
		// The next three are the viewer's, which the code was moved from.
		// OpenSearch answers with a document in `_source`
		'no-underscore-dangle': ['error', { allow: ['_source'] }],
		// The rules ask for toSorted() and toReversed(), which need Chrome 110. Nav's supported browsers
		// (@navikt/browserslist-config) go back to Chrome 108, and the functions without a request also run in the browser.
		'unicorn/no-array-sort': 'off',
		'unicorn/no-array-reverse': 'off',
	},
	ignorePatterns: ['dist'],
});
