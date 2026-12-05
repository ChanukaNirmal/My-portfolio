# Chanuka Senevirathna — Portfolio

A content-driven portfolio for software engineering, UI/UX design and video production, with a browser-only admin studio. No build step, no framework, no server: the site is plain HTML, CSS and JavaScript hosted on GitHub Pages.

## What is in here

| Path | Purpose |
| --- | --- |
| `index.html` | Public portfolio page |
| `assets/css/site.css` | Public site styles |
| `assets/js/site.js` | Loads `data/site.json` and renders every section |
| `data/site.json` | All editable content: profile, stats, projects, services, analytics config |
| `assets/` | Profile photo, project thumbnails, icons, uploads |
| `admin/` | Password-gated studio for editing and publishing |
| `assets/uploads/` | Files published from the admin (created on first upload) |

The public page reads `data/site.json` at runtime. Editing that file by hand works too; the admin is a friendlier front end for the same data.

## Preview locally

Browsers block `fetch()` on `file://` pages, so use a tiny static server:

```bash
npx serve .
# or
python -m http.server 8000
```

Open `http://localhost:3000` (or the port printed by your server). The admin lives at `/admin/`.

## Admin studio

1. Open `/admin/` and create a passcode on first run. It is stored as a salted SHA-256 hash in this browser only.
2. Edit projects, the profile and content. Everything autosaves to a local draft (`localStorage` + IndexedDB for images/PDFs).
3. Use **Preview draft** to open `index.html?draft=1` and check the result before publishing.
4. Add GitHub details in **Publish**, test the connection, then publish.

The draft is local to the browser and device. It is not synced. Export JSON from **Publish** if you want a backup, or to move the draft to another device.

### Project categories

- **Software** — name, description, thumbnail, GitHub repository, live URL, optional demo video, screenshots/PDF.
- **UI design** — name, description, thumbnail, Figma link, live URL, optional demo video, screenshots/PDF.
- **Video** — name, description, YouTube or Google Drive link, thumbnail taken from the video or uploaded, optional screenshots.

Thumbnails are resized in the browser (max 1600 px, WebP with JPEG fallback). Profile photos are resized to 900 px. Screenshots are resized to 1800 px; PDFs are stored as-is up to 12 MB.

## Publishing to GitHub Pages

Create a **fine-grained personal access token**:

1. GitHub → Settings → Developer settings → Fine-grained tokens → Generate new token.
2. Repository access: only `ChanukaNirmal/My-portfolio`.
3. Permissions: **Contents → Read and write** (Metadata read is added automatically).
4. Copy the token into **Admin → Publish → Fine-grained token** and save.

The token is kept in this browser's `localStorage` and sent only to `api.github.com`. It is never written into the repository. Treat it like a password; revoke it on GitHub if a device is lost.

Publishing:

- Uploads every new file under `assets/uploads/` first.
- Then commits `data/site.json` in one commit.
- GitHub Pages rebuilds automatically, usually within a minute.

Existing uploads are tracked by path and SHA, so repeat publishes only send new files. If GitHub rejects a commit, the log in the Publish view shows the reason.

## Analytics and the public counter

GitHub exposes **14 days** of repository traffic (views and unique visitors) through its API. It does **not** provide device, browser or country data, and the token needs access to the repository.

For device, country and referrer data, connect a free [GoatCounter](https://www.goatcounter.com/) site:

1. Create a GoatCounter site, e.g. `https://yourname.goatcounter.com`.
2. In GoatCounter, create an API token (Settings → API).
3. Paste the site URL and token into **Admin → Analytics**, and save.
4. Tick **Show the public visit counter** to display a counter in the footer. The public counter reads GoatCounter's public counter endpoint; if the endpoint is blocked by CORS or the path is not tracked yet, the footer counter stays hidden.
5. Save the draft and publish, so the site receives the GoatCounter configuration.

GoatCounter is cookie-free. The admin tries to read devices/countries directly; if the browser blocks that API request (CORS), the panel links to the GoatCounter dashboard instead of failing.

## Deployment

The repository is already set up for GitHub Pages from the `main` branch root:

1. Push to `main`.
2. GitHub → Settings → Pages → Source: **Deploy from a branch** → `main` / `(root)`.
3. The site is served at `https://chanukanirmal.github.io/My-portfolio/`.

If you rename the repository, update the Pages URL in `data/site.json` (`site.url` and `site.ogImage`).

## Security notes

- The admin passcode gates the **interface**, not the files. This is a static site: anyone can read `admin/admin.js`, `data/site.json` and uploaded assets, and a determined visitor can bypass the client-side gate. The passcode is there to stop casual access on a shared device, not to secure secrets.
- Never commit a GitHub token, API token or private content to this repository.
- The GitHub token is stored unencrypted in the browser profile. Use a dedicated fine-grained token limited to this repository and Contents access, and revoke it if the device is compromised.
- The GoatCounter API token is also stored in the browser only. It is not published to `data/site.json` (the admin deliberately writes an empty token there).
- Lock the studio with the lock button when you finish, especially on a shared computer.

## Editing without the admin

Open `data/site.json` and edit the JSON. Keep the shape intact: each project needs `id`, `category` (`software`, `ui` or `video`), `title`, `description`, `thumbnail`, `links` and `media` (array). Video projects use:

```json
"video": {
  "provider": "youtube",
  "url": "https://youtu.be/VIDEO_ID",
  "id": "VIDEO_ID"
}
```

For Google Drive use `"provider": "drive"` and the file ID. Direct `.mp4` / `.webm` URLs also play in the native player.

## Browser support

Modern evergreen browsers (Chrome, Edge, Firefox, Safari). The admin uses IndexedDB, `<dialog>`, `fetch` and the Clipboard API. Very old browsers will show the published content but may not run the studio.

## Credits

Designed and built by Chanuka Senevirathna. Fonts: Space Grotesk, Inter, Instrument Serif and JetBrains Mono via Google Fonts. Icons are an inline SVG sprite in `assets/icons.svg`.
