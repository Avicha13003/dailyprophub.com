/* DailyPropHub web app, part 2: parlay slip, Save & track, Build my parlay, alerts (OneSignal) and usage tracking.
   Loaded after app.js and shares its globals (S, store, render, helpers). */
'use strict';

/* ---------- usage tracking (Google Analytics 4, same property as the site) ---------- */
const displayMode = () => standalone() ? 'home_screen' : 'browser';
const platform = () => isIOS() ? 'ios' : /android/i.test(navigator.userAgent) ? 'android' : 'desktop';
function track(name, params = {}) {
  try { if (window.gtag) gtag('event', name, Object.assign({ display_mode: displayMode(), platform: platform() }, params)); } catch (e) { /* analytics never breaks the app */ }
}
function trackOpen() {
  try { if (window.gtag) gtag('set', 'user_properties', { display_mode: displayMode(), platform: platform() }); } catch (e) { }
  track('app_open', { sport: S.sport });
  // iPhones don't report Home Screen installs, so count the first launch from the Home Screen icon on each device
  if (standalone() && !store.get('installed_seen', 0)) { store.set('installed_seen', Date.now()); track('home_screen_install'); }
}

/* ---------- slip ---------- */
S.slip = store.get('slip', []);          // [{sport, id}]
S.saved = store.get('saved', []);        // saved parlays, self-contained (outlive the day's feed)
const dec = o => o > 0 ? 1 + o / 100 : 1 + 100 / -o;
const american = d => d >= 2 ? (d - 1) * 100 : -100 / (d - 1);
function propIn(sport, id) {
  const f = S.feeds[sport]; if (!f) return null;
  for (const sl of f.slates || []) { const p = (sl.props || []).find(x => x.id === id); if (p) return { p, date: sl.date }; }
  return null;
}
function slipLegs() { return S.slip.map(l => { const r = propIn(l.sport, l.id); return r ? { sport: l.sport, prop: r.p, date: r.date } : null; }).filter(Boolean); }
const inSlip = id => S.slip.some(l => l.id === id);
function saveSlip() { store.set('slip', S.slip); }
function toggleSlip(id, sport) {
  const i = S.slip.findIndex(l => l.id === id);
  if (i >= 0) { S.slip.splice(i, 1); track('slip_remove', { sport }); }
  else { S.slip.push({ sport, id }); track('slip_add', { sport, legs: S.slip.length }); }
  saveSlip();
}
function slipWarnings(legs) {
  const w = [], by = (f) => legs.reduce((m, l) => { const k = f(l); if (k != null) (m[k] = m[k] || []).push(l); return m; }, {});
  Object.entries(by(l => l.prop.player)).forEach(([pl, g]) => { if (g.length > 1) w.push(`${pl} appears more than once — those legs are strongly linked.`); });
  Object.values(by(l => l.prop.game_id || null)).forEach(g => { if (g.length > 1) w.push(`${g.length} legs from the same game (${g[0].prop.team} / ${g[0].prop.opp}) — outcomes are correlated, so the true odds differ from the multiplied price.`); });
  Object.values(by(l => String(l.prop.side).toUpperCase() !== 'UNDER' ? (l.prop.team || '') + '|' + l.prop.market : null)).forEach(g => {
    if (g.length > 1 && ['Points', 'Assists', 'Receiving Yards', 'Receptions', 'Rushing Yards', 'Anytime TD'].includes(g[0].prop.market))
      w.push(`${g.map(l => l.prop.player).join(' & ')} compete for the same ${g[0].prop.market.toLowerCase()} on ${g[0].prop.team}.`);
  });
  return w;
}
const legText = (m, side, line) => m === 'Anytime TD' ? 'Anytime TD' : `${m} ${sideLong(side)} ${ln(line)}`;
const liveFor = (sport, date) => S.live[sport + '|' + date];
function slipBar() {
  const legs = slipLegs(); if (!legs.length) return '';
  const d = legs.filter(l => l.prop.odds != null).reduce((a, l) => a * dec(l.prop.odds), 1), p = legs.reduce((a, l) => a * (l.prop.prob || 0), 1);
  return `<button class="slipbar" data-act="openslip"><span>◈&nbsp; My parlay · ${legs.length} leg${legs.length === 1 ? '' : 's'}</span><b>${odds(american(d))} · ${pct(p)}</b></button>`;
}
function slipSheet() {
  const legs = slipLegs();
  const d = legs.filter(l => l.prop.odds != null).reduce((a, l) => a * dec(l.prop.odds), 1), p = legs.reduce((a, l) => a * (l.prop.prob || 0), 1);
  let h = `<button class="close" data-act="close" aria-label="Close">✕</button><div class="row"><div class="grow" style="font-size:20px;font-weight:700">My parlay</div>${legs.length ? pill(odds(american(d)), 'var(--blue)') : ''}</div>`;
  if (!legs.length) return h + empty('Tap + on any prop to add it here.');
  h += `<div class="small" style="margin:6px 0"><span style="color:var(--mint);font-weight:600">Model ${pct(p)} to hit</span><span class="muted"> · market implies ${pct(1 / d)}</span></div>`;
  h += slipWarnings(legs).map(w => `<div class="small" style="color:var(--amber);margin:3px 0">⚠ ${esc(w)}</div>`).join('');
  h += legs.map(l => { const lv = liveLine(liveFor(l.sport, l.date), l.prop.player, l.prop.team, l.prop.market, l.prop.side, l.prop.line);
    return `<div class="card"><div class="row"><div class="row grow tap" data-prop="${esc(l.prop.id)}" data-psport="${l.sport}">${avatar(l.prop.headshot, l.prop.player, 'sm')}<div class="grow">
      <div class="name" style="font-size:14px">${esc(l.prop.player)} (${esc(l.prop.team || l.sport)})</div><div class="mkt">${esc(legText(l.prop.market, l.prop.side, l.prop.line))}</div>${liveChip(lv, l.prop.line)}</div></div>
      <div class="right"><div class="small">${odds(l.prop.odds)}</div><div class="small muted">${pct(l.prop.prob)}</div></div>
      <button class="iconbtn" data-slip="${esc(l.prop.id)}" data-ssport="${l.sport}" aria-label="Remove">✕</button></div></div>`; }).join('');
  return h + `<div class="row" style="gap:8px;margin:14px 0 8px;flex-wrap:wrap"><button class="btn" style="flex:1" data-act="saveslip">★ Save &amp; track</button>
    <button class="btn2" data-act="shareslip">Share</button><button class="btn2" data-act="clearslip">Clear</button></div>
    <div class="info" style="margin:0">Combined probability multiplies the legs; correlated legs make it less reliable. Saved parlays are tracked live on Picks.</div>`;
}
function saveSlipAsParlay() {
  const legs = slipLegs(); if (!legs.length) return;
  const saved = legs.map(l => ({ sport: l.sport, date: l.date, propId: l.prop.id, player: l.prop.player, team: l.prop.team, opp: l.prop.opp, market: l.prop.market,
    side: l.prop.side, line: l.prop.line, odds: l.prop.odds, prob: l.prop.prob, start: l.prop.start, headshot: l.prop.headshot }));
  const d = saved.filter(x => x.odds != null).reduce((a, x) => a * dec(x.odds), 1);
  const p = { id: String(Date.now()), created: Date.now(), legs: saved, odds: american(d), prob: saved.reduce((a, x) => a * (x.prob || 0), 1) };
  S.saved.unshift(p); store.set('saved', S.saved);
  S.slip = []; saveSlip();
  track('parlay_save', { legs: saved.length, sports: [...new Set(saved.map(x => x.sport))].join(',') });
  pollSaved();
}
function shareText(title, rows, foot) {
  const text = `${title}\n` + rows.join('\n') + `\n${foot}\nBuilt on DailyPropHub · dailyprophub.com/web`;
  if (navigator.share) navigator.share({ title, text }).catch(() => {});
  else if (navigator.clipboard) navigator.clipboard.writeText(text).then(() => toast('Copied to clipboard'));
}

