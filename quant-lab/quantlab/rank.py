"""Classement de toutes les combinaisons stratégie x marché sur les données hors échantillon.

Pour chaque (stratégie, marché), on prend le dernier run : ses réglages ont été choisis sur
l'entraînement (60 %) puis départagés sur la validation. On mesure ensuite la période validation + test
(40 % finaux) d'un seul bloc. Le rapport gain/risque (RR) est le rendement annuel divisé par la pire baisse.
"""
from __future__ import annotations

import json

import pandas as pd

from . import data, lab, strategies
from .backtest import Costs, buy_and_hold, slice_metrics

MIN_TRADES = 15


def build() -> pd.DataFrame:
    latest = {}
    for p in sorted(lab.RUNS.glob("*.json")):
        r = json.loads(p.read_text())
        if not r.get("params") or r.get("fixed_params"):
            continue
        k = (r["strategy"], r["symbol"], r["tf"])
        if k not in latest or r["created"] > latest[k]["created"]:
            latest[k] = r
    rows, cache = [], {}
    for (name, sym, tf), r in latest.items():
        if (sym, tf) not in cache:
            cache[(sym, tf)] = data.load(sym, tf, 6.0 if tf == "1d" else 3.0, refresh=False)
        df = cache[(sym, tf)]
        bpy = data.BARS_PER_YEAR[tf]
        start = pd.Timestamp(r["splits"]["validation"][0])
        target = lab.compute_target(strategies.get(name), df, r["params"])
        m = slice_metrics(df, target, start, None, Costs(**r["costs"]), bpy).metrics
        bh = buy_and_hold(df.loc[start:], Costs(**r["costs"]), bpy).metrics
        va, te = r["metrics"]["validation"], r["metrics"]["test"]
        rr = m["cagr_pct"] / abs(m["max_dd_pct"]) if m["max_dd_pct"] < 0 else 0.0
        rows.append({
            "strategie": name, "marche": f"{sym} {tf}", "run_id": r["id"],
            "rendement_%": m["return_pct"], "annuel_%": m["cagr_pct"], "pire_baisse_%": m["max_dd_pct"],
            "RR": round(rr, 2), "sharpe": m["sharpe"], "trades": m["trades"], "gagnants_%": m["win_rate_pct"],
            "buy_hold_%": bh["return_pct"],
            "regulier": va["return_pct"] > 0 and te["return_pct"] > 0,
            "valide": r["verdict"]["pass"],
        })
    out = pd.DataFrame(rows)
    return out[out["trades"] >= MIN_TRADES].sort_values("RR", ascending=False).reset_index(drop=True)
