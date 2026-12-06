from .. import indicators as ta

NAME = "macd_trend"
DESCRIPTION = "Momentum : MACD au-dessus de sa ligne de signal, filtré par une EMA de tendance longue."
SOURCE = "Gerald Appel (MACD, 1979) ; filtre de tendance classique"
FAMILY = "momentum"

PARAM_GRID = {
    "fast": [8, 12],
    "slow": [26, 50],
    "signal": [9],
    "trend_len": [100, 200],
    "allow_short": [0, 1],
}


def valid(p):
    return p["fast"] < p["slow"]


def signals(df, fast, slow, signal, trend_len, allow_short):
    c = df["close"]
    macd = ta.ema(c, fast) - ta.ema(c, slow)
    sig = macd.ewm(span=signal, adjust=False).mean()
    trend = ta.ema(c, trend_len)
    bull = (macd > sig) & (c > trend)
    bear = (macd < sig) & (c < trend)
    return ta.hold_state(bull, macd < sig, bear, macd > sig)


PINE = """
[macdLine, sigLine, _] = ta.macd(close, $fast, $slow, $signal)
trend = ta.ema(close, $trend_len)
var int target = 0
if macdLine > sigLine and close > trend
    target := 1
else if macdLine < sigLine and close < trend
    target := -1
else if target == 1 and macdLine < sigLine
    target := 0
else if target == -1 and macdLine > sigLine
    target := 0
"""
