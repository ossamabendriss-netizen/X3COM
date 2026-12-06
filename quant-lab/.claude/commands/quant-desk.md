---
description: Démarre le desk de recherche pour N heures (8 par défaut) avec un cycle toutes les 10 minutes
argument-hint: "[heures]"
---
Démarre une session du desk de recherche quantitative.

1. Durée : $ARGUMENTS heures (8 si vide). Écris `results/desk.json` avec `started` et `deadline` en UTC (ISO 8601).
2. Vérifie l'environnement : `python3 -m quantlab list` doit fonctionner, et un appel à
   `python3 -m quantlab run ema_cross --tf 4h` doit télécharger les données. En cas d'échec, explique
   pourquoi et arrête-toi.
3. Indique si les serveurs MCP TradingKit et TradingView sont connectés (facultatifs, voir README.md).
4. Ouvre une entrée « Début de session » dans `results/journal.md` avec les objectifs de la session.
5. Lance la boucle : `/loop 10m /quant-cycle`.
