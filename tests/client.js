import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import { invoke } from '../src/client.js';
const root = GLib.get_current_dir() + '/src';
const result = await invoke(root, { api: 'http://example.invalid' }, new Gio.Cancellable());
if (result.error !== 'url') throw Error('Worker protocol failed: ' + result.error);
print('Native GJS worker protocol passed');
