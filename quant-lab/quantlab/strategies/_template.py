"""Modèle à copier pour créer une nouvelle stratégie (les fichiers commençant par _ sont ignorés)."""
from .. import indicators as ta

NAME = "ma_strategie"                 # identique au nom du fichier
DESCRIPTION = "Une phrase : quelle inefficience du marché la stratégie exploite."
SOURCE = "URL de l'indicateur TradingView, de l'article ou du papier d'origine"
FAMILY = "trend"                      # trend | mean_reversion | breakout | momentum | volatility

PARAM_GRID = {
    "length": [10, 20, 50],
    "allow_short": [0, 1],
}


def valid(p: dict) -> bool:
    return True


def signals(df, length, allow_short):
    ma = ta.sma(df["close"], length)
    long_entry = df["close"] > ma
    long_exit = df["close"] < ma
    return ta.hold_state(long_entry, long_exit, long_exit, long_entry)


PINE = """
length = input.int($length, "Longueur")
ma = ta.sma(close, length)
var int target = 0
if close > ma
    target := 1
else if close < ma
    target := -1
"""
