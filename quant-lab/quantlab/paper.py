"""Trading papier en temps réel : un bot qui agit à chaque clôture de bougie, sans argent réel.

Fonctionnement d'un tick :
1. télécharge les bougies clôturées depuis le dernier passage ;
2. recalcule la position cible de la stratégie (mêmes paramètres gelés que le backtest) ;
3. pour chaque nouvelle bougie, si la cible change, simule l'ordre au marché au prix de clôture,
   avec glissement et frais, comme un bot qui réagit juste après la clôture ;
4. met à jour le capital, le drawdown et le coupe-circuit, puis notifie (Telegram ou webhook, facultatif).

Comptes : un fichier JSON par compte dans results/paper/.
"""
from __future__ import annotations

import json
import os
import time
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

import pandas as pd

from . import data, lab, strategies
from .backtest import Costs, slice_metrics

PAPER_DIR = lab.RESULTS / "paper"


def _now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def _path(name: str) -> Path:
    return PAPER_DIR / f"{name}.json"


def load(name: str) -> dict:
    return json.loads(_path(name).read_text())


def save(acc: dict) -> None:
    PAPER_DIR.mkdir(parents=True, exist_ok=True)
    _path(acc["name"]).write_text(json.dumps(acc, indent=1, ensure_ascii=False))


def all_accounts() -> list[dict]:
    if not PAPER_DIR.exists():
        return []
    return [json.loads(p.read_text()) for p in sorted(PAPER_DIR.glob("*.json"))]


# ------------------------------------------------------------------ création

def start(run_id: str, name: str | None = None, capital: float = 10_000.0, size: float = 1.0,
          max_dd: float = 0.25, join: bool = False, replay_from: str | None = None) -> dict:
    """Ouvre un compte papier à partir d'un run (paramètres gelés).

    size : fraction du capital engagée par position (1.0 = 100 %).
    max_dd : coupe-circuit, le bot s'arrête si le capital recule de plus de max_dd depuis son plus haut.
    join : prendre tout de suite la position en cours au lieu d'attendre le prochain signal.
    replay_from : date ISO de départ dans le passé, pour rejouer et vérifier le bot (test).
    """
    run = lab.load_run(run_id)
    if not run.get("params"):
        raise ValueError(f"{run_id} n'a pas de paramètres exploitables")
    if not 0 < size <= 1:
        raise ValueError("size doit être entre 0 et 1")
    name = name or f"{run['strategy']}-{run['symbol']}-{run['tf']}"
    if _path(name).exists():
        raise FileExistsError(f"Le compte papier {name} existe déjà (`paper stop {name}` puis supprime-le, ou choisis --name)")
    df = data.load(run["symbol"], run["tf"], refresh=True)
    if replay_from:
        last = df.index[df.index <= pd.Timestamp(replay_from, tz="UTC")][-1]
    else:
        last = df.index[-1]
    acc = {
        "name": name, "run_id": run_id, "strategy": run["strategy"], "symbol": run["symbol"], "tf": run["tf"],
        "params": run["params"], "costs": run["costs"], "run_status": run["status"],
        "capital": capital, "size": size, "max_dd": max_dd,
        "status": "active", "created": _now(), "replay": bool(replay_from),
        "start_bar": last.isoformat(), "last_bar": last.isoformat(),
        "wait_for_signal": not join,
        "cash": capital, "qty": 0.0, "side": 0, "entry_price": None, "entry_time": None,
        "peak": capital, "equity": capital, "fees_paid": 0.0,
        "fills": [], "trades": [], "equity_curve": [[int(last.timestamp()), capital]], "log": [],
    }
    _log(acc, f"Compte ouvert : {capital:.0f} USDT, {size:.0%} du capital par position, coupe-circuit à -{max_dd:.0%}")
    save(acc)
    return acc


def stop(name: str, reason: str = "arrêt manuel") -> dict:
    acc = load(name)
    if acc["side"] != 0:
        df = data.load(acc["symbol"], acc["tf"], refresh=True)
        _close(acc, float(df["close"].iloc[-1]), df.index[-1], reason, late=False)
    acc["status"] = "stopped"
    _log(acc, f"Bot arrêté : {reason}")
    save(acc)
    _notify(acc, f"⏹ {acc['name']} arrêté ({reason}). Capital {acc['equity']:.2f} USDT")
    return acc


# ------------------------------------------------------------------ moteur

