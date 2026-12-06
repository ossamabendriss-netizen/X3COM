from .. import indicators as ta

NAME = "adx_trend"
DESCRIPTION = ("Tendance filtrée par l'ADX : on suit la direction des DI seulement quand l'ADX montre une "
               "tendance établie, et on sort quand elle s'essouffle.")
SOURCE = "J. Welles Wilder, 'New Concepts in Technical Trading Systems' (1978) ; indicateur TradingView ta.dmi"
FAMILY = "trend"

PARAM_GRID = {
    "di_len": [14, 28],
    "adx_min": [20, 25, 30],
    "trend_len": [50, 100],
    "allow_short": [0, 1],
}


def signals(df, di_len, adx_min, trend_len, allow_short):
    plus, minus, adx = ta.dmi(df, di_len, di_len)
    c = df["close"]
    trend = ta.ema(c, trend_len)
    strong = adx > adx_min
    return ta.hold_state(strong & (plus > minus) & (c > trend), (minus > plus) | (c < trend),
                         strong & (minus > plus) & (c < trend), (plus > minus) | (c > trend))


PINE = """
[diPlus, diMinus, adx] = ta.dmi($di_len, $di_len)
trend = ta.ema(close, $trend_len)
strong = adx > $adx_min
var int target = 0
if strong and diPlus > diMinus and close > trend
    target := 1
else if strong and diMinus > diPlus and close < trend
    target := -1
else if target == 1 and (diMinus > diPlus or close < trend)
    target := 0
else if target == -1 and (diPlus > diMinus or close > trend)
    target := 0
"""
