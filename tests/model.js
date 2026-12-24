import { sampleRuns } from './fixtures.js';
import {
    summary,
    costText,
    matches,
    health,
    relativeTime,
    alertBadge,
    priority,
    refreshDelay,
} from '../src/model.js';
const runs = sampleRuns();
const s = summary(runs);
if (s.failed !== 1 || s.waiting !== 1 || s.running !== 2 || s.totals.join() !== '3,2,1')
    throw Error('Incorrect watchlist');
if (summary([{ state: 'Waiting approval' }]).totals !== null) throw Error('Missing data treated as zero');
if (!costText(runs[1].cost).includes('-60.00')) throw Error('Incorrect savings');
const drifted = { state: 'Completed', drift: 'drifted' };
const paused = { state: 'Failed', paused: true };
const latest = [...runs, drifted, paused];
if (latest.filter((r) => matches(r, 'attention')).length !== 4)
    throw Error('Attention should deduplicate alerts');
if (latest.filter((r) => matches(r, 'drift')).length !== 2) throw Error('Drift filter');
if (!matches(drifted, 'done') || matches(drifted, 'failed')) throw Error('Drift is separate from job state');
if (
    health(latest)
        .map(([, n]) => n)
        .join() !== '2,1,2,4,1'
)
    throw Error('Health segments');
const now = Date.parse('2026-12-24T12:00:00Z');
if (relativeTime('2026-12-24T11:58:00Z', now) !== '2m ago' || relativeTime(null, now) !== '')
    throw Error('Relative times');
if (
    alertBadge(drifted)[0] !== 'drift' ||
    alertBadge(paused)[0] !== 'paused' ||
    alertBadge(runs[0])[0] !== 'policy'
)
    throw Error('Alert badges');
if (!matches(paused, 'paused') || !matches(runs[0], 'policy') || priority(paused) >= priority(drifted))
    throw Error('Attention filters');
if (
    refreshDelay(0, true, runs) !== 0 ||
    refreshDelay(60, false, runs) !== 60 ||
    refreshDelay(60, true, runs) !== 15 ||
    refreshDelay(60, true, [drifted]) !== 60
)
    throw Error('Live refresh');
print('Model checks passed');
