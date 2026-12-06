from .. import indicators as ta

NAME = "donchian_breakout"
DESCRIPTION = "Cassure de canal de Donchian à la manière des Turtles : entrée sur plus haut N, sortie sur plus bas M."
SOURCE = "Richard Donchian ; règles des Turtle Traders (Faith, 'Way of the Turtle', 2007)"
FAMILY = "breakout"

PARAM_GRID = {
    "entry_len": [20, 55, 100],
    "exit_len": [10, 20, 50],
    "allow_short": [0, 1],
}


def valid(p):
    return p["exit_len"] < p["entry_len"]


def signals(df, entry_len, exit_len, allow_short):
    hi_in = ta.highest(df["high"], entry_len).shift(1)
    lo_in = ta.lowest(df["low"], entry_len).shift(1)
    hi_out = ta.highest(df["high"], exit_len).shift(1)
    lo_out = ta.lowest(df["low"], exit_len).shift(1)
    c = df["close"]
    return ta.hold_state(c > hi_in, c < lo_out, c < lo_in, c > hi_out)


PINE = """
entryLen = input.int($entry_len, "Canal d'entrée")
exitLen = input.int($exit_len, "Canal de sortie")
hiIn = ta.highest(high, entryLen)[1]
loIn = ta.lowest(low, entryLen)[1]
hiOut = ta.highest(high, exitLen)[1]
loOut = ta.lowest(low, exitLen)[1]
var int target = 0
if close > hiIn
    target := 1
else if close < loIn
    target := -1
else if target == 1 and close < loOut
    target := 0
else if target == -1 and close > hiOut
    target := 0
"""
