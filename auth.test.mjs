import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import { createAuthService, backendBase, listingRequest, errorMessage, UserError } from './auth.mjs';
const require = createRequire(import.meta.url);
const config = {
  firebase: { apiKey: 'public-key', projectId: 'test-project', appId: 'test-app' },
  backendOrigin: 'https://api.example.com'
};
const record = { address: '123 Main St, Heber, AZ 85928', ids: ['20127009A'],
  state: { name: 'Arizona', path: '/us/az' }, county: { name: 'Navajo County', slug: 'navajo' },
  source: 'https://www.zillow.com/homedetails/example/123_zpid/' };
const listing = listingRequest(record, record.address);
assert.deepEqual(listing, { url: record.source, address: record.address, path: '/us/az/navajo', parcel_numbers: ['20127009A'] });
assert.deepEqual(listingRequest({ ...record, ids: ['1001', '1002', '1001'] }, record.address).parcel_numbers, ['1001', '1002']);
// The backend can find the parcel from the address later, so a missing ID or county does not block saving.
assert.deepEqual(listingRequest({ ...record, ids: [], county: null }, record.address), { url: record.source, address: record.address });
assert.deepEqual(listingRequest({ ...record, address: '' }, ''), { url: record.source, path: '/us/az/navajo', parcel_numbers: ['20127009A'] });
assert.throws(() => listingRequest(undefined, ''), /Open a/);
assert.throws(() => listingRequest(record, 'Different property'), /match/);
assert.throws(() => listingRequest({ ...record, address: '', county: null }, ''), /address/);
assert.throws(() => listingRequest({ ...record, address: 'A'.repeat(256) }, 'A'.repeat(256)), /too long/);
assert.throws(() => listingRequest({ ...record, ids: ['<script>123'] }, record.address), /parcel ID/);
assert.throws(() => listingRequest({ ...record, ids: Array.from({ length: 21 }, (_, i) => `100${i}`) }, record.address), /20/);
for (const source of ['', 'https://zillow.com.evil.test/', 'http://www.zillow.com/homedetails/1_zpid/', 'https://user:pass@www.zillow.com/'])
  assert.throws(() => listingRequest({ ...record, source }, record.address), /Zillow or Realtor/);
assert.equal(backendBase({ backendOrigin: 'http://localhost:8000' }).origin, 'http://localhost:8000');
assert.equal(backendBase({ backendOrigin: '' }), null);
for (const backendOrigin of ['http://api.example.com', 'https://user:pass@api.example.com', 'https://api.example.com/other', 'https://api.example.com?token=secret'])
  assert.throws(() => backendBase({ backendOrigin }));

const auth = { currentUser: null };
const requests = [], removed = [];
const reply = (status, body = {}) => ({ ok: status < 300, status, json: async () => body });
let respond = () => reply(201, { id: 7 }), loginFailure, signInCount = 0, cleared = false, tokenCount = 0;
const user = { uid: 'firebase-user-1', email: 'person@example.com', displayName: 'Person',
  getIdToken: async () => `firebase-token-${++tokenCount}` };
