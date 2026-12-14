"""Cœur du labo : optimisation walk-forward, verdict, registre et forward test."""
from __future__ import annotations

import itertools
import json
import time
from datetime import datetime, timezone
from pathlib import Path

import numpy as np
import pandas as pd

from . import data, pine, strategies
from .backtest import Costs, buy_and_hold, slice_metrics

ROOT = Path(__file__).resolve().parent.parent
RESULTS = ROOT / "results"
RUNS = RESULTS / "runs"
REGISTRY = RESULTS / "registry.json"

# Découpage façon vidéo : 60 % entraînement, 20 % validation, 20 % test final jamais utilisé pour choisir.
SPLITS = {"train": 0.6, "validation": 0.2, "test": 0.2}

# Critères de passage (volontairement exigeants : la plupart des stratégies doivent échouer).
GATES = {
    "min_trades_train": 30,
    "min_trades_oos": 10,
    "min_sharpe_validation": 0.5,
    "min_sharpe_test": 0.3,
    "max_dd_pct": -35.0,
    "max_sharpe_decay": 0.75,  # sharpe hors échantillon >= 25 % du sharpe d'entraînement
}

FORWARD_MIN_DAYS = 30
FORWARD_MIN_TRADES = 5


def _now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def _grid(mod) -> list[dict]:
    keys = list(mod.PARAM_GRID)
    combos = [dict(zip(keys, vals)) for vals in itertools.product(*mod.PARAM_GRID.values())]
    valid = getattr(mod, "valid", lambda p: True)
    return [c for c in combos if valid(c)]


def compute_target(mod, df: pd.DataFrame, params: dict) -> pd.Series:
    target = mod.signals(df, **params).reindex(df.index).fillna(0).astype(int)
    if not params.get("allow_short", 0):
        target = target.clip(lower=0)
    return target


def _score(m: dict) -> float:
    """Score d'optimisation : Sharpe, pénalisé si trop peu de trades ou drawdown excessif."""
    if not m or m["trades"] < GATES["min_trades_train"]:
        return -np.inf
    penalty = max(0.0, (-m["max_dd_pct"] - 30) / 20)
    return m["sharpe"] - penalty


def _bounds(df: pd.DataFrame) -> dict:
    n = len(df)
    i1 = int(n * SPLITS["train"])
    i2 = int(n * (SPLITS["train"] + SPLITS["validation"]))
    idx = df.index
    return {
        "train": (idx[0], idx[i1]),
        "validation": (idx[i1], idx[i2]),
        "test": (idx[i2], None),
    }


