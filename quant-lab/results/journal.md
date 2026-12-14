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

## 2026-12-06 22:20 UTC : correction du moteur, mode papier, campagne multi-marchés

**Bug corrigé** : le backtest recomposait les shorts à chaque bougie, ce qui gonflait leurs gains
pendant les longues baisses. Ce sont le bot papier rejoué et la comparaison trade par trade qui l'ont
révélé. Le moteur utilise maintenant une quantité fixe par trade, comme TradingView et un vrai compte.
Tous les résultats précédents ont été effacés et recalculés.

**Nouvelles idées** : `adx_trend` (Wilder), `keltner_squeeze` (TTM Squeeze, Carter),
`rsi_range_filter` (Connors et Alvarez + ADX), `hour_seasonality` (Eross et al. 2019).

**Campagne** : 13 stratégies sur 10 marchés (BTC et ETH en 1h ; BTC, ETH, SOL, BNB en 4h et en 1d),
soit 122 runs et 2 252 backtests. 8 candidates, dont 1 seule stratégie sur plusieurs marchés : keltner_squeeze.

**Contre-vérification de keltner_squeeze** : avec les réglages figés (20 / 2,0 / 5, shorts autorisés),
elle est positive hors échantillon sur 7 marchés sur 8, mais échoue en validation sur tous les marchés.
Le gain vient presque entièrement des derniers mois, une période de forte baisse. Elle dépend du
régime de marché : elle n'est pas robuste.

**Décision** : arrêt de la recherche sur ces données (risque de faux positifs avec 2 252 essais).
Les 8 candidates passent en forward test, et 8 comptes papier en direct sont ouverts le 06/12 (10 000 USDT fictifs chacun).
Critère de jugement : au moins 30 jours et 5 trades par compte.

**Prochaines pistes** : attendre les données du forward test ; ajouter un filtre de régime
(tendance ou range) à keltner_squeeze ; tester un portefeuille équipondéré des candidates.

## 2026-12-08 18:30 UTC : or (PAXGUSDT)
- Walk-forward annuel glissant, 10 stratégies × 2 unités de temps sur PAXG (données depuis 08/2020) = 20 tests (+ grilles internes).
- Meilleurs : supertrend_follow 4h (+15,9 %/an, DD -18,6 %, RR 0,85), ema_cross 1d (+18,9 %/an, DD -25,2 %, 5/5 années +), keltner_squeeze 1d (+9 %/an, DD -11,8 %). Garder l'or : +20,3 %/an, DD -36 %.
- 3 comptes papier ouverts : OR-supertrend_follow, OR-ema_cross, OR-keltner_squeeze.
- Argent et pétrole : aucune paire sur Binance spot, pas de source de données autorisée.
