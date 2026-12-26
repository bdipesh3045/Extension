# DreamBuilds Parcel Finder

A Chrome extension that reads the address, parcel IDs and county from an open Zillow or Realtor.com listing and saves them to a DreamBuilds account in one click.

> Use Realtor.com automation only with express written permission from Move. See the [Realtor.com terms](https://www.realtor.com/terms-of-use/).

## Documentation

| Document | Use it to |
| --- | --- |
| [Local setup](docs/local-setup.md) | Run the extension with your own local backend, step by step |
| [Configuration](docs/local-setup.md#configuration) | Change the backend address, Firebase project or Google client |
| [Troubleshooting](docs/local-setup.md#troubleshooting) | Fix sign-in and save errors |
| [How it works](docs/how-it-works.md) | Understand scanning, the save request, security and privacy |

## Quick start

You need Chrome 120 or newer and the DreamBuilds backend. Node.js is needed only for tests.

1. Clone this repository:

   ```bash
   git clone https://github.com/bdipesh3045/Extension.git
   ```

2. Open `chrome://extensions`, turn on **Developer mode**, choose **Load unpacked** and select the cloned folder.
3. Register your extension ID for Google sign-in. Chrome gives each computer a different ID, so **this step is required once per developer**. See [Google sign-in](docs/local-setup.md#3-set-up-google-sign-in).
4. Start the backend on `http://localhost:8000`. See [Backend](docs/local-setup.md#1-start-the-backend).
5. Open a Zillow or Realtor.com listing, click the extension, sign in and choose **Save**.

## Tests

```bash
npm ci
npm test
```

Use Node.js 24.12 or newer. The tests simulate the browser, Google and the backend. They do not replace a check in Chrome with a real sign-in.

## Files

| File | Purpose |
| --- | --- |
| `config.mjs` | Backend address and public Firebase settings |
| `manifest.json` | Chrome permissions, version and Google OAuth client ID |
| `popup.html`, `style.css` | Popup layout and style |
| `popup.js` | Listing screen: scanning, parcel IDs, county and search |
| `popup-auth.js` | Sign-in, sign-out and Save button |
| `background.mjs` | Background worker; the only part that calls the backend |
| `auth.mjs` | Sign-in and save logic, input checks and error messages |
| `listing.js` | Reads the open listing page |
| `parser.js`, `state.js` | Find parcel IDs, state and county in the text |
| `vendor/firebase.mjs` | Bundled Firebase SDK, made by `npm run build` |
| `*.cjs`, `auth.test.mjs` | Tests, except `build.cjs`, which makes the Firebase bundle |
| `backend/` | Older Express example. The extension does not use it. |

## Making changes

- After editing any file, select the reload icon for the extension at `chrome://extensions`, then reopen the popup.
- Run `npm test` before you push.
- Run `npm run build` only after updating the Firebase package. Configuration changes need no build.
- For a release, set the same version in `manifest.json` and `package.json`.
- Never commit service account files, OAuth client secrets or passwords. This repository is public.
