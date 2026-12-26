export class UserError extends Error {}

export function errorMessage(error) {
  if (error instanceof UserError) return error.message;
  if (['AbortError', 'TimeoutError'].includes(error?.name))
    return 'Request timed out. It is safe to try again.';
  if (['auth/user-disabled', 'auth/user-token-expired', 'auth/invalid-user-token'].includes(error?.code))
    return 'Your session is no longer valid. Sign out and sign in again.';
  if (error?.code === 'auth/network-request-failed' || error instanceof TypeError)
    return 'Could not connect. Check your internet connection and try again.';
  if (error?.code === 'auth/too-many-requests') return 'Too many attempts. Please try again later.';
  return 'Could not complete this action. Check the Firebase and Google sign-in configuration.';
}

// Limits of the backend's saved-listings endpoint.
const MAX_PARCELS = 20;
const MAX_ADDRESS = 255;
const MAX_URL = 500;
const LISTING_HOSTS = ['zillow.com', 'www.zillow.com', 'realtor.com', 'www.realtor.com'];

export function backendBase(config) {
  if (!config.backendOrigin) return null;
  let base;
  try { base = new URL(config.backendOrigin); }
  catch { throw new UserError('Set a valid backend origin in config.mjs.'); }
  const local = ['localhost', '127.0.0.1'].includes(base.hostname);
  if ((base.protocol !== 'https:' && !(base.protocol === 'http:' && local)) ||
      base.username || base.password || base.pathname !== '/' || base.search || base.hash)
    throw new UserError('Use an HTTPS backend origin without a path. HTTP is allowed only on localhost.');
  return base;
}

function listingUrl(source) {
  let url;
  try { url = new URL(source); } catch { url = null; }
  if (url?.protocol !== 'https:' || url.username || url.password || !LISTING_HOSTS.includes(url.hostname) || url.href.length > MAX_URL)
    throw new UserError('Open a Zillow or Realtor.com listing before saving.');
  return url.href;
}

// Turns the captured listing into the backend's request body. Unknown values are left out:
// the backend needs an address, or parcel IDs with their county.
export function listingRequest(record, address) {
  if (!record) throw new UserError('Open a Zillow or Realtor.com listing before saving.');
  if (address !== record.address) throw new UserError('The address must match the displayed property.');
  const url = listingUrl(record.source);
  if (address.length > MAX_ADDRESS) throw new UserError('The listing address is too long to save.');
  const ids = [...new Set(record.ids)];
  if (ids.some(id => typeof id !== 'string' || id.length > 40 ||
      !/^[a-z0-9][a-z0-9 ./-]*$/i.test(id) || id.replace(/\D/g, '').length < 3))
    throw new UserError('Remove the invalid parcel ID before saving.');
  if (ids.length > MAX_PARCELS) throw new UserError(`Save at most ${MAX_PARCELS} parcels at once. Forget the ones you do not need.`);
  const county = record.county?.slug ? `${record.state?.path}/${record.county.slug}` : '';
  const path = /^\/us\/[a-z]{2}\/[a-z0-9-]+$/.test(county) ? county : '';
  if (!address && !(ids.length && path))
    throw new UserError('No address was found. Add a parcel ID and set the county before saving.');
  return { url, ...(address && { address }), ...(path && { path }), ...(ids.length && { parcel_numbers: ids }) };
}

// Dependencies are supplied by the background worker; tests use simulated Google/Firebase clients.
export function createAuthService({ config, oauthClientId, identity, getAuth,
  googleCredential, signInWithCredential, signOut, fetch: request }) {
  let busy = false;
  const configured = () => ['apiKey', 'projectId', 'appId'].every(key => config.firebase[key]) &&
    !!oauthClientId && !oauthClientId.startsWith('REPLACE_');
  async function exclusive(action) {
    if (busy) throw new UserError('Another account or save action is still running. Please wait.');
    busy = true;
    try { return await action(); } finally { busy = false; }
  }
  async function status() {
    const ready = !!configured();
    const user = ready ? (await getAuth()).currentUser : null;
    const base = backendBase(config);
    return {
      configured: ready, backendConfigured: !!base, busy,
      apiPermission: base ? `${base.origin}/*` : null,
      user: user ? { uid: user.uid, displayName: user.displayName || '', email: user.email || '' } : null
    };
  }
  // Backend error text is never shown; the caller maps any remaining status.
  async function post(path, body) {
    const base = backendBase(config);
    if (!base) throw new UserError('Set the backend origin in config.mjs before saving.');
    if (!configured()) throw new UserError('Set up Google sign-in first.');
    const user = (await getAuth()).currentUser;
    if (!user) throw new UserError('Sign in with Google before saving a property.');
    // Firebase refreshes an expiring token here. Never return it to the popup or a content script.
    const token = await user.getIdToken();
    let response;
    try {
      response = await request(new URL(`/api/v1/${path}`, base).href, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer', cache: 'no-store',
        signal: AbortSignal.timeout(20000)
      });
    } catch (error) {
      if (['AbortError', 'TimeoutError'].includes(error?.name)) throw error;
      throw new UserError('Could not reach the backend. It is safe to try again.');
    }
    if (response.status === 401) throw new UserError('The backend rejected your session. Sign out and sign in again.');
    if (response.status === 403) throw new UserError('Your account cannot save properties. Check that your email is verified.');
    if (response.status === 429) throw new UserError('Too many requests. Please try again later.');
    return response;
  }
  return {
    status,
    signIn: () => exclusive(async () => {
      if (!configured()) throw new UserError('Google sign-in needs setup. Fill config.mjs and the OAuth client ID in manifest.json.');
      const auth = await getAuth();
      let result;
      try { result = await identity.getAuthToken({ interactive: true }); }
      catch { throw new UserError('Google sign-in was canceled or could not start. Check your Chrome account and OAuth setup, then try again.'); }
      const token = typeof result === 'string' ? result : result?.token;
      if (!token) throw new UserError('Google did not provide a sign-in token. Try again.');
      try { await signInWithCredential(auth, googleCredential(token)); }
      catch (error) {
        await identity.removeCachedAuthToken({ token }).catch(() => {});
        throw error;
      }
    }),
    signOut: () => exclusive(async () => {
      if (configured()) await signOut(await getAuth());
      // Clear only this extension's Google token cache; this does not sign out of Google/Chrome.
      try { await identity.clearAllCachedAuthTokens(); }
      catch { throw new UserError('Signed out of DreamBuilds, but Chrome could not clear its Google authorization cache.'); }
    }),
    // Saves the listing as captured. The parcel lookup happens later in DreamBuilds, so no land search is used.
    save: listing => exclusive(async () => {
      const response = await post('accounts/saved-listings/', listing);
      const { ok, status: code } = response;
      if (code === 400) throw new UserError('The backend did not accept this listing. Check it, or open or delete listings already waiting in DreamBuilds.');
      if (code === 404) throw new UserError('This backend does not support saved listings yet. Update the backend.');
      if (!ok) throw new UserError('The backend could not save this listing. Please try again later.');
      // A success status alone is not proof; the reply must contain the saved listing.
      const saved = await response.json().catch(() => null);
      if (!Number.isInteger(saved?.id)) throw new UserError('The backend did not confirm the save. It is safe to try again.');
      return { created: code === 201 };
    })
  };
}
