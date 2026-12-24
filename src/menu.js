import * as Animation from 'resource:///org/gnome/shell/ui/animation.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import St from 'gi://St';
import * as Popup from 'resource:///org/gnome/shell/ui/popupMenu.js';
import {
    alertBadge,
    priority,
    relativeTime,
    category,
    costText,
    driftAlert,
    health,
    matches,
    summary,
} from './model.js';

const center = Clutter.ActorAlign.CENTER;
const colors = {
    paused: '#ffb47a',
    policy: '#ff939b',
    failed: '#ff939b',
    waiting: '#ffcf75',
    active: '#90c6ff',
    done: '#79dfb1',
    other: '#b9bbc8',
    drift: '#d1afff',
};
const icons = {
    paused: 'media-playback-pause',
    policy: 'dialog-warning',
    failed: 'window-close',
    waiting: 'alarm',
    active: 'emblem-synchronizing',
    done: 'object-select',
    other: 'view-more',
    drift: 'view-sort-ascending',
};
const names = {
    paused: 'Paused checks',
    policy: 'Non-compliant',
    failed: 'Failed',
    waiting: 'Awaiting approval',
    active: 'In progress',
    done: 'Completed',
    other: 'Other',
    drift: 'Drift alerts',
};

function box(vertical, children, style_class = 'tk-line', props = {}) {
    const actor = new St.BoxLayout({ vertical, style_class, ...props });
    for (const child of children) if (child) actor.add_child(child);
    return actor;
}
const line = (...children) => box(false, children);
const stack = (...children) => box(true, children, '', { x_expand: true, y_align: center });
function label(text, style_class = '', expand = false, tone = null) {
    return new St.Label({
        text,
        style_class,
        x_expand: expand,
        y_align: center,
        style: tone ? 'color: ' + colors[tone] + ';' : '',
    });
}
const icon = (name, size = 15) =>
    new St.Icon({ icon_name: name + '-symbolic', icon_size: size, y_align: center });
function button(child, name, action, style_class = 'tk-control', active = false) {
    if (style_class === 'tk-row') child.x_expand = true;
    const b = new St.Button({
        child,
        style_class,
        accessible_name: name,
        can_focus: true,
        x_expand: true,
        x_align: Clutter.ActorAlign.FILL,
    });
    if (active) b.add_style_pseudo_class('checked');
    b.connect('clicked', action);
    if (style_class === 'tk-link') b.x_expand = false;
    return b;
}
function statusIcon(tone, text) {
    if (text === 'Running') {
        const spinner = new Animation.Spinner(14, { animate: false });
        spinner.connect('notify::mapped', () => (spinner.mapped ? spinner.play() : spinner.stop()));
        return spinner;
    }
    const symbol =
        text === 'Queued'
            ? 'alarm'
            : ['Cancelled', 'Canceled'].includes(text)
              ? 'media-playback-stop'
              : icons[tone];
    return icon(symbol, 13);
}
function badge(tone, text) {
    const color = colors[tone];
    const rgb = [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16));
    return box(false, [statusIcon(tone, text), label(text)], 'tk-badge', {
        y_align: center,
        style: 'color: ' + color + '; background-color: rgba(' + rgb.join(',') + ',0.1);',
    });
}

export class WatchMenu {
    constructor(watch) {
        this.w = watch;
        this.projects = new Map(watch.projects.map((p) => [p.id, p]));
        this.multi = new Set(watch.projects.map((p) => p.id.split(':')[0])).size > 1;
        this.content = box(true, [], 'tk-watch');
    }

    add(...items) {
        for (const child of items) if (child) this.content.add_child(child);
    }

    navigate(changes) {
        Object.assign(this.w, changes);
        this.w.render();
    }

