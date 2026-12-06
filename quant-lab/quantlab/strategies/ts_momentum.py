from .. import indicators as ta

NAME = "ts_momentum"
DESCRIPTION = ("Momentum en série temporelle : position dans le sens du rendement passé sur N bougies, "
               "uniquement quand la volatilité récente n'est pas extrême.")
SOURCE = ("Moskowitz, Ooi & Pedersen (2012), 'Time Series Momentum', Journal of Financial Economics 104(2) ; "
          "application crypto : Liu & Tsyvinski (2021), 'Risks and Returns of Cryptocurrency', RFS")
FAMILY = "momentum"

PARAM_GRID = {
    "lookback": [20, 50, 100, 200],
    "vol_len": [0, 50],
    "allow_short": [0, 1],
}


def signals(df, lookback, vol_len, allow_short):
    c = df["close"]
    mom = c / c.shift(lookback) - 1
    calm = True
    if vol_len:
        vol = ta.stdev(c.pct_change(), vol_len)
        calm = vol < vol.rolling(vol_len * 4).quantile(0.9)
    return ta.hold_state((mom > 0) & calm, mom <= 0, (mom < 0) & calm, mom >= 0)


PINE = """
lookback = input.int($lookback, "Période de momentum")
volLen = input.int($vol_len, "Filtre de volatilité (0 = aucun)")
mom = close / close[lookback] - 1
ret = close / close[1] - 1
vol = ta.stdev(ret, math.max(volLen, 2))
volCap = ta.percentile_nearest_rank(vol, math.max(volLen, 2) * 4, 90)
calm = volLen == 0 ? true : vol < volCap
var int target = 0
if mom > 0 and calm
    target := 1
else if mom < 0 and calm
    target := -1
else if target == 1 and mom <= 0
    target := 0
else if target == -1 and mom >= 0
    target := 0
"""
