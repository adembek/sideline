// Draws the gamecast: win chance, court / rink / field, and every play. Data comes from api.js.
const dot = (x, y, r, a) => `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${r}" ${a}/>`;
const cross = (x, y, s) => `<path class="miss" d="M${(x - s).toFixed(1)} ${(y - s).toFixed(1)}l${2 * s} ${2 * s}m0 ${-2 * s}l${-2 * s} ${2 * s}"/>`;
const svg = (w, h, label, body, c = '') => `<svg class="cast ${c}" viewBox="0 0 ${w} ${h}" role="img" aria-label="${label}">${body}</svg>`;

export function gamecast(d, { esc, col }) {
  const { g, cast: c } = d; if (!c) return '';
  const A = g.away, H = g.home, live = g.state === 'in', hue = id => col(id === A.id ? A.color : H.color), ab = id => id === A.id ? A.ab : id === H.id ? H.ab : '';
  const play = p => `<div class="play"><span class="mut">${esc(p.c)}</span><span>${esc(p.t)}</span><b>${p.score && p.a != null ? esc(p.a) + '-' + esc(p.h) : ''}</b></div>`;
  const last = c.plays.at(-1) || c.drives.at(-1)?.plays.at(-1);
  const count = live && c.count && c.count.outs < 3 ? `<p class="sm mut">${c.count.balls}-${c.count.strikes} count, ${c.count.outs} ${c.count.outs === 1 ? 'out' : 'outs'}</p>` : '';
  const now = live && last ? `<div class="now"><span class="live">${esc([last.per, c.s === 'bb' ? '' : last.c].filter(Boolean).join(' '))}</span><p>${esc(last.t)}</p>${count}</div>` : '';

  let win = '';
  if (c.win.length > 1) {
    const W = 300, h = 84, pts = c.win.map((v, i) => [i / (c.win.length - 1) * W, v * h]), line = pts.map(p => p.map(n => n.toFixed(1)).join(' ')).join('L'), home = Math.round(c.win.at(-1) * 100);
    const area = `M0 ${h / 2}L${line}L${W} ${h / 2}Z`;
    win = `<h3>Win chance</h3>${live ? `<div class="pct"><b>${esc(A.ab)} ${100 - home}%</b><b>${esc(H.ab)} ${home}%</b></div>` : ''}<div class="graph"><span>${esc(A.ab)}</span><span>${esc(H.ab)}</span>
      <svg viewBox="0 0 ${W} ${h}" preserveAspectRatio="none" role="img" aria-label="How each team's chance of winning changed"><clipPath id="top"><path d="M0 0H${W}V${h / 2}H0z"/></clipPath><clipPath id="bot"><path d="M0 ${h / 2}H${W}V${h}H0z"/></clipPath>
      <path d="${area}" fill="${hue(A.id)}" clip-path="url(#top)"/><path d="${area}" fill="${hue(H.id)}" clip-path="url(#bot)"/><path class="half-line" d="M0 ${h / 2}H${W}"/><path class="wl" d="M${line}"/></svg></div>`;
  }

  let map = '';
  if (c.shots.length && c.s === 'bk') {
    const arc = c.arc, cy = Math.sqrt(arc * arc - 22 * 22) || 0, end = `<path d="M0 3H${5.25 + cy}A${arc} ${arc} 0 0 1 ${5.25 + cy} 47H0M0 17H19V33H0M19 19A6 6 0 0 1 19 31"/><circle cx="5.25" cy="25" r=".9"/>`;
    const at = s => s.team === A.id ? [5.25 + s.y, s.x] : [88.75 - s.y, 50 - s.x], l = c.shots.at(-1);
    map = `<h3>Shots</h3>${svg(94, 50, 'Shot chart', `<g class="ln"><path d="M47 0V50"/><circle cx="47" cy="25" r="6"/>${end}<g transform="rotate(180 47 25)">${end}</g></g>`
      + c.shots.filter(s => !s.in).map(s => cross(...at(s), .6)).join('') + c.shots.filter(s => s.in).map(s => dot(...at(s), .95, `class="made" fill="${hue(s.team)}"`)).join('') + (live ? dot(...at(l), 2, 'class="ring"') : ''), 'court')}
      <div class="key"><span>${esc(A.short)}</span><span>● made &nbsp; × missed</span><span>${esc(H.short)}</span></div>`;
  }
  if (c.shots.length && c.s === 'hk') {
    const at = s => [100 + s.x, 42.5 - s.y], l = c.shots.at(-1);
    map = `<h3>Shots on goal</h3>${svg(200, 85, 'Shot chart', `<g class="ln"><path d="M100 0V85M11 6V79M189 6V79"/><path class="blue" d="M75 0V85M125 0V85"/><circle cx="100" cy="42.5" r="15"/>${[[31, 20.5], [31, 64.5], [169, 20.5], [169, 64.5]].map(p => `<circle cx="${p[0]}" cy="${p[1]}" r="15"/>`).join('')}<path d="M11 38.500h5v8h-5M189 38.500h-5v8h5"/></g>`
      + c.shots.filter(s => !s.in).map(s => dot(...at(s), 1.700, 'class="saved"')).join('') + c.shots.filter(s => s.in).map(s => dot(...at(s), 3.600, `class="made" fill="${hue(s.team)}"`)).join('') + (live ? dot(...at(l), 5.500, 'class="ring"') : ''), 'rink')}
      <div class="key"><span>${esc(A.short)} shots</span><span>● goal &nbsp; ○ saved</span><span>${esc(H.short)} shots</span></div>`;
  }
  // Football: the away team's end zone is on the left, so each team drives toward the other's side
  const X = y => 110 - y, mini = r => `<svg class="mini" viewBox="0 0 120 8" aria-hidden="true"><path class="grass" d="M10 0H110V8H10z"/><path d="M0 0H10V8H0z" fill="${hue(A.id)}"/><path d="M110 0H120V8H110z" fill="${hue(H.id)}"/><path class="mid" d="M60 0V8"/><path class="run" d="M${X(r.from)} 4H${X(r.to)}"/>${dot(X(r.to), 4, 2.200, 'class="ball"')}</svg>`;
  if (c.drives.length) {
    const r = c.drives.at(-1), n = r.now;
    if (live && r.from != null) {
      const first = n?.down > 0 && n.dist ? n.at + (r.team === H.id ? n.dist : -n.dist) : null;
      map = `<h3>${esc([ab(r.team) + ' ball', n?.text].filter(Boolean).join(', '))}</h3>${svg(120, 40, 'Ball position', `<path class="grass" d="M10 0H110V40H10z"/><path d="M0 0H10V40H0z" fill="${hue(A.id)}"/><path d="M110 0H120V40H110z" fill="${hue(H.id)}"/><g class="yd">${Array.from({ length: 9 }, (_, i) => `<path d="M${20 + i * 10} 0V40"/><text x="${20 + i * 10}" y="37">${50 - Math.abs(40 - i * 10)}</text>`).join('')}</g>
        <text class="ez" transform="translate(6.500 20) rotate(-90)">${esc(A.ab)}</text><text class="ez" transform="translate(113.500 20) rotate(90)">${esc(H.ab)}</text>${first > 0 && first < 100 ? `<path class="fd" d="M${X(first)} 0V40"/>` : ''}<path class="run big" d="M${X(r.from)} 20H${X(r.to)}"/>${dot(X(r.to), 20, 2.400, 'class="ball"')}`, 'field')}`;
    }
    const li = r => `<details class="drive" id="drive-${esc(r.id)}"><summary><b>${esc(ab(r.team))}</b><span>${esc(r.result || 'Now')}<br><span class="sm mut">${esc(r.desc)}</span></span>${r.from != null ? mini(r) : ''}</summary>${r.plays.map(play).join('')}</details>`, all = [...c.drives].reverse();
    map += `<h3>Drives</h3>${all.slice(0, 5).map(li).join('')}${all.length > 5 ? `<details id="drives"><summary>${all.length - 5} earlier drives</summary>${all.slice(5).map(li).join('')}</details>` : ''}`;
  }

  let plays = '';
  if (c.plays.length) {
    const by = new Map(); for (const p of c.plays) by.set(p.per, [p, ...(by.get(p.per) || [])]);
    const pers = [...by].reverse(), recent = [...c.plays].reverse().slice(0, 6);
    const list = pers.length > 4 ? `<details id="per-all"><summary>All plays</summary>${pers.map(([n, l]) => `<h3>${esc(n)}</h3>${l.map(play).join('')}`).join('')}</details>`
      : pers.map(([n, l], i) => `<details id="per-${pers.length - i}"><summary>${n ? 'All plays, ' + esc(n) : `All ${l.length} plays`}</summary>${l.map(play).join('')}</details>`).join('');
    plays = `<h3>${live ? 'Latest plays' : 'Final plays'}</h3>${recent.map(play).join('')}${c.plays.length > 6 ? list : ''}`;
  }
  return now + win + map + plays ? `<h2 id="gamecast">Gamecast</h2>${now}${map}${win}${plays}` : '';
}
