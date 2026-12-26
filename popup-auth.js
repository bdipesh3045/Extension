// Resolves once someone is signed in; popup.js waits for it before reading any listing.
const signedIn = (() => {
  const welcome = document.querySelector('#welcome');
  const app = document.querySelector('#app');
  let unlock;
  const unlocked = new Promise(resolve => { unlock = resolve; });
  const account = document.querySelector('#accountStatus');
  const notice = document.querySelector('#accountNotice');
  const signIn = document.querySelector('#signIn');
  const signOut = document.querySelector('#signOut');
  const save = document.querySelector('#saveProperty');
  const matchList = document.querySelector('#matches');
  const saveStatus = document.querySelector('#saveStatus');
  let state, working = false, timer;
  const tell = text => notice.textContent = text;
  const savable = () => (state?.matches || []).filter(match => match.uuid);
  function renderMatches() {
    matchList.hidden = !state?.matches;
    matchList.replaceChildren(...(state?.matches || []).map(match => {
      const row = document.createElement('p'), id = document.createElement('strong');
      id.textContent = match.id;
      row.append(id, ` ${match.error || [match.label, match.acres !== null && `${match.acres.toFixed(2)} acres`, match.savedId && 'already saved'].filter(Boolean).join(' · ')}`);
      if (match.error) row.className = 'failed';
      return row;
    }));
    const count = savable().length;
    save.textContent = count ? `Confirm and save ${count === 1 ? 'parcel' : `${count} parcels`}` : 'Find parcel to save';
  }
  function saveMessage({ saved, folder, failed }) {
    const done = saved ? `Saved ${saved} parcel${saved === 1 ? '' : 's'}${folder ? ` in folder "${folder}"` : ' to DreamBuilds'}.` : 'Nothing was saved.';
    return [done, ...failed.map(({ id, error }) => `${id}: ${error}`)].join(' ');
  }
  function render() {
    renderMatches();
    account.textContent = state?.user ? state.user.email || state.user.displayName || 'Google user' : '';
    welcome.hidden = !!state?.user;
    app.hidden = !state?.user;
    if (state?.user) unlock();
    signIn.disabled = working || !state?.configured || state.busy;
    signOut.disabled = working || !!state?.busy;
    save.disabled = working || !state?.user || !state.backendConfigured || state.busy;
    if (!notice.textContent && state && !state.configured) tell('Google sign-in needs setup. Follow the Google sign-in section in README.md.');
    else if (!notice.textContent && state && !state.backendConfigured) tell('Sign-in is available. Configure the backend to enable saving.');
  }
  async function send(type, extra = {}) {
    const response = await chrome.runtime.sendMessage({ type, ...extra });
    if (!response?.ok) throw Error(response?.error || 'Could not connect to DreamBuilds. Reload the extension and try again.');
    state = response.state;
    return response;
  }
  async function refresh() {
    clearTimeout(timer);
    try {
      await send('account:status');
      render();
      if (state.busy) timer = setTimeout(refresh, 1000);
    } catch { tell('Could not load your account. Reload the extension and try again.'); render(); }
  }
  async function action(type, { extra = {}, permission = null, output = tell, progress, success }) {
    working = true;
    output(progress);
    render();
    try {
      // Called directly from the click; ask for access only to the configured API host.
      if (permission && !await chrome.permissions.request({ origins: [permission] }))
        throw Error('Backend access was not granted. Nothing has been sent.');
      output(success(await send(type, extra)));
    } catch (error) { output(error.message); }
    finally {
      working = false;
      try { await send('account:status'); } catch {}
      render();
    }
  }
  signIn.onclick = () => action('account:signIn', {
    progress: 'Complete Google sign-in in the window Chrome opens.', success: () => 'Signed in with Google.' });
  signOut.onclick = () => action('account:signOut', { progress: 'Signing out…', success: () => 'Signed out of DreamBuilds.' });
  save.onclick = () => {
    const shared = { extra: { address: document.querySelector('#address').value.trim() },
      permission: state?.apiPermission, output: text => saveStatus.textContent = text };
    if (savable().length) return action('property:save', { ...shared, progress: 'Saving…', success: ({ result }) => saveMessage(result) });
    return action('property:lookup', { ...shared, progress: 'Finding parcel…',
      success: () => savable().length ? 'Check the match above, then confirm.' : 'No parcel could be matched.' });
  };
  // Editing or rescanning the listing invalidates its match.
  chrome.storage.session.onChanged.addListener(changes => {
    if (!changes.record || working) return;
    saveStatus.textContent = '';
    refresh();
  });
  refresh();
  return unlocked;
})();
