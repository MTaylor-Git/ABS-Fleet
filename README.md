# ABS Fleet

Fleet records for Arkansas Beverage Sales: one app for the desktop and the phone.

- **Board of lots.** Hot Springs and Morrilton (add or rename locations in Settings). Every truck,
  trailer, box truck, van and car is a tile with its own picture (made in Canva, `icons/vehicles/`): red
  semi tractor, Budweiser box trailer, Budweiser box truck with a blue cab, and a white Budweiser
  cargo van and car. The make & model shows under each picture. Drag a tile to another lot to move
  it. On a phone, press and hold a tile, then drop it on a location in the bar at the bottom. Each
  move is logged, and **Undo** is offered right after.
- **Vehicle page.** Tap a tile to see New ID, ID #, year, make & model, VIN (copy button), tag,
  registration month, driver / route, decal, mileage, status (Active / In Shop / Out of Service),
  Samsara, DOT inspection and service due dates, and notes. Edit them right there.
- **Camera.** Under **Service**, add a record (date, mileage, category, shop, cost, invoice #) and
  tap **Take picture** to photograph the receipt. Under **Photos**, take pictures of the vehicle.
  Pictures are shrunk to about 250 KB each.
- **Reminders.** A red or amber dot on a tile means the registration has expired or is due, or a
  DOT inspection or service is due. The **Reminders** and **In Shop** chips filter the board.
- **Archive.** Set a vehicle's Status to *Sold / Retired* and it leaves the board for the **Archive**
  (toolbar chip), keeping its history, pictures and notes. **Return to fleet** brings it back.
  The master list's Sold-Decommissioned sheet imports straight into the Archive.
- **Quick mileage.** The **Mileage** button on each lot lists that location's vehicles (trailers
  left out) with a box for the new reading; one Save updates them all and dates them today.
  Readings lower than before ask first.
- **Photo import.** **Settings → Import photos** takes a ZIP (or a folder on a computer) with a
  folder per vehicle New ID, like the Drive folders *Fleet / Hot Springs / V174669 / IMG_7719.jpeg*.
  Each picture is shrunk to 1600 px (about 250 KB) and added to its vehicle; `T148702` matches
  `TR148702`. Pictures already imported from the same path are skipped.
- **Excel export.** One workbook with Summary, All Vehicles, one sheet per location, Service
  Records (with links to the receipt pictures), Moves and Photos, in the ABS report style: bold
  Calibri, blue heading row, columns sized to fit, US Letter landscape. You can download it or
  save it to Drive.
- **Excel import.** Pick the *ABS Vehicle list - MASTER* workbook (one sheet per location, with the
  VEHICLES / Tractors / TRAILERS sections) or a workbook exported from this app. Vehicles are
  matched by VIN, then by New ID. A blank cell never erases what the app already has. The import
  skips the Sold-Decommissioned sheet, forklifts, pallet jacks and floor scrubbers. It reads
  *Samsara Review* / *VIN in Samsara* and *Repair Status*, and marks a vehicle In Shop when its
  notes say it is at a shop (e.g. "At Rush", "At River Valley"). An old generic sheet (Sheet1)
  only fills in blanks.
- **Google Drive sync.** Everything is saved on the device first, so the app works offline. Once
  Drive is connected, every change is copied to **My Drive / ABS Fleet** within a few seconds, and
  the other devices pick it up the next time they open or sync. That folder holds:
  - `fleet-data.json`: all the records
  - `Photos/`: one JPEG per picture, named like `V174660 - Receipt - 2026-12-01 - Tires.jpg`
  - `Exports/`: the workbooks saved from the Export button

  If the same vehicle is changed on two devices, the change made last wins.

It is a *progressive web app*: a web page that installs like an app. On a PC it opens in its own
window from the Start menu or taskbar. On a phone it sits on the home screen and opens full screen.
No app store is involved.

## One-time setup (about 15 minutes)

### 1. The web address
Every change to `main` is tested and then published by the **Test and publish** workflow to
**https://mtaylor-git.github.io/ABS-Fleet/**. That needs two settings, once:
1. **Settings → General → Danger Zone → Change repository visibility → Public.** The code is
   public but holds no data: the fleet records live only on your devices and in your Google Drive.
