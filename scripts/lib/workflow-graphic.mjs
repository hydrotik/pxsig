/**
 * workflow-graphic.mjs — the README's workflow infographic (scripts/workflow-shot.mjs renders it):
 * three lanes, Local, Pull Request / CI and pxsig's Own Release, as one HTML page on the design
 * system's tokens. Pure: the lanes, the token lookup, the page and the geometry check; no file or
 * browser.
 *
 * The labels come from QUICKSTART.md, docs/team.md, docs/cli.md, docs/ci.md,
 * docs/required-checks.md, docs/releasing.md, the inspector's compare modes
 * (packages/dashboard/src/copy/en.json, `modes`), .github/workflows/release.yml and
 * scripts/required-checks.mjs. Change one only with its source.
 */

/** The images scripts/workflow-shot.mjs writes into docs/product-shots (listed in shots.json). */
export const WORKFLOW_SHOTS = ['workflow-light.png', 'workflow-dark.png'];

/** @typedef {'decision' | 'auto' | 'step'} Kind */
/**
 * @typedef {{ id: string, col: number, row?: 'a' | 'b', kind: Kind, icon: string, title: string,
 *   cmd?: string[], sub: string, narrow?: boolean }} Card
 * @typedef {{ from: string, to: string, label?: string, tone?: 'success' | 'warning' }} Link
 * @typedef {{ n: string, title: string, note: string, cards: Card[], links: Link[] }} Lane
 * @typedef {{ x: number, y: number, w: number, h: number }} Box
 */

/** @type {Lane[]} */
export const LANES = [
  {
    n: '01',
    title: 'Local',
    note: 'On a developer’s machine, the only place a baseline is approved',
    cards: [
      {
        id: 'edit',
        col: 0,
        kind: 'step',
        icon: 'pencil',
        title: 'Edit a Component',
        sub: 'A story may render differently',
      },
      {
        id: 'check',
        col: 1,
        kind: 'auto',
        icon: 'scan-eye',
        title: 'Check',
        cmd: ['pxsig check --full'],
        sub: 'Renders and compares with the baselines',
      },
      {
        id: 'review',
        col: 2,
        kind: 'decision',
        icon: 'eye',
        title: 'Review',
        cmd: ['pxsig serve'],
        sub: 'Side by side, Swipe, Onion skin, Pixel diff, Signature cells',
      },
      {
        id: 'approve',
        col: 3,
        kind: 'decision',
        icon: 'circle-check',
        title: 'Approve',
        sub: 'Writes the baseline and an approval log line',
      },
      {
        id: 'commit',
        col: 4,
        kind: 'step',
        icon: 'git-commit-horizontal',
        title: 'Commit',
        sub: 'The baselines and approvals.ndjson',
      },
    ],
    links: [
      { from: 'edit', to: 'check' },
      { from: 'check', to: 'review' },
      { from: 'review', to: 'approve' },
      { from: 'approve', to: 'commit' },
    ],
  },
  {
    n: '02',
    title: 'Pull Request / CI',
    note: 'pxsig as a required check on every pull request; CI never approves',
    cards: [
      {
        id: 'push',
        col: 0,
        kind: 'step',
        icon: 'git-pull-request-arrow',
        title: 'Push',
        sub: 'Open or update the pull request',
      },
      {
        id: 'ci',
        col: 1,
        kind: 'auto',
        icon: 'workflow',
        title: 'Affected Stories',
        cmd: ['pxsig check --full', '  --since origin/main'],
        sub: 'Plus pxsig approve verify',
      },
      {
        id: 'gate',
        col: 2,
        kind: 'auto',
        icon: 'shield-check',
        title: 'Gate',
        sub: 'Fails on a change, a new entry, a render error or a baseline the approval log does not account for',
        narrow: true,
      },
      {
        id: 'merge',
        col: 4,
        kind: 'step',
        icon: 'git-merge',
        title: 'Merge',
        sub: 'Once the required check passes, and any review the repository requires',
      },
      {
        id: 'look',
        col: 2,
        row: 'b',
        kind: 'decision',
        icon: 'eye',
        title: 'Review the Changes',
        sub: 'The job’s static report, then a local check and pxsig serve',
      },
      {
        id: 'ok',
        col: 1,
        row: 'b',
        kind: 'decision',
        icon: 'circle-check',
        title: 'Approve Locally',
        sub: 'In the dashboard, from its one-time link',
      },
      {
        id: 'again',
        col: 0,
        row: 'b',
        kind: 'step',
        icon: 'git-commit-horizontal',
        title: 'Commit the Baselines',
        sub: 'And the approval log, then push',
      },
    ],
    links: [
      { from: 'push', to: 'ci' },
      { from: 'ci', to: 'gate' },
      { from: 'gate', to: 'merge', label: 'Passes', tone: 'success' },
      { from: 'gate', to: 'look', label: 'Changed or new', tone: 'warning' },
      { from: 'look', to: 'ok' },
      { from: 'ok', to: 'again' },
      { from: 'again', to: 'push' },
    ],
  },
  {
    n: '03',
    title: 'pxsig’s Own Release',
    note: 'How pxsig itself is released (ci.yml, then release.yml)',
    cards: [
      { id: 'main', col: 0, kind: 'step', icon: 'git-merge', title: 'Merge', sub: 'Into main' },
      {
        id: 'gatemain',
        col: 1,
        kind: 'auto',
        icon: 'workflow',
        title: 'Main’s CI Gate',
        cmd: ['ci.yml'],
        sub: 'Its required jobs; release.yml refuses a tag without them',
      },
      {
        id: 'tag',
        col: 2,
        kind: 'decision',
        icon: 'tag',
        title: 'Tag vX.Y.Z',
        sub: 'A maintainer’s go, once main’s CI passed',
      },
      {
        id: 'hold',
        col: 3,
        kind: 'decision',
        icon: 'user-check',
        title: 'Approve the Release',
        sub: 'The npm environment’s required reviewers',
      },
      {
        id: 'publish',
        col: 4,
        kind: 'auto',
        icon: 'package',
        title: 'Publish to npm',
        sub: 'Trusted publishing, with provenance',
      },
    ],
    links: [
      { from: 'main', to: 'gatemain' },
      { from: 'gatemain', to: 'tag' },
      { from: 'tag', to: 'hold' },
      { from: 'hold', to: 'publish' },
    ],
  },
];