    draw(signedIn) {
        const w = this.w,
            menu = w.button.menu;
        const focused = menu.box.contains(global.stage.get_key_focus() ?? global.stage);
        menu.removeAll();
        menu.box.add_style_class_name('tk-surface');
        const item = new Popup.PopupBaseMenuItem({ reactive: false, can_focus: false });
        item.setOrnament(Popup.Ornament.HIDDEN);
        item.style_class = 'tk-wrapper';
        const scroll = new St.ScrollView({
            child: this.content,
            overlay_scrollbars: true,
            hscrollbar_policy: St.PolicyType.NEVER,
            vscrollbar_policy: St.PolicyType.AUTOMATIC,
            style:
                'width: 426px; max-height: ' +
                Math.min(
                    760,
                    (Main.layoutManager.primaryMonitor?.height ?? 800) /
                        St.ThemeContext.get_for_stage(global.stage).scale_factor -
                        95,
                ) +
                'px;',
        });
        item.add_child(scroll);
        menu.addMenuItem(item);
        const back = w.run || w.project;
        const title = w.run ? 'Run details' : (w.project?.name ?? 'Terrakube Watch');
        const subtitle = w.run
            ? null
            : (w.project?.org ?? (this.multi ? 'Multiple organizations' : w.projects[0]?.org));
        const settings = () => {
            menu.close();
            w.openPreferences();
        };
        const start = back
            ? button(icon('go-previous', 18), 'Back', () => {
                  w.detail?.cancel();
                  this.navigate(w.run ? { run: null } : { project: null, page: w.projectPage, filter: null });
              })
            : new St.Icon({
                  gicon: new Gio.FileIcon({ file: w.dir.get_child('terrakube.svg') }),
                  icon_size: 24,
                  style: '-st-icon-style: regular;',
              });
        const gear = button(icon('preferences-system', 18), 'Watch settings', settings);
        gear.x_expand = start.x_expand = false;
        this.add(line(start, stack(label(title, 'tk-title'), subtitle && label(subtitle, 'tk-muted')), gear));
        if (!signedIn || !w.projects.length) {
            this.add(
                button(
                    label(signedIn ? 'Choose projects in Settings' : 'Sign in and configure…'),
                    'Open watch settings',
                    settings,
                ),
            );
            w.button.accessible_name = signedIn
                ? 'Terrakube Watch, choose projects'
                : 'Terrakube Watch, sign in';
            return;
        }
        if (w.note) {
            const warning = label(w.note, 'tk-small', true, 'waiting');
            warning.clutter_text.line_wrap = true;
            this.add(warning);
        }
        if (w.run) this.details(w.run);
        else if (w.checked) this.overview();
        const refresh = button(line(icon('view-refresh'), label('Refresh', 'tk-bold')), 'Refresh now', () =>
            w.refresh(),
        );
        refresh.x_expand = false;
        this.add(
            box(
                false,
                [
                    label(
                        w.cancel
                            ? 'Checking…'
                            : w.checked
                              ? 'Updated · ' + w.checked.format('%H:%M:%S')
                              : 'No update yet',
                        'tk-muted',
                        true,
                    ),
                    !w.cancel && refresh,
                ],
                'tk-footer',
            ),
        );
        if (focused && menu.isOpen) (back ? start : gear).grab_key_focus();
    }

