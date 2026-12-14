"""Page « trades en direct » : tous les comptes papier, positions ouvertes valorisées au prix actuel,
historique des trades et des ordres. Génère dashboard/live.html (données intégrées dans la page)."""
from __future__ import annotations

import json
import time
from datetime import datetime, timezone
from pathlib import Path

import requests

from . import paper

OUT = Path(__file__).resolve().parent.parent / "dashboard" / "live.html"
TEMPLATE = Path(__file__).resolve().parent / "live_template.html"
API = "https://data-api.binance.vision/api/v3/ticker/price"


def _group(name: str) -> str:
    if name.startswith("KS-"):
        return "Crypto Keltner"
    if name.startswith("OR-"):
        return "Or"
    return "Crypto essais"


def _prices(symbols: set[str]) -> dict[str, float]:
    out = {}
    if not symbols:
        return out
    try:
        r = requests.get(API, params={"symbols": json.dumps(sorted(symbols), separators=(",", ":"))}, timeout=20)
        r.raise_for_status()
        out = {d["symbol"]: float(d["price"]) for d in r.json()}
    except Exception:
        for s in symbols:
            try:
                out[s] = float(requests.get(API, params={"symbol": s}, timeout=10).json()["price"])
            except Exception:
                pass
    return out


def _thin(curve, n=300):
    if len(curve) <= n:
        return curve
    step = len(curve) / n
    return [curve[int(i * step)] for i in range(n)] + [curve[-1]]


def build() -> Path:
    accs = paper.all_accounts()
    px = _prices({a["symbol"] for a in accs})
    now = int(time.time())
    rows = []
    for a in accs:
        p = px.get(a["symbol"])
        side = a.get("side", 0)
        live_eq = a["cash"] + a["qty"] * p if (side and p) else a["equity"]
        c = a["costs"]
        unreal = None
        if side and p:
            q = abs(a["qty"])
            unreal = side * q * (p - a["entry_price"]) - q * a["entry_price"] * c["fee"]  # frais d'entrée inclus
        curve = [list(x) for x in a["equity_curve"]]
        if side and p:
            curve.append([now, round(live_eq, 2)])
        peak = max([a["capital"]] + [v for _, v in curve])
        rows.append({
            "name": a["name"], "group": _group(a["name"]), "strategy": a["strategy"], "symbol": a["symbol"],
            "tf": a["tf"], "params": a["params"], "status": a["status"], "capital": a["capital"],
            "side": side, "qty": abs(a["qty"]), "entry": a.get("entry_price"), "entry_time": a.get("entry_time"),
            "price": p, "unreal": round(unreal, 2) if unreal is not None else None,
            "equity": round(live_eq, 2), "realized": round(sum(t["pnl"] for t in a["trades"]), 2),
            "fees": round(a["fees_paid"], 2), "dd": round((live_eq / peak - 1) * 100, 2),
            "max_dd_limit": a["max_dd"], "trades": a["trades"], "fills": a["fills"][-60:],
            "curve": _thin(curve), "created": a["created"], "last_bar": a.get("last_bar"),
            "log": a.get("log", [])[-20:],
        })
    payload = {"generated": datetime.now(timezone.utc).isoformat(timespec="seconds"), "accounts": rows}
    blob = json.dumps(payload, ensure_ascii=False, separators=(",", ":")).replace("</", "<\\/")
    html = TEMPLATE.read_text(encoding="utf-8").replace("__DATA__", blob)
    OUT.parent.mkdir(exist_ok=True)
    OUT.write_text(html, encoding="utf-8")
    return OUT