/** The lucide icons the cards use (the design system's icon set). */
export const ICONS = [...new Set(LANES.flatMap((l) => l.cards.map((c) => c.icon)))];

/** @type {Record<Kind, [string, string]>} Each kind's eyebrow and its legend line. */
export const KINDS = {
  decision: ['Decision', 'A person reviews or approves'],
  auto: ['Automated', 'A command or a CI job'],
  step: ['Step', 'A routine action by a person'],
};

/** The semantic colour roles the page reads. */
export const ROLES = [
  'background',
  'surface',
  'surfaceElevated',
  'border',
  'borderSubtle',
  'text',
  'textMuted',
  'primary',
  'success',
  'warning',
];

/**
 * A token's value in a DTCG tree: `$value`, or with `dark` its dark extension.
 * @param {unknown} tree a token file, parsed
 * @param {string} path dotted (`color.primary`)
 * @param {boolean} [dark]
 * @returns {string}
 */
export function token(tree, path, dark = false) {
  /** @type {unknown} */
  let t = tree;
  for (const k of path.split('.'))
    t = t && typeof t === 'object' ? /** @type {Record<string, unknown>} */ (t)[k] : undefined;
  if (!t || typeof t !== 'object') throw new Error(`unknown token: ${path}`);
  const o = /** @type {{ $value?: unknown, $extensions?: Record<string, unknown> }} */ (t);
  const v = dark ? o.$extensions?.['com.hydrotik.dark'] : o.$value;
  if (typeof v !== 'string') throw new Error(`unknown token: ${path}`);
  return v;
}

/**
 * Each role's light and dark value, resolved through the palette (`{palette.blue.700}`).
 * @param {unknown} primitives the design system's primitives.json
 * @param {unknown} semantic its semantic.json
 * @returns {{ light: Record<string, string>, dark: Record<string, string> }}
 */
export function colours(primitives, semantic) {
  /** @param {string} v */
  const ref = (v) => {
    const m = /^\{(.+)\}$/.exec(v);
    if (!m) throw new Error(`not a palette reference: ${v}`);
    return token(primitives, m[1]);
  };
  /** @type {{ light: Record<string, string>, dark: Record<string, string> }} */
  const out = { light: {}, dark: {} };
  for (const r of ROLES) {
    out.light[r] = ref(token(semantic, `color.${r}`));
    out.dark[r] = ref(token(semantic, `color.${r}`, true));
  }
  return out;
}

