"""Walk-forward glissant sur plusieurs années : chaque 1er janvier, on choisit les réglages
sur tout le passé disponible (au moins 1 an), puis on trade l'année suivante sans y toucher.
C'est ce qu'aurait vécu un trader réel qui réoptimise une fois par an."""
from __future__ import annotations

import numpy as np
import pandas as pd

from . import data, lab, strategies
from .backtest import Costs, run

MIN_TRAIN_YEARS = 1.0


def rolling(name: str, symbol: str, tf: str, years: float = 9.5, costs: Costs | None = None):
    costs = costs or Costs()
    mod = strategies.get(name)
    df = data.load(symbol, tf, years, refresh=False)
    bpy = data.BARS_PER_YEAR[tf]
    grid = lab._grid(mod)
    targets = [(p, lab.compute_target(mod, df, p)) for p in grid]
    first = df.index[0] + pd.Timedelta(days=365 * MIN_TRAIN_YEARS)
    pieces, chosen = [], {}
    for year in range(first.year + 1, df.index[-1].year + 1):
        y0, y1 = pd.Timestamp(f"{year}-01-01", tz="UTC"), pd.Timestamp(f"{year + 1}-01-01", tz="UTC")
        train = df.loc[: y0 - pd.Timedelta(seconds=1)]
        best, best_s = None, -np.inf
        for p, t in targets:
            m = run(train, t.loc[train.index], costs, bpy).metrics
            s = m["sharpe"] if m and m["trades"] >= 10 else -np.inf
            if s > best_s:
                best, best_s = (p, t), s
        if best is None:
            continue
        p, t = best
        test = df.loc[y0: y1 - pd.Timedelta(seconds=1)]
        if len(test) < 10:
            continue
        r = run(test, t.loc[test.index], costs, bpy)
        pieces.append(r.equity.pct_change().fillna(r.equity.iloc[0] - 1))
        chosen[year] = p
    if not pieces:
        return None, chosen
    return pd.concat(pieces), chosen


def stats(r: pd.Series, bpy: float) -> dict:
    eq = (1 + r).cumprod()
    yrs = len(r) / bpy
    cagr = eq.iloc[-1] ** (1 / yrs) - 1 if eq.iloc[-1] > 0 else -1
    dd = (eq / eq.cummax() - 1).min()
    years = {y: round(((1 + r[r.index.year == y]).prod() - 1) * 100, 1) for y in sorted(set(r.index.year))}
    return {"annuel_%": round(cagr * 100, 1), "pire_baisse_%": round(dd * 100, 1),
            "RR": round(cagr / abs(dd), 2) if dd < 0 else 0, "sharpe": round(r.mean() / r.std() * np.sqrt(bpy), 2),
            "annees_positives": f"{sum(v > 0 for v in years.values())}/{len(years)}", "par_annee": years}