def _downsample(eq: pd.Series, points: int = 500) -> list:
    step = max(1, len(eq) // points)
    s = eq.iloc[::step]
    if s.index[-1] != eq.index[-1]:
        s = pd.concat([s, eq.iloc[-1:]])
    return [[int(t.timestamp()), round(float(v), 5)] for t, v in s.items()]


def walk_forward(name: str, symbol: str = "BTCUSDT", tf: str = "1h", years: float = 3.0,
                 costs: Costs | None = None, idea: str = "", refresh: bool = True, fixed: dict | None = None) -> dict:
    """Optimise sur l'entraînement, choisit sur la validation, juge sur le test final."""
    costs = costs or Costs()
    mod = strategies.get(name)
    df = data.load(symbol, tf, years, refresh=refresh)
    bpy = data.BARS_PER_YEAR[tf]
    b = _bounds(df)
    t0 = time.time()

    # 1) Optimisation sur l'entraînement uniquement
    scored = []
    grid = [fixed] if fixed else _grid(mod)
    for params in grid:
        target = compute_target(mod, df, params)
        tr = slice_metrics(df, target, *b["train"], costs, bpy)
        scored.append((_score(tr.metrics), params, target, tr))
    scored.sort(key=lambda x: x[0], reverse=True)
    top = [s for s in scored if np.isfinite(s[0])][:5]
    if fixed:  # réglages imposés : on les garde même avec peu de trades, le verdict jugera
        top = scored[:1]

    # 2) Parmi les 5 meilleurs en entraînement, on garde celui qui tient le mieux en validation
    best = None
    for score, params, target, tr in top:
        va = slice_metrics(df, target, *b["validation"], costs, bpy)
        key = va.metrics.get("sharpe", -99)
        if best is None or key > best[0]:
            best = (key, params, target, tr, va)

    run_id = f"{name}-{symbol}-{tf}-{datetime.now(timezone.utc).strftime('%Y%m%d%H%M%S')}"
    run = {
        "id": run_id, "strategy": name, "family": mod.FAMILY, "description": mod.DESCRIPTION,
        "source": mod.SOURCE, "idea": idea, "symbol": symbol, "tf": tf, "created": _now(),
        "combos_tested": len(scored), "duration_s": None,
        "costs": {"fee": costs.fee, "slippage": costs.slippage},
        "splits": {k: [v[0].isoformat(), v[1].isoformat() if v[1] is not None else df.index[-1].isoformat()]
                   for k, v in b.items()},
        "status": "rejected",
        "fixed_params": bool(fixed),
    }

    if best is None:
        run.update(params=None, verdict={"pass": False, "reasons": ["aucune combinaison avec assez de trades"]},
                   metrics={}, equity=[], trades=[], pine="")
    else:
        _, params, target, tr, va = best
        te = slice_metrics(df, target, *b["test"], costs, bpy)
        full = slice_metrics(df, target, df.index[0], None, costs, bpy)
        bh = {k: buy_and_hold(df.loc[s:e].iloc[:-1] if e is not None else df.loc[s:], costs, bpy).metrics
              for k, (s, e) in b.items()}
        verdict = judge(tr.metrics, va.metrics, te.metrics)
        run.update(
            params=params,
            metrics={"train": tr.metrics, "validation": va.metrics, "test": te.metrics, "full": full.metrics,
                     "buy_hold": bh},
            verdict=verdict,
            status="candidate" if verdict["pass"] else "rejected",
            equity=_downsample(full.equity),
            trades=full.trades[-200:],
            pine=pine.render(mod, params, run_id, symbol, tf, costs),
        )
    run["duration_s"] = round(time.time() - t0, 1)
    save_run(run)
    return run


def judge(tr: dict, va: dict, te: dict) -> dict:
    g = GATES
    reasons = []
    if tr["trades"] < g["min_trades_train"]:
        reasons.append(f"trop peu de trades en entraînement ({tr['trades']})")
    for label, m, min_sh in (("validation", va, g["min_sharpe_validation"]), ("test", te, g["min_sharpe_test"])):
        if not m:
            reasons.append(f"pas de données {label}")
            continue
        if m["trades"] < g["min_trades_oos"]:
            reasons.append(f"trop peu de trades en {label} ({m['trades']})")
        if m["sharpe"] < min_sh:
            reasons.append(f"Sharpe {label} {m['sharpe']} < {min_sh}")
        if m["return_pct"] <= 0:
            reasons.append(f"rendement {label} négatif ({m['return_pct']} %)")
        if m["max_dd_pct"] < g["max_dd_pct"]:
            reasons.append(f"drawdown {label} {m['max_dd_pct']} % trop profond")
    if va and tr["sharpe"] > 0 and va["sharpe"] < tr["sharpe"] * (1 - g["max_sharpe_decay"]):
        reasons.append(f"effondrement hors échantillon (Sharpe {tr['sharpe']} -> {va['sharpe']}) : surapprentissage probable")
    return {"pass": not reasons, "reasons": reasons}


# ---------------------------------------------------------------- registre

def load_registry() -> dict:
    if REGISTRY.exists():
        return json.loads(REGISTRY.read_text())
    return {"runs": {}}


def save_registry(reg: dict) -> None:
    RESULTS.mkdir(exist_ok=True)
    REGISTRY.write_text(json.dumps(reg, indent=2, ensure_ascii=False))


def save_run(run: dict) -> None:
    RUNS.mkdir(parents=True, exist_ok=True)
    (RUNS / f"{run['id']}.json").write_text(json.dumps(run, ensure_ascii=False))
    reg = load_registry()
    reg["runs"][run["id"]] = summary(run)
    save_registry(reg)


def load_run(run_id: str) -> dict:
    return json.loads((RUNS / f"{run_id}.json").read_text())


def summary(run: dict) -> dict:
    m = run.get("metrics") or {}
    return {
        "strategy": run["strategy"], "symbol": run["symbol"], "tf": run["tf"], "created": run["created"],
        "status": run["status"], "params": run.get("params"),
        "validation": m.get("validation"), "test": m.get("test"),
        "reasons": run.get("verdict", {}).get("reasons", []),
        "forward": run.get("forward"),
    }


# ---------------------------------------------------------------- forward test

def promote(run_id: str) -> dict:
    """Gèle les paramètres d'une candidate et démarre son forward test à partir de maintenant."""
    run = load_run(run_id)
    if run["status"] != "candidate":
        raise ValueError(f"{run_id} n'est pas une candidate (statut : {run['status']})")
    df = data.load(run["symbol"], run["tf"], refresh=True)
    run["status"] = "forward_testing"
    run["forward"] = {"start": df.index[-1].isoformat(), "promoted": _now(), "metrics": None, "checks": []}
    save_run(run)
    return run


def forward_update(run_id: str) -> dict:
    """Mesure la stratégie gelée sur les bougies apparues après sa promotion (données jamais vues)."""
    run = load_run(run_id)
    if run["status"] not in ("forward_testing", "forward_pass", "forward_fail"):
        raise ValueError(f"{run_id} n'est pas en forward test")
    mod = strategies.get(run["strategy"])
    costs = Costs(**run["costs"])
    df = data.load(run["symbol"], run["tf"], refresh=True)
    target = compute_target(mod, df, run["params"])
    start = pd.Timestamp(run["forward"]["start"])
    live = df.loc[start:]
    fw = slice_metrics(df, target, start, None, costs, data.BARS_PER_YEAR[run["tf"]]) if len(live) > 2 else None
    days = (df.index[-1] - start).total_seconds() / 86400
    run["forward"]["metrics"] = fw.metrics if fw else None
    run["forward"]["days"] = round(days, 1)
    run["forward"]["equity"] = _downsample(fw.equity, 200) if fw else []
    run["forward"]["checks"].append({"at": _now(), "days": round(days, 1),
                                     "return_pct": fw.metrics.get("return_pct") if fw else None})
    if fw and days >= FORWARD_MIN_DAYS and fw.metrics["trades"] >= FORWARD_MIN_TRADES:
        va = run["metrics"]["validation"]
        ok = fw.metrics["return_pct"] > 0 and fw.metrics["max_dd_pct"] > GATES["max_dd_pct"] \
            and fw.metrics["win_rate_pct"] >= va["win_rate_pct"] * 0.7
        run["status"] = "forward_pass" if ok else "forward_fail"
    save_run(run)
    return run