const dependencies = {
  config, oauthClientId: 'test.apps.googleusercontent.com',
  identity: {
    getAuthToken: async options => { assert.equal(options.interactive, true); return { token: 'google-access-token' }; },
    removeCachedAuthToken: async ({ token }) => removed.push(token),
    clearAllCachedAuthTokens: async () => { cleared = true; }
  },
  getAuth: async () => auth,
  googleCredential: token => ({ accessToken: token }),
  signInWithCredential: async (target, credential) => {
    assert.equal(credential.accessToken, 'google-access-token');
    signInCount++;
    if (loginFailure) throw loginFailure;
    target.currentUser = user;
  },
  signOut: async target => { target.currentUser = null; },
  fetch: async (url, options) => { requests.push([url, options]); return respond(new URL(url).pathname, options.body && JSON.parse(options.body), options.method); }
};
const service = createAuthService(dependencies);
await assert.rejects(service.save(listing), /Sign in/);
assert.equal(requests.length, 0);
await service.signIn();
const state = await service.status();
assert.equal(state.user.uid, user.uid);
assert.equal(JSON.stringify(state).includes('token'), false);
assert.equal(state.apiPermission, 'https://api.example.com/*');
assert.deepEqual(await service.save(listing), { created: true });
assert.equal(requests.length, 1, 'One click sends one request');
assert.equal(requests[0][0], 'https://api.example.com/api/v1/accounts/saved-listings/');
assert.equal(requests[0][1].method, 'POST');
assert.deepEqual(JSON.parse(requests[0][1].body), listing);
assert.equal(requests[0][1].headers.Authorization, 'Bearer firebase-token-1');
assert.equal(requests[0][1].redirect, 'error');
assert.equal(requests[0][1].credentials, 'omit');
respond = () => reply(200, { id: 7 });
assert.deepEqual(await service.save(listing), { created: false });
for (const [status, message] of [[400, /did not accept/], [401, /rejected your session/], [403, /verified/],
  [404, /does not support/], [429, /Too many/], [500, /could not save/]]) {
  const calls = requests.length;
  respond = () => reply(status);
  await assert.rejects(service.save(listing), message);
  assert.equal(requests.length, calls + 1, 'Never automatically replay a request');
}
// A success status alone is not proof: the reply must contain the saved listing.
for (const body of [null, {}, { id: '7' }, { detail: 'ok' }]) {
  respond = () => reply(201, body);
  await assert.rejects(service.save(listing), /did not confirm/);
}
respond = () => ({ ok: true, status: 200, json: async () => { throw new SyntaxError('HTML page'); } });
await assert.rejects(service.save(listing), /did not confirm/);
respond = () => { throw new TypeError('offline'); };
await assert.rejects(service.save(listing), /Could not reach/);
respond = () => reply(201, { id: 7 });
await service.signOut();
assert.equal(auth.currentUser, null);
assert.equal(cleared, true);
await assert.rejects(service.save(listing), /Sign in/);
loginFailure = Object.assign(new Error('provider failure'), { code: 'auth/invalid-credential' });
await assert.rejects(service.signIn());
assert.deepEqual(removed, ['google-access-token']);
assert.equal((await service.status()).busy, false);
assert.equal(errorMessage(new Error('sensitive backend detail')), 'Could not complete this action. Check the Firebase and Google sign-in configuration.');

const unconfigured = createAuthService({ ...dependencies, oauthClientId: 'REPLACE_WITH_CLIENT_ID' });
assert.equal((await unconfigured.status()).configured, false);
const oldCount = signInCount;
await assert.rejects(unconfigured.signIn(), /needs setup/);
assert.equal(signInCount, oldCount);
let release;
const pending = createAuthService({ ...dependencies, identity: { ...dependencies.identity,
  getAuthToken: () => new Promise(resolve => { release = resolve; }) } });
loginFailure = null;
const signingIn = pending.signIn();
await new Promise(resolve => setImmediate(resolve));
assert.equal((await pending.status()).busy, true);
await assert.rejects(pending.signOut(), /still running/);
release({ token: 'google-access-token' });
await signingIn;

// Exercise the actual worker message boundary, including untrusted listing senders.
let listener;
const workerAuth = { currentUser: user, authStateReady: async () => {} };
const session = { record };
const chrome = {
  runtime: {
    id: 'trusted-extension',
    getManifest: () => ({ oauth2: { client_id: 'test.apps.googleusercontent.com' } }),
    getURL: path => `chrome-extension://trusted-extension/${path}`,
    onMessage: { addListener: fn => { listener = fn; } }
  },
  identity: dependencies.identity,
  storage: { session: {
    get: async () => ({ ...session }), set: async value => Object.assign(session, value),
    remove: async key => { delete session[key]; }
  } }
};
const source = readFileSync(new URL('./background.mjs', import.meta.url), 'utf8')
  .replace(/import[\s\S]*?from '[^']+';\n/g, '');
vm.runInNewContext(source, {
  chrome, config, createAuthService, listingRequest, errorMessage, URL,
  initializeApp: () => ({}), initializeAuth: () => workerAuth,
  indexedDBLocalPersistence: {}, GoogleAuthProvider: { credential: dependencies.googleCredential },
  signInWithCredential: dependencies.signInWithCredential, signOut: dependencies.signOut,
  fetch: dependencies.fetch
});
for (const sender of [
  { id: 'trusted-extension', url: record.source, tab: { id: 1 } },
  { id: 'another-extension', url: 'chrome-extension://trusted-extension/popup.html' },
  { id: 'trusted-extension', url: 'chrome-extension://trusted-extension/popup.html.evil' },
  { id: 'trusted-extension', url: 'https://www.zillow.com/homedetails/example/', tab: { id: 1 } }
]) assert.equal(listener({ type: 'property:save' }, sender, () => assert.fail('Untrusted sender accepted')), undefined);
const dispatch = message => new Promise(resolve => {
  assert.equal(listener(message, { id: 'trusted-extension', url: 'chrome-extension://trusted-extension/popup.html?clear' }, resolve), true);
});
const before = requests.length;
assert.equal((await dispatch({ type: 'property:save', address: 'Wrong address' })).ok, false);
assert.equal(requests.length, before);
const done = await dispatch({ type: 'property:save', address: record.address, url: 'https://evil.test', parcel_numbers: ['999'] });
assert.equal(done.result.created, true);
assert.equal(requests.length, before + 1);
assert.deepEqual(JSON.parse(requests.at(-1)[1].body), listing, 'The worker reads the captured listing, not the message');
await dispatch({ type: 'account:signOut' });
assert.equal((await dispatch({ type: 'property:save', address: record.address })).ok, false);

