import { invoke } from '../src/client.js';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Soup from 'gi://Soup?version=3.0';
import { authorize, keyring, challenge } from '../src/native.js';
import { execute } from '../src/api.js';

function assert(ok) {
    if (!ok) throw Error('Session check failed');
}
assert(GLib.getenv('WATCH_TEST_ROOT') === GLib.getenv('HOME'));
const api = 'https://example.invalid';
const attrs = { api, session: 'synthetic-test' };
let expectedChallenge,
    callbackCompleted = false;
const session = new Soup.Session({ timeout: 4 });
function fakeBroker(url, _token, grant) {
    if (url.endsWith('terraform.json'))
        return {
            'login.v1': {
                client: 'terraform-cli',
                grant_types: ['authz_code'],
                authz: api + '/oauth/authorize',
                token: api + '/oauth/token',
                ports: [10000, 10010],
            },
        };
    assert(url === api + '/oauth/token' && grant.code === 'sample-code');
    assert(challenge(grant.code_verifier) === expectedChallenge);
    return { token_type: 'Bearer', access_token: 'sample-only', expires_in: 86400 };
}
function browser(url) {
    const query = Soup.form_decode(GLib.Uri.parse(url, GLib.UriFlags.ENCODED).get_query());
    assert(query.code_challenge_method === 'S256' && query.redirect_uri.startsWith('http://127.0.0.1:'));
    expectedChallenge = query.code_challenge;
    const msg = Soup.Message.new('GET', query.redirect_uri + '?code=sample-code&state=' + query.state);
    session.send_and_read_async(msg, GLib.PRIORITY_DEFAULT, null, (s, res) => {
        s.send_and_read_finish(res);
        callbackCompleted = msg.status_code === 200;
    });
}
const result = execute({ ...attrs, op: 'login' }, { login: (base) => authorize(base, fakeBroker, browser) });
assert(Object.keys(result).join() === 'expires');
assert(keyring('lookup', attrs)?.expires === result.expires);
while (GLib.MainContext.default().pending()) GLib.MainContext.default().iteration(false);
assert(callbackCompleted);
const installed = GLib.getenv('XDG_DATA_HOME') + '/gnome-shell/extensions/terrakube-watch@terrakube.io';
const logout = await invoke(installed, { ...attrs, op: 'logout' }, new Gio.Cancellable());
assert(!logout.error);
assert(keyring('lookup', attrs) === null);
print('GJS loopback consent, mock token exchange and session keyring round trip passed');
