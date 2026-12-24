import Adw from 'gi://Adw';
import Gtk from 'gi://Gtk';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import { ExtensionPreferences } from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';
import { invoke, selected, connection, message } from './client.js';

export default class WatchPreferences extends ExtensionPreferences {
    fillPreferencesWindow(window) {
        const settings = this.getSettings();
        window.set_default_size(760, 740);
        window.search_enabled = false;
        const page = new Adw.PreferencesPage({
            name: 'general',
            title: 'General',
            icon_name: 'preferences-system-symbolic',
        });
        window.add(page);
        const group = new Adw.PreferencesGroup({
            title: 'Connection',
            description:
                'The browser identifies this preview as Terraform / OpenTofu CLI. The token may have all your account permissions. Choose a short lifetime. It stays in the GNOME session keyring.',
        });
        page.add(group);
        const api = new Adw.EntryRow({
            title: 'HTTPS API base (include /api on shared hosts)',
            text: settings.get_string('api'),
        });
        const web = new Adw.EntryRow({
            title: 'HTTPS web UI base (optional on shared hosts)',
            text: settings.get_string('web'),
        });
        group.add(api);
        group.add(web);
        const status = new Adw.ActionRow({ title: 'Disconnected' });
        const action = new Gtk.Button({ valign: Gtk.Align.CENTER });
        status.add_suffix(action);
        group.add(status);
        const general = new Adw.PreferencesGroup({ title: 'Monitoring' });
        page.add(general);
        const seconds = [0, 15, 30, 60, 300, 900];
        const interval = new Adw.ComboRow({
            title: 'Automatic refresh',
            model: Gtk.StringList.new([
                'Manual only',
                '15 seconds',
                '30 seconds',
                '1 minute',
                '5 minutes',
                '15 minutes',
            ]),
            selected: Math.max(0, seconds.indexOf(settings.get_uint('interval'))),
        });
        interval.connect('notify::selected', (row) => settings.set_uint('interval', seconds[row.selected]));
        general.add(interval);
        const live = new Adw.SwitchRow({
            title: 'Refresh every 15 seconds during active runs',
            subtitle: 'Uses the normal interval when no runs are queued or running.',
        });
        settings.bind('live-refresh', live, 'active', Gio.SettingsBindFlags.DEFAULT);
        const syncLive = () => {
            live.sensitive = seconds[interval.selected] > 15;
        };
        interval.connect('notify::selected', syncLive);
        syncLive();
        general.add(live);
        const notify = new Adw.SwitchRow({ title: 'Notify on new failures and approval requests' });
        settings.bind('notify', notify, 'active', Gio.SettingsBindFlags.DEFAULT);
        general.add(notify);
        const watch = new Adw.PreferencesPage({
            name: 'watchlist',
            title: 'Watchlist',
            icon_name: 'view-list-symbolic',
            visible: !!connection(settings).session,
        });
        window.add(watch);
        const filters = new Adw.PreferencesGroup({ title: 'Projects' });
        const catalog = new Adw.PreferencesGroup();
        watch.add(filters);
        watch.add(catalog);
        const reload = new Gtk.Button({
            icon_name: 'view-refresh-symbolic',
            tooltip_text: 'Reload projects',
            valign: Gtk.Align.CENTER,
        });
        reload.add_css_class('flat');
        filters.set_header_suffix(reload);
        const organization = new Adw.ComboRow({ title: 'Organization', enable_search: true });
        filters.add(organization);
        const search = new Gtk.SearchEntry({
            placeholder_text: 'Find organizations or projects',
            hexpand: true,
        });
        const only = new Gtk.ToggleButton({
            label: 'Selected only',
            tooltip_text: 'Show selected projects only',
        });
        const tools = new Gtk.Box({ spacing: 8, margin_top: 12 });
        tools.append(search);
        tools.append(only);
        filters.add(tools);
        const pager = new Gtk.Box({ spacing: 6 });
        const previous = new Gtk.Button({ icon_name: 'go-previous-symbolic', tooltip_text: 'Previous page' });
        const next = new Gtk.Button({ icon_name: 'go-next-symbolic', tooltip_text: 'Next page' });
        const counter = new Gtk.Label();
        pager.append(previous);
        pager.append(counter);
        pager.append(next);
        catalog.set_header_suffix(pager);
        const pageSize = 6;
        let projects = [],
            rows = [],
            pageIndex = 0,
            updating = false,
            cancel = null,
            closed = false;
        function clear() {
            for (const row of rows) catalog.remove(row);
            rows = [];
        }
        function draw() {
            if (updating || closed) return;
            clear();
            const watched = new Set(selected(settings).map((p) => p.id));
            const org = organization.selected_item?.get_string();
            const query = search.text.trim().toLowerCase();
            const matches = projects.filter(
                (p) =>
                    (!organization.selected || p.org === org) &&
                    (!only.active || watched.has(p.id)) &&
                    (p.org + ' ' + p.name).toLowerCase().includes(query),
            );
            const pages = Math.ceil(matches.length / pageSize);
            pageIndex = Math.max(0, Math.min(pageIndex, pages - 1));
            const start = pageIndex * pageSize;
            const visible = matches.slice(start, start + pageSize);
            pager.visible = pages > 1;
            previous.sensitive = pageIndex > 0;
            next.sensitive = pageIndex + 1 < pages;
            counter.label = pageIndex + 1 + ' / ' + pages;
            catalog.title = matches.length
                ? start + 1 + '–' + (start + visible.length) + ' of ' + matches.length
                : cancel
                  ? 'Loading projects…'
                  : !projects.length
                    ? ''
                    : only.active && !watched.size
                      ? 'No projects selected'
                      : 'No matches';
            for (const p of visible) {
                const row = new Adw.SwitchRow({
                    title: p.name,
                    subtitle: p.unavailable ? p.org + ' · Unavailable · Switch off to remove' : p.org,
                    use_markup: false,
                    active: watched.has(p.id),
                });
                row.connect('notify::active', () => {
                    const updated = selected(settings).filter((item) => item.id !== p.id);
                    if (row.active) updated.push(p);
                    settings.set_strv(
                        'projects',
                        updated.map((item) => JSON.stringify(item)),
                    );
                    if (p.unavailable) projects = projects.filter((item) => item.id !== p.id);
                    if (only.active || p.unavailable) draw();
                    else countSelected();
                });
                catalog.add(row);
                rows.push(row);
            }
            countSelected();
        }
        function countSelected() {
            const ids = new Set(selected(settings).map((p) => p.id));
            const chosen = projects.filter((p) => ids.has(p.id));
            const count = new Set(chosen.map((p) => p.org)).size;
            filters.title =
                chosen.length + ' selected · ' + count + (count === 1 ? ' organization' : ' organizations');
        }
        function resetPage() {
            if (updating) return;
            pageIndex = 0;
            draw();
        }
        previous.connect('clicked', () => {
            pageIndex--;
            draw();
        });
        next.connect('clicked', () => {
            pageIndex++;
            draw();
        });
        organization.connect('notify::selected', resetPage);
        search.connect('search-changed', resetPage);
        only.connect('toggled', resetPage);
        function update(note = '') {
            const connected = !!connection(settings).session;
            api.sensitive = web.sensitive = !connected && !cancel;
            action.label = cancel ? 'Cancel' : connected ? 'Sign out' : 'Sign in ↗';
            status.title = cancel ? 'Working…' : connected ? 'Session keyring' : 'Disconnected';
            status.subtitle =
                note ||
                (connected
                    ? 'Expires ' + new Date(Number(settings.get_int64('expires')) * 1000).toLocaleString()
                    : 'Sign in to discover projects.');
            if (!connected) {
                window.visible_page = page;
                projects = [];
                clear();
                pageIndex = 0;
                search.text = '';
                only.active = false;
                organization.model = null;
            }
            watch.visible = connected;
            filters.description = connected ? note : '';
            reload.sensitive = !cancel;
            if (connected && !projects.length) draw();
        }
        const call = async (params) => {
            const task = (cancel = new Gio.Cancellable());
            update(params.op === 'login' ? 'Complete consent in your browser.' : 'Contacting Terrakube…');
            const result = await invoke(this.path, params, task);
            if (closed || task !== cancel) return null;
            cancel = null;
            if (result.error) {
                if (['401', 'expired'].includes(result.error)) settings.reset('session');
                update(message(result.error));
                return null;
            }
            return result;
        };
        const load = async () => {
            const lastOrg = organization.selected ? organization.selected_item?.get_string() : null;
            projects = [];
            const result = await call({ ...connection(settings), op: 'catalog' });
            if (!result || !connection(settings).session) return;
            projects = result.projects.sort(
                (a, b) => a.org.localeCompare(b.org) || a.name.localeCompare(b.name),
            );
            const available = new Set(projects.map((p) => p.id));
            for (const saved of selected(settings)) {
                if (!available.has(saved.id)) projects.push({ ...saved, unavailable: true });
            }
            const names = [...new Set(projects.map((p) => p.org))];
            updating = true;
            organization.model = Gtk.StringList.new(['All organizations', ...names]);
            organization.selected = names.indexOf(lastOrg) + 1;
            updating = false;
            update(result.denied ? message('403') : projects.length ? '' : 'No projects found.');
            draw();
        };
        reload.connect('clicked', load);
        action.connect('clicked', async () => {
            if (cancel) {
                cancel.cancel();
                cancel = null;
                update('Cancelled.');
                return;
            }
            const current = connection(settings);
            if (current.session) {
                const result = await call({ ...current, op: 'logout' });
                if (result) {
                    settings.reset('session');
                    settings.reset('expires');
                    update('Signed out locally. Revoke the API token in Terrakube if needed.');
                }
                return;
            }
            const base = api.text.trim().replace(/\/+$/, '');
            const ui = web.text.trim().replace(/\/+$/, '') || base.replace(/\/api$/, '');
            if (![base, ui].every((value) => /^https:\/\/[^\s@?#\\]+$/.test(value))) {
                update(message('url'));
                return;
            }
            const session = GLib.uuid_string_random();
            const result = await call({ op: 'login', api: base, session });
            if (!result) return;
            if (current.api !== base) settings.reset('projects');
            settings.set_string('api', base);
            settings.set_string('web', ui);
            web.text = ui;
            settings.set_int64('expires', result.expires);
            settings.set_string('session', session);
            window.visible_page = watch;
            await load();
        });
        const listener = settings.connect('changed::session', () => update());
        window.connect('close-request', () => {
            closed = true;
            cancel?.cancel();
            settings.disconnect(listener);
            return false;
        });
        update();
        if (connection(settings).session) {
            window.visible_page = watch;
            load();
        }
    }
}
