"""Génère un script Pine v6 complet à partir du corps d'une stratégie.

Le corps Pine d'une stratégie doit définir une variable `int target` (1, 0, -1),
exactement comme la fonction Python `signals()` renvoie une position cible.
L'en-tête et le pied sont communs : frais identiques au moteur Python, alertes JSON pour webhook.
"""
from __future__ import annotations

from string import Template

from .backtest import Costs

HEADER = Template('''//@version=6
// Généré par Quant Lab ($run_id) - $name
// Idée : $description
// Source : $source
// Backtest : $symbol $tf, frais $fee_pct % + glissement $slip_pct % par côté (inclus dans la commission)
strategy("QL $name", overlay=true, initial_capital=10000,
     default_qty_type=strategy.percent_of_equity, default_qty_value=100,
     commission_type=strategy.commission.percent, commission_value=$per_side_pct,
     slippage=0, process_orders_on_close=false, pyramiding=0)

allowShort = input.bool($allow_short, "Autoriser les shorts")
''')

FOOTER = '''
// ---- Exécution commune (ordre à l'ouverture de la bougie suivante) ----
if not allowShort and target == -1
    target := 0

alertJson(action) =>
    '{"strategy":"' + "QL $name" + '","ticker":"' + syminfo.ticker + '","action":"' + action + '","price":' + str.tostring(close) + '}'

if target == 1 and strategy.position_size <= 0
    strategy.entry("Long", strategy.long, alert_message=alertJson("buy"))
else if target == -1 and strategy.position_size >= 0
    strategy.entry("Short", strategy.short, alert_message=alertJson("sell"))
else if target == 0 and strategy.position_size != 0
    strategy.close_all(comment="Flat", alert_message=alertJson("close"))
'''


def render(module, params: dict, run_id: str, symbol: str, tf: str, costs: Costs) -> str:
    p = {k: _pine_value(v) for k, v in params.items()}
    head = HEADER.substitute(
        run_id=run_id, name=module.NAME, description=module.DESCRIPTION, source=module.SOURCE,
        symbol=symbol, tf=tf, fee_pct=round(costs.fee * 100, 4), slip_pct=round(costs.slippage * 100, 4), per_side_pct=round(costs.per_side * 100, 4),
        allow_short="true" if params.get("allow_short", 0) else "false",
    )
    body = Template(module.PINE).substitute(p)
    return head + "\n" + body.strip() + "\n" + Template(FOOTER).substitute(name=module.NAME)


def _pine_value(v):
    if isinstance(v, bool):
        return "true" if v else "false"
    return v
