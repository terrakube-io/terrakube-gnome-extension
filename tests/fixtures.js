// Local sample records. IDs, not display names, identify projects and runs.
export const projects = [
    { id: 'network', org: 'Platform', name: 'Network' },
    { id: 'payments', org: 'Platform', name: 'Payments' },
    { id: 'retail', org: 'Retail', name: 'Payments' },
    { id: 'labs', org: 'Labs', name: 'Sandbox' },
];

export function sampleRuns() {
    return [
        {
            project: 'payments',
            ws: 'checkout-prod',
            id: 218,
            state: 'Failed',
            plan: [1, 4, 2],
            policy: 'Failed',
            compliance: 'Non-compliant',
        },
        {
            project: 'retail',
            ws: 'payments-eu',
            id: 217,
            state: 'Running',
            plan: [2, 0, 0],
            policy: 'Passed',
            compliance: 'Compliant',
            cost: ['EUR', 240, 180, -60],
        },
        {
            project: 'labs',
            ws: 'demo-dev',
            id: 213,
            state: 'Completed',
            plan: [0, 1, 0],
            policy: 'Overridden',
            compliance: 'Exempted',
        },
        { project: 'network', ws: 'dns-dev', id: 212, state: 'Queued' },
        {
            project: 'network',
            ws: 'edge-prod',
            id: 211,
            state: 'Waiting approval',
            plan: [3, 2, 1],
            policy: 'Warning',
            compliance: 'Compliant',
            cost: ['USD', 120, 165.2, 45.2],
        },
        {
            project: 'network',
            ws: 'vpc-prod',
            id: 209,
            state: 'Completed',
            plan: [0, 1, 0],
            policy: 'Passed',
            compliance: 'Compliant',
            costError: true,
        },
        {
            project: 'payments',
            ws: 'ledger-prod',
            id: 205,
            state: 'Completed',
            plan: [0, 0, 0],
            policy: 'Passed',
            compliance: 'Compliant',
            cost: ['USD', 85, 85, 0],
        },
        { project: 'network', ws: 'vpn-dev', id: null, state: 'Never executed' },
    ];
}
