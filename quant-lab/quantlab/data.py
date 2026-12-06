"""Téléchargement et cache des bougies (API publique Binance, sans clé)."""
from __future__ import annotations

import json
import time
import urllib.request
from pathlib import Path

import pandas as pd

BASE_URL = "https://data-api.binance.vision/api/v3/klines"
DATA_DIR = Path(__file__).resolve().parent.parent / "data"

TF_MS = {
    "15m": 15 * 60_000,
    "1h": 60 * 60_000,
    "4h": 4 * 60 * 60_000,
    "1d": 24 * 60 * 60_000,
}
BARS_PER_YEAR = {tf: 365 * 24 * 60 * 60_000 / ms for tf, ms in TF_MS.items()}


def _get(url: str) -> list:
    for attempt in range(4):
        try:
            with urllib.request.urlopen(url, timeout=30) as r:
                return json.loads(r.read())
        except Exception:  # réseau capricieux : on réessaie
            if attempt == 3:
                raise
            time.sleep(2 ** attempt)
    return []


def _download(symbol: str, tf: str, start_ms: int) -> pd.DataFrame:
    rows: list = []
    cursor = start_ms
    while True:
        url = f"{BASE_URL}?symbol={symbol}&interval={tf}&startTime={cursor}&limit=1000"
        batch = _get(url)
        if not batch:
            break
        rows.extend(batch)
        cursor = batch[-1][0] + TF_MS[tf]
        if len(batch) < 1000:
            break
    if not rows:
        return pd.DataFrame(columns=["open", "high", "low", "close", "volume"])
    df = pd.DataFrame(rows).iloc[:, :6]
    df.columns = ["time", "open", "high", "low", "close", "volume"]
    df["time"] = pd.to_datetime(df["time"], unit="ms", utc=True)
    return df.set_index("time").astype(float)


def load(symbol: str = "BTCUSDT", tf: str = "1h", years: float = 3.0, refresh: bool = True) -> pd.DataFrame:
    """Renvoie les bougies OHLCV. Le cache CSV est complété à chaque appel si refresh=True.

    La dernière bougie (encore ouverte) est retirée pour ne jamais trader sur une bougie non clôturée.
    """
    if tf not in TF_MS:
        raise ValueError(f"Unité de temps non gérée : {tf} (choix : {list(TF_MS)})")
    DATA_DIR.mkdir(exist_ok=True)
    path = DATA_DIR / f"{symbol}_{tf}.csv"
    start_ms = int((time.time() - years * 365 * 86400) * 1000)

    if path.exists():
        df = pd.read_csv(path, index_col="time", parse_dates=["time"])
        if refresh:
            last_ms = int(df.index[-1].timestamp() * 1000)
            new = _download(symbol, tf, last_ms)
            df = pd.concat([df, new])
            df = df[~df.index.duplicated(keep="last")].sort_index()
        if int(df.index[0].timestamp() * 1000) > start_ms + TF_MS[tf] * 10:
            older = _download(symbol, tf, start_ms)
            df = pd.concat([older, df])
            df = df[~df.index.duplicated(keep="last")].sort_index()
    else:
        df = _download(symbol, tf, start_ms)

    now_ms = time.time() * 1000
    closed = [ts.timestamp() * 1000 + TF_MS[tf] <= now_ms for ts in df.index]
    df = df[closed]
    df.to_csv(path, index_label="time")
    return df