    overview() {
        const w = this.w;
        let list = w.project
            ? w.runs.filter((r) => r.project === w.project.id).sort((a, b) => priority(a) - priority(b))
            : w.runs;
        if (w.mode === 'activity') {
            list = list.filter(
                (r) =>
                    r.id &&
                    (!w.scope ||
                        (w.scope.id ? r.project === w.scope.id : r.project.split(':')[0] === w.scope.orgId)),
            );
        }
        if (!w.project)
            this.add(
                line(
                    ...[
                        ['projects', 'Projects', 'view-grid'],
                        ['attention', 'Attention', 'dialog-warning'],
                        ['activity', 'Activity', 'view-list'],
                    ].map(([mode, title, symbol]) =>
                        button(
                            line(icon(symbol, 14), label(title, 'tk-small')),
                            title,
                            () =>
                                this.navigate({
                                    mode,
                                    page: 0,
                                    filter: null,
                                    scope: null,
                                    choosingScope: false,
                                }),
                            'tk-control',
                            w.mode === mode,
                        ),
                    ),
                ),
            );
        if (w.mode === 'activity') {
            this.add(
                this.section(
                    'Latest run per workspace',
                    w.choosingScope ? 'Cancel' : (w.scope?.title ?? 'All projects') + ' ▾',
                    () => this.navigate({ choosingScope: !w.choosingScope, page: 0 }),
                ),
            );
            if (w.choosingScope) {
                const projects = [...this.projects.values()];
                const orgs = new Map(projects.map((p) => [p.id.split(':')[0], p.org]));
                const choices = [
                    { title: 'All projects' },
                    ...(this.multi ? [...orgs] : []).map(([orgId, org]) => ({
                        orgId,
                        title: org + ' · All projects',
                    })),
                    ...projects.map((p) => ({
                        id: p.id,
                        title: this.multi ? p.org + ' / ' + p.name : p.name,
                    })),
                ];
                this.paginate(choices, 8, (c) =>
                    button(
                        line(label(c.title, '', true), icon('go-next', 12)),
                        c.title,
                        () =>
                            this.navigate({
                                scope: c.id || c.orgId ? c : null,
                                choosingScope: false,
                                page: 0,
                                filter: null,
                            }),
                        'tk-row',
                    ),
                );
                return;
            }
        }
        const metrics = [
            'failed',
            'waiting',
            w.mode === 'attention' || (w.project && list.some(driftAlert)) ? 'drift' : 'active',
        ];
        this.add(
            line(
                ...metrics.map((key) => {
                    const count = list.filter((r) => matches(r, key)).length;
                    const top = line(label(String(count), 'tk-title', true, key), icon(icons[key]));
                    top.style = 'color: ' + colors[key] + ';';
                    return button(
                        stack(top, label(names[key], 'tk-small')),
                        count + ' ' + names[key],
                        () => this.navigate({ filter: w.filter === key ? null : key, page: 0 }),
                        'tk-card',
                        w.filter === key,
                    );
                }),
            ),
        );
        if (w.mode === 'attention') {
            const extra = ['policy', 'paused'].filter(
                (key) => w.filter === key || list.some((r) => matches(r, key)),
            );
            if (extra.length)
                this.add(
                    line(
                        ...extra.map((key) => {
                            const text = names[key] + ' · ' + list.filter((r) => matches(r, key)).length;
                            return button(
                                line(icon(icons[key], 13), label(text, 'tk-small')),
                                text,
                                () => this.navigate({ filter: w.filter === key ? null : key, page: 0 }),
                                'tk-control',
                                w.filter === key,
                            );
                        }),
                    ),
                );
        }
        if (w.filter) {
            this.add(
                this.section(names[w.filter], 'Show all', () => this.navigate({ filter: null, page: 0 })),
            );
            this.runList(list.filter((r) => matches(r, w.filter)));
        } else if (w.project) {
            if (list.length) this.add(this.bars(health(list), list, 380));
            const state = summary(list);
            if (state.waiting) this.plan('Pending approvals', state.totals);
            this.add(
                this.section(
                    'Workspaces · ' + list.length,
                    list.filter((r) => r.compliance === 'Non-compliant').length + ' non-compliant',
                ),
            );
            this.runList(list);
        } else if (w.mode === 'projects') {
            const projects = [...this.projects.values()];
            this.add(this.section('Projects · ' + projects.length));
            this.paginate(projects, 7, (p) =>
                this.projectRow(
                    p,
                    list.filter((r) => r.project === p.id),
                ),
            );
            this.add(
                line(
                    ...['done', 'failed', 'waiting', 'active', 'other'].map((key, i) =>
                        label(
                            '● ' + ['Done', 'Failed', 'Approval', 'Active', 'Other'][i],
                            'tk-small',
                            true,
                            key,
                        ),
                    ),
                ),
            );
            const recent = list.filter((r) => r.id);
            if (recent.length) {
                this.add(
                    this.section('Recent runs', 'View all ›', () =>
                        this.navigate({ mode: 'activity', page: 0 }),
                    ),
                );
                this.add(
                    box(
                        true,
                        recent.slice(0, 3).map((r) => this.runRow(r)),
                        'tk-group',
                    ),
                );
            }
        } else if (w.mode === 'attention') {
            this.add(this.section('Failures, approvals, drift and policy issues'));
            this.runList(list.filter((r) => matches(r, 'attention')));
        } else {
            this.runList(list);
        }
    }