/* ---------- saved parlays: status, live tracking, in-app alerts ---------- */
const fmtN = v => v == null ? '—' : v % 1 === 0 ? String(v) : v.toFixed(1);
const ptitle = p => `My ${p.legs.length}-leg parlay`;
function pstatus(p) {
  const lines = p.legs.map(l => liveLine(liveFor(l.sport, l.date), l.player, l.team, l.market, l.side, l.line));
  const hit = lines.filter(x => x && x.result === 'HIT').length, missed = lines.filter(x => x && x.result === 'MISS').length;
  const started = lines.some(x => x && x.result !== 'PENDING');
  const state = missed > 0 ? 'BUSTED' : hit === p.legs.length ? 'CASHED' : (hit === p.legs.length - 1 && p.legs.length > 1) ? 'ONE_TO_GO' : started ? 'LIVE' : 'UPCOMING';
  return { state, hit, missed, total: p.legs.length, lines, settled: state === 'CASHED' || state === 'BUSTED' };
}
function need(l, lv) {
  if (!lv) return null;
  if (String(l.side).toUpperCase() === 'UNDER') return `${l.player} must stay under ${fmtN(l.line)} ${l.market.toLowerCase()} (at ${fmtN(lv.value)})`;
  if (l.market === 'Anytime TD') return `${l.player} needs a touchdown`;
  if (l.line == null) return null;
  const more = Math.floor(l.line - lv.value) + 1;
  return `${l.player} needs ${fmtN(more)} more ${l.market.toLowerCase()} (${fmtN(lv.value)} of ${fmtN(l.line + 0.5)})`;
}
const isClose = (l, lv) => lv && lv.result === 'LIVE' && String(l.side).toUpperCase() !== 'UNDER' && l.market !== 'Anytime TD' && l.line != null && lv.value >= 0.75 * (l.line + 0.5);
function savedCard(p) {
  const s = pstatus(p);
  const [label, col] = ({ CASHED: ['CASHED', 'var(--green)'], BUSTED: ['BUSTED', 'var(--red)'], ONE_TO_GO: ['1 TO GO', 'var(--amber)'], LIVE: [`LIVE ${s.hit}/${s.total}`, 'var(--blue)'] })[s.state] || ['UPCOMING', 'var(--surface2)'];
  let h = `<div class="card"><div class="row"><div class="grow"><b style="font-size:16px">${esc(ptitle(p))}</b><div class="sub">${s.hit} of ${s.total} legs hit · model ${pct(p.prob)}</div></div>
    ${pill(label, col, s.state === 'UPCOMING' || s.state === 'LIVE' ? 'var(--text)' : 'var(--bg)')}&nbsp;${pill(odds(p.odds), 'var(--blue)')}</div>`;
  p.legs.forEach((l, i) => {
    const lv = s.lines[i], r = lv && lv.result;
    const [mark, mc] = r === 'HIT' ? ['✓', 'var(--green)'] : r === 'MISS' ? ['✗', 'var(--red)'] : r === 'LIVE' ? ['●', 'var(--blue)'] : ['○', 'var(--muted)'];
    const nd = s.state === 'ONE_TO_GO' && r === 'LIVE' ? need(l, lv) : null;
    const f = l.sport === 'NBA' && !s.settled ? foulBadgeFor(liveFor(l.sport, l.date), l.player, l.side) : '';
    h += `<div class="row" style="margin-top:8px"><b style="color:${mc};width:18px">${mark}</b>${avatar(l.headshot, l.player, 'xs')}<div class="grow">
      <div class="name" style="font-size:14px">${esc(l.player + (l.team ? ' (' + l.team + ')' : ''))}</div><div class="mkt" style="font-size:12px">${esc(legText(l.market, l.side, l.line))}</div>
      ${nd ? `<div class="small" style="color:var(--amber)">${esc(nd)}</div>` : ''}${f}</div>
      <div class="right">${!lv || r === 'PENDING' ? `<div class="small muted">${esc(startTime(l.start))}</div>` : `<b style="color:${mc}">${fmtN(lv.value)}</b><div class="muted" style="font-size:11px">${esc(lv.detail)}</div>`}</div></div>`;
  });
  return h + `<div class="row" style="gap:8px;margin-top:10px"><button class="btn2" data-shareparlay="${p.id}">Share</button><button class="btn2" data-rmparlay="${p.id}">Remove</button></div></div>`;
}
function foulBadgeFor(snap, player, side) {
  const f = fouls(snap, player); if (!f || (f.state === 'post' && f.level < 2)) return '';
  const under = String(side).toUpperCase() === 'UNDER';
  const [bg, fg, t] = f.level === 2 ? ['var(--red)', 'var(--bg)', 'Fouled out' + (under ? ' · good for the Under' : '')]
    : f.level === 1 ? ['var(--amber)', 'var(--bg)', f.fouls + ' PF · foul trouble' + (under ? ' · helps the Under' : '')]
    : ['var(--surface2)', 'var(--muted)', f.fouls + ' PF' + (f.minutes != null ? ' · ' + f.minutes + ' min' : '')];
  return `<div style="margin-top:4px">${pill(t, bg, fg)}</div>`;
}
function savedAlerts() {
  const out = [];
  S.saved.forEach(p => {
    const s = pstatus(p), key = 'pl_seen_' + p.id, before = String(store.get(key, '0|UPCOMING|0')).split('|');
    const prevHit = +before[0] || 0, prevState = before[1] || 'UPCOMING', prevClose = before[2] === '1';
    const openIdx = s.lines.findIndex(x => !x || x.result !== 'HIT');
    const close = s.state === 'ONE_TO_GO' && openIdx >= 0 && isClose(p.legs[openIdx], s.lines[openIdx]);
    const name = `${ptitle(p)} (${odds(p.odds)})`;
    if (s.state !== prevState || s.hit !== prevHit || (close && !prevClose)) {
      if (s.state === 'CASHED') out.push(`🎉 CASHED! ${name} — all ${s.total} legs hit`);
      else if (s.state === 'BUSTED' && prevState !== 'BUSTED') out.push(`❌ Busted: ${name} — ${p.legs.filter((l, i) => s.lines[i] && s.lines[i].result === 'MISS').map(l => l.player).join(', ')} missed`);
      else if (s.state === 'ONE_TO_GO' && (prevState !== 'ONE_TO_GO' || (close && !prevClose))) { const nd = openIdx >= 0 ? need(p.legs[openIdx], s.lines[openIdx]) : null; out.push((close ? '🔥 So close! ' : '⏳ One to go! ') + `${s.hit} of ${s.total} legs in on ${name}` + (nd ? ' — ' + nd : '')); }
      else if (s.hit > prevHit && s.state !== 'BUSTED') out.push(`✅ A leg hit — ${s.hit} of ${s.total} on ${name}`);
      else if (prevState === 'UPCOMING' && s.state === 'LIVE') out.push(`🔴 ${name} is live — tracking ${s.total} legs`);
      store.set(key, `${s.hit}|${s.state}|${close ? 1 : 0}`);
    }
  });
  return out;
}
let savedTimer = null;
async function pollSaved() {
  clearTimeout(savedTimer);
  if (!S.saved.length) return;
  const keys = [...new Set(S.saved.flatMap(p => p.legs.map(l => l.sport + '|' + l.date)))];
  await Promise.all(keys.map(async k => { const [sp, dt] = k.split('|'); const snap = await loadLive(sp, dt); if (snap && snap.games.length) S.live[k] = snap; }));
  const msgs = savedAlerts(); msgs.forEach((m, i) => setTimeout(() => toast(m), i * 2800));
  render(true);
  const live = S.saved.some(p => ['LIVE', 'ONE_TO_GO'].includes(pstatus(p).state));
  savedTimer = setTimeout(pollSaved, live ? 45000 : 300000);
}

