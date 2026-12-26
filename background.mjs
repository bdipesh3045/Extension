import { initializeApp, initializeAuth, indexedDBLocalPersistence,
  GoogleAuthProvider, signInWithCredential, signOut } from './vendor/firebase.mjs';
import { config } from './config.mjs';
import { createAuthService, propertyRequest, errorMessage, UserError } from './auth.mjs';

let authReady;
const service = createAuthService({
  config,
  oauthClientId: chrome.runtime.getManifest().oauth2?.client_id,
  identity: chrome.identity,
  getAuth() {
    if (!authReady) authReady = (async () => {
      const auth = initializeAuth(initializeApp(config.firebase), { persistence: indexedDBLocalPersistence });
      await auth.authStateReady();
      return auth;
    })();
    return authReady;
  },
  googleCredential: token => GoogleAuthProvider.credential(null, token),
  signInWithCredential, signOut, fetch
});

// A match belongs to the exact listing the user reviewed; any edit to the listing discards it.
async function reviewed(address) {
  const { record, matches } = await chrome.storage.session.get(['record', 'matches']);
  const property = propertyRequest(record, address ?? record?.address);
  const key = JSON.stringify(property);
  return { property, key, matches: matches?.key === key ? matches.items : null };
}
async function state() {
  const { matches } = await reviewed().catch(() => ({ matches: null }));
  return { ...await service.status(), matches };
}

chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (!['account:status', 'account:signIn', 'account:signOut', 'property:lookup', 'property:save'].includes(message?.type)) return;
  // A listing content script has the same extension ID. Require our own popup URL as well.
  const popup = new URL(chrome.runtime.getURL('popup.html'));
  let caller;
  try { caller = new URL(sender.url); } catch { return; }
  if (sender.id !== chrome.runtime.id || caller.protocol !== popup.protocol ||
      caller.host !== popup.host || caller.pathname !== popup.pathname) return;
  (async () => {
    let result = null;
    if (message.type === 'account:signIn') await service.signIn();
    if (message.type === 'account:signOut') {
      await chrome.storage.session.remove('matches');
      await service.signOut();
    }
    // Read the captured record ourselves rather than accepting property data or a target URL from a message.
    if (message.type === 'property:lookup') {
      const { property, key } = await reviewed(message.address);
      const items = await service.lookup(property);
      await chrome.storage.session.set({ matches: { key, items } });
    }
    if (message.type === 'property:save') {
      const { property, matches } = await reviewed(message.address);
      if (!matches) throw new UserError('The listing changed. Find the parcel again before saving.');
      result = await service.save({ ...property, matches });
      // Keep the matches after a partial failure so the user can retry.
      if (!result.failed.length) await chrome.storage.session.remove('matches');
    }
    return { ok: true, state: await state(), result };
  })().then(respond, error => respond({ ok: false, error: errorMessage(error) }));
  return true;
});