/**
 * A dimension token in CSS px (`0.5rem` → 8), whole, or a throw.
 * @param {string} v
 */
export function px(v) {
  const m = /^(\d*\.?\d+)(rem|px)$/.exec(v);
  if (!m) throw new Error(`not a dimension: ${v}`);
  const n = Number(m[1]) * (m[2] === 'rem' ? 16 : 1);
  if (!Number.isInteger(n)) throw new Error(`not a whole pixel: ${v}`);
  return n;
}

/**
 * Segments that pass through a box other than their own ends, and labels that overlap a box.
 * @param {(Box & { id: string })[]} boxes
 * @param {{ from: string, to: string, x1: number, y1: number, x2: number, y2: number }[]} segs
 * @param {(Box & { text: string })[]} labels
 * @returns {string[]}
 */
export function crossings(boxes, segs, labels) {
  /** @param {Box} a @param {Box} b */
  const overlap = (a, b) =>
    a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
  /** @type {string[]} */
  const out = [];
  for (const s of segs) {
    const seg = {
      x: Math.min(s.x1, s.x2),
      y: Math.min(s.y1, s.y2),
      w: Math.abs(s.x2 - s.x1) || 1,
      h: Math.abs(s.y2 - s.y1) || 1,
    };
    for (const b of boxes)
      if (b.id !== s.from && b.id !== s.to && overlap(seg, b))
        out.push(`${s.from}→${s.to} passes through ${b.id}`);
  }
  for (const l of labels)
    for (const b of boxes) if (overlap(l, b)) out.push(`label ${l.text} overlaps ${b.id}`);
  return out;
}

/** @param {string} s */
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/**
 * The page. Every value comes from `t`, the design system's tokens; the grid's widths are spacing.
 * @param {{ colours: Record<string, string>, space: (k: string) => number, radius: (k: string) => number,
 *   size: (k: string) => number, sans: string, mono: string, caps: string, shadow: string,
 *   fonts: { sans: string, mono: string }, icons: Record<string, string> }} t
 */