/* ---------- Build my parlay (same rules as the Android app, 1.7.14-1.7.15) ---------- */
S.b = { n: 3, style: 'SAFE', sides: 'ANY', mode: 'TEAM', chosen: [], excluded: [], kept: [] };
const bKey = l => l.sport + '|' + l.prop.id, gKey = l => l.sport + '|' + (l.prop.game_id || '');
const notStarted = iso => { const d = parseT(iso); return !d || d > new Date(); };
function bSlates() {
  const today = localISO(new Date());
  return SPORTS.flatMap(s => ((S.feeds[s] || {}).slates || []).filter(sl => sl.date >= today).map(sl => [s, sl]));
}
function bCandidates(sport, sl) {
  const st = {}; (sl.games || []).forEach(g => st[g.id] = g.start);
  return (sl.props || []).filter(p => p.odds != null && p.prob != null && pickable(p) && p.odds >= -250 && p.odds <= 300 && notStarted(p.start || st[p.game_id]))
    .map(prop => ({ sport, prop }));
}
const bScore = (l, style) => style === 'VALUE' ? (l.prop.prob || 0) * dec(l.prop.odds ?? -110) : (l.prop.prob || 0);
const conflicts = (a, b) => a.prop.player === b.prop.player || (a.sport === b.sport && a.prop.team && a.prop.team === b.prop.team && a.prop.market === b.prop.market && a.prop.side !== b.prop.side);
const sideOk = (l, sides) => sides === 'OVER' ? String(l.prop.side).toUpperCase() !== 'UNDER' : sides === 'UNDER' ? String(l.prop.side).toUpperCase() === 'UNDER' : true;
function bBuild(pool, n, style, keep = [], exclude = [], sides = 'ANY') {
  const minP = style === 'VALUE' ? 0.45 : 0.5, ex = new Set(exclude);
  const ranked = pool.filter(l => (l.prop.prob || 0) >= minP && !ex.has(bKey(l)) && sideOk(l, sides)).sort((a, b) => bScore(b, style) - bScore(a, style));
  const maxPerGame = new Set(pool.map(gKey)).size >= 2 ? n - 1 : n;
  const out = keep.filter(k => sideOk(k, sides) && pool.some(l => bKey(l) === bKey(k)));
  for (const c of ranked) {
    if (out.length >= n) break;
    if (out.some(o => bKey(o) === bKey(c) || conflicts(o, c))) continue;
    if (out.filter(o => o.prop.market === c.prop.market && o.prop.side === c.prop.side).length >= 2) continue;
    if (out.filter(o => gKey(o) === gKey(c)).length >= maxPerGame) continue;
    out.push(c);
  }
  return out.length === n ? out : [];
}
function bState() {
  const slates = bSlates(), pool = slates.flatMap(([s, sl]) => bCandidates(s, sl)), b = S.b;
  const opts = [];
  slates.forEach(([s, sl]) => (sl.games || []).forEach(g => {
    if (!pool.some(l => l.sport === s && l.prop.game_id === g.id)) return;
    const when = `${dayLabel(sl.date)} · ${startTime(g.start)}`;
    if (b.mode === 'GAME') opts.push({ key: `G|${s}|${g.id}`, label: `${g.away} @ ${g.home}`, sub: `${s} · ${when}` });
    else [[g.away, g.home], [g.home, g.away]].forEach(([t, o]) => { if (pool.some(l => l.sport === s && l.prop.game_id === g.id && l.prop.team === t)) opts.push({ key: `T|${s}|${t}|${g.id}`, label: t, sub: `${s} · vs ${o} · ${when}` }); });
  }));
  const sel = pool.filter(l => b.chosen.some(k => { const p = k.split('|'); return p[0] === 'G' ? l.sport === p[1] && l.prop.game_id === p.slice(2).join('|') : l.sport === p[1] && l.prop.team === p[2] && l.prop.game_id === p.slice(3).join('|'); }));
  const kept = b.kept.map(k => pool.find(l => bKey(l) === k)).filter(Boolean);
  return { opts, built: b.chosen.length ? bBuild(sel, b.n, b.style, kept, b.excluded, b.sides) : [] };
}
function builtCard(title, legs, swappable) {
  const d = legs.reduce((a, l) => a * dec(l.prop.odds ?? -110), 1), pr = legs.reduce((a, l) => a * (l.prop.prob || 0), 1);
  const same = Object.values(legs.reduce((m, l) => { (m[gKey(l)] = m[gKey(l)] || []).push(l); return m; }, {})).some(g => g.length > 1);
  return `<div class="card"><div class="row"><div class="grow" style="font-size:17px;font-weight:700">${esc(title)}</div>${pill('≈ ' + odds(american(d)), 'var(--blue)')}</div>
    <div class="small" style="color:var(--mint);font-weight:600;margin-top:4px">Model ${pct(pr)} to hit · ${legs.length} legs</div>` +
    legs.map(l => `<div class="div"></div><div class="leg">${avatar(l.prop.headshot, l.prop.player, 'sm')}<div class="grow"><div class="name" style="font-size:14px">${esc(l.prop.player)} (${esc(l.prop.team || l.sport)} · ${l.sport})</div>
      <div class="mkt">${esc(legText(l.prop.market, l.prop.side, l.prop.line))}</div></div><div class="right"><div class="small">${odds(l.prop.odds)}</div><div class="small muted">${pct(l.prop.prob)}</div></div>
      ${swappable ? `<button class="iconbtn" data-swap="${esc(bKey(l))}" aria-label="Swap this leg">↻</button>` : ''}</div>`).join('') +
    `<div style="color:var(--amber);font-size:11px;margin-top:8px">${same ? "≈ Estimated odds. Legs from the same game are related, so your sportsbook's same-game price will be lower." : "≈ Estimated odds from each leg's best price."}</div>
    <div class="muted" style="font-size:11px">A tool for building your own bet, not a DailyPropHub pick. Not graded or counted in our record.</div>
    <button class="btn" style="margin-top:10px" data-usebuilt="${esc(legs.map(bKey).join(','))}">◈ Put in my parlay slip</button></div>`;
}
function builderSheet() {
  const b = S.b, { opts, built } = bState(), loading = SPORTS.some(s => !S.feeds[s]);
  const chips = (list, cur, attr) => `<div class="chips" style="padding:4px 0">${list.map(([k, l]) => `<button class="chip ${cur === k ? 'on' : ''}" ${attr}="${k}">${l}</button>`).join('')}</div>`;
  let h = `<button class="close" data-act="close" aria-label="Close">✕</button><div style="font-size:20px;font-weight:700">🛠 Build my parlay</div>
    <div class="small muted" style="margin:4px 0 6px">Pick any teams or games, NBA and NFL together. We fill in the legs our model rates most likely (or best value).</div>
    ${chips([['3', '3 legs'], ['4', '4 legs']], String(b.n), 'data-bn')}${chips([['SAFE', 'Safest'], ['VALUE', 'Bigger payout']], b.style, 'data-bstyle')}
    ${chips([['ANY', 'Any side'], ['OVER', 'Overs only'], ['UNDER', 'Unders only']], b.sides, 'data-bsides')}${chips([['TEAM', 'By team'], ['GAME', 'By game']], b.mode, 'data-bmode')}`;
  if (b.chosen.length) h += built.length ? builtCard(`Your ${b.n}-leg parlay`, built, true)
    : empty(`Not enough qualifying ${b.sides === 'OVER' ? 'Overs' : b.sides === 'UNDER' ? 'Unders' : 'props'} in what you picked for ${b.n} legs. Add another team or game, try 3 legs, or allow either side.`);
  h += `<h3>${b.mode === 'TEAM' ? 'Teams' : 'Games'}</h3><div class="small muted">Tap to add or remove</div>`;
  if (!opts.length) h += empty(loading ? 'Loading every sport…' : 'No upcoming games with props yet. Picks publish about an hour before each sport\'s first game.');
  h += opts.map(o => `<label class="opt"><input type="checkbox" data-bopt="${esc(o.key)}" ${b.chosen.includes(o.key) ? 'checked' : ''}><span><b>${esc(o.label)}</b><br><span class="muted small">${esc(o.sub)}</span></span></label>`).join('');
  return h;
}
function openBuilder() {
  S.sheet = { type: 'builder' }; track('builder_open'); renderSheet();
  SPORTS.filter(s => !S.feeds[s]).forEach(s => loadSport(s).then(() => { if (S.sheet && S.sheet.type === 'builder') renderSheet(true); }).catch(() => {}));
}

