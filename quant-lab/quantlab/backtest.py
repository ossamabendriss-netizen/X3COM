"""Moteur de backtest vectorisé, calé sur le comportement par défaut de TradingView.

- Le signal est calculé à la clôture de la bougie t.
- L'ordre est exécuté à l'ouverture de la bougie t+1 (comportement par défaut de strategy()).
- Les frais et le glissement sont payés à chaque changement de position.
"""
from __future__ import annotations

from dataclasses import dataclass, field

import numpy as np
import pandas as pd


@dataclass
class Costs:
    fee: float = 0.0006       # 0,06 % par côté (taker Binance avec remise, ordre de grandeur réaliste)
    slippage: float = 0.0002  # 0,02 % de glissement par côté

    @property
    def per_side(self) -> float:
        return self.fee + self.slippage


@dataclass
class Result:
    metrics: dict
    equity: pd.Series                # capital normalisé (départ = 1)
    trades: list = field(default_factory=list)


def run(df: pd.DataFrame, target: pd.Series, costs: Costs, bars_per_year: float) -> Result:
    """Rejoue une série de positions cibles (1 = long, 0 = neutre, -1 = short)."""
    target = target.reindex(df.index).fillna(0).clip(-1, 1)
    held = target.shift(1).fillna(0)                      # position détenue pendant la bougie t
    opens = df["open"]
    bar_ret = (opens.shift(-1) / opens - 1).fillna(0)     # ouverture t -> ouverture t+1
    turnover = (held - held.shift(1).fillna(0)).abs()
    # Quantité fixe pendant un trade (comme TradingView et un vrai compte) : la valeur d'un short ne se
    # recompose pas à chaque bougie. On suit donc le prix d'entrée de chaque segment de position.
    segment = (held != held.shift(1)).cumsum()
    entry = opens.groupby(segment).transform("first")
    nxt = opens.shift(-1).fillna(opens)
    m_start = 1 + held * (opens / entry - 1)
    m_end = 1 + held * (nxt / entry - 1)
    trade_ret = (m_end.clip(lower=0) / m_start.where(m_start > 0) - 1).fillna(-1 * (held != 0)).where(held != 0, 0)
    strat_ret = trade_ret - turnover * costs.per_side
    equity = (1 + strat_ret).cumprod()
    trades = extract_trades(df, held, costs)
    return Result(metrics=compute_metrics(equity, strat_ret, trades, bars_per_year), equity=equity, trades=trades)


def extract_trades(df: pd.DataFrame, held: pd.Series, costs: Costs) -> list[dict]:
    trades: list[dict] = []
    h = held.to_numpy()
    opens = df["open"].to_numpy()
    idx = df.index
    cur_side, entry_i = 0, None
    for i in range(len(h)):
        side = int(h[i])
        if side != cur_side:
            if cur_side != 0 and entry_i is not None:
                trades.append(_trade(idx, opens, entry_i, i, cur_side, costs))
            cur_side, entry_i = side, (i if side != 0 else None)
    if cur_side != 0 and entry_i is not None and entry_i < len(h) - 1:
        t = _trade(idx, opens, entry_i, len(h) - 1, cur_side, costs)
        t["open"] = True
        trades.append(t)
    return trades


def _trade(idx, opens, i_in: int, i_out: int, side: int, costs: Costs) -> dict:
    gross = side * (opens[i_out] / opens[i_in] - 1)
    net = (1 + gross) * (1 - costs.per_side) ** 2 - 1
    return {
        "side": "long" if side == 1 else "short",
        "entry_time": idx[i_in].isoformat(),
        "exit_time": idx[i_out].isoformat(),
        "entry": round(float(opens[i_in]), 6),
        "exit": round(float(opens[i_out]), 6),
        "bars": int(i_out - i_in),
        "pnl_pct": round(float(net) * 100, 3),
        "open": False,
    }


def compute_metrics(equity: pd.Series, rets: pd.Series, trades: list, bars_per_year: float) -> dict:
    n = len(rets)
    if n < 2:
        return {}
    total = float(equity.iloc[-1] - 1)
    years = n / bars_per_year
    cagr = float(equity.iloc[-1] ** (1 / years) - 1) if equity.iloc[-1] > 0 and years > 0 else -1.0
    std = float(rets.std())
    sharpe = float(rets.mean() / std * np.sqrt(bars_per_year)) if std > 0 else 0.0
    downside = rets[rets < 0].std()
    sortino = float(rets.mean() / downside * np.sqrt(bars_per_year)) if downside and downside > 0 else 0.0
    peak = equity.cummax()
    max_dd = float((equity / peak - 1).min())
    closed = [t for t in trades if not t["open"]]
    wins = [t["pnl_pct"] for t in closed if t["pnl_pct"] > 0]
    losses = [t["pnl_pct"] for t in closed if t["pnl_pct"] <= 0]
    pf = (sum(wins) / abs(sum(losses))) if losses and sum(losses) != 0 else (float("inf") if wins else 0.0)
    exposure = float((rets != 0).mean())
    return {
        "return_pct": round(total * 100, 2),
        "cagr_pct": round(cagr * 100, 2),
        "sharpe": round(sharpe, 2),
        "sortino": round(sortino, 2),
        "max_dd_pct": round(max_dd * 100, 2),
        "trades": len(closed),
        "win_rate_pct": round(len(wins) / len(closed) * 100, 1) if closed else 0.0,
        "profit_factor": round(pf, 2) if np.isfinite(pf) else 99.0,
        "avg_trade_pct": round(float(np.mean([t["pnl_pct"] for t in closed])), 3) if closed else 0.0,
        "exposure_pct": round(exposure * 100, 1),
        "bars": n,
    }


def slice_metrics(df: pd.DataFrame, target: pd.Series, start, end, costs: Costs, bars_per_year: float) -> Result:
    """Backteste sur [start, end) en utilisant l'historique antérieur pour chauffer les indicateurs.

    `target` doit avoir été calculé sur tout l'historique : on ne coupe qu'au moment de mesurer.
    """
    sub = df.loc[start:end]
    if end is not None and len(sub) and sub.index[-1] == end:
        sub = sub.iloc[:-1]
    return run(sub, target.loc[sub.index], costs, bars_per_year)


def buy_and_hold(df: pd.DataFrame, costs: Costs, bars_per_year: float) -> Result:
    return run(df, pd.Series(1, index=df.index), costs, bars_per_year)
