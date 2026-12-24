import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

export function message(error) {
    return (
        {
            401: 'Session rejected (401). Sign in again.',
            403: 'Access denied (403). Check Terrakube permissions.',
            expired: 'Session expired or unavailable. Sign in again.',
            keyring: 'Check that your GNOME keyring is unlocked.',
            ports: 'No supported local callback port is free.',
            broker: 'Check the API URL and enable TerraformLoginEnabled on the server.',
            cancelled: 'Login cancelled or timed out.',
            graphql: 'Terrakube rejected the query. Check server version and permissions.',
            response: 'Unexpected response. Check the API base URL.',
            size: 'Response too large. Select fewer projects.',
            helper: 'Check GJS, Soup 3 and the GNOME Secret Service bindings.',
            url: 'Enter an HTTPS base URL without credentials, query or fragment.',
        }[error] ?? 'Cannot reach Terrakube. Check connectivity and TLS.'
    );
}

export function connection(settings) {
    return { api: settings.get_string('api'), session: settings.get_string('session') };
}

export function selected(settings) {
    return settings.get_strv('projects').flatMap((entry) => {
        try {
            const p = JSON.parse(entry);
            return p.id && p.org && p.name ? [p] : [];
        } catch {
            return [];
        }
    });
}

export function invoke(path, params, cancel) {
    return new Promise((resolve) => {
        const flags =
            Gio.SubprocessFlags.STDIN_PIPE |
            Gio.SubprocessFlags.STDOUT_PIPE |
            Gio.SubprocessFlags.STDERR_SILENCE;
        let child;
        try {
            child = Gio.Subprocess.new(['/usr/bin/gjs', '-m', path + '/worker.js'], flags);
        } catch {
            resolve({ error: 'helper' });
            return;
        }
        const handler = cancel.connect(() => child.force_exit());
        const timeout = GLib.timeout_add_seconds(
            GLib.PRIORITY_DEFAULT,
            params.op === 'login' ? 650 : 90,
            () => {
                child.force_exit();
                return GLib.SOURCE_CONTINUE;
            },
        );
        child.communicate_utf8_async(JSON.stringify(params), null, (proc, result) => {
            GLib.Source.remove(timeout);
            if (handler) cancel.disconnect(handler);
            try {
                const [, output] = proc.communicate_utf8_finish(result);
                resolve(JSON.parse(output));
            } catch {
                resolve({ error: 'helper' });
            }
        });
    });
}
