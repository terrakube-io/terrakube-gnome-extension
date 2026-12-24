import { Failure, endpoint, request, authorize, keyring } from './native.js';

const clean = (value) =>
    String(value)
        .replace(/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/g, '')
        .slice(0, 96);
function identifier(value) {
    if (value == null || !/^[a-zA-Z0-9_-]{1,96}$/.test(String(value))) throw new Failure('response');
    return String(value);
}

const driftFields =
    'driftStatus driftConsecutiveFailures driftJobId driftAdd driftChange driftDestroy driftAutoPaused driftDetectionEnabled';
const validCounts = (values) => (values.every((n) => Number.isInteger(n) && n >= 0) ? values : null);
const workspaceFields = `id name lastJobStatus lastJobDate policyComplianceStatus
project {edges{node{id name}}}
job(sort:"-createdDate",filter:$window){edges{node{
 id status createdDate planAdd planChange planDestroy
}}}`;

function pages(send, field, fields, org, project) {
    const variables = {};
    variables.orgId = org;
    if (project) {
        variables.filter =
            project === 'unassigned' ? 'project=isnull=true' : 'project.id=="' + identifier(project) + '"';
        // Elide cannot paginate jobs. Bound the history as in Terrakube's jobWindow.ts.
        variables.window = 'createdDate=ge=' + new Date(Date.now() - 90 * 86400000).toISOString();
    }
    const decl = '($orgId:String!' + (project ? ',$filter:String!,$window:String!' : '') + ')';
    const items = [];
    while (true) {
        const args =
            'first:"40", after:"' + items.length + '", sort:"name"' + (project ? ', filter:$filter' : '');
        let part = field + '(' + args + '){pageInfo{totalRecords} edges{node{' + fields + '}}}';
        part = 'organization(ids:[$orgId]){edges{node{' + part + '}}}';
        const result = send('/graphql/api/v1', { query: 'query ' + decl + '{' + part + '}', variables });
        if (result.errors?.length) throw new Failure('graphql');
        const root = result.data.organization.edges[0]?.node;
        if (!root) throw new Failure('403');
        const page = root[field];
        for (const edge of page.edges) items.push(edge.node);
        if (items.length >= Number(page.pageInfo.totalRecords)) return items;
        if (!page.edges.length || items.length > 10000) throw new Failure('size');
    }
}

function catalog(send) {
    const projects = [];
    let denied = false;
    // Organization has no Elide @Paginate. Ask for a count, not the unassigned workspaces themselves.
    const query = `{ organization { edges { node { id name
        unassigned: workspace(first:"1",filter:"project=isnull=true"){pageInfo{totalRecords}}
    } } } }`;
    const result = send('/graphql/api/v1', { query });
    if (result.errors?.length) throw new Failure('graphql');
    for (const { node: org } of result.data.organization.edges) {
        const oid = identifier(org.id);
        if (org.unassigned?.pageInfo?.totalRecords > 0)
            projects.push({ id: oid + ':unassigned', org: clean(org.name), name: 'Unassigned workspaces' });
        try {
            for (const p of pages(send, 'project', 'id name', oid))
                projects.push({
                    id: oid + ':' + identifier(p.id),
                    org: clean(org.name),
                    name: clean(p.name),
                });
        } catch (e) {
            if (e.message !== '403') throw e;
            denied = true;
        }
    }
    return { projects, denied };
}

