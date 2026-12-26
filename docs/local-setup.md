# Local setup

This guide connects the extension to a DreamBuilds backend on your own computer.

The extension, the Google client and the backend must all use **the same Firebase project**. The shared project is `dreambuild-2f6c5`, and it is already set in `config.mjs`.

## Before you start

Ask the project owner for:

- Access to the backend repository, `bdipesh3045/dreambuilds-ai-backend`.
- Access to the `dreambuild-2f6c5` Google Cloud and Firebase project. Without it, the owner must do step 3 for you.
- A Firebase service account for the backend, sent privately. Never put it in this repository.

Install Docker, Git and Chrome 120 or newer.

## 1. Start the backend

The save endpoint is on the backend branch `feature/saved-listings`.

```bash
git clone https://github.com/bdipesh3045/dreambuilds-ai-backend.git
cd dreambuilds-ai-backend
git switch feature/saved-listings
cp .env.example .env
```

Set these values in the backend's `.env`. Keep the other defaults.

| Variable | Value |
| --- | --- |
| `DJANGO_SECRET_KEY` | A random value. The command to make one is at the top of `.env`. |
| `FIREBASE_PROJECT_ID` | `dreambuild-2f6c5` |
| `FIREBASE_SERVICE_ACCOUNT_JSON_B64` | The service account JSON file, encoded as Base64 on one line |

To encode the file:

```bash
base64 -i service-account.json | tr -d '\n'
```

Start the backend. Database migrations run when it starts.

```bash
docker compose up -d --build
```

Check it:

```bash
curl -i http://localhost:8000/api/v1/accounts/saved-listings/
```

`401` is the correct answer: the endpoint exists and asks for sign-in. `404` means the backend is on a branch without this endpoint.

You do not need to add the extension to `CORS_ALLOWED_ORIGINS`. Chrome allows the request after you grant access on the first save.

## 2. Load the extension

```bash
git clone https://github.com/bdipesh3045/Extension.git
```

1. Open `chrome://extensions`.
2. Turn on **Developer mode**.
3. Choose **Load unpacked** and select the `Extension` folder.
4. Copy the **ID** shown on the extension card. You need it in the next step.

Keep the folder in one place. Chrome makes the ID from the folder's path, so moving the folder changes the ID and breaks sign-in.

## 3. Set up Google sign-in

A Google OAuth client works with one extension ID only. The client ID in `manifest.json` belongs to the project owner's computer, so you need your own.

In the [Google Cloud console](https://console.cloud.google.com/apis/credentials), with project `dreambuild-2f6c5` selected:

1. Choose **Create credentials**, then **OAuth client ID**.
2. Select the application type **Chrome Extension**.
3. Paste your extension ID and create the client.
4. Copy the client ID. It ends in `.apps.googleusercontent.com`.
5. If the OAuth consent screen is in testing, add your Google account as a test user.

In your local `manifest.json`, replace `oauth2.client_id` with your client ID. Then reload the extension at `chrome://extensions`.

If you have no access to the project, send your extension ID and Google email to the owner. They can do steps 1 to 5 and send you the client ID.

## 4. Test a save

1. Open one property on Zillow or Realtor.com.
2. Click the extension and choose **Continue with Google**. Chrome may close the popup; open it again.
3. Check the address, parcel ID and county.
4. Choose **Save**, then **Allow** when Chrome asks for access to `localhost`.

The green **Saved ✓** means the backend returned the saved listing. The row is also in Django admin under saved listings. To open the admin, first create a user:

```bash
docker compose exec web python src/manage.py createsuperuser
```

## Configuration

Reload the extension at `chrome://extensions` after any change. No build is needed.

| What to change | File | Setting |
| --- | --- | --- |
| Backend address | `config.mjs` | `backendOrigin` |
| Firebase project | `config.mjs` | `firebase` |
| Google sign-in client | `manifest.json` | `oauth2.client_id` |
| Pricing link | `popup.html` | Both links with class `pricing`. `smoke.cjs` checks the address too. |

### Backend address

```js
backendOrigin: 'http://localhost:8000'
```

- Use only the protocol, host and port. Do not add a path such as `/api/v1`.
- For another local port, change the number, for example `http://localhost:8080`.
- `http` works only with `localhost` and `127.0.0.1`. Any other address, including another computer on your network, needs `https`.
- Chrome asks for access again when the host changes.

### Your own Firebase project

Use this only if you do not want the shared project. Change all of these together:

1. In Firebase, add a **Web app** and enable **Authentication → Sign-in method → Google**.
2. Copy the web app settings into `firebase` in `config.mjs`. These values are public by design.
3. Create the Chrome Extension OAuth client in the same Google Cloud project, as in step 3, and put its ID in `manifest.json`.
4. In the backend's `.env`, set `FIREBASE_PROJECT_ID` and a service account from the same project. Then run `docker compose up -d` again.

### Keep local settings out of commits

`config.mjs` and `manifest.json` are shared files. To stop Git from including your local values:

```bash
git update-index --skip-worktree config.mjs manifest.json
```

To commit a real change to them later, undo it first:

```bash
git update-index --no-skip-worktree config.mjs manifest.json
```

## Troubleshooting

| Message or problem | Cause and fix |
| --- | --- |
| "Google sign-in needs setup" | `config.mjs` has an empty Firebase value, or `manifest.json` has no real client ID. |
| "Google sign-in was canceled or could not start" | The client ID usually belongs to another extension ID. Compare the ID at `chrome://extensions` with the one in Google Cloud. Also check that you are a test user. |
| "Could not complete this action" after choosing an account | Google sign-in is not enabled in Firebase, or the OAuth client is from another project. |
| "Could not reach the backend" | The backend is stopped or `backendOrigin` has the wrong port. Run the `curl` check in step 1. |
| "The backend rejected your session" | The backend uses another Firebase project. Check `FIREBASE_PROJECT_ID` and the service account, restart the backend, then sign out and in again. |
| "Your account cannot save properties" | The account's email is not verified. |
| "This backend does not support saved listings yet" | The backend is on the wrong branch. Use `feature/saved-listings`. |
| "The backend did not confirm the save" | Another program is answering at `backendOrigin`. Check which one uses the port. |
| "The backend could not save this listing" | A backend error. Read it with `docker compose logs web`. |
| "Backend access was not granted" | Choose **Save** again and then **Allow**. |
| Docker reports that port 5432, 6379 or 8000 is in use | Stop the other program or container that uses the port. |
| Changes do not appear | Reload the extension at `chrome://extensions`, then reopen the popup. |

To see extension errors, open `chrome://extensions` and select **service worker** on the extension card. For popup errors, right-click inside the popup and choose **Inspect**.
