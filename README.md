# Better Life Visitor System — Phase 1

A phone-first visitor log for a gated and guarded neighbourhood.

- **Guard** (on the guard-house phone) photographs the driver's license, types the car plate (plate photo is optional), taps the street (**8/7** or **8/6**), types the house number, gives a note/reason for the visit and saves. The date and time are stamped automatically by the server when the entry is saved.
- **Admin** logs in to see every visit in a table, with filters by date range, time of day, street, house number, plate and note/reason. Each street has its own colour tag (8/7 blue, 8/6 orange), and each visit has a time-of-day tag (Midnight, Morning, Afternoon, Evening, Night). The admin page also shows summary counts and a CSV export, and you can view each photo.

Planned next steps are in the [Roadmap](#roadmap).

---

## How it works

```
 Guard phone / Admin browser                     Google (free)
┌───────────────────────────┐   HTTPS (JSON)   ┌──────────────────────────────┐
│  Website on GitHub Pages  │ ───────────────▶ │  Apps Script web app         │
│  index.html, js, css      │                  │  - checks login              │
│  (no secrets inside)      │ ◀─────────────── │  - Google Sheet = database   │
└───────────────────────────┘                  │  - Drive folder = photos     │
                                               └──────────────────────────────┘
```

**Why not a JSON file plus base64 images in the GitHub repo?**
- GitHub Pages only serves files. To write to the repo, the guard's phone would need a GitHub access token. Anyone who opens the website could read that token.
- Driver's licenses are personal data. In a public repo, everyone could see them. Even in a private repo, they would stay in the git history for good.
- Every saved photo would add a commit, so the repo would grow quickly.

**What this setup does instead:**
- **Website** — GitHub Pages hosts it free on your account. It holds no passwords or keys.
- **Records** — they go into a Google Sheet. The committee can open, sort and download it directly.
- **Photos** — the browser shrinks each photo to a JPEG of about 150–300 KB. It sends the photo as base64, and the backend saves it as a normal image file in a **private** Google Drive folder, sorted into year and month folders (for example `Better Life Visitor Photos/2026/12 Dec`, then `2027/01 Jan`, so Drive lists months in calendar order). New folders are created automatically. Drive's 15 GB free storage holds tens of thousands of photos.
- **Logins** — the backend checks them. Guards see the entries of the last 7 days at most, from every device (no photos). Admin-only actions (listing records, viewing photos) are refused unless the login is the admin's.

---

## 1. Backend setup (Google, about 10 minutes)

Use the Google account the committee will own, ideally a shared committee Gmail account rather than a personal one.

1. Go to <https://sheets.new> to create a new Google Sheet. Name it **Better Life Visitor Log**.
2. In the sheet, open **Extensions → Apps Script**.
3. Delete the sample code. Paste the whole of [`backend/Code.gs`](backend/Code.gs) and click **Save**.
4. In the toolbar's function menu, choose **`setup`** and click **Run**. Google will ask for permission: click *Review permissions*, pick your account, then *Advanced → Go to project (unsafe) → Allow*. Google shows this warning for every personal script. After it runs, the sheet has a **Visits** tab, and a Drive folder named **Better Life Visitor Photos** exists.
5. **Set the passwords.** Click **Project Settings (⚙️)**, scroll to **Script properties**, click **Add script property**, and add these three:

   | Property | Value |
   |---|---|
   | `ADMIN_PASSWORD` | the admin's password |
   | `MAIN_GUARD_PASSWORD` | the main guard's password (login `yasir`) |
   | `GUARD_PASSWORD` | the password shared by temporary and replacement guards (login `guard`) |

   Click **Save script properties**. The passwords live only there, never in `Code.gs`, so they are not on GitHub. The usernames are `admin`, `yasir` and `guard`.
6. Click **Deploy → New deployment**. Click the gear icon, choose **Web app**, and set:
   - *Execute as*: **Me**
   - *Who has access*: **Anyone** (the script checks logins itself)
7. Click **Deploy** and copy the **Web app URL**. It ends in `/exec`.

### If running `setup` shows "An unknown error has occurred, please try again later."

Google shows this generic message for several different problems. Check these in order:

1. **More than one Google account is signed in to the browser.** This is the most common cause. Open an **Incognito/Private window**, sign in with **only** the account that owns the sheet, open the sheet → **Extensions → Apps Script**, and run `setup` again.
2. **The wrong function is selected.** The dropdown next to **Run** must say `setup`, not `doGet` or `doPost`.
3. **The V8 runtime is off.** Go to **Project Settings (⚙️)** and tick **Enable Chrome V8 runtime**.
4. **The account is a work or school Google account.** The organisation may block Apps Script or Drive access. Use a personal Gmail account instead.
5. **Find the real error.** In the left sidebar, open **Executions** (☰ icon) and click the failed `setup` run. It shows the actual message.
6. **Google is having a temporary problem.** Wait a few minutes, reload the page and try again.

### Photos saved before the year/month folders existed

Photos from the first test entries sit directly in **Better Life Visitor Photos**. A month folder named just `Dec` (from an earlier version) is renamed to `12 Dec` automatically. To sort them into year/month folders, choose **`organizePhotos`** in the function dropdown and click **Run** once. The app finds photos in either place.

### If the sheet shows the street (8/7) or the date as a calendar date

Older versions of the backend let Google Sheets turn "8/7" into 7 August. The current version saves these as plain text, and it still reads older rows correctly. To tidy the older rows in the sheet itself, choose **`repairRows`** in the function dropdown and click **Run** once.

> If you edit `Code.gs` later, for example to change a password, go to **Deploy → Manage deployments → ✏️ Edit → Version: New version → Deploy**. The URL stays the same.

## 2. Website setup (GitHub Pages)

1. Upload everything in this folder to the repo `junweimah/BetterLifeVisitorSystem`. On github.com, use **Add file → Upload files** and drag the files in, or use `git push`.
2. Open `config.js` in the repo, click ✏️, paste the Web app URL into `API_URL` and commit:
   ```js
   API_URL: "https://script.google.com/macros/s/AKfy.../exec",
   ```
3. Go to **Settings → Pages → Build and deployment**, choose *Source: Deploy from a branch*, *Branch: `main` / `(root)`*, and click **Save**.
4. After about a minute, the site is live at **https://junweimah.github.io/BetterLifeVisitorSystem/**.

If `API_URL` is empty, the site runs in **demo mode**. Data stays in that browser only.

## 3. On the guard's phone

1. Open the site in Chrome (Android) or Safari (iPhone) and log in as the guard. The login lasts 30 days.
2. Add it to the home screen so it opens like an app. In Chrome, use **⋮ → Add to Home screen**. In Safari, use **Share → Add to Home Screen**.
3. On the first photo, allow camera access when the phone asks.

---

## Using it

**Guard:** tap the license box to take the photo → type the plate (no spaces, e.g. `WXY1234`) → tap 8/7 or 8/6 → type the house number → tap a reason (or type one) → **Save entry** → **Next visitor**. The note/reason is required. The house number takes digits only, and it must exist on the chosen street: 1–76 on 8/7, odd numbers 1–75 on 8/6. If it doesn't, a red message under the field says so and the entry can't be saved. The bottom of the screen lists entries from all devices, with the reason and the time-of-day tag, so the guard can check them. The guard can switch between **Today**, **Yesterday** and **Last 7 days**. It doesn't show photos.

**Admin:**
- Use the date chips (Today, Yesterday, 7 days, 30 days, This month, All time, Custom) to pick a range.
- Filter by street, time of day, house number, plate (partial matches work, and spaces don't matter) and note/reason or guard.
- Each visit shows a time-of-day tag beside its time. The same period is saved in the sheet's **Period** column:

  | Period | Hours |
  |---|---|
  | Midnight | 00:00 – 05:00 |
  | Morning | 05:00 – 12:00 |
  | Afternoon | 12:00 – 17:00 |
  | Evening | 17:00 – 20:00 |
  | Night | 20:00 – 24:00 |
- Visits are listed newest first, with alternating row colours.
- In the list, only the **License** and **Plate** buttons are clickable. They open that photo, which you can download from there.
- **CSV** exports the filtered rows. The CSV includes Drive links to the photos, which open for anyone the Drive folder is shared with.
- The **New entry** tab lets the admin record a visit too.

The Google Sheet is always available as a second view of the same data.

## Working without internet

The guard can keep recording when the guard-house phone has no internet:

- **Every entry is saved on the phone first**, in the browser's own storage (IndexedDB), and then uploaded. This storage has room for hundreds of entries with photos, and it survives closing the browser or restarting the phone.
- **A red banner** at the top says **No internet** and how many entries are waiting. After saving, the confirmation screen also says whether the entry was uploaded or is waiting on the phone.
- **Uploads happen automatically** when the internet comes back. The phone checks every 20 seconds, and also as soon as it reconnects or the app is reopened. The guard can also tap **Sync now** on the banner.
- **Times are kept.** An entry uploaded later keeps the time the guard pressed Save, so its date, time and period are correct. The sheet's **Synced At** column records when it actually uploaded. In the admin list, such entries show **"Uploaded later · 14:20"** under the time.
- **No duplicates.** Each entry carries an ID (the sheet's **Client ID** column). If an upload is interrupted and retried, the server recognises it and doesn't add a second row.
- **The app itself opens offline.** After the guard has opened the site once with internet, the phone keeps a copy of it (via the file `sw.js`). The page then loads even with no internet at all.
- If the guard's login has ended, the banner says so, and the waiting entries upload right after logging in again. Logging out doesn't delete them, and the app warns first if any are still waiting.

Keep in mind:
- **Logging in needs internet.** Guard logins last 30 days, so the guard phone normally stays logged in.
- **Use the same browser.** Entries are saved in the browser that recorded them, so the guard should always use the same browser (or the home-screen icon) on the guard phone.
- **Today's entries list needs internet.** While offline, it shows the last list it loaded, plus the phone's own waiting entries marked **Not uploaded**.

## Settings

| What | Where |
|---|---|
| Passwords | `ADMIN_PASSWORD`, `MAIN_GUARD_PASSWORD` and `GUARD_PASSWORD` in Apps Script → Project Settings → Script properties (takes effect immediately, no redeploy) |
| Usernames | `USERS` in `backend/Code.gs` |
| Show the admin's **How it works** tab, and the contact name on it | `SHOW_HOW_IT_WORKS` and `CONTACT` in `config.js` |
| Time-of-day periods | `PERIODS` in **both** `backend/Code.gs` and `js/app.js` |
| Streets | `STREETS` in **both** `backend/Code.gs` and `config.js` (colours follow the order: 1st blue, 2nd orange, 3rd purple, 4th pink) |
| Valid house numbers per street (8/7: 1–76; 8/6: odd numbers 1–75) | `HOUSES` in **both** `backend/Code.gs` and `js/app.js` |
| Time zone | `TIMEZONE` in both files (default `Asia/Kuala_Lumpur`) |
| Estate name shown in the app | `ESTATE_NAME` in `config.js` |
| Quick-pick reasons on the guard form | `REASONS` near the top of `js/app.js` |
| How long logins last | `SESSION_HOURS` in `backend/Code.gs` |

Changing a password logs out everyone who used the old one.

## Guard logins

- **`yasir`** is the main guard. **`guard`** is shared by temporary and replacement guards.
- Each visit is saved under the login that pressed Save, even if it uploads later, after another guard has logged in.
- When a temporary guard leaves, change `GUARD_PASSWORD`. That ends the temporary logins only; the main guard stays logged in.
- To add another login, copy a line in `USERS` in `backend/Code.gs`, give it its own password property, add that property in Script properties, and deploy a new version.

## Daily photo clean-up

`backend/Cleanup.gs` keeps license and plate / car photos for **90 days**, then moves them to the Google Drive trash. Google deletes them for good after 30 more days, so a mistake can be undone until then. The visit's row in the sheet is kept forever; its photo cells change to `deleted` and the date, and the admin list no longer shows a photo button for it.

1. In Apps Script, click **+ → Script** next to **Files**, name it *Cleanup*, paste `backend/Cleanup.gs` and save. It needs the current `Code.gs`.
2. Run **`previewCleanup`** to see what would be removed. It changes nothing.
3. Run **`startDailyCleanup`** once. It then runs every night at about 3 am. **`stopDailyCleanup`** turns it off.

To keep a photo longer, for example after an incident, download it from the admin page before the 90 days are up. The period is `KEEP_PHOTO_DAYS` at the top of the file.

## Moving to another Google account

`backend/Migration.gs` copies every visit and photo from one Google account to another, while the guard keeps using the old one. Paste it **only into the new account's** Apps Script project, as a second file beside `Code.gs`. It only reads the old account.

1. Set up the new account as in section 1, but copy `ADMIN_PASSWORD`, `GUARD_PASSWORD` and `SECRET` from the old project's Script properties (and `MAIN_GUARD_PASSWORD`, if the old project has it). The same `SECRET` keeps the guard phone logged in.
2. Share the old Sheet and photo folder with the new account as **Viewer**, and add their links to the new project's Script properties as `OLD_SHEET_ID` and `OLD_FOLDER_ID`.
3. Run **`copyFromOldSystem`** once. It continues by itself every 10 minutes until everything is copied.
4. Run **`checkCopy`**. It must say **PASS**.
5. Put the new Web app URL into `API_URL` in `config.js`, reload the guard phone, then run both functions once more to bring over the last visits.
6. When the move is finished, delete `Migration.gs` from the new project and remove the two `OLD_` properties.

## Privacy notes

- License photos are personal data under Malaysia's PDPA. Keep the Drive folder private and share it only with committee members who need it. Agree on how long photos are kept, and delete old ones from the Drive folder when that time is up.
- Use strong passwords, and keep them only in **Script properties**, never in `Code.gs`.
- This repo can be public. Anyone can read the code, but it holds no passwords, no photos and no visitor data. The secret that signs logins is also stored only in Script properties. The `API_URL` in `config.js` is useless without a valid login.

## Roadmap

**Phase 1 — Visitor recording (done).** The guard records each visitor: license photo, plate, street, house number and reason. The time is stamped automatically. The admin reviews, filters and exports the records.

**Phase 2 — Residents pre-register visitors.** A resident records an expected visitor before they arrive (name, plate, date and the resident's house). When the car arrives, the guard types the plate. The app shows whether that visit was pre-registered, and the entry is linked to the resident's registration. Unregistered visitors are flagged for the guard to check with the resident before letting them in. This needs resident logins: one per house, or per resident.

**Banned car plates — stop or alert at the gate.** The committee keeps a list of banned plates (plate, reason, date added), managed from the admin screen. When the guard types a plate that is on the list, the guard screen shows a clear red warning with the reason before the entry can be saved. The guard can then refuse entry, or save with a "flagged" mark. The admin is alerted, for example by email, and flagged entries appear in their own filter.

**Suspicious vehicles — flag and warn the guard.** This builds on the banned-plate check, with two ways a plate becomes "suspicious":
- **Marked by the committee.** The admin marks a vehicle as suspicious, with a note (for example "seen loitering, ask for resident confirmation"). The car isn't banned, but it gets a closer look.
- **Spotted automatically.** The system studies past visits and flags patterns, such as a plate that regularly comes in at odd hours (often in the Midnight or Night periods), visits many different houses, or turns up far more often than usual. Each flag says why, for example "4 visits between 00:00 and 05:00 in the last 14 days", and the admin can confirm or dismiss it.

When the guard types a suspicious plate, an amber **Suspicious** warning shows the reason before saving. Unlike a banned plate, entry is still allowed. The guard checks with the resident first, and the entry is saved with the flag, so the admin can filter suspicious visits and review them.

## Files

```
index.html            app shell
config.js             API URL, estate name, streets
css/app.css           styles (phone first)
js/app.js             app logic, including demo mode and photo compression
manifest.webmanifest  "Add to Home Screen" support
assets/               icons, and fonts (Plus Jakarta Sans, Barlow Condensed; SIL Open Font License)
sw.js                 keeps a copy of the app on the phone so it opens offline
backend/Code.gs       Google Apps Script backend (paste into Apps Script; GitHub Pages does not run it)
backend/Cleanup.gs    optional nightly job that removes photos older than 90 days
backend/Migration.gs  one-off tools for moving to another Google account (not used by the live system)
```
