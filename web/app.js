/* DailyPropHub web app: the Android app's Picks / Props / Parlays / Games / Results, read from the same feed. */
'use strict';

const BASE = '/';
const MIRROR = 'https://raw.githubusercontent.com/Avicha13003/dailyprophub.com/main/';
const SPORTS = ['NBA', 'NFL', 'NCAAF', 'NCAAB'];
const EMOJI = { NBA: '🏀', NFL: '🏈', NCAAF: '🏈', NCAAB: '🏀' };
const MARKET_ORDER = ['Points', 'Rebounds', 'Assists', '3-Pointers', 'Steals', 'Anytime TD', 'Passing Yards', 'Passing TDs',
  'Rushing Yards', 'Rush Attempts', 'Receiving Yards', 'Receptions'];
const EDGE_MIN = 0.03, EDGE_HOT = 0.06;
const SLOT_LABEL = { All: 'All times', Early: 'Early · before 1 PM', Afternoon: 'Afternoon · 1–6 PM', Night: 'Night · 6 PM+' };
const TABS = [['picks', 'Picks', '★'], ['props', 'Props', '☰'], ['parlays', 'Parlays', '◈'], ['games', 'Games', '📅'], ['results', 'Results', '✓']];
const CONSENT_VERSION = 1;

/* ---------- storage ---------- */
const store = {
  get(k, d) { try { const v = localStorage.getItem('dph_' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem('dph_' + k, JSON.stringify(v)); } catch (e) { /* private mode */ } },
};

/* ---------- state ---------- */
const S = {
  consent: store.get('consent', 0) >= CONSENT_VERSION,
  sport: store.get('sport', 'NBA'),
  tab: 'picks',
  slot: store.get('slot', 'All'),
  slateIdx: {},
  side: 'OVER',
  q: '', market: 'All', pside: 'All', sort: 'Probability',
  res: { date: null, kind: 'all', market: null, side: null, show: 'All', sort: 'Model', open: {}, recOpen: false, period: 'Season', sport: null },
  index: null, feeds: {}, source: BASE, loading: false, error: null,
  live: {}, sheet: null, installHidden: store.get('install_hidden', 0) > Date.now(),
};

/* ---------- formatting ---------- */
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const odds = v => v == null ? '—' : v > 0 ? '+' + Math.round(v) : String(Math.round(v));
const pct = v => v == null ? '—' : Math.round(v * 100) + '%';
const ln = v => v == null ? '' : (Number.isInteger(v) ? String(v) : String(v));
const f1 = v => v == null ? '' : (Math.round(v * 10) / 10).toFixed(1);
const num = v => v % 1 === 0 ? String(v) : v.toFixed(1);
const sideShort = s => ({ UNDER: 'U', YES: 'Yes' })[String(s).toUpperCase()] || 'O';
const sideLong = s => ({ UNDER: 'Under', YES: 'Yes' })[String(s).toUpperCase()] || 'Over';
const u2 = x => (Math.round(x * 100) / 100).toString();
const parseT = iso => { if (!iso) return null; const d = new Date(String(iso).replace(/Z$/, '+00:00')); return isNaN(d) ? null : d; };
const localISO = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
function startTime(iso) {
  const d = parseT(iso); if (!d) return '';
  return d.toLocaleDateString('en-US', { weekday: 'short' }) + ' ' + d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
}
function timeSlot(iso) { const d = parseT(iso); if (!d) return null; const h = d.getHours(); return h < 13 ? 'Early' : h < 18 ? 'Afternoon' : 'Night'; }
function dayLabel(date) {
  if (!date) return '';
  const now = new Date(), t = localISO(now);
  const add = n => { const d = new Date(now); d.setDate(d.getDate() + n); return localISO(d); };
  if (date === t) return 'Today'; if (date === add(1)) return 'Tomorrow'; if (date === add(-1)) return 'Yesterday';
  const [y, m, dd] = date.split('-').map(Number); const d = new Date(y, m - 1, dd);
  return isNaN(d) ? date : d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
}
const mktOrder = m => { const i = MARKET_ORDER.indexOf(m); return i < 0 ? 99 : i; };
// The web app never names sportsbooks (same rule as the Play build): strip "at draftkings"-style mentions from server text.
const BOOKS = 'draftkings|fanduel|betmgm|caesars|williamhill_us|williamhill|espnbet|espn bet|fanatics|betrivers|bovada|betonlineag|betonline|mybookieag|mybookie|ballybet|hardrockbet|hard rock|pointsbetus|pointsbet|superbook|unibet|wynnbet|lowvig|betus|fliff|betparx|bet365|circa|prizepicks|underdog';
const BOOK_RE = new RegExp('\\s*(?:\\(|,)?\\s*(?:at|on|via|@)\\s+(?:' + BOOKS + ')\\b\\)?', 'gi');
const BOOK_RE2 = new RegExp('\\b(?:' + BOOKS + ')\\b', 'gi');
const clean = s => s == null ? s : String(s).replace(BOOK_RE, '').replace(BOOK_RE2, 'a sportsbook');

/* ---------- data ---------- */
async function getJSON(base, path) {
  const r = await fetch(base + path + '?t=' + Math.floor(Date.now() / 60000), { cache: 'no-store' });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  return r.json();
}
async function loadIndex() {
  const [a, b] = await Promise.allSettled([getJSON(BASE, 'feed/v1/index.json'), getJSON(MIRROR, 'feed/v1/index.json')]);
  const site = a.status === 'fulfilled' ? a.value : null, mir = b.status === 'fulfilled' ? b.value : null;
  const useMir = mir && (!site || (mir.generated_at || '') > (site.generated_at || ''));
  if (!site && !mir) throw new Error('feed unavailable');
  S.source = useMir ? MIRROR : BASE;
  S.index = useMir ? mir : site;
}
async function loadSport(s) {
  const path = 'feed/v1/' + s.toLowerCase() + '.json', other = S.source === BASE ? MIRROR : BASE;
  let f; try { f = await getJSON(S.source, path); } catch (e) { f = await getJSON(other, path); }
  S.feeds[s] = f;
  return f;
}
async function refresh(force) {
  S.loading = true; S.error = null; render();
  try {
    await loadIndex();
    const want = (force ? Object.keys(S.feeds).concat(S.sport) : [S.sport]).concat((S.slip || []).map(l => l.sport));
    await Promise.all([...new Set(want)].map(loadSport));
  } catch (e) { S.error = 'Couldn\'t load picks. Check your connection and pull to refresh.'; }
  S.loading = false; render(); pollLive();
}
function currentSlate(s = S.sport) {
  const f = S.feeds[s]; if (!f || !f.slates || !f.slates.length) return null;
  return f.slates[Math.min(Math.max(S.slateIdx[s] || 0, 0), f.slates.length - 1)];
}
const pickable = p => !p.low_usage || p.market_key === 'anytime_td';

/* ---------- game-time filter (1.7.13) ---------- */
function byTime(sl, slot) {
  if (slot === 'All') return sl;
  const ok = st => { const t = timeSlot(st); return t == null || t === slot; };
  const gStart = {}; (sl.games || []).forEach(g => gStart[g.id] = g.start);
  const props = (sl.props || []).filter(p => ok(p.start || gStart[p.game_id]));
  const ids = new Set(props.map(p => p.id)), all = new Set((sl.props || []).map(p => p.id));
  const legOk = l => {
    if (l.prop_id) return ids.has(l.prop_id) || !all.has(l.prop_id);
    const g = (sl.games || []).find(g => g.id === l.game || (g.away + ' @ ' + g.home) === l.game || g.home === l.team || g.away === l.team);
    return ok(g && g.start);
  };
  const top10 = {}; Object.entries(sl.top10 || {}).forEach(([m, sides]) => { top10[m] = {}; Object.entries(sides).forEach(([sd, list]) => top10[m][sd] = list.filter(i => ids.has(i))); });
  return Object.assign({}, sl, {
    games: (sl.games || []).filter(g => ok(g.start)), props,
    parlays: (sl.parlays || []).filter(p => (p.legs || []).every(legOk)), top10,
    singles: (sl.singles || []).filter(i => ids.has(i)), slate_top10: (sl.slate_top10 || []).filter(i => ids.has(i)),
    game_picks: (sl.game_picks || []).filter(g => ok(g.start)), ladders: (sl.ladders || []).filter(l => ok(l.start)),
  });
}

/* ---------- live box scores (ESPN, same as the app) ---------- */
const ESPN_PATH = { NBA: 'basketball/nba', NFL: 'football/nfl', NCAAF: 'football/college-football', NCAAB: 'basketball/mens-college-basketball' };
const ABBR = { GS: 'GSW', NO: 'NOP', NY: 'NYK', SA: 'SAS', UTAH: 'UTA', WSH: 'WAS', LAR: 'LA' };
const STAT_OF = { Points: 'PTS', Rebounds: 'REB', Assists: 'AST', '3-Pointers': '3PM', Steals: 'STL', 'Passing Yards': 'PASS_YDS', 'Passing TDs': 'PASS_TD',
  'Rushing Yards': 'RUSH_YDS', 'Rush Attempts': 'RUSH_ATT', 'Receiving Yards': 'REC_YDS', Receptions: 'REC', 'Anytime TD': 'TD' };
const finals = {};
const norm = n => String(n).toLowerCase().replace(/[.'’,-]/g, '').replace(/\b(jr|sr|ii|iii|iv)\b/g, '').replace(/\s+/g, ' ').trim();
const shortKey = k => { const t = k.trim().split(/\s+/); return t.length < 2 ? k.trim() : t[0][0] + ' ' + t[t.length - 1]; };
async function espn(url) { try { const r = await fetch(url); return r.ok ? r.json() : null; } catch (e) { return null; } }
async function loadLive(sport, date) {
  const path = ESPN_PATH[sport]; if (!path || !date) return null;
  const extra = sport === 'NCAAF' ? '&groups=80&limit=300' : sport === 'NCAAB' ? '&groups=50&limit=400' : '';
  const sb = await espn(`https://site.api.espn.com/apis/site/v2/sports/${path}/scoreboard?dates=${date.replace(/-/g, '')}${extra}`);
  if (!sb) return null;
  const games = (sb.events || []).map(e => {
    const c = (e.competitions || [])[0]; if (!c) return null;
    const st = (c.status || {}).type || {}, teams = c.competitors || [];
    const side = ha => teams.find(t => t.homeAway === ha) || {};
    const h = side('home'), a = side('away');
    const ab = t => { const x = ((t.team || {}).abbreviation) || ''; return ABBR[x] || x; };
    const loc = t => (t.team || {}).location || (t.team || {}).displayName || '';
    return { id: e.id, home: ab(h), away: ab(a), homeName: loc(h), awayName: loc(a), state: st.state || 'pre', detail: st.shortDetail || '',
      homeScore: h.score, awayScore: a.score, period: Number((c.status || {}).period) || 0 };
  }).filter(Boolean);
  const snap = { games, stats: {}, pg: {} };
  if (sport === 'NBA' || sport === 'NFL') {
    const active = games.filter(g => g.state !== 'pre');
    const boxes = await Promise.all(active.map(async g => [g, finals[g.id] || await box(path, g.id, sport).then(b => { if (b && g.state === 'post') finals[g.id] = b; return b; })]));
    boxes.forEach(([g, b]) => b && Object.entries(b).forEach(([k, v]) => { snap.stats[k] = v; snap.pg[k] = g; }));
  }
  const groups = {}; Object.keys(snap.stats).forEach(k => (groups[shortKey(k)] = groups[shortKey(k)] || []).push(k));
  snap.byShort = {}; Object.entries(groups).forEach(([s, ks]) => { if (ks.length === 1) snap.byShort[s] = ks[0]; });
  return snap;
}
async function box(path, id, sport) {
  const js = await espn(`https://site.api.espn.com/apis/site/v2/sports/${path}/summary?event=${id}`); if (!js) return null;
  const out = {}, n = s => { if (s == null) return null; const v = parseFloat(String(s).split('-')[0].split('/')[0]); return isNaN(v) ? null : v; };
  ((js.boxscore || {}).players || []).forEach(team => (team.statistics || []).forEach(c => {
    const labels = (c.labels && c.labels.length ? c.labels : c.names || []);
    (c.athletes || []).forEach(a => {
      const name = ((a.athlete || {}).displayName); const vals = a.stats || []; if (!name || !vals.length) return;
      const v = lab => { const i = labels.indexOf(lab); return i < 0 ? null : n(vals[i]); };
      const m = out[norm(name)] = out[norm(name)] || {};
      const put = (k, x) => { if (x != null) m[k] = x; };
      if (sport === 'NBA') { put('PTS', v('PTS')); put('REB', v('REB')); put('AST', v('AST')); put('STL', v('STL')); put('3PM', v('3PT')); put('PF', v('PF')); put('MIN', v('MIN')); }
      else if (c.name === 'passing') { put('PASS_YDS', v('YDS')); put('PASS_TD', v('TD')); }
      else if (c.name === 'rushing') { put('RUSH_YDS', v('YDS')); put('RUSH_ATT', v('CAR')); if (v('TD') != null) m.TD = (m.TD || 0) + v('TD'); }
      else if (c.name === 'receiving') { put('REC_YDS', v('YDS')); put('REC', v('REC')); if (v('TD') != null) m.TD = (m.TD || 0) + v('TD'); }
    });
  }));
  if (sport === 'NFL') Object.values(out).forEach(m => ['TD', 'REC', 'REC_YDS', 'RUSH_YDS', 'RUSH_ATT'].forEach(k => { if (m[k] == null) m[k] = 0; }));
  return out;
}
function liveKey(snap, player) { const k = norm(player); return snap.stats[k] ? k : snap.byShort[shortKey(k)]; }
const gameFor = (snap, team) => team ? snap.games.find(g => g.home === team || g.away === team) : null;
const gameByNames = (snap, home, away) => snap ? snap.games.find(g => (g.home === home && g.away === away) || (g.homeName === home && g.awayName === away)) : null;
function liveLine(snap, player, team, market, side, line) {
  if (!snap) return null;
  const key = STAT_OF[market]; if (!key) return null;
  let pk = liveKey(snap, player);
  if (pk && team && !(snap.pg[pk] && (snap.pg[pk].home === team || snap.pg[pk].away === team))) pk = null;
  const g = (pk && snap.pg[pk]) || gameFor(snap, team); if (!g) return null;
  if (g.state === 'pre') return { value: 0, state: 'pre', detail: g.detail, result: 'PENDING' };
  let v = pk && snap.stats[pk] ? snap.stats[pk][key] : undefined;
  if (v == null) { if (g.state === 'post') v = 0; else return { value: 0, state: g.state, detail: g.detail, result: 'LIVE' }; }
  const L = line == null ? 0.5 : line, over = String(side).toUpperCase() !== 'UNDER';
  const result = over && v > L ? 'HIT' : !over && v > L ? 'MISS' : g.state === 'post' ? (over ? 'MISS' : 'HIT') : 'LIVE';
  return { value: v, state: g.state, detail: g.detail, result };
}
function fouls(snap, player) {
  if (!snap) return null; const k = liveKey(snap, player); if (!k) return null;
  const g = snap.pg[k]; if (!g || g.state === 'pre') return null;
  const st = snap.stats[k]; if (!st || st.PF == null) return null;
  const f = st.PF, limit = ({ 1: 2, 2: 3, 3: 4 })[g.period] || 5;
  return { fouls: f, minutes: st.MIN, level: f >= 6 ? 2 : (g.state === 'in' && f >= limit ? 1 : 0), state: g.state };
}
let liveTimer = null;
async function pollLive() {
  clearTimeout(liveTimer);
  const sl = currentSlate(); if (!sl) return;
  const key = S.sport + '|' + sl.date;
  const snap = await loadLive(S.sport, sl.date);
  if (snap) { S.live[key] = snap; render(true); }
  const anyLive = snap && snap.games.some(g => g.state === 'in');
  liveTimer = setTimeout(pollLive, anyLive ? 45000 : 300000);
}
const liveNow = () => { const sl = currentSlate(); return sl ? S.live[S.sport + '|' + sl.date] : null; };

/* ---------- small views ---------- */
function avatar(url, name, cls = '') {
  const ini = esc(String(name || '?').split(' ').map(w => w[0] || '').slice(0, 2).join(''));
  if (!url) return `<div class="avatar ${cls}">${ini}</div>`;
  return `<img class="avatar ${cls}" src="${esc(url)}" alt="" loading="lazy" onerror="this.outerHTML='<div class=&quot;avatar ${cls}&quot;>${ini}</div>'">`;
}
function teamLogo(url, abbr) {
  const ph = `<div class="logo ph">${esc(String(abbr).slice(0, 3))}</div>`;
  return url ? `<img class="logo" src="${esc(url)}" alt="" loading="lazy" onerror="this.outerHTML='${ph.replace(/"/g, '&quot;')}'">` : ph;
}
const pill = (t, bg, fg = '#fff') => `<span class="pill" style="background:${bg};color:${fg}">${esc(t)}</span>`;
function hitChip(label, v) {
  if (v == null) return '';
  const col = v >= 0.7 ? 'var(--green)' : v >= 0.5 ? 'var(--amber)' : 'var(--red)';
  return `<span class="hc" style="border-color:${col}88">${label} <b style="color:${col}">${pct(v)}</b></span>`;
}
function edgeChip(e) {
  if (e == null || e < EDGE_MIN) return '';
  const hot = e >= EDGE_HOT, col = hot ? 'var(--amber)' : 'var(--green)';
  return `<span class="edge" style="color:${col};border-color:${col};background:${hot ? 'rgba(245,207,122,.16)' : 'rgba(69,230,170,.16)'}">${hot ? '🔥 ' : ''}+${Math.round(e * 100)}% edge</span>`;
}
function moveChip(m) {
  if (!m || !m.dir || m.dir === 'flat') return '';
  const t = m.dir === 'toward', col = t ? 'var(--green)' : 'var(--red)';
  return `<span class="hc" style="border-color:${col}88;color:${col}">${t ? '▲ line agrees' : '▼ line moved away'}</span>`;
}
function trackChip(t) { return t && t.n >= 20 ? `<span class="hc" style="background:var(--surface2);border-color:transparent">Model ${pct(t.hit)} (${t.n})</span>` : ''; }
function liveChip(l, line) {
  if (!l || l.result === 'PENDING') return '';
  const [bg, label] = l.result === 'HIT' ? ['var(--green)', '✓ ' + num(l.value)] : l.result === 'MISS' ? ['var(--red)', '✗ ' + num(l.value)] : ['var(--blue)', 'LIVE ' + num(l.value) + ' / ' + ln(line)];
  return `<div class="live">${pill(label, bg, l.result === 'LIVE' ? '#fff' : 'var(--bg)')}<span>${esc(l.detail)}</span></div>`;
}
function foulBadge(player, side) {
  const f = fouls(liveNow(), player); if (!f || (f.state === 'post' && f.level < 2)) return '';
  const under = String(side).toUpperCase() === 'UNDER';
  const [bg, fg, t] = f.level === 2 ? ['var(--red)', 'var(--bg)', 'Fouled out' + (under ? ' · good for the Under' : '')]
    : f.level === 1 ? ['var(--amber)', 'var(--bg)', f.fouls + ' PF · foul trouble' + (under ? ' · helps the Under' : '')]
    : ['var(--surface2)', 'var(--muted)', f.fouls + ' PF' + (f.minutes != null ? ' · ' + f.minutes + ' min' : '')];
  return `<div style="margin-top:4px">${pill(t, bg, fg)}</div>`;
}
const sect = (t, sub) => `<div class="sect"><h2>${esc(t)}</h2>${sub ? `<p>${esc(sub)}</p>` : ''}</div>`;
const empty = t => `<div class="empty">${esc(t)}</div>`;
const trackKey = p => p.market + '|' + (String(p.side).toUpperCase() === 'UNDER' ? 'UNDER' : 'OVER');
const propLabel = p => p.market === 'Anytime TD' || p.market_key === 'anytime_td' ? 'Anytime TD' : `${p.market} ${sideShort(p.side)} ${ln(p.line)}`;

function propRow(p, rank, sport = S.sport) {
  const live = liveLine(liveNow(), p.player, p.team, p.market, p.side, p.line);
  const track = ((S.feeds[S.sport] || {}).track || {})[trackKey(p)];
  const chips = live && live.result !== 'PENDING' ? liveChip(live, p.line)
    : `<div class="tags">${hitChip('L5', (p.hit || {}).L5)}${hitChip('L10', (p.hit || {}).L10)}${hitChip('Szn', (p.hit || {}).SZN)}</div>` +
      ((p.move && p.move.dir && p.move.dir !== 'flat') || (track && track.n >= 20) ? `<div class="tags">${moveChip(p.move)}${trackChip(track)}</div>` : '');
  const inj = p.injury && p.injury.toLowerCase() !== 'active' ? `<div class="inj">${esc(p.injury[0].toUpperCase() + p.injury.slice(1))}</div>` : '';
  return `<div class="card tap" data-prop="${esc(p.id)}"><div class="row">
    ${rank ? `<div class="rank">${rank}</div>` : ''}${avatar(p.headshot, p.player)}
    <div class="grow"><div class="name">${esc(p.player)}</div>
      <div class="sub">${esc([p.team, p.opp && 'vs ' + p.opp, startTime(p.start)].filter(Boolean).join(' · '))}</div>
      <div style="margin-top:4px"><span class="mkt">${esc(propLabel(p))}</span><span class="odds">${odds(p.odds)}</span></div>
      ${chips}${S.sport === 'NBA' ? foulBadge(p.player, p.side) : ''}</div>
    <div class="prob"><b class="${(p.prob || 0) >= 0.55 ? 'good' : ''}">${pct(p.prob)}</b><small>model</small>${edgeChip(p.edge)}${inj}
      <button class="addbtn ${inSlip(p.id) ? 'on' : ''}" data-slip="${esc(p.id)}" data-ssport="${sport}" aria-label="${inSlip(p.id) ? 'Remove from parlay' : 'Add to parlay'}">${inSlip(p.id) ? '✓' : '+'}</button></div>
  </div></div>`;
}

/* ---------- screens ---------- */
function bestEdges(props, n = 10) {
  const out = [], players = new Set(), per = {};
  props.filter(p => p.edge != null && p.odds != null && p.edge >= EDGE_MIN && p.edge <= 0.12 && p.odds >= -250 && p.odds <= 200 &&
    (p.hit_season_games || 0) >= 3 && (!p.injury || p.injury.toLowerCase() === 'active') && pickable(p))
    .sort((a, b) => b.edge - a.edge).forEach(p => {
      const k = p.market + '|' + p.side;
      if (out.length >= n || players.has(p.player) || (per[k] || 0) >= 3) return;
      out.push(p); players.add(p.player); per[k] = (per[k] || 0) + 1;
    });
  return out;
}
function picksScreen(sl) {
  if (!(sl.props || []).length && (sl.game_picks || []).length) return gamePicksScreen(sl);
  const byId = {}; (sl.props || []).forEach(p => byId[p.id] = p);
  const side = S.side;
  let lists;
  if (sl.top10 && Object.keys(sl.top10).length) lists = Object.entries(sl.top10).map(([m, sides]) => [m, (sides[side] || []).map(i => byId[i]).filter(Boolean)]);
  else {
    const g = {};
    (sl.props || []).filter(p => (p.edge || 0) >= 0 && pickable(p) && (p.side === side || (side === 'OVER' && p.side === 'YES'))).forEach(p => (g[p.market] = g[p.market] || []).push(p));
    lists = Object.entries(g).map(([m, ps]) => [m, ps.sort((a, b) => (b.prob || 0) - (a.prob || 0)).slice(0, 10)]).sort((a, b) => mktOrder(a[0]) - mktOrder(b[0]));
  }
  let h = `<div class="seg"><button data-side="OVER" class="${side === 'OVER' ? 'on' : ''}">${side === 'OVER' ? '✓ ' : ''}Top Overs</button><button data-side="UNDER" class="${side === 'UNDER' ? 'on' : ''}">${side === 'UNDER' ? '✓ ' : ''}Top Unders</button></div>`;
  if (S.saved.length) h += sect('🎟 My parlays', 'Saved from your slip · tracked live while the app is open') + S.saved.map(savedCard).join('');
  const st = (sl.slate_top10 || []).map(i => byId[i]).filter(Boolean);
  if (st.length) h += sect('🌙 Full slate · Top 10', "Most likely props across all of tonight's games · nothing juicier than -200 · locked when the first game tips") + st.map((p, i) => propRow(p, i + 1)).join('');
  const ed = bestEdges(sl.props || []);
  if (ed.length) h += sect('💎 Best edges today', "Biggest gaps between our probability and the sportsbook's fair price") + ed.map(p => propRow(p)).join('');
  if ((sl.singles || []).length) {
    const sv = sl.single_values || {}, valued = Object.keys(sv).length > 0;
    h += sect('Best single per game', valued ? "Each game's best price against the market" : "The model's top play in each game");
    h += sl.singles.map(i => byId[i]).filter(Boolean).map(p => propRow(p) + (sv[p.id] != null ? `<div class="value">💰 Best price: beats the market by ${(sv[p.id] * 100).toFixed(1)} pts</div>` : '')).join('');
    if (valued) h += `<div class="info">ⓘ These are picked for price, not for being likely. The odds shown beat the sportsbooks' consensus fair price, so the bet pays more than its real chance implies. Many are close to 50/50; the value shows up over many picks. Prices can move before tip-off.</div>`;
  }
  lists.forEach(([m, ps]) => {
    h += sect('Top 10 · ' + m + (m === 'Anytime TD' ? '' : side === 'UNDER' ? ' Unders' : ' Overs'), 'Ranked by chance to hit · the edge badge marks value');
    h += ps.length ? ps.map((p, i) => propRow(p, i + 1)).join('') : empty('None qualify today');
  });
  if (!lists.length) h += empty(['NCAAF', 'NCAAB'].includes(S.sport) ? 'College picks are game totals and sides — see Games and Parlays.' : 'No picks for this slate yet.');
  return h;
}
function gamePicksScreen(sl) {
  const college = ['NCAAF', 'NCAAB'].includes(S.sport);
  let h = sect('Top game picks', college ? "College has no player props. These are the model's best spreads, totals and moneylines, ranked by edge over the sportsbook's fair price."
    : "Player props post closer to kickoff. Until then, here are the model's best game lines.");
  let any = false;
  [['Total', '🎯 Best totals'], ['Spread', '📏 Best spreads'], ['Moneyline', '💰 Moneyline value']].forEach(([mk, title]) => {
    const ps = (sl.game_picks || []).filter(g => g.market === mk && (g.edge || 0) > 0).sort((a, b) => (b.edge || 0) - (a.edge || 0)).slice(0, 5);
    if (!ps.length) return; any = true;
    h += sect(title) + ps.map((p, i) => `<div class="card tap" data-game="${esc(p.game_id)}"><div class="row"><div class="rank">${i + 1}</div>
      <div class="grow"><div class="name">${esc(p.game)}</div><div class="sub">${esc(startTime(p.start))}</div>
      <div style="margin-top:4px"><span class="mkt" style="font-size:14px">${esc(p.market === 'Moneyline' ? p.pick + ' ML' : p.pick)}</span><span class="odds">${odds(p.odds)}</span></div>
      ${p.why ? `<div class="legwhy">${esc(clean(p.why))}</div>` : ''}</div>
      <div class="prob"><b class="${(p.prob || 0) >= 0.55 ? 'good' : ''}">${pct(p.prob)}</b><small>model</small><small>fair ${pct(p.fair)}</small>${edgeChip(p.edge)}</div></div></div>`).join('');
  });
  if (!any) h += empty('No game lines with a model edge yet.');
  return h + `<div class="info" style="margin:10px 16px">Edges on game lines are small: college and NFL lines are sharp. Tap a game for the full model breakdown.</div>`;
}
function propsScreen(sl) {
  if (!(sl.props || []).length) {
    const college = ['NCAAF', 'NCAAB'].includes(S.sport);
    return `<div class="empty"><b style="color:var(--text);font-size:18px;display:block;margin-bottom:8px">${college ? 'No player props for college' : 'No player props yet'}</b>
      ${college ? "Our college models price games, not players: spreads, totals and moneylines. You'll find them under Picks, Games and Parlays."
      : 'Player props for this slate post once the sportsbooks release them, usually the day of the game.'}</div>`;
  }
  const markets = ['All'].concat([...new Set(sl.props.map(p => p.market))].sort((a, b) => mktOrder(a) - mktOrder(b)));
  const chipRow = (opts, cur, key, prefix = '') => `<div class="chips">${opts.map(o => `<button class="chip ${o === cur ? 'on' : ''}" data-${key}="${esc(o)}">${esc((o === cur ? prefix : '') + o)}</button>`).join('')}</div>`;
  return `<input class="search" id="q" type="search" placeholder="Search player or team" value="${esc(S.q)}" autocomplete="off">
    ${chipRow(markets, S.market, 'market')}${chipRow(['All', 'Over', 'Under'], S.pside, 'pside')}${chipRow(['Probability', 'Edge', 'Hit L10'], S.sort, 'sort', 'Sort: ')}
    <div id="plist">${propList(sl)}</div>`;
}
function propList(sl) {
  const q = S.q.trim().toLowerCase();
  const shown = sl.props.filter(p => (!q || p.player.toLowerCase().includes(q) || (p.team || '').toLowerCase().includes(q)) &&
    (S.market === 'All' || p.market === S.market) && (S.pside === 'All' || (S.pside === 'Over' && p.side !== 'UNDER') || (S.pside === 'Under' && p.side === 'UNDER')))
    .sort((a, b) => { const k = p => S.sort === 'Edge' ? (p.edge ?? -1) : S.sort === 'Hit L10' ? ((p.hit || {}).L10 ?? -1) : (p.prob || 0); return k(b) - k(a); });
  return `<div class="info" style="margin:4px 16px">${shown.length} props</div>` + (shown.length ? shown.slice(0, 200).map(p => propRow(p)).join('') : empty('No props match.')) +
    (shown.length > 200 ? `<div class="info">Showing the top 200. Search or filter to narrow it down.</div>` : '');
}
function legLabel(l) {
  if (l.market === 'Anytime TD') return 'Anytime TD';
  if (['Moneyline', 'Spread', 'Total O/U'].includes(l.market)) return l.market + ' · ' + l.side;
  return `${l.market} ${sideLong(l.side)} ${ln(l.line)}`;
}
function ladderCard(l) {
  const snap = liveNow();
  let h = `<div class="card"><div class="row">${avatar(l.headshot, l.player)}<div class="grow"><div class="name" style="font-size:16px;font-weight:700">${esc(l.player)}</div>
    <div class="sub">${esc([l.market + ' ladder', l.team, startTime(l.start)].filter(Boolean).join(' · '))}</div></div>
    ${l.ev_units != null ? `<div class="prob"><b style="font-size:15px" class="${l.ev_units > 0 ? 'good' : ''}">${l.ev_units >= 0 ? '+' : ''}${u2(l.ev_units)}u</b><small>model expects</small></div>` : ''}</div><div class="div"></div>`;
  (l.rungs || []).forEach((r, i) => {
    const lv = liveLine(snap, l.player, l.team, l.market, 'OVER', r.line);
    h += `<div class="row" style="padding:4px 0"><div class="rank">${i + 1}</div><div class="grow"><div class="mkt" style="font-size:14px">Over ${ln(r.line)}  ${odds(r.odds)}</div>
      <div class="sub">${u2(r.stake)}u to win ${r.to_win != null ? u2(r.to_win) : '—'}u · model ${pct(r.prob)}${r.fair != null ? ' · fair ' + pct(r.fair) : ''}</div></div>${liveChip(lv, r.line)}</div>`;
  });
  if ((l.outcomes || []).length) {
    h += `<div class="small" style="font-weight:600;margin:8px 0 2px">How it can finish (model)</div>` + l.outcomes.map(o => `<div class="row small" style="padding:1px 0">
      <div class="grow muted">${({ none: 'Misses rung 1', 'rung 1': 'Rung 1 only', 'rungs 1-2': 'Rungs 1 and 2' })[o.label] || 'All three'}</div>
      <div style="width:44px">${pct(o.prob)}</div><div class="right" style="width:56px;font-weight:600;color:${o.units > 0 ? 'var(--green)' : 'var(--red)'}">${o.units > 0 ? '+' : ''}${u2(o.units)}u</div></div>`).join('') +
      `<div class="info" style="margin:4px 0 0">${u2(l.risk)}u risked in total. The rungs are the same stat, so a higher rung only hits if the lower ones do.</div>`;
  }
  return h + '</div>';
}
function parlaysScreen(sl) {
  const snap = liveNow(), byId = {}; (sl.props || []).forEach(p => byId[p.id] = p);
  let h = `<div class="card tap" data-act="openbuilder"><div class="row"><div class="grow"><b style="font-size:16px">🛠 Build my parlay</b><div class="small muted">Pick any teams or games, NBA and NFL together. We fill in 3-4 legs.</div></div><span class="muted" style="font-size:22px">›</span></div></div>`;
  if ((sl.ladders || []).length) h += sect('🪜 Ladder plays', 'One player, three Over lines on the same stat, staked 1u / 0.75u / 0.25u as the line climbs') + sl.ladders.map(ladderCard).join('') + sect('Parlays');
  if (!(sl.parlays || []).length) h += empty(S.slot !== 'All' ? `No parlays with every leg in the ${S.slot.toLowerCase()} window. Pick another time above.` : 'Parlays are built 60 minutes before the first game.');
  (sl.parlays || []).forEach(pl => {
    const lives = pl.legs.map(l => liveLine(snap, l.player, l.team, l.market, l.side, l.line));
    let status = '';
    if (lives.some(x => x && x.result !== 'PENDING')) {
      const hit = lives.filter(x => x && x.result === 'HIT').length, miss = lives.filter(x => x && x.result === 'MISS').length, lv = lives.filter(x => x && x.result === 'LIVE').length;
      status = `<div class="small" style="font-weight:700;margin-top:2px;color:${miss ? 'var(--red)' : hit === pl.legs.length ? 'var(--green)' : 'var(--mint)'}">${miss ? `✗ Busted · ${hit}/${pl.legs.length} hit` : hit === pl.legs.length ? '✓ Cashed!' : `Live · ${hit}/${pl.legs.length} hit · ${lv} in progress`}</div>`;
    }
    h += `<div class="card"><div class="row"><div class="grow" style="font-size:17px;font-weight:700">${esc(pl.title)}</div>${pill(odds(pl.odds), 'var(--blue)')}</div>${status}
      <div class="small" style="margin-top:6px"><span style="color:var(--mint);font-weight:600">Model ${pct(pl.prob)} to hit</span> <span class="muted">· ${pl.legs.length} leg${pl.legs.length === 1 ? '' : 's'}</span></div>
      ${pl.about ? `<div class="small muted" style="margin:4px 0 6px">${esc(clean(pl.about))}</div>` : ''}` +
      pl.legs.map((l, i) => { const lv = lives[i], has = l.prop_id && byId[l.prop_id];
        return `<div class="div"></div><div class="leg ${has ? 'tap' : ''}" ${has ? `data-prop="${esc(l.prop_id)}"` : ''}>${avatar(l.headshot, l.player, 'sm')}
        <div class="grow"><div class="name" style="font-size:14px">${esc(l.player + (l.team ? ' (' + l.team + ')' : ''))}</div><div class="mkt">${esc(legLabel(l))}</div>
        ${lv && lv.result !== 'PENDING' ? liveChip(lv, l.line) : l.why ? `<div class="legwhy">${esc(clean(l.why))}</div>` : ''}</div>
        <div class="right"><div class="small">${odds(l.odds)}</div><div class="small muted">${pct(l.prob)}</div></div></div>`; }).join('') + '</div>';
  });
  return h + `<div class="info" style="margin:16px">Combined probability multiplies the leg probabilities. Prices are the best available market prices when the parlay was built.</div>`;
}
function teamLine(logo, team, prob, score, ml, live) {
  return `<div class="row">${teamLogo(logo, team)}<div class="grow" style="font-weight:600;font-size:15px">${esc(team)}</div>
    ${score != null ? `<span class="${live ? 'score' : 'pscore'}">${Math.round(score)}</span>` : ''}${ml != null ? `<span class="small" style="margin-right:12px">${odds(ml)}</span>` : ''}
    <b class="${(prob || 0) >= 0.5 ? 'good' : ''}" style="font-size:15px">${pct(prob)}</b></div>`;
}
function gamesScreen(feed, sl) {
  const snap = liveNow();
  if (!(sl.games || []).length) return empty('No games on this slate.');
  return sl.games.slice().sort((a, b) => (a.start || '').localeCompare(b.start || '')).map(g => {
    const lg = gameByNames(snap, g.home, g.away), live = lg && lg.state !== 'pre', m = g.model || {}, L = g.lines || {};
    const sp = L.Spread, tot = L['Total O/U'], c = g.context;
    const ctxLine = c ? [c.venue, c.weather_text].filter(Boolean).join(' · ') : '';
    return `<div class="card tap" data-game="${esc(g.id)}"><div class="row"><div class="grow small" style="color:${lg && lg.state === 'in' ? 'var(--mint)' : 'var(--muted)'};font-weight:${lg && lg.state === 'in' ? 700 : 400}">${esc(live ? lg.detail : startTime(g.start))}</div><span class="small" style="color:var(--blue)">Details ›</span></div>
      <div style="height:6px"></div>${teamLine((feed.logos || {})[g.away], g.away, m.away_prob, live ? parseFloat(lg.awayScore) : m.away_score, (L.Moneyline || {}).away_price, live)}
      <div style="height:6px"></div>${teamLine((feed.logos || {})[g.home], g.home, m.home_prob, live ? parseFloat(lg.homeScore) : m.home_score, (L.Moneyline || {}).home_price, live)}
      <div class="div"></div><div class="small" style="display:flex;gap:16px;flex-wrap:wrap">
      ${sp && sp.home_line != null ? `<span>Spread ${esc(g.home)} ${sp.home_line > 0 ? '+' : ''}${ln(sp.home_line)}</span>` : ''}
      ${tot && tot.home_line != null ? `<span>Total ${ln(tot.home_line)}</span>` : ''}${m.total != null ? `<span style="color:var(--mint)">Model total ${f1(m.total)}</span>` : ''}</div>
      ${ctxLine ? `<div class="small muted" style="margin-top:6px">${esc(ctxLine)}</div>` : ''}
      ${c ? (c.headlines || []).filter(x => x.injury).slice(0, 2).map(x => `<div style="color:var(--amber);font-size:11px;margin-top:3px">• ${esc(x.headline)}</div>`).join('') : ''}</div>`;
  }).join('');
}

/* ---------- results ---------- */
const rate = (h, n) => n > 0 ? h / n : null;
const rateCol = v => v == null ? 'var(--muted)' : v >= 0.6 ? 'var(--green)' : v >= 0.5 ? 'var(--amber)' : 'var(--red)';
const unitsText = u => u == null ? '—' : (u >= 0 ? '+' : '') + u.toFixed(1) + 'u';
const margin = x => x.actual == null || x.line == null ? null : String(x.side || 'OVER').toUpperCase() === 'UNDER' ? x.line - x.actual : x.actual - x.line;
function recBar(h, n) { const v = rate(h, n) || 0; return `<div class="bar6" style="margin-top:8px"><i style="width:${v * 100}%;background:${rateCol(rate(h, n))}"></i></div>`; }
function legRow(x) {
  const [mark, col] = x.void ? ['○', 'var(--muted)'] : x.hit === true ? ['✓', 'var(--green)'] : x.hit === false ? ['✗', 'var(--red)'] : ['–', 'var(--muted)'];
  const side = x.side || 'OVER';
  const lbl = (/^(Over |Under |\+|-)/.test(side) || side === 'Win') ? `${x.market || ''} · ${side}` : `${x.market || ''} · ${sideLong(side)} ${ln(x.line)}`;
  const mg = margin(x);
  return `<div class="row" style="margin-top:8px"><b style="color:${col};width:18px;font-size:16px">${mark}</b>${avatar(x.headshot, x.player || '?', 'xs')}
    <div class="grow"><div class="name" style="font-size:14px">${esc(x.player || '—')}</div><div class="sub">${esc(lbl + (x.odds != null ? '  (' + odds(x.odds) + ')' : '') + (x.stake != null ? ' · ' + u2(x.stake) + 'u' : ''))}</div></div>
    <div class="right"><b style="color:${col};font-size:${x.void ? 12 : 15}px">${x.void ? 'VOID' : x.actual != null ? num(x.actual) : 'DNP'}</b>
    <div class="small muted">${x.void ? 'did not play' : mg != null ? (mg > 0 ? '+' : '') + num(mg) : ''}</div></div></div>`;
}
function resultsScreen(feed) {
  const R = feed.results || {}, days = R.days_v2 || [];
  if (!days.length) return legacyResults(R);
  const st = S.res;
  if (st.sport !== feed.sport) Object.assign(st, { sport: feed.sport, date: days[0].date, kind: 'all', market: null, side: null, open: {} });
  const day = days.find(d => d.date === st.date) || days[0];
  const present = new Set(day.sections.map(s => s.kind === 'all' ? 'props' : s.kind));
  const markets = [...new Set(day.sections.filter(s => s.kind === 'top10' || s.kind === 'picks').map(s => s.market).filter(Boolean))];
  const sides = [...new Set(day.sections.filter(s => s.kind === 'top10').map(s => s.side).filter(Boolean))];
  const chip = (t, on, attr) => `<button class="chip ${on ? 'on' : ''}" ${attr}>${esc(t)}</button>`;
  let h = '';
  if (R.records && (R.records.groups || []).length) h += recordsCard(R.records);
  h += `<div class="chips">${days.map(d => chip(dayLabel(d.date), d.date === day.date, `data-rdate="${d.date}"`)).join('')}</div>`;
  const groups = [['top10', 'Top 10'], ['parlay', 'Parlays'], ['ladder', 'Ladders'], ['picks', 'Model picks'], ['games', 'Games']];
  h += `<div class="card"><b style="font-size:16px">${esc(dayLabel(day.date))} results</b><div class="statgrid">` + groups.map(([k, label]) => {
    const ss = day.sections.filter(s => s.kind === k); if (!ss.length) return '';
    const [hh, n] = k === 'parlay' ? [ss.filter(s => s.hit === true).length, ss.filter(s => s.hit != null).length]
      : k === 'ladder' ? [ss.filter(s => (s.units || 0) > 0).length, ss.filter(s => s.units != null).length]
      : [ss.reduce((a, s) => a + s.hits, 0), ss.reduce((a, s) => a + s.n, 0)];
    const subt = k === 'parlay' ? 'cashed' : k === 'ladder' ? unitsText(ss.map(s => s.units).filter(x => x != null).reduce((a, b) => a + b, 0)) : pct(rate(hh, n));
    return `<div class="tap" data-rkind="${k}"><small>${label}</small><b style="color:${rateCol(rate(hh, n))}">${hh}/${n}</b><small>${subt}</small></div>`;
  }).join('') + '</div></div>';
  const KINDS = [['all', 'Overview'], ['top10', 'Top 10'], ['parlay', 'Parlays'], ['ladder', 'Ladders'], ['picks', 'Model picks'], ['games', 'Games'], ['props', 'All props']];
  h += `<div class="chips">${KINDS.filter(([k]) => k === 'all' || present.has(k)).map(([k, l]) => chip(l, st.kind === k, `data-rkind="${k}"`)).join('')}</div>`;
  if (['top10', 'picks'].includes(st.kind) && markets.length > 1) h += `<div class="chips">${chip('All markets', st.market == null, 'data-rmarket=""')}${markets.map(m => chip(m, st.market === m, `data-rmarket="${esc(m)}"`)).join('')}</div>`;
  if (st.kind === 'top10' && sides.length > 1) h += `<div class="chips">${chip('Overs & Unders', st.side == null, 'data-rside=""')}${sides.map(s => chip(sideLong(s) + 's', st.side === s, `data-rside="${s}"`)).join('')}</div>`;
  h += `<div class="chips">${['All', 'Hits', 'Misses'].map(s => chip(s, st.show === s, `data-rshow="${s}"`)).join('')}<span style="width:8px;flex:none"></span>${[['Model', 'Model order'], ['Margin', 'Biggest margin'], ['Player', 'Player A–Z']].map(([k, l]) => chip(l, st.sort === k, `data-rsort="${k}"`)).join('')}</div>`;
  const visible = day.sections.filter(s => {
    const k = s.kind === 'all' ? 'props' : s.kind;
    return (st.kind === 'all' ? k !== 'props' : k === st.kind) && (st.market == null || !['top10', 'picks'].includes(s.kind) || s.market == null || s.market === st.market) &&
      (st.side == null || s.kind !== 'top10' || s.side === st.side);
  });
  if (!visible.length) h += empty('No results in this view.');
  const shape = rows => {
    let r = rows || [];
    if (st.show === 'Hits') r = r.filter(x => x.hit === true); if (st.show === 'Misses') r = r.filter(x => x.hit === false);
    if (st.sort === 'Margin') r = r.slice().sort((a, b) => Math.abs(margin(b) || 0) - Math.abs(margin(a) || 0));
    if (st.sort === 'Player') r = r.slice().sort((a, b) => (a.player || '').localeCompare(b.player || ''));
    return r;
  };
  visible.forEach(s => {
    if (s.kind === 'games') {
      h += `<div class="card"><div class="row"><div class="grow" style="font-weight:600">${esc(s.title)}</div><b style="color:${rateCol(rate(s.hits, s.n))}">${s.hits}/${s.n}</b></div>` +
        (s.games || []).map(g => { const bits = [g.model_result && 'Winner ' + (g.model_result === 'WIN' ? '✓' : '✗'), g.model_ats && 'Spread ' + (g.model_ats === 'WIN' ? '✓' : g.model_ats === 'LOSS' ? '✗' : g.model_ats),
          g.model_ou && 'Total ' + (g.model_ou === 'WIN' ? '✓' : g.model_ou === 'LOSS' ? '✗' : g.model_ou), g.predicted_total != null && 'model total ' + f1(g.predicted_total)].filter(Boolean);
          return `<div style="margin-top:8px"><div style="font-weight:600;font-size:14px">${esc(g.away)} ${g.away_score != null ? Math.round(g.away_score) : ''} @ ${esc(g.home)} ${g.home_score != null ? Math.round(g.home_score) : ''}</div><div class="sub">${esc(bits.join(' · '))}</div></div>`; }).join('') + '</div>';
      return;
    }
    const key = st.date + '|' + s.id, open = st.open[key] != null ? st.open[key] : (s.kind === 'parlay' || st.kind === 'props' || st.market != null);
    let right;
    if (s.kind === 'ladder') right = s.units == null ? pill('PENDING', 'var(--surface2)', 'var(--muted)') : pill((s.units > 0 ? '+' : '') + s.units.toFixed(2) + 'u', s.units > 0 ? 'var(--green)' : s.units < 0 ? 'var(--red)' : 'var(--surface2)', s.units === 0 ? 'var(--muted)' : 'var(--bg)');
    else if (s.kind === 'parlay') right = s.void ? pill('VOID', 'var(--surface2)', 'var(--muted)') : s.hit === true ? pill('HIT', 'var(--green)', 'var(--bg)') : s.hit === false ? pill('MISS', 'var(--red)', 'var(--bg)') : pill('PENDING', 'var(--surface2)', 'var(--muted)');
    else right = `<div class="right"><b style="font-size:16px;color:${rateCol(rate(s.hits, s.n))}">${s.hits}/${s.n}</b><div class="small muted">${pct(rate(s.hits, s.n))}${s.voids ? ' · ' + s.voids + ' void' : ''}</div></div>`;
    let subl = '';
    if (s.kind === 'ladder') subl = [s.player, s.market, `${s.hits}/${(s.rows || []).length} rungs`].filter(Boolean).join(' · ');
    if (s.kind === 'parlay') { const price = s.odds != null ? (s.voids > 0 && s.odds_settled != null ? odds(s.odds) + ' → ' + odds(s.odds_settled) : odds(s.odds)) : null;
      subl = [price, s.voids > 0 ? `${s.hits}/${s.rows.length - s.voids} legs · ${s.voids} void` : `${s.hits}/${(s.rows || []).length} legs`].filter(Boolean).join(' · '); }
    const rows = shape(s.rows);
    h += `<div class="card tap" data-ropen="${esc(key)}"><div class="row"><div class="grow"><div style="font-weight:600">${esc(s.title)}</div>${subl ? `<div class="sub">${esc(subl)}</div>` : ''}</div>${right}<span class="muted">&nbsp;${open ? '▴' : '▾'}</span></div>
      ${s.kind !== 'parlay' && s.kind !== 'ladder' && s.n > 0 ? recBar(s.hits, s.n) : ''}
      ${open ? (rows.length ? rows.map(legRow).join('') : '<div class="small muted" style="margin-top:8px">Nothing matches this filter.</div>') : ''}</div>`;
  });
  return h;
}
function recordsCard(rec) {
  const st = S.res, P = { Yesterday: 'yesterday', 'Last 30 days': 'last30', Season: 'season' };
  let h = `<div class="card tap" data-rrec="1"><div class="row"><div class="grow"><b style="font-size:16px">📊 Track record</b><div class="sub">Since ${rec.since ? esc(dayLabel(rec.since)) : '—'} · ${rec.days} graded day${rec.days === 1 ? '' : 's'} · every pick counts</div></div><span class="muted">${st.recOpen ? '▴' : '▾'}</span></div><div class="statgrid">` +
    rec.groups.map(g => { const hh = g.rows.reduce((a, r) => a + r.season.h, 0), n = g.rows.reduce((a, r) => a + r.season.n, 0);
      const us = g.rows.map(r => r.season.units).filter(x => x != null), u = us.length ? us.reduce((a, b) => a + b, 0) : null;
      return `<div><small>${esc(g.name)}</small><b style="color:${rateCol(rate(hh, n))}">${hh}/${n}</b><small style="color:${(u || 0) >= 0 ? 'var(--green)' : 'var(--red)'}">${[pct(rate(hh, n)), u != null ? unitsText(u) : null].filter(Boolean).join(' · ')}</small></div>`; }).join('') + '</div>';
  if (st.recOpen) {
    h += `<div class="chips" style="padding:12px 0 0">${Object.keys(P).map(p => `<button class="chip ${st.period === p ? 'on' : ''}" data-rper="${p}">${p}</button>`).join('')}</div>`;
    rec.groups.forEach(g => {
      h += `<div style="font-weight:700;font-size:14px;margin:14px 0 2px">${esc(g.name)}</div><div class="row small muted" style="font-size:10px"><div style="flex:1.9"></div><div style="flex:.8">Record</div><div style="flex:.6">Hit %</div><div style="flex:.7">Units</div></div>`;
      g.rows.forEach(r => { const t = r[P[st.period]]; if (!t || (t.n === 0 && st.period !== 'Season')) return;
        h += `<div class="row small" style="padding:5px 0"><div style="flex:1.9;min-width:0"><div class="name" style="font-size:13px;font-weight:400">${esc(r.label.replace(/^Top 10 · /, ''))}</div>${t.breakeven != null ? `<div class="muted" style="font-size:10px">break-even ${pct(t.breakeven)}</div>` : ''}</div>
          <div style="flex:.8;font-weight:600">${t.h}/${t.n}</div><div style="flex:.6;color:${rateCol(rate(t.h, t.n))}">${pct(rate(t.h, t.n))}</div><div style="flex:.7;font-weight:600;color:${t.units == null ? 'var(--muted)' : t.units >= 0 ? 'var(--green)' : 'var(--red)'}">${unitsText(t.units)}</div></div>`; });
    });
    h += `<div class="info" style="margin:10px 0 0">${esc(rec.note || '')}</div><div class="info" style="margin:4px 0 0">Hit % alone can mislead: a +800 parlay that hits 15% makes money, a −110 pick that hits 50% loses a little. Break-even is the hit rate the prices needed.</div>`;
  }
  return h + '</div>';
}
function legacyResults(R) {
  if (!(R.days || []).length && !(R.games || []).length && !(R.parlays || []).length) return empty('Results appear the morning after games are graded.');
  let h = (R.days || []).length ? sect('Graded picks', 'Every published main-line prop, by game date') : '';
  (R.days || []).forEach(d => { h += `<div class="card"><div class="row"><div class="grow" style="font-weight:600">${esc(dayLabel(d.date))}</div><b>${d.hits}/${d.picks}</b><span style="color:var(--mint)">&nbsp;${pct(rate(d.hits, d.picks))}</span></div></div>`; });
  return h;
}

/* ---------- notices ---------- */
function gameDayNotice(feed, shown) {
  const sum = ((S.index || {}).sports || {})[S.sport] || {}, today = localISO(new Date());
  const tslate = (feed.slates || []).find(s => s.date === today), tg = sum.today && sum.today.date === today ? sum.today : null, next = sum.next;
  const nextText = next && next.date ? `Next: ${dayLabel(next.date)} · ${next.games} game${next.games === 1 ? '' : 's'}` + (next.first ? ' · first ' + startTime(next.first).split(' ').slice(1).join(' ') : '') : null;
  const showing = shown ? (shown < today ? `Showing the last slate (${dayLabel(shown) === 'Yesterday' ? 'yesterday' : dayLabel(shown)}), already played.` : shown > today ? `Picks below are for ${dayLabel(shown) === 'Tomorrow' ? 'tomorrow' : dayLabel(shown)}.` : null) : null;
  let t, lines, cls;
  if (!tslate && (!tg || tg.games === 0) && sum.today) { t = `No ${S.sport} games today`; lines = [nextText, showing]; cls = 'n-blue'; }
  else if (!tslate && tg && tg.games > 0) { t = `Today's ${S.sport} picks aren't out yet`; lines = [`${tg.games} games today. Picks publish about an hour before the first game` + (tg.first ? ` (${startTime(tg.first).split(' ').slice(1).join(' ')})` : '') + '.', showing]; cls = 'n-amber'; }
  else if (tslate && tg && tslate.games.length < tg.games) { const more = tg.games - tslate.games.length; t = ''; lines = [`${more} more ${S.sport} game${more === 1 ? '' : 's'} today. Their picks are added about an hour before tip-off.`]; cls = 'n-muted'; }
  else return '';
  return `<div class="notice ${cls}">${t ? `<b>${esc(t)}</b>` : ''}${lines.filter(Boolean).map(l => `<div>${esc(l)}</div>`).join('')}</div>`;
}
const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const standalone = () => window.navigator.standalone === true || window.matchMedia('(display-mode: standalone)').matches;
function installHint() {
  if (S.installHidden || standalone() || !isIOS()) return '';
  return `<div class="install"><span style="font-size:22px">📲</span><div><b>Add DailyPropHub to your Home Screen</b><div class="muted">Tap <b style="color:var(--text)">Share</b> <span style="font-size:15px">⬆︎</span> then <b style="color:var(--text)">Add to Home Screen</b>.</div></div><button class="x" data-act="hideinstall" aria-label="Dismiss">✕</button></div>`;
}

/* ---------- sheets ---------- */
function findProp(id, sport) {
  for (const s of [sport || S.sport].concat(SPORTS)) {
    for (const sl of ((S.feeds[s] || {}).slates || [])) { const p = (sl.props || []).find(x => x.id === id); if (p) return [p, sl, s]; }
  }
  return [null, null, null];
}
function propSheet(id, selId, sport) {
  const [p0, sl, sp] = findProp(id, sport); if (!p0) return '';
  const snap = S.live[sp + '|' + sl.date];
  const day = (sl.props || []).filter(x => x.player === p0.player).sort((a, b) => mktOrder(a.market) - mktOrder(b.market) || (a.line || 0) - (b.line || 0));
  const p = day.find(x => x.id === selId) || p0;
  const live = liveLine(snap, p.player, p.team, p.market, p.side, p.line);
  const track = ((S.feeds[sp] || {}).track || {})[trackKey(p)];
  const bio = [p.height, p.weight, p.role && (p.starts ? `${p.role} (${p.starts})` : p.role)].filter(Boolean);
  const full = p.market_key === 'anytime_td' ? 'Anytime TD' : `${p.market} ${sideLong(p.side)} ${ln(p.line)}`;
  let h = `<button class="close" data-act="close" aria-label="Close">✕</button><div class="row" style="clear:none">${avatar(p.headshot, p.player, 'lg')}<div class="grow">
    <div style="font-size:20px;font-weight:700">${esc(p.player)}</div><div class="sub" style="font-size:13px">${esc([p.pos, p.team, p.opp && 'vs ' + p.opp, startTime(p.start)].filter(Boolean).join(' · '))}</div>
    ${bio.length ? `<div class="sub">${esc(bio.join(' · '))}</div>` : ''}</div></div>
    <div class="row" style="margin-top:10px;gap:8px"><b style="font-size:18px">${esc(p.market_key === 'anytime_td' ? 'Anytime TD' : p.market + ' ' + ln(p.line))}</b>
    ${pill(sideLong(p.side), String(p.side).toUpperCase() === 'UNDER' ? 'var(--under)' : 'var(--over)')}<span class="muted small">${odds(p.odds)}</span></div>
    ${live && live.result !== 'PENDING' ? liveChip(live, p.line) : ''}${sp === 'NBA' ? foulBadgeFor(snap, p.player, p.side) : ''}
    <div style="margin-top:10px"><button class="btn2 ${inSlip(p.id) ? 'on' : ''}" data-slip="${esc(p.id)}" data-ssport="${sp}">${inSlip(p.id) ? '✓ In parlay' : '+ Add to parlay'}</button></div>`;
  if (day.length > 1) {
    h += `<h3>All of ${esc(p.player.split(' ')[0])}'s props today (${day.length})</h3><div class="small muted">Tap one to see its details below</div><div class="card">` +
      day.map(q => { const lv = liveLine(snap, q.player, q.team, q.market, q.side, q.line);
        return `<div class="dayrow ${q.id === p.id ? 'on' : ''}" data-sel="${esc(q.id)}" data-of="${esc(id)}" data-psport="${sp}"><div class="grow"><div class="t" style="font-size:14px;font-weight:600">${esc(propLabel(q))}</div>
        <div class="sub" style="font-size:11px">${esc([odds(q.odds), (q.hit || {}).L10 != null && 'L10 ' + pct(q.hit.L10), lv && lv.result !== 'PENDING' && ((lv.state === 'post' ? 'final ' : 'now ') + Math.round(lv.value))].filter(Boolean).join(' · '))}</div></div>
        ${edgeChip(q.edge)}<b style="font-size:16px;width:46px;text-align:right" class="${(q.prob || 0) >= 0.55 ? 'good' : ''}">${pct(q.prob)}</b></div>`; }).join('') + '</div>';
  }
  h += `${day.length > 1 ? `<h3>Details · ${esc(full)}</h3>` : '<div style="height:12px"></div>'}<div class="card">
    <div class="kv"><span>Model probability</span><span style="color:var(--mint)">${pct(p.prob)}</span></div>
    <div class="bar6" style="margin:4px 0"><i style="width:${(p.prob || 0) * 100}%;background:${(p.prob || 0) >= 0.55 ? 'var(--green)' : (p.prob || 0) >= 0.45 ? 'var(--blue)' : 'var(--red)'}"></i></div>`;
  if (p.edge != null) { const e = Math.round(p.edge * 100);
    h += `<div class="kv"><span>Edge vs no-vig market</span><span style="color:${p.edge >= 0 ? 'var(--green)' : 'var(--red)'}">${p.edge >= 0 ? '+' : ''}${pct(p.edge)}</span></div>
    <div class="info" style="margin:0 0 4px">ⓘ Edge = our probability minus the sportsbook's fair probability (the price with the bookmaker's cut removed). ${e >= 0 ? '+' : ''}${e}% means we think this hits ${Math.abs(e)} points ${e >= 0 ? 'more' : 'less'} often than the price implies. Positive edges are where long-run value comes from; a single pick can still miss.</div>`; }
  if (p.projection_median != null) {
    h += `<div class="kv"><span>Typical game</span><span>${f1(p.projection_median)}</span></div>${p.projection != null ? `<div class="kv"><span>Average projection</span><span>${f1(p.projection)}</span></div>` : ''}
    <div class="info" style="margin:0 0 4px">ⓘ Typical game is the middle outcome: half of games land above it. The average is higher because a few big games pull it up.</div>`;
  } else if (p.projection != null) h += `<div class="kv"><span>Projection</span><span>${f1(p.projection)}</span></div>`;
  if (p.avg_l5 != null) h += `<div class="kv"><span>Last 5 average</span><span>${f1(p.avg_l5)}</span></div>`;
  if (p.avg_l10 != null) h += `<div class="kv"><span>Last 10 average</span><span>${f1(p.avg_l10)}</span></div>`;
  if (p.move && p.move.text) h += `<div class="kv"><span>Line movement today</span><span style="color:${p.move.dir === 'toward' ? 'var(--green)' : p.move.dir === 'away' ? 'var(--red)' : 'var(--text)'}">${esc(p.move.text)}</span></div>`;
  if (track && track.n >= 20) h += `<div class="kv"><span>Model's ${esc(p.market)} ${sideLong(p.side)} picks</span><span>${pct(track.hit)} hit (${track.n}, ${esc(track.source || '')})</span></div>`;
  h += '</div>';
  const wins = [['L3', 'Last 3'], ['L5', 'Last 5'], ['L10', 'Last 10'], ['L15', 'Last 15'], ['L20', 'Last 20'], ['SZN', 'This season']].filter(([k]) => (p.hit || {})[k] != null);
  if (wins.length || p.last5) {
    h += `<h3>Hit rate · ${sideLong(p.side)} ${ln(p.line)}</h3><div class="card">` + wins.map(([k, label]) => { const v = p.hit[k];
      return `<div class="row" style="padding:4px 0"><div class="small muted" style="width:130px">${label}${k === 'SZN' && p.hit_season_games != null ? ` (${Math.round(p.hit_season_games)} gp)` : ''}</div>
      <div class="bar6"><i style="width:${v * 100}%;background:${v >= 0.55 ? 'var(--green)' : v >= 0.45 ? 'var(--blue)' : 'var(--red)'}"></i></div><b class="small" style="width:44px;text-align:right">${pct(v)}</b></div>`; }).join('') +
      (p.last5 ? `<div class="kv"><span>Last 5 games (newest first)</span><span>${esc(p.last5)}</span></div>` : '') + '</div>';
  }
  if (p.why) h += `<h3>Why</h3><div class="card small" style="font-size:13px">${esc(clean(p.why))}</div>`;
  if (p.injury && p.injury.toLowerCase() !== 'active') h += `<div style="color:var(--amber);font-size:13px;margin-top:12px">Injury report: ${esc(p.injury)}</div>`;
  if (p.news) h += `<h3>Latest news</h3><div class="card" style="font-size:13px">${esc(p.news)}${p.news_url ? `<div style="margin-top:4px"><a href="${esc(p.news_url)}" target="_blank" rel="noopener" style="color:var(--mint);font-size:12px;text-decoration:none">Read article ›</a></div>` : ''}</div>`;
  return h + `<div class="info" style="margin:16px 0 0">Model probabilities are estimates, not guarantees. Lines and prices change throughout the day.</div>`;
}
function gameSheet(gid) {
  const feed = S.feeds[S.sport], sl = currentSlate(); if (!sl) return '';
  const g = (sl.games || []).find(x => x.id === gid); if (!g) return '';
  const m = g.model || {}, lg = gameByNames(liveNow(), g.home, g.away), live = lg && lg.state !== 'pre';
  let h = `<button class="close" data-act="close" aria-label="Close">✕</button><div style="font-size:18px;font-weight:700">${esc(g.away)} @ ${esc(g.home)}</div><div class="sub">${esc(live ? lg.detail : startTime(g.start))}</div>
    <div class="card">${teamLine((feed.logos || {})[g.away], g.away, m.away_prob, live ? parseFloat(lg.awayScore) : m.away_score, ((g.lines || {}).Moneyline || {}).away_price, live)}<div style="height:8px"></div>
    ${teamLine((feed.logos || {})[g.home], g.home, m.home_prob, live ? parseFloat(lg.homeScore) : m.home_score, ((g.lines || {}).Moneyline || {}).home_price, live)}</div>
    <h3>Model</h3><div class="card">`;
  if (m.home_prob != null) h += `<div class="kv"><span>Win chance</span><span>${esc(g.away)} ${pct(m.away_prob)} · ${esc(g.home)} ${pct(m.home_prob)}</span></div>`;
  if (m.away_score != null && m.home_score != null) h += `<div class="kv"><span>Projected score</span><span>${esc(g.away)} ${Math.round(m.away_score)} – ${esc(g.home)} ${Math.round(m.home_score)}</span></div>`;
  if (m.home_margin != null) h += `<div class="kv"><span>Projected margin</span><span>${esc(m.home_margin >= 0 ? g.home : g.away)} by ${f1(Math.abs(m.home_margin))}</span></div>`;
  if (m.total != null) h += `<div class="kv"><span>Model total</span><span style="color:var(--mint)">${f1(m.total)}</span></div>`;
  const sp = (g.lines || {}).Spread, tot = (g.lines || {})['Total O/U'];
  if (sp && sp.home_line != null) h += `<div class="kv"><span>Market spread</span><span>${esc(g.home)} ${sp.home_line > 0 ? '+' : ''}${ln(sp.home_line)} (${odds(sp.home_price)})</span></div>`;
  if (tot && tot.home_line != null) h += `<div class="kv"><span>Market total</span><span>${ln(tot.home_line)}</span></div>`;
  h += '</div>';
  const gp = (sl.game_picks || []).filter(x => x.game_id === gid);
  if (gp.length) h += `<h3>Model's game picks</h3><div class="card">` + gp.map(p => `<div class="kv"><span>${esc(p.market)}: <b style="color:var(--mint)">${esc(p.market === 'Moneyline' ? p.pick + ' ML' : p.pick)}</b> ${odds(p.odds)}</span><span>${pct(p.prob)}${p.edge != null ? ` · ${p.edge >= 0 ? '+' : ''}${pct(p.edge)} edge` : ''}</span></div>`).join('') + '</div>';
  const c = g.context;
  if (c && ((c.headlines || []).length || c.venue || c.weather_text)) h += `<h3>Game notes</h3><div class="card small">${[c.venue, c.weather_text].filter(Boolean).map(x => `<div>${esc(x)}</div>`).join('')}${(c.headlines || []).slice(0, 5).map(x => `<div style="margin-top:4px;color:${x.injury ? 'var(--amber)' : 'var(--text)'}">• ${esc(x.headline)}</div>`).join('')}</div>`;
  const props = (sl.props || []).filter(p => p.game_id === gid && pickable(p)).sort((a, b) => (b.prob || 0) - (a.prob || 0)).slice(0, 12);
  if (props.length) h += `<h3>Most likely props in this game</h3>` + props.map(p => propRow(p)).join('');
  return h;
}

/* ---------- render ---------- */
const $ = s => document.querySelector(s);
function consentView() {
  return `<div class="consent"><img src="icons/icon-192.png" alt="DailyPropHub"><h1>Welcome to DailyPropHub</h1><div class="muted">Before you start, please read and agree to the following.</div>
    <div class="box">${[['📊', 'DailyPropHub publishes model-based sports predictions and analysis for information and entertainment.'],
      ['🎯', "Probabilities are estimates, not guarantees. Past results don't predict future ones."], ['🚫', "We don't accept bets, handle money, or link to sportsbooks."],
      ['⚖️', "You're responsible for following the laws where you live, including any age limits for sports betting."], ['📞', 'If you or someone you know has a gambling problem, call 1-800-GAMBLER.']]
      .map(([i, t]) => `<div><span style="width:28px;flex:none">${i}</span><span>${t}</span></div>`).join('')}</div>
    <label><input type="checkbox" id="c-age"> <span>I am 21 years of age or older.</span></label>
    <label><input type="checkbox" id="c-terms"> <span>I agree to the <a href="/terms/" target="_blank">Terms of Use</a> and <a href="/privacy/" target="_blank">Privacy Policy</a>.</span></label>
    <button class="btn" id="c-go" disabled style="margin-top:18px">Agree &amp; continue</button></div>`;
}
let lastHeaderKey = '';
function render(liveOnly) {
  const app = $('#app');
  if (!S.consent) { app.innerHTML = consentView(); bindConsent(); return; }
  if (!$('#main')) {
    app.innerHTML = `<div class="top" id="top"></div><main id="main"></main><nav class="tabs"><div id="slipbar"></div><div class="in" id="tabs"></div></nav><div id="sheet"></div>`;
  }
  const feed = S.feeds[S.sport], full = currentSlate();
  // header
  const sums = (S.index || {}).sports || {};
  const sportChips = SPORTS.filter(s => sums[s] || S.feeds[s]).map(s => {
    const n = sums[s] && sums[s].today ? sums[s].today.games : (sums[s] || {}).games;
    return `<button class="chip sport ${S.sport === s ? 'on' : ''}" data-sport="${s}">${EMOJI[s]} ${s}${n ? ` <span class="n">· ${n}</span>` : ''}</button>`;
  }).join('') || SPORTS.map(s => `<button class="chip sport ${S.sport === s ? 'on' : ''}" data-sport="${s}">${EMOJI[s]} ${s}</button>`).join('');
  let extra = '';
  if (feed && (feed.slates || []).length > 1) extra += `<div class="chips">${feed.slates.map((s, i) => `<button class="chip ${(S.slateIdx[S.sport] || 0) === i ? 'on' : ''}" data-slate="${i}">${esc(dayLabel(s.date))}</button>`).join('')}</div>`;
  if (full && S.tab !== 'results') {
    const present = new Set((full.games || []).map(g => g.start).concat((full.props || []).map(p => p.start)).map(timeSlot).filter(Boolean));
    if (present.size > 1 || S.slot !== 'All') {
      const opts = ['All'].concat(['Early', 'Afternoon', 'Night'].filter(s => present.has(s) || s === S.slot));
      extra += `<div class="chips">${opts.map(o => `<button class="chip ${S.slot === o ? 'on' : ''}" data-slot="${o}">${SLOT_LABEL[o]}</button>`).join('')}</div>`;
    }
  }
  const headerKey = [S.sport, S.tab, S.slot, S.slateIdx[S.sport], S.loading, Object.keys(sums).join(), feed && feed.generated_at, S.installHidden].join('|');
  if (!liveOnly || headerKey !== lastHeaderKey) {
    $('#top').innerHTML = `<div class="bar"><img src="icons/icon-192.png" alt=""><h1>DailyPropHub</h1><button class="iconbtn" data-act="alerts" aria-label="Alerts">🔔</button><button class="iconbtn ${S.loading ? 'spin' : ''}" data-act="refresh" aria-label="Refresh">↻</button></div>
      <div class="chips">${sportChips}</div>${extra}${installHint()}${feed && S.tab !== 'results' ? gameDayNotice(feed, full && full.date) : ''}`;
    $('#tabs').innerHTML = TABS.map(([k, l, ic]) => `<button class="${S.tab === k ? 'on' : ''}" data-tab="${k}"><span class="ic">${ic}</span>${l}</button>`).join('');
    lastHeaderKey = headerKey;
  }
  $('#slipbar').innerHTML = slipBar();
  // body
  let body;
  if (!feed && S.error) body = empty(S.error);
  else if (!feed) body = `<div class="empty">Loading…</div>`;
  else if (!(feed.slates || []).length && S.tab !== 'results') body = empty(`No ${S.sport} games scheduled.`);
  else if (S.tab === 'results') body = resultsScreen(feed);
  else {
    const sl = byTime(full, S.slot);
    if (S.slot !== 'All' && !sl.games.length && !sl.props.length && !sl.game_picks.length) body = empty(`No ${S.slot.toLowerCase()} games on this day. Pick another time above.`);
    else body = S.tab === 'picks' ? picksScreen(sl) : S.tab === 'props' ? propsScreen(sl) : S.tab === 'parlays' ? parlaysScreen(sl) : gamesScreen(feed, sl);
  }
  const main = $('#main');
  if (liveOnly && S.tab === 'props' && $('#plist')) { const sl = byTime(full, S.slot); $('#plist').innerHTML = propList(sl); }
  else main.innerHTML = body + `<div class="info" style="text-align:center;margin:18px 16px 8px">For information and entertainment. 21+. Gambling problem? Call 1-800-GAMBLER.</div>`;
  const q = $('#q'); if (q) q.oninput = () => { S.q = q.value; $('#plist').innerHTML = propList(byTime(currentSlate(), S.slot)); };
  renderSheet();
}
function renderSheet(keep) {
  const el = $('#sheet'); if (!el) return;
  if (!S.sheet) { el.innerHTML = ''; document.body.style.overflow = ''; return; }
  const t = S.sheet.type;
  const inner = t === 'prop' ? propSheet(S.sheet.id, S.sheet.sel, S.sheet.sport) : t === 'game' ? gameSheet(S.sheet.id) : t === 'slip' ? slipSheet()
    : t === 'builder' ? builderSheet() : t === 'alerts' ? alertsSheet() : '';
  if (!inner) { S.sheet = null; el.innerHTML = ''; return; }
  const prev = $('.sheet'), top = prev ? prev.scrollTop : 0;
  el.innerHTML = `<div class="scrim" data-act="scrim"><div class="sheet" role="dialog"><div class="grab"></div>${inner}</div></div>`;
  if (prev && (S.sheet.keep || keep)) $('.sheet').scrollTop = top;
  document.body.style.overflow = 'hidden';
}
function bindConsent() {
  const a = $('#c-age'), t = $('#c-terms'), go = $('#c-go');
  const upd = () => { go.disabled = !(a.checked && t.checked); };
  a.onchange = upd; t.onchange = upd;
  go.onclick = () => { store.set('consent', CONSENT_VERSION); store.set('consent_at', Date.now()); S.consent = true; track('consent_accept'); render(); refresh(); trackOpen(); };
}
function toast(t) { const d = document.createElement('div'); d.className = 'toast'; d.textContent = t; document.body.appendChild(d); setTimeout(() => d.remove(), 2600); }

/* ---------- events ---------- */
document.addEventListener('click', e => {
  const el = e.target.closest('[data-slip],[data-swap],[data-usebuilt],[data-bn],[data-bstyle],[data-bsides],[data-bmode],[data-bopt],[data-alsport],[data-rmparlay],[data-shareparlay],[data-act],[data-sport],[data-tab],[data-slot],[data-slate],[data-side],[data-market],[data-pside],[data-sort],[data-prop],[data-game],[data-sel],[data-rdate],[data-rkind],[data-rmarket],[data-rside],[data-rshow],[data-rsort],[data-ropen],[data-rrec],[data-rper]');
  if (!el) return;
  const d = el.dataset;
  if (d.act === 'scrim') { if (e.target === el) { S.sheet = null; renderSheet(); } return; }
  if (d.act === 'close') { S.sheet = null; renderSheet(); return; }
  if (d.act === 'refresh') { refresh(true); track('refresh'); return; }
  if (d.slip) { toggleSlip(d.slip, d.ssport || S.sport); render(true); renderSheet(true); return; }
  if (d.act === 'openslip') { S.sheet = { type: 'slip' }; track('slip_open', { legs: S.slip.length }); renderSheet(); return; }
  if (d.act === 'saveslip') { saveSlipAsParlay(); S.sheet = null; S.tab = 'picks'; render(); toast('Saved to My parlays on Picks — tracking it live'); window.scrollTo(0, 0); return; }
  if (d.act === 'clearslip') { S.slip = []; saveSlip(); render(true); renderSheet(true); return; }
  if (d.act === 'shareslip') { const legs = slipLegs(), dd = legs.filter(l => l.prop.odds != null).reduce((a, l) => a * dec(l.prop.odds), 1);
    shareText(`My ${legs.length}-leg parlay`, legs.map(l => `• ${l.prop.player} — ${legText(l.prop.market, l.prop.side, l.prop.line)} (${odds(l.prop.odds)})`), `${odds(american(dd))} · model ${pct(legs.reduce((a, l) => a * (l.prop.prob || 0), 1))} to hit`); track('share', { what: 'slip' }); return; }
  if (d.shareparlay) { const p = S.saved.find(x => x.id === d.shareparlay); if (p) { const s = pstatus(p); shareText(ptitle(p), p.legs.map(l => `• ${l.player} — ${legText(l.market, l.side, l.line)} (${odds(l.odds)})`), `${odds(p.odds)} · ${s.hit} of ${s.total} hit`); track('share', { what: 'saved' }); } return; }
  if (d.rmparlay) { if (el.dataset.confirm) { S.saved = S.saved.filter(x => x.id !== d.rmparlay); store.set('saved', S.saved); render(); } else { el.dataset.confirm = '1'; el.textContent = 'Tap again to remove'; el.style.color = 'var(--red)'; } return; }
  if (d.act === 'openbuilder') { openBuilder(); return; }
  const b = S.b;
  if (d.bn) { b.n = +d.bn; b.kept = []; b.excluded = []; renderSheet(true); return; }
  if (d.bstyle) { b.style = d.bstyle; b.kept = []; b.excluded = []; renderSheet(true); return; }
  if (d.bsides) { b.sides = d.bsides; b.kept = []; b.excluded = []; renderSheet(true); return; }
  if (d.bmode) { if (b.mode !== d.bmode) { b.mode = d.bmode; b.chosen = []; b.kept = []; b.excluded = []; } renderSheet(true); return; }
  if (d.bopt) { e.preventDefault(); const i = b.chosen.indexOf(d.bopt); if (i >= 0) b.chosen.splice(i, 1); else b.chosen.push(d.bopt); b.kept = []; b.excluded = []; renderSheet(true);
    if (b.chosen.length) { const { built } = bState(); if (built.length) track('builder_build', { legs: b.n, style: b.style, sides: b.sides, mode: b.mode, picks: b.chosen.length }); } return; }
  if (d.swap) { const { built } = bState(); b.excluded.push(d.swap); b.kept = built.map(bKey).filter(k => k !== d.swap); track('builder_swap'); renderSheet(true); return; }
  if (d.usebuilt) { S.slip = d.usebuilt.split(',').map(k => { const i = k.indexOf('|'); return { sport: k.slice(0, i), id: k.slice(i + 1) }; }); saveSlip(); track('builder_use', { legs: S.slip.length });
    S.sheet = { type: 'slip' }; render(true); renderSheet(); toast('Added to your parlay slip. Save it there to track it live.'); return; }
  if (d.act === 'alerts') { S.sheet = { type: 'alerts' }; track('alerts_open'); renderSheet(); return; }
  if (d.alsport) { e.preventDefault(); const i = S.alerts.indexOf(d.alsport); if (i >= 0) S.alerts.splice(i, 1); else S.alerts.push(d.alsport); renderSheet(true); return; }
  if (d.act === 'alertson') { enableAlerts(); return; }
  if (d.act === 'hideinstall') { track('install_banner_dismiss'); S.installHidden = true; store.set('install_hidden', Date.now() + 14 * 864e5); render(); return; }
  if (d.sel) { S.sheet = { type: 'prop', id: d.of, sel: d.sel, sport: d.psport, keep: true }; renderSheet(); return; }
  if (d.prop) { S.sheet = { type: 'prop', id: d.prop, sport: d.psport || S.sport }; track('prop_open', { sport: d.psport || S.sport, tab: S.tab }); renderSheet(); return; }
  if (d.game) { S.sheet = { type: 'game', id: d.game }; track('game_open', { sport: S.sport }); renderSheet(); return; }
  if (d.sport) { if (S.sport !== d.sport) { S.sport = d.sport; store.set('sport', S.sport); track('sport_select', { sport: S.sport }); window.scrollTo(0, 0); render(); if (!S.feeds[S.sport]) loadSport(S.sport).then(() => { render(); pollLive(); }).catch(() => { S.error = 'Couldn\'t load ' + S.sport + '.'; render(); }); else pollLive(); } return; }
  if (d.tab) { S.tab = d.tab; track('tab_view', { tab: S.tab, sport: S.sport }); window.scrollTo(0, 0); render(); return; }
  if (d.slot) { S.slot = d.slot; store.set('slot', S.slot); track('time_filter', { slot: S.slot }); render(); return; }
  if (d.slate != null) { S.slateIdx[S.sport] = +d.slate; render(); pollLive(); return; }
  if (d.side) { S.side = d.side; render(); return; }
  if (d.market != null) { S.market = d.market; render(); return; }
  if (d.pside) { S.pside = d.pside; render(); return; }
  if (d.sort) { S.sort = d.sort; render(); return; }
  const r = S.res;
  if (d.rdate) { r.date = d.rdate; r.open = {}; render(); return; }
  if (d.rkind) { r.kind = d.rkind; render(); return; }
  if (d.rmarket != null) { r.market = d.rmarket || null; render(); return; }
  if (d.rside != null) { r.side = d.rside || null; render(); return; }
  if (d.rshow) { r.show = d.rshow; render(); return; }
  if (d.rsort) { r.sort = d.rsort; render(); return; }
  if (d.rper) { r.period = d.rper; e.stopPropagation(); render(); return; }
  if (d.rrec) { r.recOpen = !r.recOpen; render(); return; }
  if (d.ropen) { const cur = $(`[data-ropen="${CSS.escape(d.ropen)}"]`); const isOpen = cur && cur.innerHTML.includes('▴'); r.open[d.ropen] = !isOpen; render(); return; }
});
document.addEventListener('keydown', e => { if (e.key === 'Escape' && S.sheet) { S.sheet = null; renderSheet(); } });
document.addEventListener('visibilitychange', () => { if (!document.hidden && S.consent && S.index && Date.now() - (S.lastRefresh || 0) > 5 * 60000) { S.lastRefresh = Date.now(); refresh(true); } });