// The popup shows "Saved" only after a confirmed reply, and offers Save again when the listing changes.
const nodes = {};
const element = selector => nodes[selector] ??= { textContent: '', value: '', className: '', style: {} };
let recordChanged, answer;
const account = { configured: true, backendConfigured: true, busy: false, apiPermission: 'https://api.example.com/*', user: { email: 'person@example.com' } };
const popupChrome = {
  runtime: { sendMessage: async ({ type }) => type === 'property:save' ? answer() : { ok: true, state: account } },
  permissions: { request: async () => true },
  storage: { session: { onChanged: { addListener: fn => { recordChanged = fn; } } } }
};
vm.runInNewContext(readFileSync(new URL('./popup-auth.js', import.meta.url), 'utf8'),
  { document: { querySelector: element }, chrome: popupChrome, setTimeout, clearTimeout });
await new Promise(resolve => setImmediate(resolve));
element('#address').value = record.address;
const button = element('#saveProperty'), result = element('#saveStatus');
assert.equal(button.disabled, false);
answer = async () => ({ ok: false, error: 'Could not reach the backend.' });
await button.onclick();
assert.deepEqual([button.textContent, button.disabled, result.className], ['Save', false, 'failed']);
assert.equal(result.textContent, 'Could not reach the backend.');
answer = async () => ({ ok: true, state: account, result: { created: true } });
await button.onclick();
assert.deepEqual([button.textContent, button.disabled, result.className], ['Saved ✓', true, 'done']);
assert.equal(result.textContent, `${record.address} is saved to your DreamBuilds account.`);
recordChanged({ record: {} });
assert.deepEqual([button.textContent, button.disabled, result.textContent], ['Save', false, '']);
answer = async () => { recordChanged({ record: {} }); return { ok: true, state: account, result: { created: true } }; };
await button.onclick();
assert.equal(button.textContent, 'Save', 'A listing edited during the save can be saved again');

answer = async () => ({ ok: true, state: account, result: { created: false } });
await button.onclick();
assert.equal(button.textContent, 'Saved ✓');
await element('#signOut').onclick();
assert.deepEqual([button.textContent, result.textContent], ['Save', ''], 'Saved never carries over to another account');

// Verify the backend middleware calls Firebase Admin and never accepts a client-supplied UID.
const requireFirebaseUser = require('./backend/require-firebase-user.cjs');
const verifyCalls = [];
let verifyFailure;
const middleware = requireFirebaseUser({ verifyIdToken: async (...args) => {
  verifyCalls.push(args);
  if (verifyFailure) throw verifyFailure;
  return { uid: 'verified-owner', email: 'person@example.com' };
} });
async function backend(header) {
  const req = { headers: { authorization: header }, body: { userId: 'victim' } };
  const res = { statusCode: null, status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; } };
  let next = false;
  await middleware(req, res, () => { next = true; });
  return { req, res, next };
}
assert.equal((await backend(undefined)).res.statusCode, 401);
assert.equal((await backend('Bearer a b')).res.statusCode, 401);
assert.equal(verifyCalls.length, 0);
const verified = await backend('Bearer firebase-id-token');
assert.deepEqual(verifyCalls.at(-1), ['firebase-id-token', true]);
assert.equal(verified.next, true);
assert.equal(verified.req.auth.uid, 'verified-owner');
assert.notEqual(verified.req.auth.uid, verified.req.body.userId);
for (const code of ['auth/invalid-id-token', 'auth/id-token-expired', 'auth/id-token-revoked', 'auth/user-disabled']) {
  verifyFailure = { code };
  const rejected = await backend('Bearer rejected-token');
  assert.equal(rejected.res.statusCode, 401);
  assert.equal(rejected.next, false);
}
verifyFailure = { code: 'auth/internal-error' };
assert.equal((await backend('Bearer valid-but-unverifiable')).res.statusCode, 503);
assert.equal(errorMessage(new UserError('Public message')), 'Public message');
console.log('Auth, token handling, request isolation, worker sender checks and backend verification checks passed');
