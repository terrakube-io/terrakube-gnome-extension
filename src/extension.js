import GLib from 'gi://GLib';
import { WatchMenu } from './menu.js';
import St from 'gi://St';
import Clutter from 'gi://Clutter';
import { Extension } from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PanelMenu from 'resource:///org/gnome/shell/ui/panelMenu.js';
import Gio from 'gi://Gio';
import { connection, selected, invoke, message } from './client.js';
import { summary, refreshDelay } from './model.js';

export default class Watch extends Extension {
    enable() {
        this.settings = this.getSettings();
        this.timer = 0;
        this.expiryTimer = 0;
        this.button = new PanelMenu.Button(0, 'Terrakube Watch');
        this.label = new St.Label({ y_align: Clutter.ActorAlign.CENTER });
        const indicator = new St.BoxLayout({ style: 'spacing: 4px;' });
        indicator.add_child(
            new St.Icon({
                gicon: new Gio.FileIcon({ file: this.dir.get_child('terrakube.svg') }),
                icon_size: 18,
                style: '-st-icon-style: regular;',
                y_align: Clutter.ActorAlign.CENTER,
            }),
        );
        indicator.add_child(this.label);
        this.button.add_child(indicator);
        Main.panel.addToStatusArea(this.uuid, this.button);
        this.button.menu.connect('open-state-changed', (_menu, open) => {
            if (open) this.render();
        });
        this.changed = this.settings.connect('changed', (_settings, key) => {
            if (key === 'interval' || key === 'live-refresh') this.schedule();
            if (['projects', 'session'].includes(key)) this.reset();
        });
        this.reset();
    }

    reset() {
        this.cancel?.cancel();
        this.detail?.cancel();
        this.cancel = this.detail = null;
        this.project = this.run = this.checked = null;
        this.runs = [];
        this.projects = selected(this.settings);
        this.warned = new Set();
        this.blocked = new Set();
        this.unavailable = new Set();
        this.rejected = new Set();
        this.page = this.projectPage = 0;
        this.mode = 'projects';
        this.scope = null;
        this.choosingScope = false;
        this.filter = null;
        this.note = '';
        this.schedule();
        this.watchExpiry();
        this.render();
        this.refresh();
    }

    watchExpiry() {
        if (this.expiryTimer) GLib.Source.remove(this.expiryTimer);
        this.expiryTimer = 0;
        if (!connection(this.settings).session) return;
        const left = Number(this.settings.get_int64('expires')) - Date.now() / 1000;
        if (left <= 0) {
            this.expire('expired');
            return;
        }
        this.expiryTimer = GLib.timeout_add_seconds(
            GLib.PRIORITY_DEFAULT,
            Math.max(1, Math.min(60, Math.ceil(left))),
            () => {
                this.expiryTimer = 0;
                this.watchExpiry();
                return GLib.SOURCE_REMOVE;
            },
        );
    }

    expire(error) {
        const old = connection(this.settings);
        if (!old.session) return;
        this.settings.reset('session');
        this.settings.reset('expires');
        Main.notify('Terrakube Watch', message(error));
        if (error === 'expired') invoke(this.path, { ...old, op: 'logout' }, new Gio.Cancellable());
    }

