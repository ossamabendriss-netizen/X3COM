from .. import indicators as ta

NAME = "bollinger_reversion"
DESCRIPTION = "Retour à la moyenne : achat sous la bande de Bollinger basse, sortie au retour sur la moyenne."
SOURCE = "John Bollinger, 'Bollinger on Bollinger Bands' (2001)"
FAMILY = "mean_reversion"

PARAM_GRID = {
    "length": [20, 50],
    "mult": [2.0, 2.5, 3.0],
    "allow_short": [0, 1],
}


def signals(df, length, mult, allow_short):
    c = df["close"]
    basis = ta.sma(c, length)
    dev = mult * ta.stdev(c, length)
    return ta.hold_state(c < basis - dev, c > basis, c > basis + dev, c < basis)


PINE = """
bbLen = input.int($length, "Longueur")
mult = input.float($mult, "Multiplicateur")
basis = ta.sma(close, bbLen)
dev = mult * ta.stdev(close, bbLen)
var int target = 0
if close < basis - dev
    target := 1
else if close > basis + dev
    target := -1
else if target == 1 and close > basis
    target := 0
else if target == -1 and close < basis
    target := 0
"""