2. **Settings → Pages → Build and deployment → Source: GitHub Actions.**

Then run the workflow once: **Actions → Test and publish → Run workflow**.

### 2. Turn on Google Drive sync
This uses the **ABS Agents** Google Cloud project you already have.

1. Go to <https://console.cloud.google.com/>, signed in as the account whose Drive should hold the
   fleet records, and pick the **ABS Agents** project.
2. **APIs & Services → Library → Google Drive API**. It is probably already enabled. If not,
   click **Enable**.
3. **APIs & Services → OAuth consent screen**. If the app is in *Testing*, make sure your Google
   account is listed under **Test users**.
4. **APIs & Services → Credentials → Create credentials → OAuth client ID**
   - Application type: **Web application**. Name: `ABS Fleet`.
   - **Authorized JavaScript origins**: `https://mtaylor-git.github.io`
   - **Authorized redirect URIs**: `https://mtaylor-git.github.io/ABS-Fleet/`
     (the app shows both values, with copy buttons, under **Settings → Google Client ID**).
   - Click **Create** and copy the **Client ID**. It ends in `.apps.googleusercontent.com`.
5. Open the app, then go to **Settings → Google Client ID**: paste the ID, then **Save**, then
   **Connect Google Drive**. Allow access to *"See, edit, create and delete only the specific
   Google Drive files you use with this app"*.

   To skip pasting the ID on every device, put it in `config.js` (`googleClientId: '...'`); the
   next push to `main` publishes it. A Client ID is not a secret: Google only accepts it from the addresses you listed.

The app asks for the narrowest Drive permission (`drive.file`), so it can see only the files it
created. It cannot read anything else in your Drive.

### 3. Load the vehicles
On the computer, go to **Settings → Import from Excel** and pick *ABS Vehicle list - MASTER.xlsx*
(download it from Drive first). Check the preview, then click **Import**. Sheets named for a place
(Hot Springs, Morrilton, Camden) become locations. Sync sends everything to Drive.

### 4. Install it
- **Windows (Chrome or Edge):** open the address, then use the install icon in the address bar (or
  **menu → Apps → Install ABS Fleet**).
- **iPhone (Safari):** **Share → Add to Home Screen**.
- **Android (Chrome):** **menu → Install app** (or **Add to Home screen**).

On each device, open **Settings → Connect Google Drive** once. After that, the app signs in again
by itself when it opens; Google's sign-in lasts about an hour, and this takes a second or two. If
the sync button says **Sign in to sync**, tap it.

## Good to know
- The data belongs to one Google account. Every device that signs in with that account sees the
  same fleet. Someone signing in with a different Google account gets their own, empty fleet. Sharing
  with other people's accounts would need an extra step (Google's file picker), which isn't built yet.
- Pictures taken on one device download to another the first time you open them there.
- Deleting a vehicle also deletes its service records and pictures, and the pictures go to the
  trash in Google Drive.
- **Settings → Download backup (.json)** saves every record (without pictures) to a file.

## For developers
Plain HTML, CSS and JavaScript modules, with no build step and no npm packages. The one library is
ExcelJS 4.4.0 (MIT), which is checked in under `vendor/` and loaded only when you export or import.

| File | What it does |
|---|---|
| `js/model.js` | Data model, New ID rule, Excel import parsing, reminders, sync merge (no browser APIs, tested in Node) |
| `js/store.js`, `js/db.js` | In-memory data plus IndexedDB on the device |
| `js/drive.js`, `js/sync.js` | Google sign-in (OAuth token by redirect), Drive calls, two-way sync |
| `js/excel.js` | Excel export (house style) and import |
| `js/app.js`, `css/app.css`, `js/icons.js` | Screens, drag and drop, camera, vehicle drawings |
| `sw.js`, `manifest.webmanifest`, `icons/` | Offline support and installing |

```bash
npm test        # rules in js/model.js (made-up vehicles only)
npm start       # http://localhost:8080/ to try it on this computer
```

This repository is public: never commit fleet data (`.gitignore` blocks spreadsheets, pictures
and backups). The tests use made-up vehicles.
