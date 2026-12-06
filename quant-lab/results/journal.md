# Journal du desk

## 2026-12-06 22:05 UTC : session d'amorçage

**Testé** : les 6 stratégies de base (EMA cross, RSI, Donchian, Bollinger, MACD, Supertrend) sur
BTCUSDT 1h et sur BTC, ETH, SOL en 4h, puis une nouvelle idée, `ts_momentum`
(Moskowitz, Ooi & Pedersen 2012), sur BTC 4h, ETH 4h et BTC 1d. Soit 27 runs walk-forward (616 backtests).

**Verdicts** : 0 candidate.
- En 1h, tout est négatif hors échantillon une fois les frais comptés (0,16 % aller-retour).
- En 4h, les stratégies de tendance (EMA 20/200, Donchian 55/50) gagnent nettement sur le test final,
  mais avec moins de 10 trades en validation : pas assez pour conclure.
- Le retour à la moyenne (RSI, Bollinger) perd partout sur la période de test, marquée par une forte tendance.
- `ts_momentum` en 1d est le plus proche du seuil (Sharpe validation 0,39, test 1,35).

**Enseignement** : sur crypto, la tendance en unités de temps longues reste la piste la plus solide ;
le haut de la fréquence est mangé par les frais.

**Prochaines pistes** : tendance en 1d sur un panier (BTC, ETH, SOL, BNB) pour avoir plus de trades ;
une stratégie de volatilité (cassure de compression des bandes de Keltner) ; un filtre de régime
(tendance contre range, via l'ADX) appliqué au retour à la moyenne.
