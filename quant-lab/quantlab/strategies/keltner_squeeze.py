from .. import indicators as ta

NAME = "keltner_squeeze"
DESCRIPTION = ("Cassure de volatilité : quand les bandes de Bollinger se resserrent à l'intérieur du canal de "
               "Keltner (compression), on suit la sortie du canal et on sort au retour sur la moyenne.")
SOURCE = "John Carter, 'Mastering the Trade' (2005), TTM Squeeze ; TradingView 'Squeeze Momentum Indicator' (LazyBear)"
FAMILY = "volatility"

PARAM_GRID = {
    "length": [20, 40],
    "kc_mult": [1.5, 2.0],
    "lookback": [5, 20],
    "allow_short": [0, 1],
}


def signals(df, length, kc_mult, lookback, allow_short):
    c = df["close"]
    basis = ta.ema(c, length)
    rng = ta.atr(df, length) * kc_mult
    sd = 2 * ta.stdev(c, length)
    squeeze = (sd < rng).astype(float)
    recent = squeeze.rolling(lookback).max().shift(1) > 0
    upper, lower = basis + rng, basis - rng
    return ta.hold_state(recent & (c > upper), c < basis, recent & (c < lower), c > basis)


PINE = """
basis = ta.ema(close, $length)
rng = ta.atr($length) * $kc_mult
sd = 2 * ta.stdev(close, $length)
squeeze = sd < rng ? 1.0 : 0.0
recent = ta.highest(squeeze, $lookback)[1] > 0
var int target = 0
if recent and close > basis + rng
    target := 1
else if recent and close < basis - rng
    target := -1
else if target == 1 and close < basis
    target := 0
else if target == -1 and close > basis
    target := 0
"""
