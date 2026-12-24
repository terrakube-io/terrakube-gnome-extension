// Native GNOME APIs used only in the short-lived GJS process, never on the Shell main loop.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Soup from 'gi://Soup?version=3.0';
import Secret from 'gi://Secret?version=1';

export class Failure extends Error {}
const bytes = new TextEncoder();
const http = new Soup.Session({ timeout: 15 });
const schema = new Secret.Schema('io.terrakube.Watch', Secret.SchemaFlags.NONE, {
    session: Secret.SchemaAttributeType.STRING,
    api: Secret.SchemaAttributeType.STRING,
});

export function keyring(operation, attrs, value) {
    try {
        if (operation === 'clear') {
            Secret.password_clear_sync(schema, attrs, null);
        } else if (operation === 'store') {
            if (
                !Secret.password_store_sync(
                    schema,
                    attrs,
                    Secret.COLLECTION_SESSION,
                    'Terrakube Watch',
                    JSON.stringify(value),
                    null,
                )
            )
                throw new Failure('keyring');
        } else {
            return JSON.parse(Secret.password_lookup_sync(schema, attrs, null) ?? 'null');
        }
    } catch {
        throw new Failure('keyring');
    }
}

export function endpoint(value) {
    try {
        const uri = GLib.Uri.parse(value, GLib.UriFlags.NONE);
        if (
            value.startsWith('https://') &&
            uri.get_host() &&
            uri.get_userinfo() === null &&
            !/[\s\\%?#]/.test(value) &&
            !value.split('/').some((s) => s === '.' || s === '..')
        )
            return value.replace(/\/+$/, '');
    } catch {
        // Do not propagate parser errors containing user input.
    }
    throw new Failure('url');
}

const form = (fields) =>
    Object.entries(fields)
        .map(([key, value]) => encodeURIComponent(key) + '=' + encodeURIComponent(value))
        .join('&');

export function request(url, token = null, data = null, asForm = false) {
    const message = Soup.Message.new(data === null ? 'GET' : 'POST', endpoint(url));
    message.add_flags(Soup.MessageFlags.NO_REDIRECT);
    message.request_headers.replace('Accept', 'application/json');
    if (token) message.request_headers.replace('Authorization', 'Bearer ' + token);
    if (data !== null)
        message.set_request_body_from_bytes(
            asForm ? 'application/x-www-form-urlencoded' : 'application/json',
            new GLib.Bytes(bytes.encode(asForm ? form(data) : JSON.stringify(data))),
        );
    const input = http.send(message, null);
    try {
        if (message.status_code < 200 || message.status_code >= 300)
            throw new Failure(String(message.status_code));
        const decoder = new TextDecoder();
        const parts = [];
        let size = 0;
        while (true) {
            const chunk = input.read_bytes(65536, null);
            if (!chunk.get_size()) break;
            size += chunk.get_size();
            if (size > 8388608) throw new Failure('size');
            parts.push(chunk);
        }
        if (!size) return {};
        const body = new Uint8Array(size);
        let offset = 0;
        for (const part of parts) {
            body.set(part.get_data(), offset);
            offset += part.get_size();
        }
        return JSON.parse(decoder.decode(body)) ?? {};
    } finally {
        input.close(null);
    }
}

function base64url(data) {
    return GLib.base64_encode(data).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}

function randomValue() {
    const stream = Gio.File.new_for_path('/dev/urandom').read(null);
    try {
        const data = stream.read_bytes(32, null);
        if (data.get_size() !== 32) throw new Failure('broker');
        return base64url(data.get_data());
    } finally {
        stream.close(null);
    }
}

export function challenge(verifier) {
    const hex = GLib.compute_checksum_for_data(GLib.ChecksumType.SHA256, bytes.encode(verifier));
    return base64url(Uint8Array.from(hex.match(/../g), (s) => parseInt(s, 16)));
}

function listen(ports) {
    if (!Array.isArray(ports) || ports.length !== 2 || !ports.every(Number.isInteger))
        throw new Failure('broker');
    const server = new Soup.Server();
    const address = Gio.InetAddress.new_loopback(Gio.SocketFamily.IPV4);
    for (let port = Math.max(ports[0], 10000); port <= Math.min(ports[1], 10010); port++) {
        try {
            server.listen(Gio.InetSocketAddress.new(address, port), 0);
            return { server, host: '127.0.0.1:' + port };
        } catch {
            /* Try the next advertised loopback port. */
        }
    }
    throw new Failure('ports');
}

function consent(login, launch) {
    const state = randomValue(),
        verifier = randomValue();
    const { server, host } = listen(login.ports);
    const redirect = 'http://' + host + '/login';
    const loop = new GLib.MainLoop(null, false);
    let code = null,
        received = false;
    server.add_handler(null, (_server, msg, path, query) => {
        if (
            received ||
            msg.get_method() !== 'GET' ||
            path !== '/login' ||
            msg.get_request_headers().get_one('Host') !== host ||
            query?.state !== state
        ) {
            msg.set_status(400, null);
            return;
        }
        received = true;
        code = query.error ? null : query.code;
        msg.get_response_headers().replace('Cache-Control', 'no-store');
        msg.get_response_headers().replace('Referrer-Policy', 'no-referrer');
        msg.set_status(200, null);
        msg.set_response(
            'text/plain',
            Soup.MemoryUse.COPY,
            bytes.encode('Return to Terrakube Watch to check sign-in. You may close this tab.'),
        );
        msg.connect('finished', () => loop.quit());
    });
    const timer = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 590, () => {
        loop.quit();
        return GLib.SOURCE_CONTINUE;
    });
    try {
        launch(
            login.authz +
                '?' +
                form({
                    response_type: 'code',
                    client_id: login.client,
                    redirect_uri: redirect,
                    state,
                    code_challenge: challenge(verifier),
                    code_challenge_method: 'S256',
                }),
        );
        loop.run();
        if (!code) throw new Failure('cancelled');
        return {
            grant_type: 'authorization_code',
            client_id: login.client,
            code,
            code_verifier: verifier,
            redirect_uri: redirect,
        };
    } finally {
        GLib.Source.remove(timer);
        server.disconnect();
    }
}

export function authorize(
    api,
    send = request,
    launch = (url) => Gio.AppInfo.launch_default_for_uri(url, null),
) {
    const origin = api.match(/^https:\/\/[^/]+/)[0];
    let discovery;
    try {
        discovery = send(origin + '/.well-known/terraform.json');
    } catch (e) {
        if (origin === api) throw e;
        discovery = send(api + '/.well-known/terraform.json');
    }
    const login = discovery?.['login.v1'];
    if (
        login?.client !== 'terraform-cli' ||
        !login.grant_types?.includes('authz_code') ||
        login.authz !== api + '/oauth/authorize' ||
        login.token !== api + '/oauth/token'
    )
        throw new Failure('broker');
    const grant = consent(login, launch);
    const issued = Math.floor(Date.now() / 1000);
    const result = send(login.token, null, grant, true);
    const lifetime = Number(result.expires_in);
    if (
        result.token_type?.toLowerCase() !== 'bearer' ||
        typeof result.access_token !== 'string' ||
        !result.access_token ||
        !Number.isInteger(lifetime) ||
        lifetime <= 0 ||
        lifetime > 365 * 86400
    )
        throw new Failure('broker');
    return { token: result.access_token, expires: issued + lifetime };
}
