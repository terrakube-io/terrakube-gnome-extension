export async function invoke(_path, params) {
    if (params.op !== 'catalog') throw Error('Unexpected request');
    return {
        projects: Array.from({ length: 11 }, (_, i) => ({
            name: 'Project ' + String(i).padStart(2, '0'),
            org: i < 6 ? 'Platform' : 'Retail',
            id: 'demo:' + i,
        })),
    };
}
