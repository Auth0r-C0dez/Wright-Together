# Wright Together

<img src="client/wt.svg" alt="Overlapping W and T logo" width="64" height="64">

Wright Together is a collaborative text and Markdown editor. Open a link, write together and see other people's cursors. Each document has its own URL and Yjs conflict-free replicated data type (CRDT).

[Project retrospective](WRITEUP.md) · [90-second demo](Wright-Together-Demo.mp4)

## Run locally

Use Node.js 22 or newer and npm. From the repository root run

```sh
npm ci
npm start
```

Open [Wright Together](http://127.0.0.1:3000/). The root creates a new document on every visit. If an older version is running, stop it with Ctrl+C before starting the updated server. Keep the server running throughout the session.

## Share across devices

1. Run `npm start` on your computer. The old `npm run share` command also works. On this PC, open [the local editor](http://127.0.0.1:3000/) and create or open the document from the browser that owns it.
2. Choose **Share**. Wright Together requests an internet link for this document through [localhost.run](https://localhost.run/docs). The first connection can take a few seconds. **Copy link** becomes available when the HTTPS address is ready.
3. Send the complete link to your collaborator. They open it in their browser, with no setup or account. Keep your computer awake and the terminal running. Edits are synchronized over WebSockets and stored on your computer.
4. **Share → Stop sharing this file** ends guest access across all networks for this file. Open guest editors disconnect and clear the document. Other files and the owner stay connected. Closing the dialog leaves the link active. Ctrl+C stops the server and expires all guest links.

### Admin and guest links

- The creating browser is the file admin. Its private `/d/<uuid>` address requires the original ownership cookie. Use **Copy link** in Share instead of forwarding the address bar. Old direct links no longer grant access.
- Each file gets a different random `/s/<token>` guest link. The token stays the same across network choices during one sharing session. Anyone with it can view, edit and download that file while sharing is active.
- Stopping sharing removes the token from memory. Both page loads and WebSocket connections check access. Sharing again creates a fresh token and never reactivates the old one. After a server restart, share again. After a relay address change, copy the current link.
- Revocation prevents further access to the server copy. It cannot recall content someone already saw, copied or downloaded.

**How it works** — The host uses the OpenSSH client (`ssh`) already installed on this Windows PC. Wright Together opens an anonymous outbound connection to localhost.run when the owner clicks Share locally. No Cloudflare download, personal SSH key or router configuration is required. A separate loopback listener serves the editor assets and shared document IDs only. The public link does not allow document creation or deletion. A guest with the link can edit, download and forward it. The relay terminates HTTPS and can see traffic, so avoid confidential documents. Free addresses are temporary and can be slow during busy periods. See the [relay FAQ](https://localhost.run/docs/faq/).

**Guest loading** — To keep the initial transfer small, the guest browser loads versioned JavaScript libraries from esm.sh. The page suppresses the referrer so the document URL is not sent with those requests. The original bundled editor is the fallback when a module fails to load. Local editing uses the full bundle directly. Wait for the green connection indicator before typing.

**Troubleshooting** — Use the same browser and hostname that created the file, either localhost or 127.0.0.1. For an unavailable relay, check the terminal, confirm `ssh -V` works and that your network allows outbound SSH to localhost.run on TCP port 22. Retry in Share. If both devices can reach the same local network, select **Same Wi-Fi** instead. LAN sharing uses the listening port and can be blocked by a firewall or guest network isolation. LAN guests also need an active guest link. Bind to 127.0.0.1 to disable LAN access.

**Hosted server** — For an existing deployment, set `PUBLIC_URL` to the HTTPS origin. This bypasses the built-in relay. Preserve the Host header, forward WebSocket upgrades, and use persistent storage and access controls.

## Editing and files

- Choose **Open file** in the sidebar to import a UTF-8 README, .md, .markdown or .txt file up to 5 MiB, subject to browser storage space. The disk original stays unchanged. Imports normalize line endings to LF. New documents use their first line as a title.
- Switch between **Plain text** and **Markdown** in the toolbar. **Preview** opens two equal, independently scrollable panes. On narrow screens the preview sits below the editor. Both your edits and collaborators' edits update the preview. **Hide preview** returns to the full editor. Embedded images display inline. External image URLs appear as labels and raw HTML is escaped.
- **Aa** changes the shared font, style, size and color for the entire document. These preferences persist in Wright Together. For selection-specific formatting in a README use Markdown such as `**bold**` or `*italic*`. Plain text downloads contain no styling.
- Use the **•••** button to the left of a recent document to **Rename** or **Delete** it without opening it. Renaming preserves the format, contents, and sharing link. A renamed file keeps its chosen name when someone edits the first line.
- The toolbar trash icon and sidebar **Delete** ask for confirmation. **No, keep file** or Escape cancels. **Yes, delete file** permanently removes the server copy and closes active editors. Deleting the current file returns you to the document list without creating another file. Local originals and downloaded copies remain intact.
- Only the creating browser on its original hostname has the ownership cookie. Clearing cookies or changing hosts loses access to the private address. The cookie lasts up to a year from the last creation. Older snapshots without an owner are assigned to the first browser that opens them directly on the host.
- Select your guest name in the sidebar to change it. Your browser stores the display name and up to 20 recent links and titles locally. Use the sidebar button on small screens.
- Undo and redo affect your own changes. Use the toolbar or Ctrl/Cmd+Z and Ctrl/Cmd+Shift+Z.
- Keep the tab open during a disconnect. Edits stay in memory and merge on reconnection. Closing or refreshing an offline tab can lose changes.

### Clipboard and downloads

Click in the editor and paste with Ctrl+V or Cmd+V. The app accepts the formats the browser exposes. Text, code and links paste as text. PNG, JPEG, GIF and WebP images display inline. Other files exposed by the browser become downloadable attachments. Text files, Markdown and CSV paste as text. Copy the image itself to include its pixels. Pasting an image URL alone inserts the URL.

File pastes use embedded data, with a 5 MiB limit on the resulting encoded document. Encoding can increase file size by about a third. Collaborators receive the same content. Large pastes can take longer on a slow relay.

Use the toolbar download icon in either editor mode.

| Format | Contents |
| --- | --- |
| PDF | A4 pages with selectable text, embedded images and page numbers. Markdown is rendered. Other attachments appear as labels. Requires a connected editor and Edge or Chrome on the host. Set `CHROME_PATH` to the browser executable for a custom installation. |
| MD | Markdown source with pasted media embedded as data URLs. External viewers may restrict these URLs. |
| TXT | UTF-8 text with readable image and file labels. |

### Automatic text copies

The project-root `text-files/` folder holds only generated .txt copies. The server creates a copy with each new document, backfills existing files at startup, and updates copies alongside the Yjs snapshots. Renaming or deleting a document updates its copy. Duplicate names get numeric suffixes and unsupported filename characters are replaced. When `DATA_DIR` is set, copies live under `DATA_DIR/text-files/`.

Edit through Wright Together. Manual changes to generated copies can be overwritten. Keep `data/` for full restoration, including attachments, settings and access records.

## Current project map

| Path | What it does |
| --- | --- |
| [client/index.html](client/index.html) | Defines the sidebar, editing surface, toolbar, share dialog and status area. |
| [client/app.js](client/app.js), [client/sidebar.js](client/sidebar.js) | Start the document list or editor, display recent files and handle rename and delete dialogs. |
| [client/wt.svg](client/wt.svg) | The W and T monogram used in the sidebar, document list and browser tab. |
| [client/style.css](client/style.css) | Styles the editor and switches to a collapsible drawer on narrow screens. |
| [client/editor.js](client/editor.js) | Binds CodeMirror to Y.Text. Manages the WebSocket connection, participant names, selections, undo history, recent links and counters. |
| [client/files.js](client/files.js) | Imports and exports files, renders Markdown and shares appearance preferences through a Y.Map. |
| [client/clipboard.js](client/clipboard.js) | Handles clipboard data and renders inline images and file downloads in CodeMirror. |
| [shared/content.js](shared/content.js) | Provides common naming, plain-text conversion and Markdown rendering for the browser and server. |
| [server/text-files.js](server/text-files.js) | Maintains .txt copies and keeps filename mappings in the data directory. |
| [server/pdf.js](server/pdf.js) | Prints the active document to PDF using Playwright Core and a local browser with network access disabled. |
| [client/sharing.js](client/sharing.js) | Builds copyable links for each network and handles revocation. |
| [server/sharing.js](server/sharing.js), [server/tunnel.js](server/tunnel.js) | Manage per-file guest tokens, find LAN addresses and open an on-demand anonymous SSH relay. |
| [server/index.js](server/index.js) | Serves the browser assets, checks owner and guest access for HTTP and WebSockets, runs Yjs sync and loads and saves snapshots. |
| [test/collaboration.test.js](test/collaboration.test.js) | Starts a temporary server, drives independent WebSocket clients and tests convergence, presence, isolation, revocation, link rotation, reconnects and restart recovery. |
| [docs/](docs/) | Two historical research drafts about the former IDE. They describe the earlier project and are outside the running app. |
| `package.json`, `package-lock.json` | Define scripts, dependencies and the exact npm installation. |
| `node_modules/`, `dist/` | Generated dependencies and bundled client. Recreate with npm ci and npm run build. |
| `data/` | Binary Yjs snapshots and .owner records containing hashed creator keys. Keep them together on persistent storage. Git ignores this folder. |

Run `npm test` to build and run the integration test. `npm run build` only bundles JavaScript. Restart with `npm start` after source changes because the server reads assets at startup.

## Synchronization and storage

1. A visit to `/` redirects to `/d/<uuid>`. The browser opens a WebSocket on that same path using ws or wss, depending on the page protocol.
2. Each client edits a local Y.Text called `body`. Yjs tracks inserted items by identity, so simultaneous inserts at one position converge to the same order. Deletions target known items. Two conflicting replacements can both survive and may need a human edit.
3. The server relays updates within the room. On reconnect, peers exchange missing changes. Names and cursors travel separately through Yjs awareness and stay out of snapshots.
4. The server batches changes for up to 500 ms, writes a temporary snapshot and renames it into place. It also flushes when the last participant leaves. **Connected** reports synchronization status, not a disk acknowledgement. A crash can lose the latest batch.

## Configuration and limits

| Variable | Default | Purpose |
| --- | --- | --- |
| `HOST` | `0.0.0.0` | Listen on all IPv4 interfaces. Set to `127.0.0.1` to disable LAN access while keeping on-demand Internet links. |
| `PUBLIC_URL` | unset | Optional externally reachable origin for the Internet sharing option. |
| `PORT` | `3000` | Shared HTTP and WebSocket port. |
| `DATA_DIR` | `data` | Writable snapshot directory relative to the working directory or an absolute path. |

Run one server process per data directory. This design targets small documents with an 8 MiB WebSocket message limit and synchronous snapshot writes.

## Original codebase at `a1b61f7`

Use `git ls-tree -r --name-only a1b61f7` to list the original paths or `git show a1b61f7:code-ta/src/App.tsx` to read an individual file without changing your checkout.

| Original path | Responsibility |
| --- | --- |
| Root | The npm manifest installed Yjs bindings. Docker built the backend, the two OCEX scripts ran Compose under /opt/code-ta and `run` dispatched files to language runtimes. Markdown covered research and demo delivery. |
| `code-ta/` | Main Vite, React and TypeScript project. Included Tailwind, build and deployment configuration, worker copying, migration scripts and a backup server file. |
| `code-ta/src/` | `main.tsx` mounted App. App composed auth, collaboration and theme providers, routed public login and demo views, then protected the playground. Root.tsx was an alternate wrapper. |
| `src/pages/` under code-ta | Login and registration, the 3D demo and Playground, which coordinated file tabs, execution, collaboration sessions and editor state. |
| `src/components/` | File browser, tabs, settings, sidebars, GitHub, AI, judge, friends, invitations, chat and room controls. Editor contained Monaco, language and diff views. Console and Terminal displayed output and interactive shells. 3D animated a simulated IDE. |
| `src/context/` | Auth and theme state, Socket.IO file and chat events, plus an experimental collaboration provider for operations, ownership and synchronization. |
| `src/config/`, `src/utils/` | Endpoint selection, HTTP and Socket.IO helpers, file operations, room paths, themes, AI configuration and local Pyodide or backend execution. |
| `src/styles/`, `src/types/`, `public/` | Feature CSS, Monaco and Pyodide declarations, redirect rules and generated Monaco workers. |
| `code-ta/server/` | Express and Socket.IO entry point in index.js, including accounts, files, execution, social features, AI and collaboration. Separate modules handled GitHub, R2 storage, terminals, HTML previews, development servers, proxying and a standalone Yjs listener. |
| `server/middleware/`, `server/scripts/` | Token validation, database setup, account utilities and manual checks for login, files, friends, messages and sockets. |
| `code-ta/frontend/`, `code-ta/nginx/`, `code-ta/docs/` | Frontend container and web server, reverse proxy configuration and a terminal troubleshooting note. Compose variants combined frontend and backend with optional Redis, MongoDB and nginx. |
| `demo-showcase/` | Separate Vite presentation. Its src/components replayed editor and terminal activity and rendered 3D scenes. src/styles provided presentation styling. |
| `demo-solow/` | Incomplete Vite demo. Its src/main.tsx imported an App and stylesheet absent from the checkout. |

The old playground listened for file edits over Socket.IO while CodeEditor also bound Monaco to Yjs and could insert file contents before the first sync. Wright Together keeps one shared Yjs document per file to avoid competing sources of text.
