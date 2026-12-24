# Terrakube Watch

Monitor Terrakube from the GNOME top bar. Follow projects across organizations, spot a failed run or paused drift check, and open the exact run in Terrakube when you need to act.

**Native GNOME Shell 46 extension** · Tested on Ubuntu 24.04 · Development preview

[Install](#install) · [Connect](#connect-to-terrakube) · [Screenshots](#explore-the-menu) · [Build and test](#build-and-test) · [Troubleshooting](#troubleshooting)

| Projects | Attention | Activity |
|:---:|:---:|:---:|
| ![Seven projects with workspace status bars and recent runs](docs/screenshots/projects.png) | ![Failed jobs, pending approval, policy and drift alerts](docs/screenshots/attention.png) | ![Recent workspace jobs with ages and plan counts](docs/screenshots/activity.png) |

The screenshots show the native extension running in an isolated GNOME session with a snapshot from the Terrakube AWS emulator demo. The settings screenshots use example addresses.

## Install

You need a GNOME Shell **46** desktop, GJS, libadwaita, Soup 3, libsecret bindings, and a running Secret Service such as GNOME Keyring. These are normally available on a full Ubuntu 24.04 GNOME desktop. Run the extension on your desktop, even if Terrakube runs inside a devcontainer.

Check your version in a terminal on the desktop.

```bash
gnome-shell --version
```

### From a ZIP

Download the extension ZIP and `SHA256SUMS` from [Releases](https://github.com/terrakube-io/terrakube-gnome-extension/releases) when available. For a development build, open a successful [Build run](https://github.com/terrakube-io/terrakube-gnome-extension/actions/workflows/build.yml), download the **terrakube-watch** artifact, and extract the outer archive. You can also [build locally](#build-and-test).

From the directory containing both files, run as your desktop user without sudo.

```bash
sha256sum --check SHA256SUMS
gnome-extensions install terrakube-watch@terrakube.io.shell-extension.zip
```

To upgrade an existing installation, use `gnome-extensions install --force terrakube-watch@terrakube.io.shell-extension.zip` in place of the install command. Save your work and **log out of GNOME and back in** when convenient. GNOME Shell caches loaded JavaScript. Toggling the extension alone can leave the old code running.

### Enable and open preferences

```bash
gnome-extensions enable terrakube-watch@terrakube.io
gnome-extensions info terrakube-watch@terrakube.io
gnome-extensions prefs terrakube-watch@terrakube.io
```

Look for the purple cube in the top bar. Its number counts failed runs and pending approvals. It disappears at zero. Drift and policy alerts can still be present.

## Connect to Terrakube

Your Terrakube deployment needs HTTPS trusted by the desktop and the Terrakube browser login broker. For a local CA, configure trust in both the OS and browser. Administrators can enable the broker with `TerraformLoginEnabled=true`, configure `TerraformLoginApiUrl` or the single-domain `TerrakubePublicUrl`, and register the API base plus `/oauth/callback` with the identity provider.

| Deployment | HTTPS API base | HTTPS web UI base |
|---|---|---|
| Shared host | `https://tk.example.com/api` | Leave blank to infer `https://tk.example.com` |
| Separate hosts | `https://api.example.com` | `https://tk.example.com` |
| Terrakube devcontainer | `https://terrakube-api.localhost` | `https://terrakube.localhost` |

1. Enter the base URLs in **General**. Omit GraphQL and REST paths.
2. Select **Sign in** and keep preferences open. The browser identifies this client as Terraform / OpenTofu CLI. Confirm the deployment, choose a short token lifetime and complete consent.
3. In **Watchlist**, filter by organization or search by name. Switch on projects from one or more organizations. **Unassigned workspaces** includes workspaces without a project. Changes apply immediately.
4. Choose a refresh interval in **General**. Optionally enable notifications or 15-second refresh during queued and running jobs. **Manual only** disables timers. Startup, watchlist changes and **Refresh** still load data.
5. Open the cube and choose a project, a workspace and **Open run in Terrakube**. Use the gear to return to preferences.

| Connection and monitoring | Watchlist |
|:---:|:---:|
| ![General settings with example API and web addresses and refresh controls](docs/screenshots/general.png) | ![Project search, organization filter, switches and pagination](docs/screenshots/watchlist.png) |

## Explore the menu

- **Projects** groups workspaces by project. The bars show the distribution of job states. Open a project to see failures and approvals first, followed by other issues. Plan totals cover pending approvals only.
- **Attention** lists each affected workspace once. Select a counter to narrow the list, then **Show all** to clear it. A workspace can contribute to several counters.
- **Activity** lists the latest run per workspace by creation time. Use **All projects** to narrow by organization or project. The age is measured from run creation. Resource counts describe the plan, including on failed runs.
- **Run details** separates the job result, workspace drift, run policy and workspace compliance. Infracost appears when the job context includes an estimate or an estimation error.

### Walkthrough — a successful check that found drift

In **Attention**, click **Drift alerts**. One workspace paused after five failures. Another completed its check and found drift. Open run **#4** to see the proposed changes to restore the configuration. Approvals and remediation happen in Terrakube.

| Project workspaces | Drift alerts | Run details |
|:---:|:---:|:---:|
| ![Drift project with four workspaces and their latest results](docs/screenshots/workspaces.png) | ![Paused and drifted workspaces shown separately](docs/screenshots/drift.png) | ![Completed run with one create, two updates and zero destroys](docs/screenshots/run.png) |

## Authentication and privacy

The bundled native GJS worker uses Soup 3, Gio, GLib, PKCE S256 and a loopback listener on an advertised port between 10000 and 10010. It verifies the server's login discovery document and requires the authorization and token URLs to match the configured HTTPS API base. A Dex-only discovery response is unsupported. It refuses API redirects. No raw API tokens are accepted in preferences.

The worker keeps the issued bearer token in the Secret Service session collection via libsecret. GSettings contains the API and web addresses, watchlist names and IDs, settings, expiration and an opaque keyring lookup ID. The secret stays out of the Shell process. The extension only performs monitoring reads. **The server-issued PAT can have broader account permissions.** Use a least-privileged dev account. Session keyring storage does not protect against a compromised desktop.

Sign-out clears the local credential. Revoke the server-side token separately in Terrakube token settings. A session may end before token expiry. A rejected token or detected expiry ends monitoring and prompts sign-in. A 403 hides affected data and keeps other authorized projects available. The selection is per local desktop and endpoint. Sign out and review selections before switching accounts on the same server.

## Limitations of this preview

- The native UI shows the latest job per workspace in a 90-day creation window, sorted by creation time. Older workspaces retain their last known status without a run link. Project pending totals only include those latest jobs waiting for approval. A newer queued job can hide an older approval. The recent list shows three workspaces. An unavailable plan is distinct from a zero-change plan.
- The worker reads the GraphQL project and workspace connections and the optional job context. It selects the newest timestamped Infracost step, with legacy fallback. Estimates are monthly plan figures, not cloud invoices. The app never applies, approves or modifies infrastructure.
- Manual-only mode still loads on startup and selection changes. A refresh finishes before the next timer starts. Reads are sequential, capped at 8 MiB per response and 90 seconds per worker operation. Start with a few projects. Missing fields on older servers can cause a GraphQL error.
- This build targets GNOME 46 for local installation. It has not been submitted to extensions.gnome.org. Live broker, GraphQL and Context API interoperability must be confirmed with your deployment.

## Build and test

On an Ubuntu 24.04 GNOME desktop, install any missing tools. The build uses the native GNOME packager. No Node.js or Python toolchain is required.

```bash
sudo apt update
sudo apt install git gnome-shell gjs libglib2.0-bin unzip gir1.2-adw-1 gir1.2-soup-3.0 gir1.2-secret-1 gnome-keyring
git clone https://github.com/terrakube-io/terrakube-gnome-extension.git
cd terrakube-gnome-extension
bash scripts/check.sh
```

The checks run API, model and worker tests and create the ZIP and checksum in `dist/`. For packaging alone, run `bash scripts/build.sh`. Follow the [ZIP instructions](#from-a-zip) from the `dist/` directory to install your build.

For an optional smoke test without logging out, run the following as an ordinary desktop user. It checks activation, preferences, a mock login with a real loopback callback and a synthetic session-keyring entry. It uses a temporary home, private D-Bus and headless GNOME Shell, and leaves a temporary directory for logs.

```bash
bash tests/shell.sh
```

## GitHub Actions

The Build workflow tests and packages branch pushes, pull requests and manual runs. Its artifact contains the ZIP and checksum. The Release workflow reuses Build on a numeric version tag such as v0.1.0, verifies the checksum and publishes a GitHub Release with generated notes. Only the release job requests contents write access. No Terrakube credentials or external publishing keys are required.

Increment the integer version in src/metadata.json for each distributed extension update. After pushing the intended commit, publish a release with

```bash
git tag v0.1.0
git push origin v0.1.0
```

## Troubleshooting

- **Project unavailable after a database reset** — reload the Watchlist, switch off the old entry, then select the new project. Names can match even when the IDs changed.
- **401 or expired session** — sign in again. Session credentials can disappear when the desktop session ends.
- **403** — verify access with the organization administrator, then use **Refresh** to retry the blocked project.
- **No run link** — check whether the workspace has a job in the last 90 days.

If sign-in reports missing GNOME components, check the local desktop with `gjs -c "imports.gi.versions.Soup='3.0'; print(imports.gi.Soup, imports.gi.Secret)"`. On minimal Ubuntu desktops, the relevant packages are `gjs`, `gir1.2-soup-3.0`, `gir1.2-secret-1` and `gnome-keyring`.

Check `gnome-extensions info terrakube-watch@terrakube.io`. If the extension isn't listed, confirm you installed as the desktop user and started a new GNOME session. For a broker error check the public /.well-known/terraform.json login.v1 client, authz, token and ports against your API URL. For separate UI hosts, sign out and correct the web base if links go to the API host. For GNOME errors inspect `journalctl --user -b -o cat | grep -i terrakube` locally. Redact private deployment information before sharing logs.

To remove, sign out first. Then run

```bash
gnome-extensions disable terrakube-watch@terrakube.io
gnome-extensions uninstall terrakube-watch@terrakube.io
```

## License

Terrakube Watch is licensed under the [Apache License 2.0](LICENSE).