/* ---------- alerts (OneSignal web push) ---------- */
const ONESIGNAL_APP_ID = '6c05839a-a625-476a-aee3-269c48a67628';               // set once the OneSignal app exists
S.alerts = store.get('alerts', []);        // sports the user wants alerts for
let osReady = null;
function loadOneSignal() {
  if (!ONESIGNAL_APP_ID) return Promise.resolve(null);
  if (osReady) return osReady;
  osReady = new Promise(resolve => {
    window.OneSignalDeferred = window.OneSignalDeferred || [];
    window.OneSignalDeferred.push(async OneSignal => {
      try { await OneSignal.init({ appId: ONESIGNAL_APP_ID, serviceWorkerPath: 'web/sw.js', serviceWorkerParam: { scope: '/web/' }, allowLocalhostAsSecureOrigin: true }); resolve(OneSignal); }
      catch (e) { resolve(null); }
    });
    const s = document.createElement('script'); s.src = 'https://cdn.onesignal.com/sdks/web/v16/OneSignalSDK.page.js'; s.defer = true; document.head.appendChild(s);
  });
  return osReady;
}
function alertsSheet() {
  let h = `<button class="close" data-act="close" aria-label="Close">✕</button><div style="font-size:20px;font-weight:700">🔔 Alerts</div>
    <div class="small muted" style="margin:4px 0 10px">Get a notification when each day's picks are out.</div>`;
  if (!ONESIGNAL_APP_ID) return h + empty('Alerts are being set up and will be here soon.');
  if (isIOS() && !standalone()) return h + `<div class="card small">On iPhone, alerts work once DailyPropHub is on your Home Screen:<br><br>1. Tap <b>Share</b> ⬆︎ in Safari<br>2. Tap <b>Add to Home Screen</b><br>3. Open DailyPropHub from the new icon and come back here.</div>`;
  const perm = (window.Notification && Notification.permission) || 'default';
  if (perm === 'denied') h += `<div class="card small" style="color:var(--amber)">Notifications are blocked for DailyPropHub. Turn them on in your phone's Settings → Notifications → DailyPropHub.</div>`;
  h += `<h3>Sports</h3>` + SPORTS.map(s => `<label class="opt"><input type="checkbox" data-alsport="${s}" ${S.alerts.includes(s) ? 'checked' : ''}><span><b>${EMOJI[s]} ${s}</b><br><span class="muted small">When ${s} picks publish</span></span></label>`).join('');
  return h + `<button class="btn" style="margin-top:14px" data-act="alertson">${S.alerts.length && perm === 'granted' ? 'Save alert choices' : 'Turn on alerts'}</button>`;
}
async function enableAlerts() {
  const OS = await loadOneSignal(); if (!OS) { toast('Alerts are unavailable right now. Try again later.'); return; }
  if (!S.alerts.length) { toast('Pick at least one sport.'); return; }
  try {
    await OS.Notifications.requestPermission();
    if (!OS.Notifications.permission) { toast('Notifications weren\'t allowed.'); renderSheet(true); return; }
    const tags = {}; SPORTS.forEach(s => tags['sport_' + s.toLowerCase()] = S.alerts.includes(s) ? '1' : '0');
    await OS.User.addTags(tags);
    store.set('alerts', S.alerts); track('alerts_enable', { sports: S.alerts.join(',') });
    toast('Alerts on for ' + S.alerts.join(', ') + '.'); S.sheet = null; renderSheet();
  } catch (e) { toast('Couldn\'t turn on alerts. Try again.'); }
}

/* ---------- start ---------- */
(function start() {
  const q = new URLSearchParams(location.search).get('sport');          // notification taps open the right sport
  if (q && SPORTS.includes(q.toUpperCase())) { S.sport = q.toUpperCase(); store.set('sport', S.sport); }
  if ('serviceWorker' in navigator && !ONESIGNAL_APP_ID) navigator.serviceWorker.register('sw.js').catch(() => {});
  render();
  if (S.consent) { S.lastRefresh = Date.now(); refresh(); trackOpen(); pollSaved(); }
  if (ONESIGNAL_APP_ID && (S.alerts.length || !('serviceWorker' in navigator))) loadOneSignal();   // keeps an existing subscription current
  else if (ONESIGNAL_APP_ID && 'serviceWorker' in navigator) navigator.serviceWorker.register('sw.js', { scope: '/web/' }).catch(() => {});
})();