def tick(name: str) -> dict:
    """Traite toutes les bougies clôturées depuis le dernier passage."""
    acc = load(name)
    if acc["status"] != "active":
        return acc
    mod = strategies.get(acc["strategy"])
    df = data.load(acc["symbol"], acc["tf"], refresh=True)
    target = lab.compute_target(mod, df, acc["params"])
    last = pd.Timestamp(acc["last_bar"])
    new_bars = df.index[df.index > last]
    if len(new_bars) == 0:
        return acc
    newest = new_bars[-1]
    for ts in new_bars:
        price = float(df.at[ts, "close"])
        want = int(target.at[ts])
        late = ts != newest and not acc["replay"]  # bougie ratée pendant que le bot était éteint
        if acc["wait_for_signal"]:
            # On attend un vrai changement de signal pour ne pas entrer au milieu d'un mouvement.
            prev = int(target.shift(1).fillna(0).at[ts])
            if want != prev:
                acc["wait_for_signal"] = False
        if not acc["wait_for_signal"] and want != acc["side"]:
            if acc["side"] != 0:
                _close(acc, price, ts, "signal", late)
            if want != 0:
                _open(acc, want, price, ts, late)
        _mark(acc, price, ts)
        if acc["equity"] / acc["peak"] - 1 < -acc["max_dd"]:
            if acc["side"] != 0:
                _close(acc, price, ts, "coupe-circuit", late)
                _mark(acc, price, ts)
            acc["status"] = "stopped"
            msg = f"Coupe-circuit : drawdown supérieur à {acc['max_dd']:.0%}, bot arrêté"
            _log(acc, msg, ts)
            _notify(acc, f"🛑 {acc['name']} : {msg}. Capital {acc['equity']:.2f} USDT")
            break
    acc["last_bar"] = newest.isoformat() if acc["status"] == "active" else acc["last_bar"]
    acc["last_tick"] = _now()
    save(acc)
    return acc


def _costs(acc) -> Costs:
    return Costs(**acc["costs"])


def _open(acc, side: int, price: float, ts, late: bool) -> None:
    c = _costs(acc)
    fill = price * (1 + c.slippage * side)          # on achète un peu plus cher, on vend un peu moins cher
    notional = acc["equity"] * acc["size"]
    qty = notional / fill
    fee = notional * c.fee
    acc["cash"] -= side * qty * fill + fee
    acc["qty"] = side * qty
    acc["side"] = side
    acc["entry_price"], acc["entry_time"] = fill, ts.isoformat()
    acc["fees_paid"] += fee
    _fill(acc, "BUY" if side == 1 else "SELL", qty, fill, fee, ts, "ouverture " + ("long" if side == 1 else "short"), late)


def _close(acc, price: float, ts, reason: str, late: bool) -> None:
    c = _costs(acc)
    side = acc["side"]
    qty = abs(acc["qty"])
    fill = price * (1 - c.slippage * side)
    fee = qty * fill * c.fee
    acc["cash"] += side * qty * fill - fee
    pnl = side * qty * (fill - acc["entry_price"]) - fee - qty * acc["entry_price"] * c.fee
    acc["trades"].append({
        "side": "long" if side == 1 else "short", "entry_time": acc["entry_time"], "exit_time": ts.isoformat(),
        "entry": round(acc["entry_price"], 6), "exit": round(fill, 6), "pnl": round(pnl, 2),
        "pnl_pct": round(pnl / (qty * acc["entry_price"]) * 100, 3), "reason": reason,
    })
    acc["fees_paid"] += fee
    _fill(acc, "SELL" if side == 1 else "BUY", qty, fill, fee, ts, f"clôture ({reason}), P&L {pnl:+.2f} USDT", late)
    acc["qty"], acc["side"], acc["entry_price"], acc["entry_time"] = 0.0, 0, None, None


def _mark(acc, price: float, ts) -> None:
    acc["equity"] = acc["cash"] + acc["qty"] * price
    acc["peak"] = max(acc["peak"], acc["equity"])
    acc["equity_curve"].append([int(ts.timestamp()), round(acc["equity"], 2)])
    if len(acc["equity_curve"]) > 5000:
        acc["equity_curve"] = acc["equity_curve"][::2]


