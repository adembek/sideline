// Decides which alerts a game has earned. Used by the page and by the server, so both agree.
import { LEAGUES } from './api.js';
const LAST = { bk: 4, fb: 4, hk: 3 }, GAP = { bk: 5, fb: 8, hk: 1 };
const ORD = ['', '1st', '2nd', '3rd', '4th'];

// rec is what we knew about the game last time (undefined the first time: that look is only a baseline).
// Returns the new record to keep and the alerts to send. Each alert is sent once per game.
export function changes(rec, g) {
  const s = LEAGUES[g.lg].s, last = g.lg === 'ncaam' ? 2 : LAST[s], gap = Math.abs(g.home.score - g.away.score), live = g.state === 'in';
  // Periods fully played: the feed says "End of 1st" or "Halftime" before it moves to the next one
  const done = !live ? 0 : /^(end|half|ht$)/i.test(g.detail) ? g.period : Math.max(0, g.period - 1);
  const close = live && last && g.period >= last && g.clock != null && g.clock > 0 && g.clock <= 300 && gap <= GAP[s];
  const next = { state: g.state, done: Math.max(done, rec?.done || 0), sent: { ...rec?.sent }, at: g.date };
  if (!rec) { if (close) next.sent.close = 1; if (live) next.sent.start = 1; if (g.state === 'post') next.sent.final = 1; return { rec: next, out: [] }; }
  const out = [], once = (k, text) => { if (!next.sent[k]) { next.sent[k] = 1; out.push({ kind: k, text }); } };
  if (g.state === 'post') { if (!g.off) once('final', g.detail && /^(final|ft)/i.test(g.detail) ? g.detail.replace(/^FT/, 'Final') : 'Final'); return { rec: next, out }; }
  if (live) {
    once('start', 'Game started');
    if (close && !next.sent.close) once('close', gap ? `Close game, ${gap}-${s === 'hk' ? 'goal' : 'point'} margin` : 'Close game, tied');
    else if (next.done > rec.done && s !== 'bb') out.push({ kind: 'period', text: (last === 4 && next.done === 2) || (last !== 4 && s !== 'hk' && next.done === 1) ? 'Halftime'
      : next.done > (last || 2) ? 'End of overtime' : `End of ${ORD[next.done]} ${s === 'hk' ? 'period' : last === 2 || s === 'sc' ? 'half' : 'quarter'}` });
  }
  return { rec: next, out };
}
export const title = g => g.state === 'pre' ? `${g.away.short} at ${g.home.short}` : `${g.away.short} ${g.away.score || 0}, ${g.home.short} ${g.home.score || 0}`;
// Real news about a team: not highlight clips, automatic recaps, or lists that mention everyone
export const newsworthy = a => a.type === 'HeadlineNews' && a.teams.length > 0 && a.teams.length <= 4;
