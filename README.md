<div align="center">

<img src="client/wt.svg" alt="Overlapping W and T logo" width="88" height="88">

# Wright Together

**Open a link. Write together. See every cursor.**

A real-time collaborative text and Markdown editor where every document has its own URL,
its own conflict-free replicated data type, and its own access control.

<br>

![Node](https://img.shields.io/badge/Node.js-22%2B-339933?logo=nodedotjs&logoColor=white)
![Yjs](https://img.shields.io/badge/CRDT-Yjs-7C3AED)
![CodeMirror](https://img.shields.io/badge/Editor-CodeMirror-D30707)
![WebSockets](https://img.shields.io/badge/Sync-WebSockets-0A66C2)
![No account](https://img.shields.io/badge/guests-no_account_needed-2ea44f)

[Run locally](#run-locally) ·
[Share across devices](#share-across-devices) ·
[How it works](#how-it-works) ·
[Editing and files](#editing-and-files) ·
[Configuration](#configuration-and-limits) ·
[Retrospective](WRITEUP.md) ·
[90-second demo](Wright-Together-Demo.mp4)

</div>

---

## Why Wright Together

Most collaborative editors ask everyone to sign up, install something, or trust a cloud service with their drafts.
Wright Together flips that: **the document lives on your computer**, and anyone you choose can join from a browser with a single link.

| | |
|---|---|
| **Instant** | The root URL creates a fresh document on every visit. No sign-in, no setup for guests. |
| **Truly collaborative** | Live cursors, participant names and presence, powered by Yjs. Simultaneous edits converge automatically. |
| **Private by default** | Each file has an owner-only admin address and a separate, revocable guest link. |
| **Plain text and Markdown** | Switch modes at any time, with a live side-by-side preview. |
| **Paste anything** | Images show inline. Other files become downloadable attachments. |
| **Export anywhere** | Download as PDF, Markdown or plain text. |
| **Local-first storage** | Snapshots are saved on your machine, with readable `.txt` copies generated automatically. |

---

## Run locally

Requires **Node.js 22 or newer** and npm. From the repository root:

```sh
npm ci
npm start
```

Then open <http://127.0.0.1:3000/>. The root creates a new document on every visit.

> [!NOTE]
> If an older version is running, stop it with Ctrl+C before starting the updated server, and keep the server running throughout the session. After changing source files, restart with `npm start`, because the server reads assets at startup.

| Command | Purpose |
|---|---|
| `npm ci` | Install the exact locked dependencies |
| `npm start` | Start the server (the older `npm run share` also works) |
| `npm run build` | Bundle the client JavaScript only |
| `npm test` | Build, then run the integration test suite |

---

## Share across devices

```mermaid
flowchart LR
    Owner["Owner browser - private admin address"] --> Server["Wright Together server on your computer"]
    Server --> Relay["localhost.run relay - HTTPS"]
    Relay --> Guest["Guest browser - random guest link"]
    Server --> Lan["Same Wi-Fi guests - LAN link"]
```

1. Run `npm start`, then open <http://127.0.0.1:3000/> and create or open the document in the browser that owns it.
2. Choose **Share**. Wright Together requests an internet link for this document through [localhost.run](https://localhost.run/docs). The first connection can take a few seconds, and **Copy link** appears when the HTTPS address is ready.
3. Send the complete link to your collaborator. They open it in their browser with no setup or account. Keep your computer awake and the terminal running.
4. Choose **Share → Stop sharing this file** to end guest access across all networks. Open guest editors disconnect and clear the document, while other files and the owner stay connected. Pressing Ctrl+C stops the server and expires every guest link.

### Admin and guest links

| | Admin link | Guest link |
|---|---|---|
| **Address** | Private `/d/<uuid>` | Random `/s/<token>` |
| **Who can use it** | Only the creating browser, via an ownership cookie | Anyone holding the link, while sharing is active |
| **Can do** | Everything, including delete and stop sharing | View, edit and download that one file |
| **Lifetime** | Cookie lasts up to a year from last creation | One sharing session. Stopping removes the token from memory |
| **Re-sharing** | n/a | A fresh token is always created. The old one never reactivates |

Access is checked on both page loads and WebSocket connections. Use **Copy link** in Share instead of forwarding the address bar, because old direct links no longer grant access.

> [!WARNING]
> Revocation blocks further access to the server copy. It cannot recall content someone has already seen, copied or downloaded. The relay terminates HTTPS and can see traffic, so avoid confidential documents. A guest with the link can edit, download and forward it. Free relay addresses are temporary and can be slow during busy periods.

<details>
<summary><b>How the relay works</b></summary>

<br>

- The host uses the OpenSSH client (`ssh`) already installed on this Windows PC. When the owner clicks Share locally, Wright Together opens an anonymous outbound connection to localhost.run. No Cloudflare download, personal SSH key or router configuration is required.
- A separate loopback listener serves the editor assets and shared document IDs only. The public link cannot create or delete documents.
- To keep the first transfer small, guest browsers load versioned JavaScript libraries from esm.sh with the referrer suppressed, so the document URL is not sent. The original bundled editor is the fallback if a module fails to load. Local editing uses the full bundle directly.
- Wait for the green connection indicator before typing.
- See the [relay FAQ](https://localhost.run/docs/faq/).

</details>

<details>
<summary><b>Troubleshooting</b></summary>

<br>

- Use the same browser and hostname that created the file, either `localhost` or `127.0.0.1`.
- If the relay is unavailable, check the terminal, confirm `ssh -V` works, and confirm your network allows outbound SSH to localhost.run on TCP port 22. Then retry in Share.
- If both devices share a local network, select **Same Wi-Fi** instead. LAN sharing uses the listening port and can be blocked by a firewall or guest-network isolation. LAN guests also need an active guest link.
- Bind to `127.0.0.1` to disable LAN access entirely.
- After a server restart, share again. After a relay address change, copy the current link.

</details>

<details>
<summary><b>Hosted deployment</b></summary>

<br>

For an existing deployment, set `PUBLIC_URL` to the HTTPS origin. This bypasses the built-in relay. Preserve the Host header, forward WebSocket upgrades, and use persistent storage and access controls.

</details>

---

## How it works

```mermaid
flowchart TD
    A["Browser A - CodeMirror bound to Y.Text"] <-->|WebSocket| S
    B["Browser B - CodeMirror bound to Y.Text"] <-->|WebSocket| S
    S["Server - one Yjs room per document"] --> N["Batch changes for up to 500 ms"]
    N --> D["Binary snapshot in data/"]
    N --> T["Readable .txt copy in text-files/"]
```

1. A visit to `/` redirects to `/d/<uuid>`. The browser opens a WebSocket on that same path, using ws or wss depending on the page protocol.
2. Each client edits a local `Y.Text` called `body`. Yjs tracks inserted items by identity, so simultaneous inserts at one position converge to the same order.
3. The server relays updates within the room. On reconnect, peers exchange whatever changes they are missing. Names and cursors travel separately through Yjs awareness and never enter snapshots.
4. The server batches changes for up to 500 ms, writes a temporary snapshot and renames it into place. It also flushes when the last participant leaves.

> [!NOTE]
> **Connected** reports synchronization status, not a disk acknowledgement, so a crash can lose the latest batch. Deletions target known items. Two conflicting replacements can both survive and may need a human edit.

**Offline behavior:** keep the tab open during a disconnect. Edits stay in memory and merge on reconnection. Closing or refreshing an offline tab can lose changes.

---

## Editing and files

- **Open file** imports a UTF-8 README, `.md`, `.markdown` or `.txt` file up to 5 MiB. The original on disk stays unchanged. Line endings are normalized to LF, and new documents use their first line as a title.
- **Plain text and Markdown modes.** **Preview** opens two equal, independently scrollable panes (stacked on narrow screens). Both your edits and collaborators' edits update the preview. Embedded images display inline, external image URLs appear as labels, and raw HTML is escaped.
- **Aa** sets a shared font, style, size and color for the whole document, and these preferences persist. For selection-level formatting in a README, use Markdown such as `**bold**` or `*italic*`.
- **Rename and delete** from the **•••** menu next to any recent document without opening it. Renaming preserves format, contents and the sharing link, and a renamed file keeps its chosen name when someone edits the first line.
- **Safe deletion.** The toolbar trash icon and sidebar **Delete** both ask for confirmation. **Yes, delete file** permanently removes the server copy and closes active editors. Local originals and downloaded copies are never touched.
- **Your identity.** Select your guest name in the sidebar to change it. Your browser stores the display name and up to 20 recent links and titles locally.
- **Undo and redo** affect only your own changes, via the toolbar or Ctrl/Cmd+Z and Ctrl/Cmd+Shift+Z.

### Clipboard

Click in the editor and paste with Ctrl+V or Cmd+V.

| You paste | You get |
|---|---|
| Text, code, links, Markdown, CSV | Text |
| PNG, JPEG, GIF, WebP | An inline image |
| Other files exposed by the browser | A downloadable attachment |
| An image URL alone | The URL as text |

File pastes use embedded data with a 5 MiB limit on the encoded document. Encoding can increase size by about a third, and collaborators receive the same content.

### Downloads

Use the toolbar download icon in either editor mode.

| Format | Contents |
|---|---|
| **PDF** | A4 pages with selectable text, embedded images and page numbers. Markdown is rendered and other attachments appear as labels. Requires a connected editor and Edge or Chrome on the host. Set `CHROME_PATH` for a custom installation. |
| **MD** | Markdown source with pasted media embedded as data URLs. External viewers may restrict these URLs. |
| **TXT** | UTF-8 text with readable image and file labels. |

### Automatic text copies

The project-root `text-files/` folder holds generated `.txt` copies only. The server creates one with each new document, backfills existing files at startup, and updates copies alongside the Yjs snapshots. Renaming or deleting a document updates its copy, duplicate names get numeric suffixes, and unsupported filename characters are replaced. When `DATA_DIR` is set, copies live under `DATA_DIR/text-files/`.

Edit through Wright Together, because manual changes to generated copies can be overwritten. Keep `data/` for full restoration, including attachments, settings and access records.

---

## Configuration and limits

| Variable | Default | Purpose |
|---|---|---|
| `HOST` | `0.0.0.0` | Listen on all IPv4 interfaces. Set to `127.0.0.1` to disable LAN access while keeping on-demand internet links. |
| `PUBLIC_URL` | unset | Optional externally reachable origin for the internet sharing option. |
| `PORT` | `3000` | Shared HTTP and WebSocket port. |
| `DATA_DIR` | `data` | Writable snapshot directory, relative to the working directory or absolute. |
| `CHROME_PATH` | auto-detected | Browser executable used for PDF export. |

Run **one server process per data directory**. The design targets small documents, with an 8 MiB WebSocket message limit and synchronous snapshot writes.

---

## Project map

<details>
<summary><b>Where everything lives</b></summary>

<br>

| Path | What it does |
| --- | --- |
| [client/index.html](client/index.html) | Sidebar, editing surface, toolbar, share dialog and status area. |
| [client/app.js](client/app.js), [client/sidebar.js](client/sidebar.js) | Start the document list or editor, show recent files, handle rename and delete dialogs. |
| [client/editor.js](client/editor.js) | Binds CodeMirror to Y.Text. Manages the WebSocket, participant names, selections, undo history, recent links and counters. |
| [client/files.js](client/files.js) | Imports and exports files, renders Markdown, shares appearance preferences through a Y.Map. |
| [client/clipboard.js](client/clipboard.js) | Handles clipboard data and renders inline images and file downloads in CodeMirror. |
| [client/sharing.js](client/sharing.js) | Builds copyable links for each network and handles revocation. |
| [client/style.css](client/style.css) | Editor styles, with a collapsible drawer on narrow screens. |
| [client/wt.svg](client/wt.svg) | The W and T monogram used in the sidebar, document list and browser tab. |
| [shared/content.js](shared/content.js) | Naming, plain-text conversion and Markdown rendering shared by browser and server. |
| [server/index.js](server/index.js) | Serves assets, checks owner and guest access for HTTP and WebSockets, runs Yjs sync, loads and saves snapshots. |
| [server/sharing.js](server/sharing.js), [server/tunnel.js](server/tunnel.js) | Per-file guest tokens, LAN address discovery and the on-demand anonymous SSH relay. |
| [server/text-files.js](server/text-files.js) | Maintains `.txt` copies and filename mappings. |
| [server/pdf.js](server/pdf.js) | Prints documents to PDF with Playwright Core and a local browser that has network access disabled. |
| [test/collaboration.test.js](test/collaboration.test.js) | Starts a temporary server and drives independent WebSocket clients to test convergence, presence, isolation, revocation, link rotation, reconnects and restart recovery. |
| [docs/](docs/) | Two historical research drafts about the former IDE, outside the running app. |
| `package.json`, `package-lock.json` | Scripts, dependencies and the exact npm installation. |
| `node_modules/`, `dist/` | Generated. Recreate with `npm ci` and `npm run build`. |
| `data/` | Binary Yjs snapshots and `.owner` records with hashed creator keys. Keep them together on persistent storage. Git ignores this folder. |

</details>

---

## Project history

<details>
<summary><b>The original codebase at <code>a1b61f7</code></b></summary>

<br>

Wright Together began as a very different project: a full browser IDE. Use `git ls-tree -r --name-only a1b61f7` to list the original paths, or `git show a1b61f7:code-ta/src/App.tsx` to read a single file without changing your checkout.

| Original area | Responsibility |
| --- | --- |
| Root | The npm manifest installed Yjs bindings. Docker built the backend, two OCEX scripts ran Compose, and `run` dispatched files to language runtimes. |
| `code-ta/` | Main Vite, React and TypeScript project, with Tailwind, build and deployment configuration, worker copying and migration scripts. |
| `code-ta/src/` | App composition, auth, collaboration and theme providers, a public login and demo view, and a protected playground. |
| `code-ta/src/components/` | File browser, tabs, settings, GitHub, AI, judge, friends, chat and room controls, Monaco editor, console and terminal, plus a 3D simulated IDE. |
| `code-ta/server/` | Express and Socket.IO backend covering accounts, files, execution, social features, AI, GitHub, R2 storage, terminals, previews and a standalone Yjs listener. |
| `code-ta/frontend/`, `nginx/`, `docs/` | Frontend container, reverse proxy configuration and Compose variants with optional Redis, MongoDB and nginx. |
| `demo-showcase/`, `demo-solow/` | A presentation demo that replayed editor activity in 3D, and an incomplete demo missing its App and stylesheet. |

The old playground listened for file edits over Socket.IO while the editor also bound Monaco to Yjs, which could insert file contents before the first sync. Wright Together keeps **one shared Yjs document per file** to avoid competing sources of text.

</details>

---

<div align="center">

<br>

<img src="client/wt.svg" alt="Wright Together logo" width="64" height="64">

<br><br>

### Many cursors. One document.

<sub>Wright Together · local-first, link-shared, always in sync.</sub>

<br>

</div>
