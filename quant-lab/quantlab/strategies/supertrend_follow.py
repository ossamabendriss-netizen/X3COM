from .. import indicators as ta

NAME = "supertrend_follow"
DESCRIPTION = "Suivi de tendance par Supertrend (stop suiveur basé sur l'ATR)."
SOURCE = "Olivier Seban ; indicateur intégré TradingView ta.supertrend"
FAMILY = "trend"

PARAM_GRID = {
    "factor": [2.0, 3.0, 4.0],
    "atr_len": [10, 14, 21],
    "allow_short": [0, 1],
}


def signals(df, factor, atr_len, allow_short):
    d = ta.supertrend(df, factor, atr_len)
    return ta.hold_state(d < 0, d > 0, d > 0, d < 0)


PINE = """
[st, dir] = ta.supertrend($factor, $atr_len)
var int target = 0
if dir < 0
    target := 1
else if dir > 0
    target := -1
"""
