import { initializeApp, initializeAuth, indexedDBLocalPersistence,
  GoogleAuthProvider, signInWithCredential, signOut } from './vendor/firebase.mjs';
import { config } from './config.mjs';
import { createAuthService, propertyRequest, errorMessage } from './auth.mjs';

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

chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (!['account:status', 'account:signIn', 'account:signOut', 'property:save'].includes(message?.type)) return;
  // A listing content script has the same extension ID. Require our own popup URL as well.
  const popup = new URL(chrome.runtime.getURL('popup.html'));
  let caller;
  try { caller = new URL(sender.url); } catch { return; }
  if (sender.id !== chrome.runtime.id || caller.protocol !== popup.protocol ||
      caller.host !== popup.host || caller.pathname !== popup.pathname) return;
  (async () => {
    let result = null;
    if (message.type === 'account:signIn') await service.signIn();
    if (message.type === 'account:signOut') await service.signOut();
    // Read the captured record ourselves rather than accepting property data or a target URL from a message.
    if (message.type === 'property:save') {
      const { record } = await chrome.storage.session.get('record');
      result = await service.save(propertyRequest(record, message.address));
    }
    return { ok: true, state: await service.status(), result };
  })().then(respond, error => respond({ ok: false, error: errorMessage(error) }));
  return true;
});
