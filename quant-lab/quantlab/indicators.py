"""Indicateurs calculés comme dans Pine Script (TradingView), pour que les backtests correspondent."""
from __future__ import annotations

import numpy as np
import pandas as pd


def sma(s: pd.Series, n: int) -> pd.Series:
    return s.rolling(n).mean()


def ema(s: pd.Series, n: int) -> pd.Series:
    """ta.ema : alpha = 2/(n+1), amorcée par une moyenne simple."""
    out = s.ewm(span=n, adjust=False).mean()
    out.iloc[: n - 1] = np.nan
    return out


def rma(s: pd.Series, n: int) -> pd.Series:
    """ta.rma (moyenne de Wilder), utilisée par RSI et ATR."""
    out = s.ewm(alpha=1 / n, adjust=False).mean()
    out.iloc[: n - 1] = np.nan
    return out


def rsi(close: pd.Series, n: int) -> pd.Series:
    d = close.diff()
    up = rma(d.clip(lower=0), n)
    down = rma((-d).clip(lower=0), n)
    rs = up / down
    return 100 - 100 / (1 + rs)


def true_range(df: pd.DataFrame) -> pd.Series:
    prev = df["close"].shift(1)
    return pd.concat(
        [df["high"] - df["low"], (df["high"] - prev).abs(), (df["low"] - prev).abs()], axis=1
    ).max(axis=1)


def atr(df: pd.DataFrame, n: int) -> pd.Series:
    return rma(true_range(df), n)


def stdev(s: pd.Series, n: int) -> pd.Series:
    """ta.stdev : écart-type de population (ddof=0)."""
    return s.rolling(n).std(ddof=0)


def highest(s: pd.Series, n: int) -> pd.Series:
    return s.rolling(n).max()


def lowest(s: pd.Series, n: int) -> pd.Series:
    return s.rolling(n).min()


def supertrend(df: pd.DataFrame, factor: float, n: int) -> pd.Series:
    """Direction de ta.supertrend : -1 = tendance haussière, 1 = baissière (convention Pine)."""
    a = atr(df, n).to_numpy()
    hl2 = ((df["high"] + df["low"]) / 2).to_numpy()
    close = df["close"].to_numpy()
    up = hl2 - factor * a
    dn = hl2 + factor * a
    direction = np.full(len(df), np.nan)
    st = np.full(len(df), np.nan)
    for i in range(len(df)):
        if np.isnan(a[i]):
            continue
        if i > 0 and not np.isnan(st[i - 1]):
            up[i] = up[i] if (up[i] > up[i - 1] or close[i - 1] < up[i - 1]) else up[i - 1]
            dn[i] = dn[i] if (dn[i] < dn[i - 1] or close[i - 1] > dn[i - 1]) else dn[i - 1]
            if st[i - 1] == dn[i - 1]:
                direction[i] = -1 if close[i] > dn[i] else 1
            else:
                direction[i] = 1 if close[i] < up[i] else -1
        else:
            direction[i] = 1
        st[i] = up[i] if direction[i] == -1 else dn[i]
    return pd.Series(direction, index=df.index)


def hold_state(long_entry: pd.Series, long_exit: pd.Series,
               short_entry: pd.Series | None = None, short_exit: pd.Series | None = None) -> pd.Series:
    """Transforme des conditions d'entrée/sortie en position cible (1, 0, -1), comme un `var int` en Pine.

    Ordre de priorité sur une même bougie : entrées, puis sorties de la position en cours.
    """
    le = long_entry.fillna(False).to_numpy()
    lx = long_exit.fillna(False).to_numpy()
    se = short_entry.fillna(False).to_numpy() if short_entry is not None else np.zeros(len(le), bool)
    sx = short_exit.fillna(False).to_numpy() if short_exit is not None else np.zeros(len(le), bool)
    out = np.zeros(len(le), dtype=int)
    state = 0
    for i in range(len(le)):
        if le[i]:
            state = 1
        elif se[i]:
            state = -1
        elif state == 1 and lx[i]:
            state = 0
        elif state == -1 and sx[i]:
            state = 0
        out[i] = state
    return pd.Series(out, index=long_entry.index)


def dmi(df: pd.DataFrame, di_len: int, adx_len: int):
    """ta.dmi : renvoie (+DI, -DI, ADX)."""
    up = df["high"].diff()
    down = -df["low"].diff()
    plus_dm = up.where((up > down) & (up > 0), 0.0)
    minus_dm = down.where((down > up) & (down > 0), 0.0)
    tr = rma(true_range(df), di_len)
    plus = 100 * rma(plus_dm, di_len) / tr
    minus = 100 * rma(minus_dm, di_len) / tr
    dx = 100 * (plus - minus).abs() / (plus + minus).replace(0, np.nan)
    return plus, minus, rma(dx.fillna(0), adx_len)
