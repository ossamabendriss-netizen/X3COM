from .. import indicators as ta

NAME = "ema_cross"
DESCRIPTION = "Suivi de tendance : position dans le sens du croisement de deux moyennes mobiles exponentielles."
SOURCE = "Classique (Appel, années 1970) - ex. TradingView 'MA Cross'"
FAMILY = "trend"

PARAM_GRID = {
    "fast": [10, 20, 30, 50],
    "slow": [50, 100, 150, 200],
    "allow_short": [0, 1],
}


def valid(p):
    return p["fast"] * 2 <= p["slow"]


def signals(df, fast, slow, allow_short):
    f, s = ta.ema(df["close"], fast), ta.ema(df["close"], slow)
    return ta.hold_state(f > s, f < s, f < s, f > s)


PINE = """
fastLen = input.int($fast, "EMA rapide")
slowLen = input.int($slow, "EMA lente")
f = ta.ema(close, fastLen)
s = ta.ema(close, slowLen)
var int target = 0
if f > s
    target := 1
else if f < s
    target := -1
"""
