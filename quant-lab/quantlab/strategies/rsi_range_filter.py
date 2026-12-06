from .. import indicators as ta

NAME = "rsi_range_filter"
DESCRIPTION = ("Retour à la moyenne uniquement en marché sans tendance : achat en survente RSI quand l'ADX est "
               "bas, sortie au retour du RSI vers 50 ou si une tendance apparaît.")
SOURCE = "Combinaison Wilder RSI + ADX ; Connors & Alvarez, 'Short Term Trading Strategies That Work' (2009)"
FAMILY = "mean_reversion"

PARAM_GRID = {
    "rsi_len": [2, 5, 14],
    "band": [15, 25],
    "adx_max": [20, 25],
    "allow_short": [0, 1],
}


def signals(df, rsi_len, band, adx_max, allow_short):
    r = ta.rsi(df["close"], rsi_len)
    _, _, adx = ta.dmi(df, 14, 14)
    calm = adx < adx_max
    return ta.hold_state(calm & (r < band), (r > 50) | (adx > adx_max + 10),
                         calm & (r > 100 - band), (r < 50) | (adx > adx_max + 10))


PINE = """
r = ta.rsi(close, $rsi_len)
[_, _, adx] = ta.dmi(14, 14)
calm = adx < $adx_max
var int target = 0
if calm and r < $band
    target := 1
else if calm and r > 100 - $band
    target := -1
else if target == 1 and (r > 50 or adx > $adx_max + 10)
    target := 0
else if target == -1 and (r < 50 or adx > $adx_max + 10)
    target := 0
"""