export function page(t) {
  const s = t.space;
  const [cw, gap, pad] = [s('32') + s('8'), s('7'), s('4')]; // 160, 28, 16
  const cols = Array.from({ length: 9 }, (_, i) => (i % 2 ? gap : cw)).join('px ');
  const vars = Object.entries(t.colours)
    .map(([k, v]) => `--${k}:${v};`)
    .join('');
  const icon = (/** @type {string} */ n) => t.icons[n] ?? '';
  const card = (/** @type {Card} */ c) => {
    const at = `grid-column:${c.col * 2 + 1};grid-row:${c.row === 'b' ? 3 : 1}`;
    // A line that starts with spaces continues the one above: indented, never a second command.
    const cmd = (c.cmd ?? [])
      .map((l) => `<code${l.startsWith(' ') ? ' class="cont"' : ''}>${esc(l.trim())}</code>`)
      .join('');
    return `<div class="card k-${c.kind}${c.narrow ? ' narrow' : ''}" id="${c.id}" style="${at}"><div class="eyebrow"><span>${KINDS[c.kind][0]}</span>${icon(c.icon)}</div><div class="title">${esc(c.title)}</div>${cmd ? `<div class="cmd">${cmd}</div>` : ''}<div class="sub">${esc(c.sub)}</div></div>`;
  };
  const lane = (/** @type {Lane} */ l) => {
    const two = l.cards.some((c) => c.row === 'b');
    return `<section class="lane"><header><span class="n">${l.n}</span><h2>${esc(l.title)}</h2><p>${esc(l.note)}</p></header><div class="grid" style="grid-template-columns:${cols}px;grid-template-rows:auto${two ? ` ${s('12')}px auto` : ''}">${l.cards.map(card).join('')}</div></section>`;
  };
  const legend = Object.entries(KINDS)
    .map(([k, [name, what]]) => `<li><i class="sw k-${k}"></i><b>${name}</b> ${what}</li>`)
    .join('');
  const links = JSON.stringify(LANES.flatMap((l) => l.links));
  return `<!doctype html><html><head><meta charset="utf-8"><style>
@font-face{font-family:'Inter Variable';src:url(data:font/woff2;base64,${t.fonts.sans}) format('woff2');font-weight:100 900}
@font-face{font-family:'JetBrains Mono Variable';src:url(data:font/woff2;base64,${t.fonts.mono}) format('woff2');font-weight:100 800}
:root{${vars}}
*{box-sizing:border-box;margin:0}
body{background:var(--surface);color:var(--text);font-family:${t.sans};-webkit-font-smoothing:antialiased}
#frame{position:relative;display:inline-block;padding:${pad}px;background:var(--surface)}
.top{padding:${s('2')}px ${s('4')}px ${s('5')}px;display:flex;flex-direction:column;gap:${s('3')}px}
.eye{font:600 ${t.size('3xs')}px/${s('3')}px ${t.mono};letter-spacing:${t.caps};text-transform:uppercase;color:var(--textMuted)}
h1{font-size:${t.size('xl')}px;line-height:${s('7')}px;font-weight:600;margin-top:${s('1')}px}
ul{list-style:none;padding:0;display:flex;gap:${s('6')}px;font-size:${t.size('xs')}px;line-height:${s('4')}px;color:var(--textMuted)}
ul b{color:var(--text);font-weight:600}
.sw{display:inline-block;inline-size:${s('3')}px;block-size:${s('3')}px;border-radius:${t.radius('sm')}px;vertical-align:-1px;margin-right:${s('1_5')}px}
.lane{background:var(--background);border:1px solid var(--borderSubtle);border-radius:${t.radius('xl')}px;padding:${s('4')}px ${s('4')}px ${s('5')}px}
.lane+.lane{margin-top:${s('4')}px}
.lane header{display:flex;align-items:baseline;gap:${s('2')}px;margin-bottom:${s('4')}px}
.n{font:600 ${t.size('2xs')}px/${s('4')}px ${t.mono};color:var(--textMuted)}
h2{font-size:${t.size('md')}px;line-height:${s('6')}px;font-weight:600}
.lane p{font-size:${t.size('xs')}px;line-height:${s('4')}px;color:var(--textMuted)}
.grid{display:grid;align-items:stretch}
.card{min-inline-size:0;overflow:hidden;border-radius:${t.radius('lg')}px;padding:${s('3')}px;display:flex;flex-direction:column;gap:${s('1')}px;border:1px solid var(--border)}
.card.narrow{margin:0 ${s('3')}px;border-radius:${t.radius('2xl')}px;text-align:center}
.card.narrow .eyebrow{justify-content:center;gap:${s('1_5')}px}
.k-auto{background:var(--surfaceElevated);box-shadow:${t.shadow}}
.k-decision{background:color-mix(in srgb,var(--primary) 10%,var(--surfaceElevated));border-color:color-mix(in srgb,var(--primary) 55%,var(--border));box-shadow:${t.shadow}}
.k-step{background:transparent;border-style:dashed}
.sw.k-step{border:1px dashed var(--textMuted)}
.sw.k-auto{background:var(--surfaceElevated);border:1px solid var(--border);box-shadow:${t.shadow}}
.sw.k-decision{border:1px solid var(--primary)}
.eyebrow{display:flex;justify-content:space-between;align-items:center;font:600 ${t.size('3xs')}px/${s('4')}px ${t.mono};letter-spacing:${t.caps};text-transform:uppercase;color:var(--textMuted);margin-bottom:${s('0_5')}px}
.k-decision .eyebrow{color:var(--primary)}
.eyebrow svg{inline-size:${s('4')}px;block-size:${s('4')}px}
.title{font-size:${t.size('sm')}px;line-height:${s('5')}px;font-weight:600}
.cmd{display:flex;flex-direction:column}
code.cont{padding-inline-start:${s('2')}px}
code{font:500 ${t.size('2xs')}px/${s('4')}px ${t.mono};color:var(--text)}
.sub{font-size:${t.size('xs')}px;line-height:${s('4')}px;color:var(--textMuted)}
svg.links{position:absolute;inset:0;pointer-events:none;overflow:visible}
.label{position:absolute;font:600 ${t.size('3xs')}px/${s('3')}px ${t.mono};letter-spacing:${t.caps};text-transform:uppercase;white-space:nowrap}
</style></head><body><div id="frame">
<div class="top"><div><div class="eye">pxsig · workflow</div><h1>The pxsig Workflow</h1></div><ul>${legend}</ul></div>
${LANES.map(lane).join('\n')}
</div><script>
const LINKS=${links};
const CROSSINGS=${crossings.toString()};
${draw.toString()}
document.fonts.ready.then(()=>draw(LINKS,CROSSINGS,${s('1')},${s('2')}));
</script></body></html>`;
}

