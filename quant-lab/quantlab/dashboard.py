"""Génère la mission control : une page HTML autonome (aucune dépendance externe)."""
from __future__ import annotations

import json
from pathlib import Path

from .lab import GATES, RUNS, ROOT, SPLITS

OUT = ROOT / "dashboard" / "index.html"


def build() -> Path:
    runs = []
    for p in sorted(RUNS.glob("*.json")):
        r = json.loads(p.read_text())
        runs.append(r)
    runs.sort(key=lambda r: r["created"], reverse=True)
    seen, latest = set(), []
    for r in runs:  # un seul run par stratégie et par marché : le plus récent
        k = (r["strategy"], r["symbol"], r["tf"], r.get("fixed_params", False))
        if k not in seen:
            seen.add(k)
            latest.append(r)
    for r in latest:  # allège la page : 25 derniers trades, courbe à 150 points
        r["trades"] = r.get("trades", [])[-25:]
        eq = r.get("equity") or []
        step = max(1, len(eq) // 150)
        r["equity"] = eq[::step] + ([eq[-1]] if eq and (len(eq) - 1) % step else [])
    runs = latest
    from . import paper
    accounts = []
    for acc in paper.all_accounts():
        if acc.get("replay"):
            continue
        acc = dict(acc, report=paper.report(acc), log=acc["log"][-15:], fills=acc["fills"][-30:])
        accounts.append(acc)
    payload = json.dumps({"runs": runs, "gates": GATES, "splits": SPLITS, "paper": accounts}, ensure_ascii=False)
    payload = payload.replace("</", "<\\/")
    OUT.parent.mkdir(exist_ok=True)
    OUT.write_text(TEMPLATE.replace("__DATA__", payload), encoding="utf-8")
    return OUT


TEMPLATE = r"""<!DOCTYPE html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Quant Lab - Mission control</title>
<meta name="claude:search" content="Tableau de bord privé d'un laboratoire de backtest de stratégies de trading crypto. On y parcourt les stratégies testées en walk-forward, leurs courbes de capital, leurs trades et leur code Pine Script, ainsi que les comptes de trading papier simulés en direct. Mise en page sobre avec tableau triable, graphiques et cartes.">
<style>
  :root {
    --bg: #f7f7f5; --panel: #ffffff; --ink: #1d1d1b; --muted: #6b6b66; --line: #e4e3de;
    --up: #1a7f5a; --down: #c2412d; --accent: #2f5bd3; --train: #eef1f8; --val: #fdf3e3; --test: #e9f5ef;
    --tag: #f0efea;
  }
  @media (prefers-color-scheme: dark) {
    :root { --bg: #151514; --panel: #1f1f1d; --ink: #ecebe6; --muted: #9b9a93; --line: #34332f;
      --up: #4cc38a; --down: #f0785f; --accent: #7aa2ff; --train: #222838; --val: #3a3020; --test: #1d3328; --tag: #2a2a27; }
  }
  * { box-sizing: border-box; }
  body { margin: 0; font: 14px/1.45 system-ui, -apple-system, "Segoe UI", sans-serif; background: var(--bg); color: var(--ink); }
  header { padding: 20px 24px 8px; }
  h1 { font-size: 20px; margin: 0 0 4px; }
  .sub { color: var(--muted); font-size: 13px; }
  .tiles { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 10px; padding: 12px 24px; }
  .tile { background: var(--panel); border: 1px solid var(--line); border-radius: 10px; padding: 12px 14px; }
  .tile b { display: block; font-size: 22px; font-variant-numeric: tabular-nums; }
  .tile span { color: var(--muted); font-size: 12px; }
  .wrap { display: grid; grid-template-columns: minmax(380px, 1fr) minmax(420px, 1.25fr); gap: 14px; padding: 8px 24px 32px; }
  @media (max-width: 900px) { .wrap { grid-template-columns: 1fr; } }
  .panel { background: var(--panel); border: 1px solid var(--line); border-radius: 10px; overflow: hidden; }
  .filters { display: flex; gap: 6px; padding: 10px 12px; border-bottom: 1px solid var(--line); flex-wrap: wrap; }
  .filters button { border: 1px solid var(--line); background: transparent; color: var(--ink); border-radius: 999px; padding: 4px 10px; cursor: pointer; font: inherit; font-size: 12px; }
  .filters button.on { background: var(--ink); color: var(--panel); border-color: var(--ink); }
  table { width: 100%; border-collapse: collapse; font-variant-numeric: tabular-nums; }
  th, td { padding: 7px 10px; text-align: right; border-bottom: 1px solid var(--line); white-space: nowrap; }
  th { font-size: 11px; color: var(--muted); font-weight: 600; text-transform: uppercase; letter-spacing: .03em; cursor: pointer; user-select: none; }
  th:first-child, td:first-child { text-align: left; }
  tbody tr { cursor: pointer; }
  tbody tr:hover { background: var(--tag); }
  tbody tr.sel { background: var(--tag); box-shadow: inset 3px 0 0 var(--accent); }
  .list { max-height: 72vh; overflow: auto; }
  .pos { color: var(--up); } .neg { color: var(--down); }
  .badge { display: inline-block; font-size: 11px; padding: 1px 7px; border-radius: 999px; background: var(--tag); color: var(--muted); }
  .badge.candidate { background: #e5efff; color: #2f5bd3; }
  .badge.forward_testing { background: #fff1d6; color: #8a5a00; }
  .badge.forward_pass { background: #dcf3e6; color: #1a7f5a; }
  .badge.forward_fail, .badge.rejected { background: var(--tag); color: var(--muted); }
  @media (prefers-color-scheme: dark) {
    .badge.candidate { background: #203056; color: #9db8ff; } .badge.forward_testing { background: #3d3115; color: #f0c46c; }
    .badge.forward_pass { background: #173a29; color: #6fd8a2; }
  }
  .detail { padding: 16px 18px; }
  .detail h2 { font-size: 17px; margin: 0 0 2px; }
  .detail p { margin: 4px 0; }
  .kv { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; margin: 12px 0; }
  .kv div { border: 1px solid var(--line); border-radius: 8px; padding: 8px 10px; }
  .kv span { display: block; font-size: 11px; color: var(--muted); }
  .kv b { font-variant-numeric: tabular-nums; }
  .chart { width: 100%; height: 220px; display: block; }
  .legend { display: flex; gap: 12px; font-size: 12px; color: var(--muted); margin: 4px 0 10px; }
  .legend i { display: inline-block; width: 10px; height: 10px; border-radius: 2px; margin-right: 4px; vertical-align: -1px; }
  .reasons { margin: 8px 0; padding-left: 18px; color: var(--down); }
  .ok { color: var(--up); font-weight: 600; }
  pre { background: var(--tag); border-radius: 8px; padding: 12px; overflow: auto; max-height: 320px; font-size: 12px; }
  .tabs { display: flex; gap: 4px; margin-top: 14px; border-bottom: 1px solid var(--line); }
  .tabs button { border: 0; background: none; color: var(--muted); padding: 6px 10px; cursor: pointer; font: inherit; border-bottom: 2px solid transparent; }
  .tabs button.on { color: var(--ink); border-color: var(--accent); }
  .copy { float: right; font: inherit; font-size: 12px; border: 1px solid var(--line); background: var(--panel); color: var(--ink); border-radius: 6px; padding: 3px 8px; cursor: pointer; }
  #pane { max-height: 380px; overflow: auto; }
  .empty { padding: 40px; text-align: center; color: var(--muted); }
  .paper { display: grid; grid-template-columns: repeat(auto-fill, minmax(300px, 1fr)); gap: 10px; }
  .card { background: var(--panel); border: 1px solid var(--line); border-radius: 10px; padding: 12px 14px; }
  .card h3 { font-size: 14px; margin: 0 0 2px; }
  .card .big { font-size: 20px; font-weight: 600; font-variant-numeric: tabular-nums; }
  .card .log { font-size: 11px; color: var(--muted); max-height: 90px; overflow: auto; margin-top: 6px; }
  .spark { width: 100%; height: 50px; display: block; margin: 6px 0; }
  .note { color: var(--muted); font-size: 12px; padding: 0 24px 24px; }
</style>
</head>
<body>
<header>
  <h1>Quant Lab : mission control</h1>
  <div class="sub" id="sub"></div>
</header>
<section class="tiles" id="tiles"></section>
<section class="wrap">
  <div class="panel">
    <div class="filters" id="filters"></div>
    <div class="list"><table><thead><tr id="head"></tr></thead><tbody id="rows"></tbody></table></div>
  </div>
  <div class="panel"><div class="detail" id="detail"><div class="empty">Sélectionne une stratégie</div></div></div>
</section>
<section style="padding: 0 24px 16px">
  <h2 style="font-size:17px;margin:8px 0 10px">Trading papier en direct</h2>
  <div class="paper" id="paper"></div>
</section>
<p class="note">Résultats de backtest à but éducatif. Aucun résultat passé ne garantit un résultat futur. Les frais et le glissement sont inclus, mais le financement des positions short ne l'est pas.</p>
<script>
const DATA = __DATA__;
const runs = DATA.runs;
const fmt = (v, d = 2, suf = '') => v === undefined || v === null ? '–' : `${(+v).toFixed(d)}${suf}`;
const cls = v => v > 0 ? 'pos' : v < 0 ? 'neg' : '';
const STATUS = { candidate: 'candidate', forward_testing: 'forward test', forward_pass: 'forward validé', forward_fail: 'forward échoué', rejected: 'rejetée' };
let filter = 'all', sortKey = 'val_sharpe', sortDir = -1, selected = null, tab = 'trades';

const latest = (() => {  // dernier run par stratégie/symbole/UT
  const m = new Map();
  for (const r of runs) { const k = `${r.strategy}|${r.symbol}|${r.tf}`; if (!m.has(k)) m.set(k, r); }
  return [...m.values()];
})();

function row(r) {
  const v = r.metrics?.validation || {}, t = r.metrics?.test || {};
  return { r, name: r.strategy, market: `${r.symbol} ${r.tf}`, status: r.status, val_sharpe: v.sharpe, val_ret: v.return_pct,
           test_ret: t.return_pct, test_sharpe: t.sharpe, dd: Math.min(v.max_dd_pct ?? 0, t.max_dd_pct ?? 0),
           win: v.win_rate_pct, trades: (v.trades ?? 0) + (t.trades ?? 0) };
}

function renderTiles() {
  const n = runs.length, combos = runs.reduce((a, r) => a + (r.combos_tested || 0), 0);
  const cand = latest.filter(r => r.status === 'candidate').length;
  const fwd = latest.filter(r => r.status.startsWith('forward')).length;
  const best = latest.filter(r => r.metrics?.test).sort((a, b) => b.metrics.test.sharpe - a.metrics.test.sharpe)[0];
  document.getElementById('tiles').innerHTML = [
    [n, 'runs de walk-forward'], [combos.toLocaleString('fr-FR'), 'backtests (combinaisons)'],
    [cand, 'candidates'], [fwd, 'en forward test ou jugées'],
    [best ? fmt(best.metrics.test.sharpe) : '–', best ? `meilleur Sharpe test (${best.strategy})` : 'meilleur Sharpe test'],
  ].map(([b, s]) => `<div class="tile"><b>${b}</b><span>${s}</span></div>`).join('');
  const last = runs[0]?.created?.replace('T', ' ').slice(0, 16);
  document.getElementById('sub').textContent = `${latest.length} stratégies suivies · dernier run ${last || '–'} UTC · découpage ${DATA.splits.train * 100}/${DATA.splits.validation * 100}/${DATA.splits.test * 100}`;
}

function renderFilters() {
  const opts = [['all', 'Toutes'], ['candidate', 'Candidates'], ['forward', 'Forward test'], ['rejected', 'Rejetées']];
  const el = document.getElementById('filters');
  el.innerHTML = opts.map(([k, l]) => `<button data-k="${k}" class="${filter === k ? 'on' : ''}">${l}</button>`).join('');
  el.onclick = e => { const k = e.target.dataset.k; if (k) { filter = k; renderFilters(); renderRows(); } };
}

const COLS = [['name', 'Stratégie'], ['status', 'Statut'], ['val_sharpe', 'Sharpe val.'], ['val_ret', 'Rend. val.'],
              ['test_ret', 'Rend. test'], ['dd', 'Max DD'], ['win', '% gagn.'], ['trades', 'Trades']];

function renderRows() {
  document.getElementById('head').innerHTML = COLS.map(([k, l]) => `<th data-k="${k}">${l}${sortKey === k ? (sortDir < 0 ? ' ↓' : ' ↑') : ''}</th>`).join('');
  document.getElementById('head').onclick = e => { const k = e.target.dataset.k; if (!k) return; sortDir = sortKey === k ? -sortDir : -1; sortKey = k; renderRows(); };
  let rows = latest.map(row).filter(x => filter === 'all' || (filter === 'forward' ? x.status.startsWith('forward') : x.status === filter));
  rows.sort((a, b) => { const x = a[sortKey], y = b[sortKey]; if (x === y) return 0; if (x === undefined) return 1; if (y === undefined) return -1; return (x > y ? 1 : -1) * sortDir; });
  const body = document.getElementById('rows');
  if (!rows.length) { body.innerHTML = `<tr><td colspan="${COLS.length}" class="empty">Aucune stratégie</td></tr>`; return; }
  body.innerHTML = rows.map(x => `<tr data-id="${x.r.id}" class="${selected === x.r.id ? 'sel' : ''}">
    <td><b>${x.name}</b><br><span class="sub">${x.market}</span></td>
    <td><span class="badge ${x.status}">${STATUS[x.status] || x.status}</span></td>
    <td class="${cls(x.val_sharpe)}">${fmt(x.val_sharpe)}</td><td class="${cls(x.val_ret)}">${fmt(x.val_ret, 1, ' %')}</td>
    <td class="${cls(x.test_ret)}">${fmt(x.test_ret, 1, ' %')}</td><td class="neg">${fmt(x.dd, 1, ' %')}</td>
    <td>${fmt(x.win, 1, ' %')}</td><td>${x.trades}</td></tr>`).join('');
  body.onclick = e => { const tr = e.target.closest('tr[data-id]'); if (tr) { selected = tr.dataset.id; renderRows(); renderDetail(); } };
}

function chart(r) {
  const eq = r.equity; if (!eq?.length) return '';
  const W = 640, H = 220, P = 28;
  const ts = eq.map(p => p[0]), vs = eq.map(p => p[1]);
  const t0 = ts[0], t1 = ts[ts.length - 1];
  const lo = Math.min(...vs), hi = Math.max(...vs);
  const x = t => P + (t - t0) / (t1 - t0) * (W - P - 8), y = v => H - 18 - (v - lo) / (hi - lo || 1) * (H - 30);
  const band = (k, c) => { const [a, b] = r.splits[k].map(s => Date.parse(s) / 1000); return `<rect x="${x(Math.max(a, t0))}" y="0" width="${x(Math.min(b, t1)) - x(Math.max(a, t0))}" height="${H - 18}" fill="var(--${c})"/>`; };
  const path = eq.map((p, i) => `${i ? 'L' : 'M'}${x(p[0]).toFixed(1)},${y(p[1]).toFixed(1)}`).join('');
  const base = y(1);
  const ticks = [lo, 1, hi].filter((v, i, a) => a.indexOf(v) === i).map(v => `<text x="2" y="${y(v) + 4}" font-size="10" fill="var(--muted)">${((v - 1) * 100).toFixed(0)}%</text>`).join('');
  const yr = t => new Date(t * 1000).toISOString().slice(0, 7);
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="Courbe de capital">
    ${band('train', 'train')}${band('validation', 'val')}${band('test', 'test')}
    <line x1="${P}" x2="${W - 8}" y1="${base}" y2="${base}" stroke="var(--line)" stroke-dasharray="3 3"/>
    <path d="${path}" fill="none" stroke="var(--accent)" stroke-width="1.6"/>${ticks}
    <text x="${P}" y="${H - 4}" font-size="10" fill="var(--muted)">${yr(t0)}</text>
    <text x="${W - 8}" y="${H - 4}" font-size="10" fill="var(--muted)" text-anchor="end">${yr(t1)}</text></svg>
    <div class="legend"><span><i style="background:var(--train)"></i>entraînement (optimisation)</span><span><i style="background:var(--val)"></i>validation (sélection)</span><span><i style="background:var(--test)"></i>test final (jamais vu)</span></div>`;
}

function kv(label, m) {
  if (!m) return '';
  return `<div><span>${label}</span><b class="${cls(m.return_pct)}">${fmt(m.return_pct, 1, ' %')}</b><br>
    <span>Sharpe ${fmt(m.sharpe)} · DD ${fmt(m.max_dd_pct, 1, ' %')}<br>${m.trades} trades · ${fmt(m.win_rate_pct, 0, ' %')} gagnants · PF ${fmt(m.profit_factor)}</span></div>`;
}

function renderDetail() {
  const r = runs.find(x => x.id === selected); if (!r) return;
  const m = r.metrics || {}, bh = m.buy_hold || {};
  const history = runs.filter(x => x.strategy === r.strategy && x.symbol === r.symbol && x.tf === r.tf).length;
  const fw = r.forward;
  const verdict = r.verdict?.pass ? `<p class="ok">Passe tous les critères walk-forward.</p>`
    : `<ul class="reasons">${(r.verdict?.reasons || []).map(s => `<li>${s}</li>`).join('')}</ul>`;
  const params = r.params ? Object.entries(r.params).map(([k, v]) => `<span class="badge">${k} = ${v}</span>`).join(' ') : '';
  const trades = (r.trades || []).slice().reverse().slice(0, 60).map(t => `<tr><td>${t.entry_time.slice(0, 16).replace('T', ' ')}</td><td>${t.side}</td>
    <td>${t.entry}</td><td>${t.exit}${t.open ? ' (ouvert)' : ''}</td><td>${t.bars}</td><td class="${cls(t.pnl_pct)}">${fmt(t.pnl_pct, 2, ' %')}</td></tr>`).join('');
  const panes = {
    trades: `<table><thead><tr><th>Entrée</th><th>Sens</th><th>Prix entrée</th><th>Prix sortie</th><th>Bougies</th><th>P&amp;L</th></tr></thead><tbody>${trades}</tbody></table>`,
    pine: `<button class="copy" id="copy">Copier</button><pre id="pine"></pre>`,
    idea: `<p><b>Idée :</b> ${r.description}</p><p><b>Source :</b> ${r.source}</p>${r.idea ? `<p><b>Note de recherche :</b> ${r.idea}</p>` : ''}
      <p class="sub">${r.combos_tested} combinaisons testées en ${r.duration_s} s · ${history} run(s) pour ce marché · frais ${(r.costs.fee * 100).toFixed(2)} % + glissement ${(r.costs.slippage * 100).toFixed(2)} % par côté</p>`,
  };
  document.getElementById('detail').innerHTML = `
    <h2>${r.strategy} <span class="badge ${r.status}">${STATUS[r.status] || r.status}</span></h2>
    <p class="sub">${r.symbol} · ${r.tf} · ${r.family} · run ${r.created.replace('T', ' ').slice(0, 16)} UTC</p>
    <p>${params}</p>
    ${chart(r)}
    <div class="kv">${kv('Entraînement', m.train)}${kv('Validation', m.validation)}${kv('Test final', m.test)}${bh.test ? `<div><span>Buy &amp; hold (test)</span><b class="${cls(bh.test.return_pct)}">${fmt(bh.test.return_pct, 1, ' %')}</b><br><span>DD ${fmt(bh.test.max_dd_pct, 1, ' %')}<br>référence passive</span></div>` : ''}</div>
    ${fw ? `<p><b>Forward test</b> depuis ${fw.start.slice(0, 10)} : ${fw.days ?? 0} jours, ${fw.metrics ? `${fmt(fw.metrics.return_pct, 2, ' %')} sur ${fw.metrics.trades} trades` : 'pas encore de données'}</p>` : ''}
    ${verdict}
    <div class="tabs">${[['trades', 'Trades'], ['pine', 'Pine Script'], ['idea', 'Idée et source']].map(([k, l]) => `<button data-t="${k}" class="${tab === k ? 'on' : ''}">${l}</button>`).join('')}</div>
    <div id="pane">${panes[tab]}</div>`;
  if (tab === 'pine') {
    document.getElementById('pine').textContent = r.pine || '(aucun)';
    document.getElementById('copy').onclick = () => navigator.clipboard?.writeText(r.pine).then(() => { document.getElementById('copy').textContent = 'Copié'; });
  }
  document.querySelector('.tabs').onclick = e => { const t = e.target.dataset.t; if (t) { tab = t; renderDetail(); } };
}

function renderPaper() {
  const el = document.getElementById('paper');
  const acc = DATA.paper || [];
  if (!acc.length) { el.innerHTML = '<div class="empty">Aucun compte papier. <code>python3 -m quantlab paper start &lt;run_id&gt;</code></div>'; return; }
  el.innerHTML = acc.map(a => {
    const r = a.report, pos = { 1: 'LONG', '-1': 'SHORT', 0: 'à plat' }[a.side];
    const eq = a.equity_curve; let spark = '';
    if (eq.length > 1) {
      const vs = eq.map(p => p[1]), lo = Math.min(...vs), hi = Math.max(...vs);
      const pts = eq.map((p, i) => `${(i / (eq.length - 1) * 300).toFixed(1)},${(48 - (p[1] - lo) / (hi - lo || 1) * 44).toFixed(1)}`).join(' ');
      spark = `<svg class="spark" viewBox="0 0 300 50" preserveAspectRatio="none"><polyline points="${pts}" fill="none" stroke="var(--accent)" stroke-width="1.5"/></svg>`;
    } else spark = '<p class="sub">En attente de la prochaine bougie clôturée.</p>';
    const log = a.log.slice().reverse().map(l => `<div>${(l.bar || l.at).slice(0, 16).replace('T', ' ')} · ${l.msg}</div>`).join('');
    return `<div class="card"><h3>${a.strategy} <span class="badge ${a.status === 'active' ? 'forward_testing' : 'rejected'}">${a.status === 'active' ? 'actif' : 'arrêté'}</span></h3>
      <div class="sub">${a.symbol} · ${a.tf} · depuis ${a.start_bar.slice(0, 16).replace('T', ' ')} · dernière bougie ${a.last_bar.slice(0, 16).replace('T', ' ')}</div>
      <div class="big ${cls(r.return_pct)}">${a.equity.toFixed(2)} USDT <span style="font-size:13px">(${fmt(r.return_pct, 2, ' %')})</span></div>
      ${spark}
      <div class="sub">Position : <b>${pos}</b> · ${r.trades} trades · ${fmt(r.win_rate_pct, 0, ' %')} gagnants · DD ${fmt(r.max_dd_pct, 1, ' %')} · frais ${r.fees_paid} USDT${r.backtest_return_pct !== undefined && r.backtest_return_pct !== null ? ` · backtest même période ${fmt(r.backtest_return_pct, 2, ' %')}` : ''}</div>
      <div class="log">${log}</div></div>`;
  }).join('');
}

renderTiles(); renderFilters(); renderRows(); renderPaper();
const first = latest.slice().sort((a, b) => (b.metrics?.validation?.sharpe ?? -99) - (a.metrics?.validation?.sharpe ?? -99))[0];
if (first) { selected = first.id; renderRows(); renderDetail(); }
</script>
</body>
</html>
"""
