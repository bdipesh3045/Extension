# DreamBuilds Parcel Finder

Use Realtor.com automation only with express written permission from Move. See https://www.realtor.com/terms-of-use/.

Extract the ZIP to a permanent folder. In Chrome open chrome://extensions, enable Developer mode, choose Load unpacked and select the folder containing manifest.json. Pin the extension.

## Google sign-in and authenticated saves (1.10.0)

Google sign-in runs directly in the locally loaded extension using Chrome Identity and Firebase. No hosted frontend or offscreen sign-in page is required. Internet access is required for Google and Firebase.

1. In your Firebase project, register a Web app and enable Authentication → Google. Copy the public Web app configuration into `config.mjs` (`apiKey`, `authDomain`, `projectId`, `appId`). No service-account keys or OAuth client secrets belong in the extension.
2. Load the unpacked extension at `chrome://extensions` and copy its extension ID. In the same Google Cloud project, configure the OAuth consent screen and create an OAuth client of type **Chrome Extension**, using that extension ID. If the consent screen is in testing, add your Google account as a test user.
3. Replace the `REPLACE_WITH_...` OAuth client ID in `manifest.json`. Keep the extension ID stable; if it changes, update the OAuth registration. See [Chrome's OAuth setup](https://developer.chrome.com/docs/extensions/how-to/integrate/oauth) for preserving the ID with a public manifest key.
4. Set `backendOrigin` in `config.mjs`. It is `http://localhost:8000` for the local DreamBuilds backend; use the HTTPS API origin in production. The backend must verify tokens for the same Firebase project as `config.mjs`.
5. With Node 24.12 or newer, run `npm ci` and `npm run build` to bundle the official Firebase SDK into `vendor/firebase.mjs`. The generated bundle is included here; rebuilding is needed when updating dependencies, not when editing configuration. Package the extension files and `vendor/`, not `node_modules/` or backend server credentials.
6. Reload the extension. Choose **Continue with Google**, approve the requested basic identity information, and reopen the popup if Chrome closes it during authorization. Your email appears when signed in. The Firebase session persists in the extension's own IndexedDB across popup closes/browser restarts. Website sign-in and extension sign-in are separate sessions.
7. Open a listing, check the captured address, parcel IDs and county, then choose **Save**. On first use, Chrome asks for access to the configured backend host. The worker sends only the fields described below and a fresh Firebase ID token in `Authorization: Bearer ...`. The token is never returned to the popup, inserted into listing pages, placed in URLs or logged. No save happens automatically during scanning.

The popup shows **Saved ✓** only after the backend returns the saved listing with its ID. Any other reply shows an error and leaves **Save** available. Editing the listing also makes **Save** available again.

One click sends one request with the listing URL, full address, county path and all parcel IDs (20 at most). It uses no land search. A missing parcel ID or county does not block saving when the address is known. Saving the same listing again updates it while it is waiting. The parcel is looked up and confirmed later in DreamBuilds.

The backend call is `POST /api/v1/accounts/saved-listings/`. The contract is `project_docs/saved-listings-api.md` in the backend repository. The backend creates the account on the first authenticated request, and saving requires a verified email.

Sign out clears the extension's Firebase session and its Chrome OAuth cache. It does not sign you out of your website, Chrome or Google, delete saved properties, or remotely revoke already issued tokens. Backend checks for revoked sessions are enabled in the supplied middleware.

The extension declares optional HTTPS backend host access, but requests permission only for the host configured in `config.mjs` when you click Save. Token-bearing requests reject redirects. Host permissions can cover all ports on a hostname; the worker still sends only to the exact configured origin. Content scripts and arbitrary web pages cannot invoke the account/save message handler. Keep the production backend address controlled by the packaged extension rather than accepting a destination URL from a listing page.

Run `npm test` for the existing listing checks plus simulated authentication, backend middleware and message-boundary checks. Actual Google OAuth and your production API still need a browser test using your real configuration.

## Using the parcel finder

Sign in with Google first. The finder stays hidden until then.

1. Sign in with Google in the popup.
2. Enter the address and choose Search Zillow or Search Realtor.com, or open a listing directly. Choose a single property.
3. Click the extension and keep it open while it checks Facts & features or Property details and scans. Review each candidate and check the county. Copy one ID or all IDs, one per line. If no ID appears, add one manually.
4. Choose **Save**, which stays at the bottom of the popup, to send the listing to your DreamBuilds account.

The tool compares case-insensitively ignoring periods and hyphens. Spaces and hyphens are removed from the results. Check originals before relying on the result. IDs with unusual spacing or punctuation, or fewer than three digits can be truncated or missed. Labels, multiple properties, collapsed text and listing errors can cause false matches. A legal description alone cannot establish an APN. Check the county assessor before use.

The extension reads visible text on a Zillow /homedetails/ or Realtor.com /realestateandhomes-detail/ tab when opened. It never crawls search results. Search Zillow opens a public search URL, which may change or redirect. There are no analytics. The signed-in Firebase session persists locally. The most recent address and IDs remain in session storage until replaced, forgotten or the browser session ends. Saving sends the listing link, address, county and parcel IDs to your configured backend; forgetting a listing locally does not delete its backend copy. Browser history can retain search URLs.

Run `npm test` in this folder with Node 24.12+. Tests use simulated browser APIs. `npm run build` bundles the Firebase SDK for the extension.


## Version 1.5.6

On both sites, parcel IDs containing spaces are read in full. Spaces and hyphens are removed from scanned IDs, so 061 B 094 becomes 061B094. Manually entered IDs stay as typed.

On Realtor.com, the reader ignores the Show more button inside the listing description and clicks the one below the property facts.

On Realtor.com, the reader also clicks a separate Show button beside the parcel number, once per button. Run node reveal.cjs for the simulated check.

Keep the popup open during scanning. Both readers look for the details section for up to 4.5 seconds, then wait up to 5.5 seconds for fields after expansion. The reader recognizes nested button labels, skips Show less and attempts at most two clicks per scan. If no result appears, scroll to Property details on Realtor.com or Facts & features on Zillow. Select Scan again or expand manually and retry. If multiple expansion controls are ambiguous, the extension leaves them alone.

Copy path uses the state and county when available. Check generated paths against Regrid. A state-only result means the county is unknown. You can set the county under Edit details. Scan again preserves this edit for the same listing.

The × button removes one candidate locally. Reopening a reviewed listing keeps that selection. Scan again can restore removed IDs after confirmation. Forget listing clears the session record. Neither action clears the clipboard or changes DreamBuilds.

The extension does not verify parcels with Regrid. Check the county, parcel number and property before using a result. Realtor.com layouts may vary. Search links may redirect. If a search fails, open an individual listing directly.

Run node realtor.cjs and node expansion.cjs for the additional simulated reader checks.

If no ID appears, the popup reports what the scan found. Use Search for parcel records to open Google with the displayed address and parcel search terms. That button sends your address to Google only when clicked. Check the county record and use Add ID for a manually verified number. You can also set the county manually. Retry preserves a manual ID if no candidate is found. A successful automatic scan replaces the manual entry.

The listing ID in a Realtor.com URL and the MLS number are not parcel IDs. Where listing fields are missing, the extension cannot create them. Since 1.8.0 the popup shows only a sign-in page until you sign in with Google; no listing is read before that.

Run node layouts.cjs for the split-container examples. Tests use simulated page layouts, not a live browser.
