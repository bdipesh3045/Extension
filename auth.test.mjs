import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import { createAuthService, backendBase, propertyRequest, errorMessage, UserError } from './auth.mjs';
const require = createRequire(import.meta.url);
const config = {
  firebase: { apiKey: 'public-key', projectId: 'test-project', appId: 'test-app' },
  backendOrigin: 'https://api.example.com'
};
const record = { address: '123 Main St, Heber, AZ 85928', ids: ['20127009A'],
  state: { name: 'Arizona', path: '/us/az' }, county: { name: 'Navajo County', slug: 'navajo' },
  source: 'https://www.zillow.com/homedetails/example/123_zpid/' };
const property = propertyRequest(record, record.address);
assert.deepEqual(property, { address: record.address, path: '/us/az/navajo', ids: ['20127009A'], source: record.source });
assert.throws(() => propertyRequest(record, 'Different property'), /match/);
assert.throws(() => propertyRequest({ ...record, ids: [] }, record.address), /parcel ID/);
assert.throws(() => propertyRequest({ ...record, ids: Array.from({ length: 21 }, (_, i) => `100${i}`) }, record.address), /20/);
assert.throws(() => propertyRequest({ ...record, county: null }, record.address), /county/);
assert.throws(() => propertyRequest({ ...record, source: 'https://zillow.com.evil.test/' }, record.address), /listing URL/);
assert.equal(backendBase({ backendOrigin: 'http://localhost:8000' }).origin, 'http://localhost:8000');
assert.equal(backendBase({ backendOrigin: '' }), null);
for (const backendOrigin of ['http://api.example.com', 'https://user:pass@api.example.com', 'https://api.example.com/other', 'https://api.example.com?token=secret'])
  assert.throws(() => backendBase({ backendOrigin }));

const auth = { currentUser: null };
const requests = [], removed = [];
const UUID = '6fd59b60-4fa8-4049-99cc-f46322c8587e', UUID2 = '7fd59b60-4fa8-4049-99cc-f46322c8587e';
const reply = (status, body = {}) => ({ ok: status < 300, status, json: async () => body });
const parcel = (uuid = UUID, savedId = null) => reply(200, { location: { count: 1, results: [{ uuid,
  address: { street: '123 Main St', city: 'Heber', state: 'AZ', zip_code: '85928' }, lot: { acres: 1.25 },
  account: { saved: !!savedId, saved_property_id: savedId } }] } });
let respond = () => parcel(), loginFailure, signInCount = 0, cleared = false, tokenCount = 0;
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
await assert.rejects(service.lookup(property), /Sign in/);
assert.equal(requests.length, 0);
await service.signIn();
const state = await service.status();
assert.equal(state.user.uid, user.uid);
assert.equal(JSON.stringify(state).includes('token'), false);
assert.equal(state.apiPermission, 'https://api.example.com/*');
const match = { id: '20127009A', uuid: UUID, label: '123 Main St, Heber, AZ, 85928', acres: 1.25, savedId: null };
assert.deepEqual(await service.lookup(property), [match]);
assert.equal(requests[0][0], 'https://api.example.com/api/v1/find/parcels/by-apn/');
assert.deepEqual(JSON.parse(requests[0][1].body), { parcel_number: '20127009A', path: '/us/az/navajo' });
assert.equal(requests[0][1].headers.Authorization, 'Bearer firebase-token-1');
assert.equal(requests[0][1].redirect, 'error');
assert.equal(requests[0][1].credentials, 'omit');

// Lookup outcomes: no match, ambiguous, quota (stops further paid lookups), bad session.
respond = () => reply(200, { location: { count: 0, results: [] } });
assert.match((await service.lookup(property))[0].error, /No parcel/);
respond = () => reply(409, { code: 'ambiguous_parcel_number' });
assert.match((await service.lookup(property))[0].error, /several parcels/);
let calls = requests.length;
respond = () => reply(402, { code: 'quota_exceeded' });
const limited = await service.lookup({ ...property, ids: ['1001', '1002', '1003'] });
assert.equal(requests.length, calls + 1);
assert.equal(limited.length, 3);
assert.ok(limited.every(item => /plan/.test(item.error)));
calls = requests.length;
respond = () => reply(401);
await assert.rejects(service.lookup(property), /rejected your session/);
assert.equal(requests.length, calls + 1, 'Never automatically replay a request');