    schedule() {
        if (this.timer) GLib.Source.remove(this.timer);
        this.timer = 0;
        const seconds = refreshDelay(
            this.settings.get_uint('interval'),
            this.settings.get_boolean('live-refresh') && !this.note,
            this.runs,
        );
        if (seconds && connection(this.settings).session && this.projects.length) {
            this.timer = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, seconds, () => {
                this.timer = 0;
                this.refresh(true);
                return GLib.SOURCE_REMOVE;
            });
        }
    }

    denied(scope, blocked) {
        if (!blocked) {
            this.warned.delete(scope);
            return;
        }
        if (!this.warned.has(scope)) Main.notify('Terrakube Watch', message('403'));
        this.warned.add(scope);
    }

    async refresh(automatic = false) {
        const auth = connection(this.settings);
        if (this.cancel || !auth.session || !this.projects.length) return;
        const ids = this.projects.map((p) => p.id).filter((id) => !automatic || !this.blocked.has(id));
        if (!ids.length) return;
        const task = (this.cancel = new Gio.Cancellable());
        this.render();
        const result = await invoke(this.path, { ...auth, op: 'snapshot', projects: ids }, task);
        if (task.is_cancelled()) return;
        this.cancel = null;
        if (['401', 'expired'].includes(result.error)) {
            this.expire(result.error);
            return;
        }
        if (result.runs) {
            if (!automatic) this.blocked.clear();
            for (const id of result.blocked ?? []) this.blocked.add(id);
            result.denied = this.blocked.size > 0;
            this.unavailable = new Set(result.unavailable ?? []);
            this.rejected = new Set(result.rejected ?? []);
            const currentId = this.project?.id;
            if (
                this.blocked.has(currentId) ||
                this.unavailable.has(currentId) ||
                this.rejected.has(currentId)
            )
                this.project = null;
        }
        this.note = result.error
            ? message(result.error)
            : [
                  result.denied && message('403'),
                  this.unavailable.size &&
                      'Some saved organizations are unavailable. Review the Watchlist in Settings.',
                  this.rejected.size &&
                      'Some project queries failed. Check the Watchlist and server version.',
              ]
                  .filter(Boolean)
                  .join(' ');
        this.denied('overview', result.error === '403' || result.denied);
        if (result.runs || ['403', 'graphql', 'keyring'].includes(result.error)) {
            const states = {
                waitingApproval: 'Waiting approval',
                queue: 'Queued',
                pending: 'Queued',
                approved: 'Queued',
                NeverExecuted: 'Never executed',
                noChanges: 'No changes',
            };
            const runs = result.runs ?? [];
            for (const r of runs) {
                r.state = states[r.state] ?? r.state.charAt(0).toUpperCase() + r.state.slice(1);
                if (r.compliance === 'NON_COMPLIANT') r.compliance = 'Non-compliant';
            }
            if (
                this.checked &&
                this.settings.get_boolean('notify') &&
                runs.some(
                    (r) =>
                        ['Failed', 'Waiting approval'].includes(r.state) &&
                        !this.runs.some((prev) => prev.id === r.id && prev.state === r.state),
                )
            )
                Main.notify('Terrakube Watch', 'A workspace needs attention.');
            this.runs = runs;
            this.checked = result.error ? null : GLib.DateTime.new_now_local();
            if (this.run) {
                const current = runs.find((r) => r.wid === this.run.wid && r.project === this.run.project);
                if (current && current.id === this.run.id) {
                    if (automatic && this.warned.has('context-' + current.id))
                        this.run = { ...current, policy: 'Access denied' };
                    else this.openRun(current);
                } else {
                    this.detail?.cancel();
                    this.run = null;
                }
            }
        }
        this.render();
        this.schedule();
    }

    async openRun(run) {
        this.detail?.cancel();
        this.run = run;
        this.render();
        if (!run.id) return;
        const task = (this.detail = new Gio.Cancellable());
        const result = await invoke(
            this.path,
            { ...connection(this.settings), op: 'context', job: run.id },
            task,
        );
        if (task.is_cancelled() || this.run !== run) return;
        if (['401', 'expired'].includes(result.error)) {
            this.expire(result.error);
            return;
        }
        this.denied('context-' + run.id, result.error === '403');
        run.policy = result.error
            ? result.error === '403'
                ? 'Access denied'
                : 'Unavailable'
            : (result.policy ?? 'No result');
        run.cost = result.cost;
        run.costError = result.costError;
        run.unpriced = result.unpriced;
        this.render();
    }

    openBrowser(p, r) {
        this.button.menu.close();
        const base = this.settings.get_string('web');
        if (!/^https:\/\/[^\s@?#\\]+$/.test(base)) return;
        const path = '/organizations/' + p.id.split(':')[0] + '/workspaces/' + r.wid + '/runs/' + r.id;
        Gio.AppInfo.launch_default_for_uri_async(base + path, null, null, (_, res) => {
            try {
                Gio.AppInfo.launch_default_for_uri_finish(res);
            } catch {
                Main.notify('Terrakube Watch', 'Unable to open browser.');
            }
        });
    }

    render() {
        const state = summary(this.runs);
        const attention = state.failed + state.waiting;
        this.label.visible = attention > 0;
        this.label.text = attention ? String(attention) : '';
        this.button.accessible_name = attention
            ? `Terrakube Watch, ${state.failed} failed, ${state.waiting} waiting for approval`
            : 'Terrakube Watch';
        new WatchMenu(this).draw(!!connection(this.settings).session);
    }

    disable() {
        this.cancel?.cancel();
        this.detail?.cancel();
        if (this.expiryTimer) GLib.Source.remove(this.expiryTimer);
        this.expiryTimer = 0;
        this.projects = null;
        if (this.timer) GLib.Source.remove(this.timer);
        this.timer = 0;
        this.settings.disconnect(this.changed);
        this.button.destroy();
        this.button = this.label = this.settings = this.runs = this.run = this.project = this.checked = null;
    }
}
