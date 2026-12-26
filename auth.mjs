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

export const MAX_PARCELS = 20; // Each new parcel lookup is a paid call and uses the account's quota.
const FOLDER_NAME_MAX = 80;
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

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

// Turns the reviewed listing into lookup input: one county path and its parcel IDs.
export function propertyRequest(record, address) {
  if (!record || !address || address !== record.address || address.length > 500 || /^https?:/i.test(address))
    throw new UserError('Review a listing first. The address must match the displayed property.');
  if (!Array.isArray(record.ids) || !record.ids.length ||
      record.ids.some(id => typeof id !== 'string' || id.length > 40 ||
        !/^[a-z0-9][a-z0-9 ./-]*$/i.test(id) || id.replace(/\D/g, '').length < 3))
    throw new UserError('Review at least one valid parcel ID before saving.');
  const ids = [...new Set(record.ids)];
  if (ids.length > MAX_PARCELS) throw new UserError(`Save at most ${MAX_PARCELS} parcels at once. Forget the ones you do not need.`);
  const path = `${record.state?.path}/${record.county?.slug}`;
  if (!record.county?.slug || !/^\/us\/[a-z]{2}\/[a-z0-9-]+$/.test(path))
    throw new UserError('Set the state and county before saving.');
  if (record.source) {
    let source;
    try { source = new URL(record.source); } catch { throw new UserError('Invalid listing URL.'); }
    if (source.protocol !== 'https:' || source.username || source.password ||
        !['zillow.com', 'www.zillow.com', 'realtor.com', 'www.realtor.com'].includes(source.hostname))
      throw new UserError('Invalid listing URL.');
  }
  return { address, path, ids, source: record.source || null };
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
  // Returns { status, ok, data }. Backend error text is never shown; each caller maps the status.
  async function call(path, body) {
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
        method: body ? 'POST' : 'GET',
        headers: { Authorization: `Bearer ${token}`, ...(body && { 'Content-Type': 'application/json' }) },
        ...(body && { body: JSON.stringify(body) }),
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
    const data = await response.json().catch(() => null);
    return { status: response.status, ok: response.ok, data };
  }
  async function findParcel(id, path) {
    const { status, ok, data } = await call('find/parcels/by-apn/', { parcel_number: id, path });
    if (status === 402) return { id, error: 'Your plan has no land searches left.', limit: true };
    if (status === 409) return { id, error: 'This number matches several parcels. Pick the parcel in DreamBuilds.' };
    if (status === 400) return { id, error: 'The backend did not accept this parcel number or county.' };
    if (!ok) return { id, error: 'Parcel lookup is unavailable. Try again later.' };
    const parcel = data?.location?.results?.[0];
    if (!parcel) return { id, error: 'No parcel with this number in this county. Check both.' };
    if (!UUID.test(parcel.uuid)) return { id, error: 'The backend returned an unreadable parcel.' };
    const { street, city, state, zip_code: zip } = parcel.address || {};
    return {
      id, uuid: parcel.uuid,
      label: [street, city, state, zip].filter(Boolean).join(', ').slice(0, 200) || 'No address on record',
      acres: Number.isFinite(parcel.lot?.acres) ? parcel.lot.acres : null,
      savedId: Number.isInteger(parcel.account?.saved_property_id) ? parcel.account.saved_property_id : null
    };
  }
  async function findOrCreateFolder(address) {
    const name = address.trim().replace(/\s+/g, ' ').slice(0, FOLDER_NAME_MAX).trim();
    const list = await call('accounts/property-folders/');
    if (!list.ok || !Array.isArray(list.data)) throw new UserError('Could not load your folders. Nothing was saved.');
    const existing = list.data.find(folder => folder.name?.toLowerCase() === name.toLowerCase());
    if (existing) return { id: existing.id, name };
    const created = await call('accounts/property-folders/', { name });
    if (!created.ok || !created.data?.id) throw new UserError('Could not create a folder. Nothing was saved.');
    return { id: created.data.id, name };
  }
  async function saveParcel(match, { path, source, folder }) {
    let { savedId } = match;
    if (!savedId) {
      const { ok, status, data } = await call('accounts/saved-properties/', {
        parcel_uuid: match.uuid, ...(source && { notes: source }), ...(folder && { folder_ids: [folder.id] })
      });
      if (ok) return;
      if (status !== 400 || !data?.details?.parcel) throw new UserError('The backend could not save this parcel.');
      // Already saved, for example by an earlier request whose reply was lost.
      if (!folder) return;
      savedId = (await findParcel(match.id, path)).savedId;
      if (!savedId) throw new UserError('Already saved, but could not be added to the folder.');
    }
    if (!folder) return;
    const added = await call(`accounts/property-folders/${folder.id}/properties/`, { saved_property_id: savedId });
    if (!added.ok) throw new UserError('Already saved, but could not be added to the folder.');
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
    // Looks parcels up one at a time so an exhausted quota stops the rest.
    lookup: ({ ids, path }) => exclusive(async () => {
      const matches = [];
      let limit = null;
      for (const id of ids) {
        const { limit: reached, ...match } = limit ? { id, error: limit } : await findParcel(id, path);
        if (reached) limit = match.error;
        matches.push(match);
      }
      return matches;
    }),
    // One parcel is saved on its own. Several go into one folder named after the listing address.
    save: ({ address, path, source, matches }) => exclusive(async () => {
      const parcels = [...new Map(matches.filter(match => match.uuid).map(match => [match.uuid, match])).values()];
      if (!parcels.length) throw new UserError('Find a matching parcel before saving.');
      const folder = parcels.length > 1 ? await findOrCreateFolder(address) : null;
      const failed = [];
      for (const match of parcels) {
        try { await saveParcel(match, { path, source, folder }); }
        catch (error) { failed.push({ id: match.id, error: errorMessage(error) }); }
      }
      return { saved: parcels.length - failed.length, folder: folder?.name || null, failed };
    })
  };
}