    section(title, extra, action) {
        return box(
            false,
            [
                label(title, '', true),
                action ? button(label(extra), extra, action, 'tk-link') : extra && label(extra),
            ],
            'tk-section',
        );
    }

    paginate(items, size, render) {
        const pages = Math.ceil(items.length / size);
        const page = (this.w.page = Math.min(this.w.page, Math.max(0, pages - 1)));
        this.add(box(true, items.slice(page * size, page * size + size).map(render), 'tk-group'));
        if (pages > 1) {
            const arrow = (step, name, title) => {
                const b = button(icon(name, 14), title, () => this.navigate({ page: page + step }));
                b.reactive = b.can_focus = page + step >= 0 && page + step < pages;
                b.x_expand = false;
                return b;
            };
            this.add(
                box(
                    false,
                    [
                        arrow(-1, 'go-previous', 'Previous page'),
                        label(page + 1 + ' / ' + pages, 'tk-muted'),
                        arrow(1, 'go-next', 'Next page'),
                    ],
                    'tk-pager',
                    { x_align: center },
                ),
            );
        }
    }

    bars(segments, list, width) {
        return box(
            false,
            segments.map(
                ([key, n]) =>
                    new St.Widget({
                        style:
                            'height: 6px; border-radius: 3px; background-color: ' +
                            colors[key] +
                            '; width: ' +
                            Math.max(3, Math.round((width * n) / list.length)) +
                            'px;',
                    }),
            ),
            '',
            { style: 'spacing: 2px;', y_align: center },
        );
    }
    projectRow(p, list) {
        const title = stack(label(p.name, 'tk-bold'), this.multi && label(p.org, 'tk-muted'));
        const problem = this.w.blocked.has(p.id)
            ? 'Access denied'
            : this.w.unavailable.has(p.id)
              ? 'Unavailable'
              : this.w.rejected.has(p.id)
                ? 'Query failed'
                : null;
        if (problem) return box(false, [title, label(problem, 'tk-small', false, 'waiting')], 'tk-cell');
        const segments = health(list);
        const [tone, count] = segments[0] ?? ['other', 0];
        const info = !count
            ? 'Empty'
            : tone === 'other' && list.every((r) => r.state === 'Never executed')
              ? 'No runs'
              : count + ' ' + tone;
        const bars = this.bars(segments, list, 66);
        const drift = list.some(driftAlert);
        const child = line(
            title,
            drift && label('Drift', 'tk-small', false, 'drift'),
            bars,
            badge(tone, info),
            icon('go-next', 12),
        );
        return button(
            child,
            [p.org, p.name, ...segments.map(([k, n]) => n + ' ' + names[k]), drift ? 'Drift alert' : ''].join(
                ' ',
            ),
            () => this.navigate({ project: p, projectPage: this.w.page, page: 0 }),
            'tk-row',
        );
    }

    runList(list) {
        if (!list.length) this.add(label('Nothing to show here', 'tk-muted'));
        else this.paginate(list, 7, (r) => this.runRow(r));
    }

    runRow(r) {
        const p = this.projects.get(r.project);
        const w = this.w;
        const attention = w.mode === 'attention';
        const [tone, status] = attention ? alertBadge(r) : [category(r), r.state];
        const title = line(label(r.ws, 'tk-bold', true), badge(tone, status), icon('go-next', 12));
        const sub = [
            r.id && '#' + r.id,
            !w.project && this.multi && p.org,
            !w.project && p.name,
            attention && status !== r.state && r.state,
        ]
            .filter(Boolean)
            .join(' · ');
        const age = relativeTime(r.date);
        const meta = (sub || age) && line(label(sub, 'tk-muted', true), label(age, 'tk-muted'));
        const changes = (counts) =>
            '+' + counts[0] + ' create   ~' + counts[1] + ' update   −' + counts[2] + ' destroy';
        const notes = [];
        const note = (text, key) => notes.push(label(text, 'tk-hint', false, key));
        if (r.paused)
            note(
                'Checks paused' + (r.failures ? ' · ' + r.failures + ' consecutive failures' : ''),
                'paused',
            );
        if (r.drift === 'drifted')
            note('Drift' + (r.driftPlan ? '  ·  ' + changes(r.driftPlan) : ' detected'), 'drift');
        if (r.compliance === 'Non-compliant') note('Workspace non-compliant', 'policy');
        if (!notes.length && (w.project || w.mode === 'activity' || category(r) === 'waiting')) {
            if (r.drift === 'clean' && r.id && r.id === r.driftJob) note('No drift detected', 'done');
            else if (r.plan?.some(Boolean)) note(changes(r.plan), r.plan[2] ? 'waiting' : 'other');
        }
        const child = box(true, [title, meta, ...notes], 'tk-record');
        return button(
            child,
            [r.ws, sub, age, status, ...notes.map((n) => n.text)].join(' '),
            () => w.openRun(r),
            'tk-row',
        );
    }

