"""Ligne de commande du labo.

  python -m quantlab list                          stratégies disponibles
  python -m quantlab run ema_cross [--symbol ETHUSDT --tf 4h --idea "..."]
  python -m quantlab run-all [--symbol BTCUSDT --tf 1h]
  python -m quantlab status                        état du registre
  python -m quantlab promote <run_id>              gèle une candidate et lance son forward test
  python -m quantlab forward                       met à jour tous les forward tests
  python -m quantlab dashboard                     régénère dashboard/index.html
  python -m quantlab live                          régénère dashboard/live.html (trades en direct)
  python -m quantlab paper start <run_id> [--capital 10000 --size 0.5 --max-dd 0.25]
  python -m quantlab paper tick                    traite les nouvelles bougies (à lancer par cron)
  python -m quantlab paper run                     bot permanent : se réveille à chaque clôture
  python -m quantlab paper status | stop <nom>
"""
from __future__ import annotations

import argparse
import json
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
        p.add_argument("--params", help='réglages figés en JSON, sans optimisation, ex. \'{"length": 20}\'')
    sub.add_parser("status")
    cp = sub.add_parser("campaign", help="toutes les stratégies sur plusieurs marchés + rapport de robustesse")
    cp.add_argument("--markets", default="BTCUSDT:1h,ETHUSDT:1h,BTCUSDT:4h,ETHUSDT:4h,SOLUSDT:4h,BNBUSDT:4h,BTCUSDT:1d,ETHUSDT:1d,SOLUSDT:1d,BNBUSDT:1d")
    cp.add_argument("--only", default="", help="liste de stratégies séparées par des virgules")
    pr = sub.add_parser("promote")
    pr.add_argument("run_id")
    sub.add_parser("forward")
    sub.add_parser("dashboard")
    sub.add_parser("live")
    pp = sub.add_parser("paper")
    psub = pp.add_subparsers(dest="pcmd", required=True)
    ps = psub.add_parser("start")
    ps.add_argument("run_id")
    ps.add_argument("--name")
    ps.add_argument("--capital", type=float, default=10_000)
    ps.add_argument("--size", type=float, default=1.0, help="fraction du capital par position (0-1)")
    ps.add_argument("--max-dd", type=float, default=0.25, help="coupe-circuit (0.25 = -25 %%)")
    ps.add_argument("--join", action="store_true", help="prendre la position en cours sans attendre de signal")
    ps.add_argument("--replay-from", help="démarrer dans le passé (date ISO) pour rejouer et vérifier le bot")
    psub.add_parser("tick")
    psub.add_parser("run")
    psub.add_parser("status")
    pst = psub.add_parser("stop")
    pst.add_argument("name")
    a = ap.parse_args(argv)

    if a.cmd == "list":
        for name, mod in sorted(strategies.load_all().items()):
            print(f"{name:<22} {mod.FAMILY:<15} {len(lab._grid(mod)):>3} combos  {mod.DESCRIPTION}")
    elif a.cmd in ("run", "run-all"):
        costs = Costs(fee=a.fee, slippage=a.slippage)
        names = [a.strategy] if a.cmd == "run" else sorted(strategies.load_all())
        refresh = not a.no_refresh
        for n in names:
            fixed = json.loads(a.params) if a.params else None
            run = lab.walk_forward(n, a.symbol, a.tf, a.years, costs, idea=a.idea, refresh=refresh, fixed=fixed)
            refresh = False  # une seule mise à jour des données par commande
            print(_line(run))
            for reason in run["verdict"]["reasons"]:
                print(f"        - {reason}")
        print(f"Mission control : {dashboard.build()}")
    elif a.cmd == "campaign":
        names = [n for n in a.only.split(",") if n] or sorted(strategies.load_all())
        passed: dict[str, list] = {}
        total = 0
        for mk in a.markets.split(","):
            sym, tf = mk.split(":")
            years = 6.0 if tf == "1d" else 3.0
            refresh = True
            for n in names:
                if n == "hour_seasonality" and tf != "1h":
                    continue
                run = lab.walk_forward(n, sym, tf, years, refresh=refresh)
                refresh = False
                total += run["combos_tested"]
                print(_line(run)[:150])
                if run["verdict"]["pass"]:
                    passed.setdefault(n, []).append(run["id"])
        print(f"\n{total} backtests. Stratégies candidates sur au moins 2 marchés (robustes) :")
        robust = {k: v for k, v in passed.items() if len(v) >= 2}
        for k, v in robust.items():
            print(f"  {k} : {len(v)} marchés -> {', '.join(v)}")
        if not robust:
            print("  aucune")
        single = {k: v for k, v in passed.items() if len(v) == 1}
        for k, v in single.items():
            print(f"  (un seul marché, à traiter avec méfiance) {k} -> {v[0]}")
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
    elif a.cmd == "paper":
        from . import paper
        if a.pcmd == "start":
            acc = paper.start(a.run_id, a.name, a.capital, a.size, a.max_dd, a.join, a.replay_from)
            print(f"Compte papier {acc['name']} ouvert ({'rejeu depuis ' + acc['start_bar'] if acc['replay'] else 'en direct'}).")
            if acc["run_status"] not in ("candidate", "forward_testing", "forward_pass"):
                print(f"Attention : ce run est '{acc['run_status']}', il n'a pas passé la validation.")
            if acc["replay"]:
                acc = paper.tick(acc["name"])
        elif a.pcmd == "tick":
            for acc in paper.all_accounts():
                if acc["status"] == "active":
                    paper.tick(acc["name"])
        elif a.pcmd == "run":
            paper.run_forever()
        elif a.pcmd == "stop":
            paper.stop(a.name)
        if a.pcmd in ("start", "tick", "status", "stop"):
            for acc in paper.all_accounts():
                r = paper.report(acc)
                pos = {1: "LONG", -1: "SHORT", 0: "flat"}[acc["side"]]
                bt = r.get("backtest_return_pct")
                print(f"{acc['status']:<8} {acc['name']:<34} {acc['equity']:>10.2f} USDT ({r['return_pct']:+.2f} %)  "
                      f"{pos:<5} {r['trades']} trades  DD {r['max_dd_pct']} %  frais {r['fees_paid']}"
                      + (f"  | backtest même période {bt:+.2f} %" if bt is not None else ""))
        dashboard.build()
    elif a.cmd == "live":
        from . import live
        print(live.build())
    elif a.cmd == "dashboard":
        print(dashboard.build())
    return 0


if __name__ == "__main__":
    sys.exit(main())
