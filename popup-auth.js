// Resolves once someone is signed in; popup.js waits for it before reading any listing.
const signedIn = (() => {
  const welcome = document.querySelector('#welcome');
  const app = document.querySelector('#app');
  const scene = document.querySelector('#scene');
  let unlock;
  const unlocked = new Promise(resolve => { unlock = resolve; });
  const account = document.querySelector('#accountStatus');
  const notice = document.querySelector('#accountNotice');
  const signIn = document.querySelector('#signIn');
  const signOut = document.querySelector('#signOut');
  const save = document.querySelector('#saveProperty');
  const saveStatus = document.querySelector('#saveStatus');
  let state, working = false, saved = false, edits = 0, timer;
  const tell = text => notice.textContent = text;
  function render() {
    account.textContent = state?.user ? state.user.email || state.user.displayName || 'Google user' : '';
    welcome.hidden = !!state?.user;
    app.hidden = !state?.user;
    scene.style.display = welcome.hidden ? 'none' : 'block';
    if (state?.user) unlock();
    signIn.disabled = working || !state?.configured || state.busy;
    signOut.disabled = working || !!state?.busy;
    save.textContent = saved ? 'Saved ✓' : 'Save';
    save.className = saved ? 'saved' : '';
    save.disabled = working || saved || !state?.user || !state.backendConfigured || state.busy;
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
      output(...[success(await send(type, extra))].flat());
    } catch (error) { output(error.message, 'failed'); }
    finally {
      working = false;
      try { await send('account:status'); } catch {}
      render();
    }
  }
  signIn.onclick = () => action('account:signIn', {
    progress: 'Complete Google sign-in in the window Chrome opens.', success: () => 'Signed in with Google.' });
  signOut.onclick = () => action('account:signOut', { progress: 'Signing out…', success: () => {
    saved = false; // A saved listing belongs to the account that saved it.
    showResult('');
    return 'Signed out of DreamBuilds.';
  } });
  const showResult = (text, kind = '') => { saveStatus.textContent = text; saveStatus.className = kind; };
  save.onclick = () => {
    const before = edits, address = document.querySelector('#address').value.trim();
    return action('property:save', {
      extra: { address },
      permission: state?.apiPermission, output: showResult, progress: 'Saving…',
      // The worker reports success only after the backend returned the saved listing.
      success: ({ result }) => {
        saved = edits === before;
        return [`${address || 'This listing'} is ${result.created ? 'saved to' : 'already in'} your DreamBuilds account.`, 'done'];
      } });
  };
  // The last result belongs to the previous version of the listing.
  chrome.storage.session.onChanged.addListener(changes => {
    if (!changes.record) return;
    edits++;
    saved = false;
    if (working) return;
    showResult('');
    render();
  });
  refresh();
  return unlocked;
})();