    plan(title, counts) {
        this.add(this.section(title));
        if (!counts) return this.add(label('Plan summary unavailable', 'tk-muted'));
        this.add(
            line(
                ...counts.map((n, i) =>
                    box(
                        true,
                        [
                            label(['+', '~', '−'][i] + n, 'tk-title', true, ['done', 'waiting', 'failed'][i]),
                            label(['Create', 'Update', 'Destroy'][i], 'tk-small'),
                        ],
                        'tk-card',
                        { x_expand: true },
                    ),
                ),
            ),
        );
    }

    details(r) {
        const p = this.projects.get(r.project);
        this.add(label(p.org + ' / ' + p.name, 'tk-muted'), label(r.ws, 'tk-title'));
        const date = Number.isFinite(Date.parse(r.date)) ? new Date(r.date).toLocaleString() : '';
        this.add(
            line(
                label([r.id && 'Run #' + r.id, date].filter(Boolean).join(' · '), 'tk-small', true),
                badge(category(r), r.state),
            ),
        );
        if (r.paused)
            this.add(
                badge(
                    'paused',
                    'Drift checks paused' + (r.failures ? ' · ' + r.failures + ' consecutive failures' : ''),
                ),
            );
        if (r.drift === 'drifted') {
            this.add(badge('drift', 'Workspace drift detected'));
            if (r.driftPlan) this.plan('Changes to restore configuration', r.driftPlan);
        } else if (r.drift && !r.paused)
            this.add(
                label(
                    'Workspace drift · ' + (r.drift === 'clean' ? 'Clean' : r.drift.replaceAll('_', ' ')),
                    'tk-small',
                ),
            );
        if (
            r.id &&
            !(r.driftJob === r.id && r.driftPlan && (!r.plan || r.plan.join() === r.driftPlan.join()))
        )
            this.plan('Terraform plan', r.plan);
        const result = (title, value) => {
            const tone = /^(passed|compliant)$/i.test(value)
                ? 'done'
                : /^(failed|non-compliant|denied)$/i.test(value)
                  ? 'failed'
                  : value === 'WARNING'
                    ? 'waiting'
                    : 'other';
            return box(false, [label(title, '', true), badge(tone, value)], 'tk-cell');
        };
        this.add(
            box(
                true,
                [
                    r.id && result('Run policy', r.policy ?? 'Loading…'),
                    result('Workspace compliance', r.compliance ?? 'Unknown'),
                ],
                'tk-group',
            ),
        );
        if (r.cost || r.costError)
            this.add(
                this.section('Infracost · Monthly estimate'),
                label(
                    r.cost ? costText(r.cost) : 'Estimation failed',
                    'tk-bold',
                    true,
                    r.cost?.[3] > 0 ? 'waiting' : r.cost?.[3] < 0 ? 'done' : null,
                ),
            );
        if (r.unpriced) this.add(label(r.unpriced + ' resources without pricing', 'tk-muted'));
        if (r.id)
            this.add(
                button(
                    line(icon('document-open'), label('Open run #' + r.id + ' in Terrakube', 'tk-bold')),
                    'Open run in Terrakube',
                    () => this.w.openBrowser(p, r),
                    'tk-control tk-primary',
                ),
            );
    }
}
