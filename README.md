# Warehouse Inward Entry App — GitHub + Apps Script (via clasp)

This repo is structured so the app's source of truth lives in GitHub.
[`clasp`](https://github.com/google/clasp) (Google's official CLI) pushes
the code into an Apps Script project, and a GitHub Actions workflow
re-deploys the live Web App automatically every time you push to `main`.

```
src/
  Code.gs          backend — auth, sessions, sheet read/write
  Index.html        frontend — login + inward entry app
  appsscript.json    Apps Script manifest (web app config)
.github/workflows/deploy.yml   auto-deploy on push to main
.clasp.json.example   shows the format — your real .clasp.json is gitignored
package.json
.gitignore
```

The app itself doesn't need to be bound to any specific Google Sheet — both
`Code.gs` functions that touch sheets use `SpreadsheetApp.openById(...)`
directly, so this works as a fully **standalone** Apps Script project.

## One-time local setup

You only do this section once, from your own machine, to create the Apps
Script project and link it to this repo. After that, all future changes go
through GitHub.

### 1. Enable the Apps Script API on your Google account
Go to https://script.google.com/home/usersettings and turn on
**Google Apps Script API**. (Required for `clasp` to work at all.)

### 2. Install clasp and log in
```bash
npm install -g @google/clasp
clasp login
```
This opens a browser to authorize, then creates `~/.clasprc.json` on your
machine — this file is effectively your Google credential for clasp. Don't
commit it anywhere.

### 3. Create the Apps Script project
From the root of this repo:
```bash
mkdir tmp-create && cd tmp-create
clasp create --type webapp --title "Warehouse Inward App"
cd ..
```
This generates a `.clasp.json` with a new `scriptId` plus placeholder
`Code.js`/`appsscript.json` inside `tmp-create/`. You only need the
**scriptId**:
```bash
cat tmp-create/.clasp.json
```
Copy the `scriptId` value, then clean up:
```bash
rm -rf tmp-create
```

### 4. Point this repo at that script
Create a real `.clasp.json` in the repo root (it's gitignored, so this stays
local — and is what the GitHub Action secret will replicate):
```bash
echo '{"scriptId":"PASTE_YOUR_SCRIPT_ID_HERE","rootDir":"src"}' > .clasp.json
```

### 5. Push the actual source code
```bash
npm install
clasp push --force
```
This uploads `src/Code.gs`, `src/Index.html`, and `src/appsscript.json` into
the Apps Script project (overwriting the placeholder files clasp created in
step 3).

### 6. Create the first Web App deployment
```bash
clasp deploy --description "Initial deployment"
```
Then list deployments to get the deployment ID and URL:
```bash
clasp deployments
clasp open --webapp
```
`clasp open --webapp` opens the live URL in your browser — that's the link
your team will use. Save the **deployment ID** too; you'll need it in step 8.

> The first time you open the URL, Google may show a "this app isn't
> verified" warning since it's a personal Apps Script project — that's
> expected for internal/team tools. Click through "Advanced → Go to app."

### 7. Sanity check
Open the project in the Apps Script editor to confirm everything looks
right:
```bash
clasp open
```

## Wiring up GitHub Actions

### 8. Add three repo secrets
In your GitHub repo: **Settings → Secrets and variables → Actions → New
repository secret**. Add:

| Secret name | Value |
|---|---|
| `CLASPRC_JSON` | the full contents of `~/.clasprc.json` (`cat ~/.clasprc.json`) |
| `SCRIPT_ID` | the scriptId from step 3 |
| `DEPLOYMENT_ID` | the deployment ID from step 6 |

`DEPLOYMENT_ID` matters because passing it to `clasp deploy --deploymentId`
**updates the same deployment** instead of creating a new one each time —
that's what keeps the Web App URL stable across deploys.

### 9. Push to main
```bash
git add .
git commit -m "Initial commit"
git push origin main
```
The workflow in `.github/workflows/deploy.yml` runs automatically: it
restores your clasp credentials from the secret, pushes `src/` into the
Apps Script project, and redeploys the existing Web App. Check the
**Actions** tab in GitHub to watch it run.

From here on, your workflow is just: edit code → commit → push to `main` →
the live app updates within a minute or two, no manual Apps Script editor
work needed.

## A security note on this setup

`CLASPRC_JSON` is effectively an OAuth credential for your Google account
with Apps Script API access — anyone who can read that GitHub secret or
modify the workflow file and merge to `main` can push/run code as you.
Sensible precautions:
- Use a dedicated Google account for this (not your personal one) if the
  repo has multiple collaborators.
- Turn on branch protection for `main` (require PR review before merge) so
  arbitrary pushes can't trigger a deploy.
- Treat repo collaborator access for this project the same way you'd treat
  access to a production deploy key.

## Everything else (logins, scanning, sheet structure, etc.)

Functionally this is identical to the manual-deploy version: 8 hardcoded
users in `Code.gs`, session tokens via `CacheService` (6-hour sliding
expiry), QR/barcode scanning via `html5-qrcode`, live SKU autocomplete with
image previews, and writes of
`Timestamp | User Name | Bin Number | SKU | Quantity | Image URL` into the
first sheet of your Inward spreadsheet. See the comments in `src/Code.gs`
and `src/Index.html` for details.
