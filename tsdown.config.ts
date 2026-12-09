import { defineConfig } from 'tsdown';

export default defineConfig({
	// One entry for each service that is called: OpenSearch, the bucket of files, and the PDF app
	entry: ['src/index.ts', 'src/files.ts', 'src/pdf.ts'],
	platform: 'node',
	format: 'esm',
	dts: true,
	// One file for each file in `src`, so that a bundler can leave out the files that are not used. An app imports
	// `entriesOf()` and the other functions without a request into the browser, and the files that send a request are
	// then left out, with corgi, speck and `node:crypto`. `sideEffects: false` in `package.json` tells the bundler that
	// a file that is not used can be left out.
	unbundle: true,
});