def _fill(acc, action, qty, price, fee, ts, note, late) -> None:
    f = {"time": ts.isoformat(), "action": action, "qty": round(qty, 8), "price": round(price, 6),
         "fee": round(fee, 4), "note": note, "late": late}
    acc["fills"].append(f)
    tag = " [rattrapage : bougie ratée, en réel cet ordre aurait été passé plus tard]" if late else ""
    _log(acc, f"{action} {qty:.6f} {acc['symbol']} à {price:.4f} : {note}{tag}", ts)
    if not acc["replay"]:
        _notify(acc, f"{'🟢' if action == 'BUY' else '🔴'} {acc['name']} {action} {qty:.6f} @ {price:.4f}\n{note}")


def _log(acc, msg: str, ts=None) -> None:
    acc["log"].append({"at": _now(), "bar": ts.isoformat() if ts is not None else None, "msg": msg})
    acc["log"] = acc["log"][-300:]


# ------------------------------------------------------------------ suivi

def report(acc: dict) -> dict:
    """Compare le compte papier au backtest sur la même période (écart d'exécution)."""
    closed = acc["trades"]
    wins = [t for t in closed if t["pnl"] > 0]
    ret = acc["equity"] / acc["capital"] - 1
    dd = min((v / max(x[1] for x in acc["equity_curve"][: i + 1]) - 1)
             for i, (_, v) in enumerate(acc["equity_curve"])) if acc["equity_curve"] else 0
    out = {
        "return_pct": round(ret * 100, 2), "max_dd_pct": round(dd * 100, 2), "trades": len(closed),
        "win_rate_pct": round(len(wins) / len(closed) * 100, 1) if closed else 0.0,
        "fees_paid": round(acc["fees_paid"], 2), "bars": len(acc["equity_curve"]) - 1,
    }
    try:
        mod = strategies.get(acc["strategy"])
        df = data.load(acc["symbol"], acc["tf"], refresh=False)
        target = lab.compute_target(mod, df, acc["params"])
        start = pd.Timestamp(acc["start_bar"])
        end = pd.Timestamp(acc["last_bar"])
        if (df.index > start).sum() > 2:
            bt = slice_metrics(df, target, start, None, _costs(acc), data.BARS_PER_YEAR[acc["tf"]])
            sub = bt.equity.loc[:end]
            out["backtest_return_pct"] = round(float(sub.iloc[-1] - 1) * 100 * acc["size"], 2) if len(sub) else None
    except Exception:
        pass
    return out


def next_close(tf: str) -> float:
    """Horodatage (s) de la prochaine clôture de bougie."""
    step = data.TF_MS[tf] / 1000
    return (time.time() // step + 1) * step


def run_forever(delay: float = 15.0) -> None:
    """Boucle du bot : se réveille juste après chaque clôture de bougie et traite tous les comptes actifs."""
    print("Bot papier démarré. Ctrl+C pour arrêter.")
    while True:
        accounts = [a for a in all_accounts() if a["status"] == "active" and not a["replay"]]
        if not accounts:
            print("Aucun compte papier actif.")
            return
        wake = min(next_close(a["tf"]) for a in accounts) + delay
        wait = max(1.0, wake - time.time())
        print(f"{_now()}  prochain réveil dans {wait / 60:.1f} min")
        time.sleep(wait)
        for a in accounts:
            try:
                acc = tick(a["name"])
                print(f"{_now()}  {acc['name']:<34} capital {acc['equity']:>10.2f}  position {acc['side']:+d}  {acc['status']}")
            except Exception as e:  # un compte en erreur ne doit pas arrêter les autres
                print(f"{_now()}  {a['name']} : erreur {e}")
        from . import dashboard
        dashboard.build()


# ------------------------------------------------------------------ notifications

def _notify(acc: dict, text: str) -> None:
    """Facultatif : TELEGRAM_BOT_TOKEN + TELEGRAM_CHAT_ID, ou PAPER_WEBHOOK_URL (JSON POST)."""
    token, chat = os.environ.get("TELEGRAM_BOT_TOKEN"), os.environ.get("TELEGRAM_CHAT_ID")
    hook = os.environ.get("PAPER_WEBHOOK_URL")
    try:
        if token and chat:
            body = json.dumps({"chat_id": chat, "text": "[PAPIER] " + text}).encode()
            req = urllib.request.Request(f"https://api.telegram.org/bot{token}/sendMessage", body,
                                         {"Content-Type": "application/json"})
            urllib.request.urlopen(req, timeout=10)
        if hook:
            body = json.dumps({"paper": True, "account": acc["name"], "text": text}).encode()
            urllib.request.urlopen(urllib.request.Request(hook, body, {"Content-Type": "application/json"}), timeout=10)
    except Exception as e:
        _log(acc, f"Notification impossible : {e}")
