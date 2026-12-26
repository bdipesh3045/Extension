> **Not used by the extension since 1.7.0.** The extension calls the DreamBuilds Django backend directly, which has its own Firebase authentication. The `/api/properties` contract below is an older example.

# Backend integration

The backend source is not in this workspace. `require-firebase-user.cjs` is tested Express-compatible middleware to copy into a Node/Express backend. For another framework, use that framework's Firebase Admin SDK to implement the same contract.

Install `firebase-admin` in the backend project, initialize it with server-side Application Default Credentials, and use the same Firebase project as the extension. Never copy server credentials into this extension.

```js
const { initializeApp, applicationDefault } = require('firebase-admin/app');
const { getAuth } = require('firebase-admin/auth');
const requireFirebaseUser = require('./require-firebase-user.cjs');

initializeApp({ credential: applicationDefault(), projectId: process.env.FIREBASE_PROJECT_ID });
const authenticated = requireFirebaseUser(getAuth());

app.use(express.json({ limit: '32kb' }));
app.post('/api/properties', authenticated, async (req, res, next) => {
  try {
    // Implement these two functions using your existing validation and database layer.
    // validateProperty must return ONLY the allowed property fields described below.
    const data = validateProperty(req.body);
    const property = await saveProperty({ ...data, ownerUid: req.auth.uid });
    res.status(201).json({ id: property.id });
  } catch (error) { next(error); }
});
```

`validateProperty` and `saveProperty` above are integration placeholders, not supplied database functions. Do not deploy the snippet without implementing validation, persistence, error handling, request rate limits and ownership checks in the real backend.

## Request contract

```http
POST /api/properties
Authorization: Bearer <Firebase ID token>
Content-Type: application/json
```

```json
{
  "address": "123 Main St, Heber, AZ 85928",
  "parcelIds": ["20127009A"],
  "county": "Navajo County",
  "state": "Arizona",
  "listingUrl": "https://www.zillow.com/homedetails/example/123_zpid/"
}
```

Validate on the server even though the extension validates too:

- `address`: nonempty string, at most 500 characters.
- `parcelIds`: 1–100 strings, each at most 40 characters, matching `^[a-z0-9][a-z0-9 ./-]*$` case-insensitively and containing at least three digits. Deduplicate the values.
- `county` and `state`: null or strings of at most 100 characters.
- `listingUrl`: null or an HTTPS Zillow/Realtor.com URL; validate the exact hostname. Do not automatically fetch a supplied URL.
- Strip or reject unexpected fields, including `ownerUid`, `userId`, roles and permissions. Assign the owner from `req.auth.uid` after validation.

Return 200/201/204 only after the database write completes; 400 for invalid input; 401 for missing/invalid/expired/revoked authentication; 403 for insufficient permissions; 409 for a duplicate/conflict; 429 for rate limiting. Enforce ownership on read/update/delete too. Choose a suitable per-user uniqueness constraint to avoid duplicate saves after uncertain network failures.

The middleware calls `verifyIdToken(token, true)`, so Firebase Admin checks token authenticity, expiration and project, and also checks revocation/disabled users. It returns 503 when verification infrastructure is unavailable rather than silently accepting a request. It does not trust a merely decoded JWT or a user ID in the request.

## Browser and extension access

For your website's cross-origin requests, allow its exact frontend origin and the `Authorization`/`Content-Type` headers, and handle OPTIONS before authentication. Never require a bearer token on preflight requests.

The extension uses its background worker plus narrowly requested API host permission. This permits cross-origin extension fetches; CORS is not authentication. If your server separately enforces an Origin allowlist, support the actual extension requests (which may have `chrome-extension://YOUR_ID` or no Origin header) and keep token verification mandatory in every case. An Origin header or extension ID alone is not a credential.

Use HTTPS outside local development. Keep Firebase Admin credentials and any upstream API keys on the server.

References: [Firebase ID token verification](https://firebase.google.com/docs/auth/admin/verify-id-tokens), [Chrome cross-origin requests](https://developer.chrome.com/docs/extensions/develop/concepts/network-requests).
