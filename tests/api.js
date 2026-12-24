import { context, execute } from '../src/api.js';
import { endpoint, challenge, authorize, Failure } from '../src/native.js';

function assert(value) {
    if (!value) throw Error('Assertion failed');
}
function fails(expected, call) {
    try {
        call();
    } catch (e) {
        if (e.message === expected) return;
        throw e;
    }
    throw Error('Expected ' + expected);
}
const api = 'https://example.invalid/api';
const args = { api, session: 'sample' };
const credential = { token: 'synthetic-only', expires: Date.now() / 1000 + 60 };
const vault = () => credential;
const page = (nodes, totalRecords = nodes.length) => ({
    edges: nodes.map((node) => ({ node })),
    pageInfo: { totalRecords },
});
const nested = (key, nodes) => ({ data: { organization: page([{ [key]: page(nodes) }]) } });

assert(endpoint(api + '/') === api);
for (const url of [
    'http://example.invalid',
    api + '?test',
    api + '#fragment',
    'https://a@b',
    api + '/../other',
])
    fails('url', () => endpoint(url));
fails('broker', () => authorize(api, () => ({ 'login.v1': { client: 'dex' } })));
// RFC 7636 Appendix B test vector.
assert(
    challenge('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk') ===
        'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM',
);

let stored = false;
const result = execute(
    { ...args, op: 'login' },
    {
        login: () => credential,
        vault: (op, attrs, value) => {
            stored = op === 'store' && attrs.api === api && value === credential;
        },
    },
);
assert(stored && Object.keys(result).join() === 'expires');
for (const code of ['401', '403', 'expired']) {
    const ops = [];
    fails(code, () =>
        execute(
            { ...args, op: 'context', job: 211 },
            {
                vault: (op) => {
                    ops.push(op);
                    return code === 'expired' ? null : credential;
                },
                send: () => {
                    throw new Failure(code);
                },
            },
        ),
    );
    assert(ops.join() === (code === '403' ? 'lookup' : 'lookup,clear'));
}

const responses = [
    {
        data: {
            organization: {
                edges: [
                    { node: { id: 'org1', name: 'simple', unassigned: { pageInfo: { totalRecords: 4 } } } },
                    { node: { id: 'org2', name: 'Retail', unassigned: { pageInfo: { totalRecords: 0 } } } },
                ],
            },
        },
    },
    { data: { organization: page([{ project: page([{ id: 'a', name: 'Payments' }], 2) }]) } },
    nested('project', [{ id: 'c', name: 'Network' }]),
    nested('project', [{ id: 'b', name: 'Payments' }]),
];
const catalog = execute(
    { ...args, op: 'catalog' },
    {
        vault,
        send: (url, token, body) => {
            assert(url === api + '/graphql/api/v1' && token === credential.token);
            if (responses.length === 4) {
                assert(!/organization\s*\(/.test(body.query));
                assert(body.query.includes('project=isnull=true'));
            }
            if (responses.length === 2) assert(body.query.includes('after:"1"'));
            return responses.shift();
        },
    },
);
assert(catalog.projects.map((p) => p.id).join() === 'org1:unassigned,org1:a,org1:c,org2:b');

const ws = { id: 'w', name: 'demo', project: page([{ id: 'a' }]), job: page([]) };
const job = {
    id: 211,
    status: 'waitingApproval',
    planAdd: 3,
    planChange: 2,
    planDestroy: 0,
    createdDate: '2026-01-02',
};
const snapshot = execute(
    { ...args, op: 'snapshot', projects: ['org2:b', 'org1:a'] },
    {
        vault,
        send: (_u, _t, body) => {
            if (body.variables.orgId === 'org2') throw new Failure('403');
            return nested('workspace', [ws, { ...ws, id: 'w2', job: page([job]) }]);
        },
    },
);
assert(snapshot.denied && snapshot.runs[0].plan.join() === '3,2,0' && snapshot.runs[1].plan === null);
const simple = execute(
    { ...args, op: 'snapshot', projects: ['org1:unassigned'] },
    {
        vault,
        send: (_url, _token, body) => {
            assert(body.variables.filter === 'project=isnull=true');
            assert(body.variables.window.startsWith('createdDate=ge='));
            assert(!/job\s*\([^)]*(first|after)/.test(body.query));
            return nested('workspace', [
                {
                    ...ws,
                    name: 'sample_simple',
                    project: page([]),
                    job: page([{ ...job, id: 1, status: 'completed' }]),
                },
            ]);
        },
    },
);
assert(simple.runs[0].id === '1' && simple.runs[0].state === 'completed');
const details = context({
    policyEvaluation: { status: 'WARNING', results: ['private'] },
    infracostSteps: {
        one: { timeGenerated: '2026-01-01', totalMonthlyCost: 0 },
        two: {
            timeGenerated: '2026-02-01',
            currency: 'EUR',
            totalMonthlyCost: '100',
            diffTotalMonthlyCost: '-25',
        },
    },
    infracost: { totalMonthlyCost: 400 },
    terraformOutputs: 'private',
});
assert(
    details.cost.join() === 'EUR,,100,-25' &&
        details.policy === 'WARNING' &&
        !JSON.stringify(details).includes('private'),
);
assert(Object.keys(context({})).length === 0);
assert(context({ infracost: { status: 'ERROR' } }).costError);
assert(context({ 'infracost/1': { totalMonthlyCost: 0 } }).cost[2] === 0);
print('Endpoint, PKCE, broker, expiry, permissions, pagination, snapshots and context checks passed');

const driftArgs = { ...args, op: 'snapshot', projects: ['org1:a'] };
const drift = execute(driftArgs, {
    vault,
    send: (_url, _token, body) => {
        assert(body.query.includes('driftAutoPaused'));
        return nested('workspace', [
            { ...ws, driftStatus: 'drifted', driftAdd: 1, driftChange: 2, driftDestroy: 0 },
            { ...ws, id: 'w2', driftAutoPaused: true, driftConsecutiveFailures: 5, driftStatus: 'drifted' },
        ]);
    },
});
assert(drift.runs[0].driftPlan.join() === '1,2,0' && drift.runs[0].plan === null);
assert(drift.runs[1].paused && drift.runs[1].failures === 5 && drift.runs[1].driftPlan === null);
let attempts = 0;
const legacy = execute(driftArgs, {
    vault,
    send: (_url, _token, body) => {
        attempts++;
        return body.query.includes('driftStatus') ? { errors: [{}] } : nested('workspace', [ws]);
    },
});
assert(attempts === 2 && legacy.runs[0].drift === null);
print('Drift data and legacy snapshot checks passed');

const mixed = execute(
    { ...args, op: 'snapshot', projects: ['old:a', 'old:b', 'org1:a', 'org1:bad'] },
    {
        vault,
        send: (_url, _token, body) => {
            if (!body.variables) return { data: { organization: page([{ id: 'org1' }]) } };
            if (body.variables.orgId === 'old' || body.variables.filter.includes('bad'))
                return { errors: [{}] };
            assert(body.query.includes('driftStatus'));
            return nested('workspace', [ws]);
        },
    },
);
assert(mixed.unavailable.join() === 'old:a,old:b' && mixed.rejected.join() === 'org1:bad');
assert(mixed.runs.length === 1 && !mixed.denied);
print('Mixed current, missing and rejected projects passed');
