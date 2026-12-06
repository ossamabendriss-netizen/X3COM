from .. import indicators as ta

NAME = "hour_seasonality"
DESCRIPTION = ("Saisonnalité intrajournalière : être long seulement pendant une fenêtre horaire UTC où le rendement "
               "moyen du BTC a historiquement été positif, éventuellement filtrée par la tendance.")
SOURCE = ("Eross, McGroarty, Urquhart & Wolfe (2019), 'The intraday dynamics of bitcoin', Research in International "
          "Business and Finance 49 ; Baur, Cahill, Godfrey & Liu (2019), 'Bitcoin time-of-day, day-of-week and month-of-year effects'")
FAMILY = "seasonality"

PARAM_GRID = {
    "start_hour": [0, 12, 16, 20],
    "hours": [4, 8],
    "trend_len": [0, 200],
    "allow_short": [0],
}


def signals(df, start_hour, hours, trend_len, allow_short):
    h = df.index.hour
    rel = (h - start_hour) % 24
    inside = rel < hours
    import pandas as pd
    cond = pd.Series(inside, index=df.index)
    if trend_len:
        cond = cond & (df["close"] > ta.sma(df["close"], trend_len))
    return cond.astype(int)


PINE = """
// À utiliser sur une unité de temps de 1h ou moins.
h = hour(time, "UTC")
rel = (h - $start_hour + 24) % 24
inside = rel < $hours
smaT = ta.sma(close, math.max($trend_len, 1))
trendOk = $trend_len == 0 ? true : close > smaT
int target = inside and trendOk ? 1 : 0
"""
