from .. import indicators as ta

NAME = "rsi_reversion"
DESCRIPTION = "Retour à la moyenne : achat en survente RSI, sortie quand le RSI revient au-dessus du seuil de sortie."
SOURCE = "Wilder (1978), 'New Concepts in Technical Trading Systems' ; variantes Connors RSI"
FAMILY = "mean_reversion"

PARAM_GRID = {
    "length": [2, 7, 14],
    "oversold": [10, 20, 30],
    "exit_level": [50, 60, 70],
    "trend_len": [0, 200],
    "allow_short": [0],
}


def valid(p):
    return p["oversold"] < p["exit_level"]


def signals(df, length, oversold, exit_level, trend_len, allow_short):
    r = ta.rsi(df["close"], length)
    entry = r < oversold
    if trend_len:
        entry = entry & (df["close"] > ta.sma(df["close"], trend_len))
    return ta.hold_state(entry, r > exit_level)


PINE = """
rsiLen = input.int($length, "RSI")
oversold = input.float($oversold, "Survente")
exitLevel = input.float($exit_level, "Niveau de sortie")
trendLen = input.int($trend_len, "Filtre de tendance SMA (0 = aucun)")
r = ta.rsi(close, rsiLen)
smaTrend = ta.sma(close, math.max(trendLen, 1))
trendOk = trendLen == 0 ? true : close > smaTrend
var int target = 0
if r < oversold and trendOk
    target := 1
else if target == 1 and r > exitLevel
    target := 0
"""
