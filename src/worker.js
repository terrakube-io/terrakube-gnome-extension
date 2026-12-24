// The only output is a sanitized operation result. Never print the underlying errors.
import GioUnix from 'gi://GioUnix';
import Gio from 'gi://Gio';
import { execute } from './api.js';
import { Failure } from './native.js';

try {
    const stdin = new Gio.DataInputStream({ base_stream: new GioUnix.InputStream({ fd: 0 }) });
    const [line] = stdin.read_line_utf8(null);
    print(JSON.stringify(execute(JSON.parse(line))));
} catch (e) {
    const error =
        e instanceof Failure
            ? e.message
            : e instanceof SyntaxError || e instanceof TypeError
              ? 'response'
              : 'connection';
    print(JSON.stringify({ error }));
}
