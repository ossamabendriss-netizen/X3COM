"""Ligne de commande du labo.

  python -m quantlab list                          stratégies disponibles
  python -m quantlab run ema_cross [--symbol ETHUSDT --tf 4h --idea "..."]
  python -m quantlab run-all [--symbol BTCUSDT --tf 1h]
  python -m quantlab status                        état du registre
  python -m quantlab promote <run_id>              gèle une candidate et lance son forward test
  python -m quantlab forward                       met à jour tous les forward tests
  python -m quantlab dashboard                     régénère dashboard/index.html
"""
from __future__ import annotations

import argparse
import sys

from . import dashboard, lab, strategies
from .backtest import Costs


def _line(run: dict) -> str:
    v = (run.get("metrics") or {}).get("validation") or {}
    t = (run.get("metrics") or {}).get("test") or {}
    mark = "PASS" if run.get("verdict", {}).get("pass") else "FAIL"
    return (f"[{mark}] {run['strategy']:<22} {run['symbol']} {run['tf']:<3}  "
            f"val: Sharpe {v.get('sharpe', '-'):>5}  {v.get('return_pct', '-'):>7} %  |  "
            f"test: Sharpe {t.get('sharpe', '-'):>5}  {t.get('return_pct', '-'):>7} %  "
            f"({run['combos_tested']} combos, {run['duration_s']} s)  {run['id']}")


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(prog="quantlab")
    sub = ap.add_subparsers(dest="cmd", required=True)
    sub.add_parser("list")
    for name in ("run", "run-all"):
        p = sub.add_parser(name)
        if name == "run":
            p.add_argument("strategy")
        p.add_argument("--symbol", default="BTCUSDT")
        p.add_argument("--tf", default="1h")
        p.add_argument("--years", type=float, default=3.0)
        p.add_argument("--fee", type=float, default=Costs.fee)
        p.add_argument("--slippage", type=float, default=Costs.slippage)
        p.add_argument("--idea", default="")
        p.add_argument("--no-refresh", action="store_true", help="ne pas retélécharger les dernières bougies")
    sub.add_parser("status")
    pr = sub.add_parser("promote")
    pr.add_argument("run_id")
    sub.add_parser("forward")
    sub.add_parser("dashboard")
    a = ap.parse_args(argv)

    if a.cmd == "list":
        for name, mod in sorted(strategies.load_all().items()):
            print(f"{name:<22} {mod.FAMILY:<15} {len(lab._grid(mod)):>3} combos  {mod.DESCRIPTION}")
    elif a.cmd in ("run", "run-all"):
        costs = Costs(fee=a.fee, slippage=a.slippage)
        names = [a.strategy] if a.cmd == "run" else sorted(strategies.load_all())
        refresh = not a.no_refresh
        for n in names:
            run = lab.walk_forward(n, a.symbol, a.tf, a.years, costs, idea=a.idea, refresh=refresh)
            refresh = False  # une seule mise à jour des données par commande
            print(_line(run))
            for reason in run["verdict"]["reasons"]:
                print(f"        - {reason}")
        print(f"Mission control : {dashboard.build()}")
    elif a.cmd == "status":
        reg = lab.load_registry()["runs"]
        latest = {}
        for rid, s in sorted(reg.items(), key=lambda kv: kv[1]["created"]):
            latest[(s["strategy"], s["symbol"], s["tf"])] = (rid, s)
        for (st, sym, tf), (rid, s) in sorted(latest.items()):
            v = s.get("validation") or {}
            print(f"{s['status']:<16} {st:<22} {sym} {tf:<3} Sharpe val {v.get('sharpe', '-'):>5}  {rid}")
        print(f"{len(reg)} runs au total")
    elif a.cmd == "promote":
        run = lab.promote(a.run_id)
        print(f"{run['id']} en forward test depuis {run['forward']['start']}")
        dashboard.build()
    elif a.cmd == "forward":
        reg = lab.load_registry()["runs"]
        ids = [rid for rid, s in reg.items() if s["status"] in ("forward_testing",)]
        if not ids:
            print("Aucune stratégie en forward test. Utilise `promote <run_id>` sur une candidate.")
        for rid in ids:
            run = lab.forward_update(rid)
            fw = run["forward"]
            m = fw["metrics"] or {}
            print(f"{run['status']:<16} {rid}  {fw['days']} j  rendement {m.get('return_pct', '-')} %  trades {m.get('trades', 0)}")
        dashboard.build()
    elif a.cmd == "dashboard":
        print(dashboard.build())
    return 0


if __name__ == "__main__":
    sys.exit(main())
