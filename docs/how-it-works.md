# How it works

## From listing to saved row

1. The user opens a listing and clicks the extension. Nothing is read before sign-in.
2. `listing.js` runs in the open tab, expands the property details when needed and returns the visible text.
3. `parser.js` and `state.js` find the parcel IDs, state and county. The user can correct them.
4. The user chooses **Save**. The popup sends a message to `background.mjs`.
5. The background worker reads the captured listing, gets a fresh Firebase ID token and sends one request to the backend.
6. The popup shows **Saved ✓** only when the backend returns the saved listing with its ID. Any other reply shows an error, and Save stays available.

The parcel lookup and confirmation happen later in DreamBuilds. Saving uses no land search.

## Save request

```http
POST /api/v1/accounts/saved-listings/
Authorization: Bearer <Firebase ID token>
Content-Type: application/json
```

```json
{
  "url": "https://www.zillow.com/homedetails/469-E-Frenchmans-Bend-Rd/1_zpid/",
  "address": "469 E Frenchmans Bend Rd, Monroe, LA 71203",
  "path": "/us/la/ouachita",
  "parcel_numbers": ["124495"]
}
```

| Field | Rules |
| --- | --- |
| `url` | Always sent. An HTTPS Zillow or Realtor.com link, 500 characters at most, without its query string. |
| `address` | 255 characters at most. Left out when the page shows none. |
| `path` | County path. Left out when the county is unknown. |
| `parcel_numbers` | A list of text values, 20 at most. Text keeps letters and leading zeros. Left out when none is found. |

The backend needs an address, or parcel IDs together with a county path.

| Status | Meaning |
| --- | --- |
| `201` | Saved |
| `200` | This user already saved this listing. While it is waiting, new values update it. |
| `400` | Invalid listing, or 500 listings are already waiting |
| `401` | Missing or invalid sign-in |
| `403` | Email not verified |
| `429` | Too many requests |

## How the backend knows the user

The backend checks the Firebase ID token and takes the user from it. The request contains no user ID. An account is created on the first signed-in request. The same Google account in the same Firebase project reaches the same DreamBuilds account on the website and in the extension, but the two sign-ins are separate sessions.

The token proves who the user is. It does not prove that the request came from the extension.

## Security

- Only the popup can ask the background worker to sign in or save. Listing pages cannot.
- The token never reaches the popup, a listing page, a URL or a log.
- Requests go only to `backendOrigin`, and redirects are refused.
- Chrome access to the backend host is requested on the first save, for that host only.
- The Firebase values in `config.mjs` and the OAuth client ID are public by design. Service accounts and client secrets are not, and must never be added here.

Signing out clears the extension's Firebase session and Chrome's cached Google authorization. It does not sign the user out of the website, Chrome or Google, and it deletes no saved listing.

## Privacy

- The extension reads a page only when the user opens the popup on a listing. It never crawls search results. It has no analytics.
- The latest listing stays in Chrome session storage until it is replaced, forgotten or the browser closes.
- **Search for parcel records** sends the address to Google, only when clicked.
- Forgetting a listing in the popup does not delete a saved copy in DreamBuilds.

## Scanning details

- Parcel IDs with spaces are read in full. Spaces and hyphens are then removed, so `061 B 094` becomes `061B094`. IDs typed by hand stay as typed.
- IDs are compared without periods, hyphens or letter case, so repeats appear once.
- An ID needs at least three digits. Unusual spacing or punctuation can cause a miss.
- The reader waits up to 4.5 seconds for the details section and up to 5.5 seconds for its content. It expands the section at most twice per scan. On Realtor.com it also opens a separate **Show** button beside the parcel number.
- A Realtor.com listing number or an MLS number is not a parcel ID.
- **Scan again** keeps a county set by hand. It keeps an ID added by hand when the page shows none.

Results come from the listing page and can be wrong. Check the parcel ID with the county before relying on it.

## Tests

`npm test` runs all of these:

| File | Covers |
| --- | --- |
| `test.cjs` | Parcel ID, state and county parsing |
| `smoke.cjs` | Popup screens and actions |
| `realtor.cjs`, `expansion.cjs`, `reveal.cjs`, `layouts.cjs` | Reading different page layouts |
| `auth.test.mjs` | Sign-in, the save request, error handling and the Save button |