/**
 * In the page: the connectors as straight lines between card edges, with arrowheads and labels,
 * all on whole pixels; then `window.__problems` lists any fractional box, overflowing card or
 * crossing (the renderer fails on one).
 * @param {Link[]} links
 * @param {typeof crossings} check
 * @param {number} head arrowhead half-width
 * @param {number} off the gap between a line and its label
 */
function draw(links, check, head, off) {
  const frame = /** @type {HTMLElement} */ (document.getElementById('frame'));
  const f = frame.getBoundingClientRect();
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('class', 'links');
  svg.setAttribute('width', String(f.width));
  svg.setAttribute('height', String(f.height));
  frame.append(svg);
  /** @type {string[]} */
  const problems = [];
  const cards = [...document.querySelectorAll('.card')].map((el) => {
    const r = el.getBoundingClientRect();
    const b = { id: el.id, x: r.left - f.left, y: r.top - f.top, w: r.width, h: r.height };
    if (![b.x, b.y, b.w, b.h].every(Number.isInteger))
      problems.push(`${el.id} is not on whole pixels: ${JSON.stringify(b)}`);
    if (el.scrollHeight > el.clientHeight || el.scrollWidth > el.clientWidth)
      problems.push(`${el.id} overflows`);
    return b;
  });
  const box = (/** @type {string} */ id) =>
    /** @type {(typeof cards)[number]} */ (cards.find((c) => c.id === id));
  const style = getComputedStyle(document.documentElement);
  const ink = style.getPropertyValue('--textMuted');
  /** @type {{ from: string, to: string, x1: number, y1: number, x2: number, y2: number }[]} */
  const segs = [];
  /** @type {{ x: number, y: number, w: number, h: number, text: string }[]} */
  const labels = [];
  for (const l of links) {
    const a = box(l.from);
    const b = box(l.to);
    const level = Math.abs(a.y - b.y) < 1;
    const [x1, y1, x2, y2] = level
      ? ((y) => (a.x < b.x ? [a.x + a.w, y, b.x, y] : [a.x, y, b.x + b.w, y]))(
          Math.round(a.y + a.h / 2)
        )
      : ((x) => (a.y < b.y ? [x, a.y + a.h, x, b.y] : [x, a.y, x, b.y + b.h]))(
          Math.round(a.x + a.w / 2)
        );
    const dx = Math.sign(x2 - x1);
    const dy = Math.sign(y2 - y1);
    const line = document.createElementNS(NS, 'path');
    // Ends 2px clear of each card; the line stops at the arrowhead's base.
    const [sx, sy, ex, ey] = [x1 + 2 * dx, y1 + 2 * dy, x2 - 2 * dx, y2 - 2 * dy];
    line.setAttribute('d', `M${sx} ${sy}L${ex - 2 * head * dx} ${ey - 2 * head * dy}`);
    line.setAttribute('stroke', l.tone ? style.getPropertyValue(`--${l.tone}`) : ink);
    line.setAttribute('stroke-width', '2');
    const tip = document.createElementNS(NS, 'path');
    const [bx, by] = [ex - 2 * head * dx, ey - 2 * head * dy];
    tip.setAttribute(
      'd',
      `M${ex} ${ey}L${bx + head * dy} ${by + head * dx}L${bx - head * dy} ${by - head * dx}Z`
    );
    tip.setAttribute('fill', l.tone ? style.getPropertyValue(`--${l.tone}`) : ink);
    svg.append(line, tip);
    segs.push({ from: l.from, to: l.to, x1, y1, x2, y2 });
    if (l.label) {
      const el = document.createElement('span');
      el.className = 'label';
      el.textContent = l.label;
      el.style.color = `var(--${l.tone})`;
      frame.append(el);
      const w = Math.ceil(el.getBoundingClientRect().width);
      const h = Math.ceil(el.getBoundingClientRect().height);
      const x = level ? Math.round((x1 + x2 - w) / 2) : x1 + off + 1;
      const y = level ? y1 - off - h : Math.round((y1 + y2 - h) / 2);
      el.style.left = `${x}px`;
      el.style.top = `${y}px`;
      labels.push({ x, y, w, h, text: l.label });
    }
  }
  problems.push(...check(cards, segs, labels));
  /** @type {{ __problems?: string[] }} */ (/** @type {unknown} */ (window)).__problems = problems;
}
