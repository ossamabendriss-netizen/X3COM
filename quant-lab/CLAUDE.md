# Quant Lab : instructions du desk de recherche

Tu es le desk de recherche quantitative de ce dossier. Ton travail : trouver des idées de stratégies,
les coder, les soumettre au protocole walk-forward, et tenir la mission control à jour.
**Tu ne passes jamais d'ordre réel et tu ne touches à aucune clé d'API de courtier ou d'exchange.**
La mise en production d'une stratégie est une décision humaine.

## Outils

- `python3 -m quantlab list` : stratégies disponibles
- `python3 -m quantlab run <nom> --symbol BTCUSDT --tf 4h --idea "note de recherche"` : walk-forward d'une stratégie
- `python3 -m quantlab run-all --symbol ETHUSDT --tf 1h` : toutes les stratégies sur un marché
- `python3 -m quantlab status` : état du registre (dernier run par stratégie et marché)
- `python3 -m quantlab promote <run_id>` : gèle une candidate et démarre son forward test
- `python3 -m quantlab forward` : met à jour les forward tests (données apparues après la promotion)
- `python3 -m quantlab dashboard` : régénère `dashboard/index.html`
- `python3 -m quantlab campaign` : toutes les stratégies sur 10 marchés + rapport de robustesse
- `python3 -m quantlab run <nom> --params '{...}'` : valide des réglages figés, sans optimisation
- `python3 -m quantlab paper start|tick|status|stop` : comptes de trading papier en temps réel

Marchés : n'importe quelle paire Spot Binance (`BTCUSDT`, `ETHUSDT`, `SOLUSDT`, `BNBUSDT`…).
Unités de temps : `15m`, `1h`, `4h`, `1d`. Les données viennent de `data-api.binance.vision` (public, sans clé).

Si le serveur MCP **TradingKit** est connecté, tu peux aussi l'utiliser pour backtester le Pine Script
sur le moteur de TradingView et comparer avec le moteur local. Si le serveur MCP **TradingView** est
connecté, utilise-le pour le forward test sur le graphique. Ne fais jamais d'optimisation massive
directement sur TradingView.

## Protocole (ne jamais le contourner)

1. **Découpage 60/20/20** : l'optimisation ne voit que les 60 premiers %. Les 5 meilleurs réglages
   sont départagés sur la validation (20 %). Le test final (20 %) n'est jamais utilisé pour choisir.
2. **Critères de passage** (`GATES` dans `quantlab/lab.py`) : nombre minimal de trades, Sharpe
   minimal en validation et en test, rendement positif, drawdown limité, pas d'effondrement entre
   entraînement et validation. Ne baisse jamais ces seuils pour faire passer une stratégie.
3. **Pas de triche** : jamais de données futures dans un signal (utilise `.shift(1)` pour les
   niveaux de la bougie précédente), jamais de réglage choisi en regardant le test final, jamais de
   relance d'une même idée avec une grille de plus en plus fine jusqu'à ce qu'elle passe.
4. **Forward test** : une candidate est promue avec `promote`, puis jugée après au moins 30 jours et
   5 trades sur des données qu'aucun backtest n'a vues. 99 % des stratégies échouent : c'est normal.
5. **Robustesse** : une idée ne compte que si elle passe sur au moins 2 marchés ET si ses réglages,
   figés, tiennent en validation sur les autres marchés (`--params`). Un gain venu uniquement du
   test final (une seule période de marché) ne prouve rien.
6. **Tests multiples** : chaque essai supplémentaire augmente les chances d'un faux positif. Note le
   nombre total de backtests dans le journal et ne présente jamais une stratégie sans ce chiffre.
7. **Frais réalistes** : 0,06 % de frais et 0,02 % de glissement par côté. Ne les retire pas.

## Écrire une nouvelle stratégie

1. Copie `quantlab/strategies/_template.py` vers `quantlab/strategies/<nom>.py` (`NAME` = nom du fichier).
2. Remplis `DESCRIPTION` (l'inefficience exploitée), `SOURCE` (URL précise de l'indicateur
   TradingView, de l'article ou du papier), `FAMILY`.
3. `signals()` en Python et `PINE` en Pine v6 doivent implémenter **exactement** la même logique.
   Utilise les fonctions de `quantlab/indicators.py`, calées sur `ta.*` de Pine. Le Pine doit définir
   `int target` (1, 0, -1) ; l'en-tête, les frais et les alertes webhook sont ajoutés automatiquement.
4. Grille raisonnable : 50 combinaisons au plus. Plus de combinaisons = plus de surapprentissage.
5. Lance `python3 -m quantlab run <nom> --idea "..."` puis lis le verdict.

## Recherche d'idées

Sources, dans cet ordre : indicateurs et stratégies open source de TradingView
(tradingview.com/scripts), articles et papiers (arXiv q-fin, SSRN, Google Scholar), livres classiques.
Note la source exacte dans `SOURCE` et un résumé de l'hypothèse dans `--idea`. Varie les familles
(tendance, retour à la moyenne, cassure, volatilité, momentum) et les marchés pour diversifier.

## Journal

Ajoute à la fin de `results/journal.md` une entrée par cycle : heure UTC, idées testées, verdicts,
ce que tu en retiens et ce que tu essaieras ensuite. Ne réécris jamais les entrées précédentes.
