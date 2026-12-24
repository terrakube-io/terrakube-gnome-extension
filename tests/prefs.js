import Adw from 'gi://Adw';
import Gio from 'gi://Gio';
import Gtk from 'gi://Gtk';
import GLib from 'gi://GLib';
import Prefs from './prefs.js';
Adw.init();
const settings = new Gio.Settings({ schema_id: 'org.gnome.shell.extensions.terrakube-watch' });
const prefs = new Prefs();
prefs.getSettings = () => settings;
const assert = (ok, msg) => {
    if (!ok) throw Error(msg);
};
function find(root, predicate) {
    const results = [];
    for (let child = root.get_first_child(); child; child = child.get_next_sibling()) {
        if (predicate(child)) results.push(child);
        results.push(...find(child, predicate));
    }
    return results;
}
const first = new Adw.PreferencesWindow();
prefs.fillPreferencesWindow(first);
assert(first.visible_page.name === 'general', 'Disconnected users should see General');
first.destroy();
settings.set_string('session', 'sample-only');
settings.set_strv('projects', [JSON.stringify({ id: 'old:deleted', org: 'Old', name: 'Missing project' })]);
const win = new Adw.PreferencesWindow();
prefs.fillPreferencesWindow(win);
await new Promise((resolve) =>
    GLib.idle_add(GLib.PRIORITY_DEFAULT, () => {
        resolve();
        return GLib.SOURCE_REMOVE;
    }),
);
const watch = win.visible_page;
assert(watch.name === 'watchlist', 'Connected users should see Watchlist');
const rows = () => find(watch, (w) => w instanceof Adw.SwitchRow);
const button = (label) => find(watch, (w) => w instanceof Gtk.Button && w.tooltip_text === label)[0];
const advance = button('Next page');
const prev = button('Previous page');
assert(rows().length === 6 && !prev.sensitive, 'First page');
button('Show selected projects only').active = true;
assert(rows().length === 1 && rows()[0].subtitle.includes('Unavailable'), 'Saved missing project');
rows()[0].active = false;
assert(!settings.get_strv('projects').length && !rows().length, 'Remove missing selection');
button('Show selected projects only').active = false;
rows()[0].active = true;
advance.emit('clicked');
assert(rows().length === 5 && !advance.sensitive, 'Second page');
rows()[4].active = true;
prev.emit('clicked');
assert(rows()[0].active, 'Preserve selection');
const search = find(
    watch,
    (w) => w instanceof Gtk.SearchEntry && w.placeholder_text === 'Find organizations or projects',
)[0];
search.text = 'Project 10';
search.emit('search-changed');
assert(rows().length === 1 && rows()[0].active, 'Cross-page search');
search.text = '';
search.emit('search-changed');
const org = find(watch, (w) => w instanceof Adw.ComboRow)[0];
org.selected = 2;
assert(rows().length === 5 && rows()[0].subtitle === 'Retail', 'Organization filter');
org.selected = 0;
button('Show selected projects only').active = true;
assert(rows().length === 2, 'Selected across pages');
rows()[0].active = false;
assert(rows().length === 1 && settings.get_strv('projects').length === 1, 'Remove selected');
settings.reset('session');
assert(win.visible_page.name === 'general', 'Sign out');
win.destroy();
print('Preferences paging, filtering, selection and sign-out passed');
