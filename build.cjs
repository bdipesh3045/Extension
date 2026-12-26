// Bundle the official SDK locally: Manifest V3 must not load remote JavaScript.
require('esbuild').build({
  stdin: {
    contents: `export { initializeApp } from 'firebase/app';
      export { initializeAuth, indexedDBLocalPersistence, GoogleAuthProvider,
        signInWithCredential, signOut } from 'firebase/auth/web-extension';`,
    resolveDir: __dirname
  },
  outfile: 'vendor/firebase.mjs',
  bundle: true,
  format: 'esm',
  platform: 'browser',
  target: 'chrome120',
  minify: true,
  legalComments: 'eof'
}).catch(() => process.exit(1));
