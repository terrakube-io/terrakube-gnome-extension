export function summary(runs) {
    const pending = runs.filter((r) => r.state === 'Waiting approval');
    const complete =
        pending.length && pending.every((r) => r.plan?.length === 3 && r.plan.every(Number.isFinite));
    return {
        failed: runs.filter((r) => r.state === 'Failed').length,
        waiting: pending.length,
        running: runs.filter((r) => ['Running', 'Queued'].includes(r.state)).length,
        totals: complete ? [0, 1, 2].map((i) => pending.reduce((sum, r) => sum + r.plan[i], 0)) : null,
    };
}

export function costText([code, before, after, diff]) {
    const money = (n) => (n == null ? '—' : n.toFixed(2));
    const change =
        diff == null ? 'Unknown change' : diff === 0 ? 'No change' : (diff > 0 ? '+' : '') + money(diff);
    return code + ' ' + money(before) + ' → ' + money(after) + ' / mo  ·  ' + change;
}

export function category(run) {
    switch (run.state) {
        case 'Failed':
            return 'failed';
        case 'Waiting approval':
            return 'waiting';
        case 'Queued':
        case 'Running':
            return 'active';
        case 'Completed':
        case 'No changes':
            return 'done';
        default:
            return 'other';
    }
}

export function driftAlert(run) {
    return run.drift === 'drifted' || run.paused;
}

export function matches(run, filter) {
    if (filter === 'policy') return run.compliance === 'Non-compliant';
    if (filter === 'paused') return !!run.paused;
    if (filter === 'drift') return driftAlert(run);
    if (filter === 'attention')
        return (
            ['failed', 'waiting'].includes(category(run)) ||
            driftAlert(run) ||
            run.compliance === 'Non-compliant'
        );
    return category(run) === filter;
}

export function health(runs) {
    const counts = { failed: 0, waiting: 0, active: 0, done: 0, other: 0 };
    for (const r of runs) counts[category(r)]++;
    return Object.entries(counts).filter(([, count]) => count > 0);
}

export function relativeTime(date, now = Date.now()) {
    const age = now - Date.parse(date);
    if (!Number.isFinite(age) || age < -60000) return '';
    if (age < 60000) return 'Just now';
    if (age < 3600000) return Math.floor(age / 60000) + 'm ago';
    if (age < 86400000) return Math.floor(age / 3600000) + 'h ago';
    return Math.floor(age / 86400000) + 'd ago';
}

export function priority(r) {
    if (category(r) === 'failed') return 0;
    if (category(r) === 'waiting') return 1;
    if (matches(r, 'attention')) return 2;
    return category(r) === 'active' ? 3 : 4;
}

export function alertBadge(r) {
    if (r.paused) return ['paused', 'Paused'];
    if (r.drift === 'drifted') return ['drift', 'Drifted'];
    if (r.compliance === 'Non-compliant') return ['policy', 'Policy'];
    return [category(r), r.state];
}

export function refreshDelay(seconds, live, runs) {
    return live && runs.some((r) => category(r) === 'active') ? Math.min(seconds, 15) : seconds;
}