const timestamp = (value) => Date.parse(value) || 0;
function snapshot(send, ids) {
    const runs = [],
        blocked = [],
        unavailable = [],
        rejected = [];
    let visibleOrgs;
    let fields = workspaceFields + ' ' + driftFields;
    for (const key of new Set(ids)) {
        const [oid, pid] = key.split(':').map(identifier);
        if (!pid) throw new Failure('response');
        if (visibleOrgs && !visibleOrgs.has(oid)) {
            unavailable.push(key);
            continue;
        }
        try {
            let workspaces;
            try {
                workspaces = pages(send, 'workspace', fields, oid, pid);
            } catch (e) {
                // Older servers may lack drift detection. Retry only once per snapshot.
                if (e.message !== 'graphql' || fields === workspaceFields) throw e;
                workspaces = pages(send, 'workspace', workspaceFields, oid, pid);
                fields = workspaceFields;
            }
            for (const w of workspaces) {
                const assigned = w.project?.edges?.[0]?.node.id;
                if (pid === 'unassigned' ? assigned != null : identifier(assigned) !== pid)
                    throw new Failure('response');
                const job = w.job.edges[0]?.node;
                const counts = [job?.planAdd, job?.planChange, job?.planDestroy];
                runs.push({
                    project: key,
                    ws: clean(w.name),
                    wid: identifier(w.id),
                    id: job ? identifier(job.id) : null,
                    state: clean(job?.status || w.lastJobStatus || 'NeverExecuted'),
                    date: job?.createdDate || w.lastJobDate || null,
                    compliance: clean(w.policyComplianceStatus || 'UNKNOWN'),
                    plan: validCounts(counts),
                    drift: w.driftStatus
                        ? clean(w.driftStatus)
                        : w.driftDetectionEnabled
                          ? 'never_checked'
                          : null,
                    driftJob: w.driftJobId == null ? null : clean(w.driftJobId),
                    paused: w.driftAutoPaused === true,
                    failures: Number.isInteger(w.driftConsecutiveFailures)
                        ? w.driftConsecutiveFailures
                        : null,
                    driftPlan:
                        w.driftStatus === 'drifted'
                            ? validCounts([w.driftAdd, w.driftChange, w.driftDestroy])
                            : null,
                });
            }
        } catch (e) {
            if (e.message === '403') blocked.push(key);
            else if (e.message === 'graphql') {
                // Elide rejects IDs from a previous database. Check visibility once on failure.
                if (!visibleOrgs) {
                    const result = send('/graphql/api/v1', { query: '{organization{edges{node{id}}}}' });
                    if (result.errors?.length) throw e;
                    visibleOrgs = new Set(
                        result.data.organization.edges.map(({ node }) => identifier(node.id)),
                    );
                }
                if (!visibleOrgs.has(oid)) unavailable.push(key);
                else rejected.push(key);
            } else throw e;
        }
    }
    return {
        runs: runs.sort((a, b) => timestamp(b.date) - timestamp(a.date)),
        denied: blocked.length > 0,
        blocked,
        unavailable,
        rejected,
    };
}

function amount(value) {
    if (typeof value !== 'number' && !(typeof value === 'string' && value.trim())) return null;
    return Number.isFinite(Number(value)) ? Number(value) : null;
}

function latest(container) {
    if (!container || typeof container !== 'object') return null;
    if ('totalMonthlyCost' in container || 'status' in container || 'diffTotalMonthlyCost' in container)
        return container;
    return Object.entries(container)
        .filter(([, v]) => v && typeof v === 'object')
        .sort(
            ([a, x], [b, y]) => timestamp(y.timeGenerated) - timestamp(x.timeGenerated) || b.localeCompare(a),
        )[0]?.[1];
}

export function context(data) {
    const result = {};
    if (data.policyEvaluation?.status) result.policy = clean(data.policyEvaluation.status);
    const c =
        latest(data.infracostSteps) ??
        latest(data.infracost) ??
        latest(Object.fromEntries(Object.entries(data).filter(([key]) => key.startsWith('infracost/'))));
    if (c?.status === 'ERROR') result.costError = true;
    else if (c) {
        const values = [c.pastTotalMonthlyCost, c.totalMonthlyCost, c.diffTotalMonthlyCost].map(amount);
        if (values.some((n) => n !== null)) {
            result.cost = [clean(c.currency || 'USD'), ...values];
            result.unpriced = amount(c.summary?.totalNoPriceResources);
        }
    }
    return result;
}

export function execute(args, { vault = keyring, login = authorize, send = request } = {}) {
    const api = endpoint(args.api);
    const attrs = { api, session: identifier(args.session) };
    if (args.op === 'logout') {
        vault('clear', attrs);
        return {};
    }
    if (args.op === 'login') {
        const credential = login(api);
        vault('store', attrs, credential);
        return { expires: credential.expires };
    }
    const credential = vault('lookup', attrs);
    if (!credential?.token || !(credential.expires > Date.now() / 1000)) {
        vault('clear', attrs);
        throw new Failure('expired');
    }
    const read = (path, body) => send(api + path, credential.token, body);
    try {
        switch (args.op) {
            case 'catalog':
                return catalog(read);
            case 'snapshot':
                return snapshot(read, args.projects);
            case 'context':
                return context(read('/context/v1/' + identifier(args.job)));
            default:
                throw new Failure('operation');
        }
    } catch (e) {
        if (e.message === '401') vault('clear', attrs);
        throw e;
    }
}