// One parcel is saved without a folder; an existing save counts as saved.
const job = { address: record.address, path: property.path, source: record.source };
const seen = [];
respond = (path, body, method) => { seen.push([method, path, body]); return reply(201, { id: 7 }); };
assert.deepEqual(await service.save({ ...job, matches: [match] }), { saved: 1, folder: null, failed: [] });
assert.deepEqual(seen, [['POST', '/api/v1/accounts/saved-properties/', { parcel_uuid: UUID, notes: record.source }]]);
respond = () => reply(400, { details: { parcel: ['This property is already saved.'] } });
assert.equal((await service.save({ ...job, matches: [match] })).saved, 1);
respond = () => reply(400, { details: { parcel_uuid: ['Parcel not found.'] } });
assert.equal((await service.save({ ...job, matches: [match] })).failed.length, 1);
respond = () => reply(403);
assert.match((await service.save({ ...job, matches: [match] })).failed[0].error, /verified/);

// Several parcels share a folder: reuse by name, add saved ones, keep partial successes.
const second = { ...match, id: '20127002B', uuid: UUID2, savedId: 9 };
seen.length = 0;
respond = (path, body, method) => {
  seen.push([method, path, body]);
  if (method === 'GET') return reply(200, [{ id: 12, name: record.address.toUpperCase() }]);
  return path.includes('/property-folders/') ? reply(500) : reply(201, { id: 8 });
};
const partial = await service.save({ ...job, matches: [match, second] });
assert.equal(partial.saved, 1);
assert.equal(partial.folder, record.address);
assert.equal(partial.failed[0].id, '20127002B');
assert.deepEqual(seen.slice(1), [
  ['POST', '/api/v1/accounts/saved-properties/', { parcel_uuid: UUID, notes: record.source, folder_ids: [12] }],
  ['POST', '/api/v1/accounts/property-folders/12/properties/', { saved_property_id: 9 }]]);
// Retry after an uncertain save: find the existing row, then put it in the new folder.
seen.length = 0;
respond = (path, body, method) => {
  seen.push([method, path, body]);
  if (method === 'GET') return reply(200, []);
  if (path.endsWith('/property-folders/')) return reply(201, { id: 13 });
  if (path.endsWith('/by-apn/')) return parcel(UUID, 7);
  return path.endsWith('/saved-properties/') ? reply(400, { details: { parcel: ['saved'] } }) : reply(200);
};
assert.equal((await service.save({ ...job, matches: [match, second] })).saved, 2);
assert.deepEqual(seen[1][2], { name: record.address });
assert.ok(seen.some(([, path, body]) => path.endsWith('/13/properties/') && body.saved_property_id === 7));
respond = () => parcel();
await service.signOut();
assert.equal(auth.currentUser, null);
assert.equal(cleared, true);
await assert.rejects(service.lookup(property), /Sign in/);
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
respond = () => parcel();
const source = readFileSync(new URL('./background.mjs', import.meta.url), 'utf8')
  .replace(/import[\s\S]*?from '[^']+';\n/g, '');
vm.runInNewContext(source, {
  chrome, config, createAuthService, propertyRequest, UserError, errorMessage, URL,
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
assert.equal((await dispatch({ type: 'property:lookup', address: 'Wrong address' })).ok, false);
assert.equal((await dispatch({ type: 'property:save', address: record.address })).ok, false, 'Save needs a reviewed match');
assert.equal(requests.length, before);
const looked = await dispatch({ type: 'property:lookup', address: record.address, url: 'https://evil.test' });
assert.equal(looked.state.matches[0].uuid, UUID);
session.record = { ...record, county: { name: 'Apache County', slug: 'apache' } };
assert.equal((await dispatch({ type: 'account:status' })).state.matches, null, 'Edited listings need a new match');
assert.equal((await dispatch({ type: 'property:save', address: record.address })).ok, false);
session.record = record;
respond = () => reply(201, { id: 7 });
const done = await dispatch({ type: 'property:save', address: record.address, matches: [{ uuid: 'evil' }] });
assert.equal(done.result.saved, 1);
assert.equal(done.state.matches, null);
assert.equal(JSON.parse(requests.at(-1)[1].body).parcel_uuid, UUID);
respond = () => parcel();
await dispatch({ type: 'property:lookup', address: record.address });
await dispatch({ type: 'account:signOut' });
assert.equal(session.matches, undefined, 'Matches never cross accounts');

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
