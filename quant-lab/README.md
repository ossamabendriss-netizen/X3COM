# Quant Lab : desk de recherche de stratégies avec Claude Code

Reproduction du dispositif de la vidéo « Claude AI Trading Bot » (DaviddTech, décembre 2026) :
Claude Code cherche des idées, écrit les stratégies en Python et en Pine Script, les soumet à une
validation walk-forward, les suit dans une mission control, puis les met en forward test.

> Usage éducatif. Rien ici n'est un conseil financier. Les backtests et les forward tests ne
> garantissent aucun résultat futur.

## Différences avec la vidéo

| Vidéo | Ici | Pourquoi |
|---|---|---|
| Serveur MCP TradingKit pour backtester | Moteur Python local (`quantlab/backtest.py`) calé sur TradingView (ordre à l'ouverture suivante, indicateurs `ta.*`) | Fonctionne sans compte et sans limite ; TradingKit reste branchable (voir plus bas) |
| Prompt unique de plusieurs pages | `CLAUDE.md` (règles permanentes) + 3 commandes : `/quant-desk`, `/quant-cycle`, `/quant-review` | Plus facile à relire et à modifier |
| Boucle de 8 h | `/quant-desk 8`, qui lance `/loop 10m /quant-cycle` et s'arrête à l'échéance | Identique |
| Mission control « Quant Lab » | `dashboard/index.html`, page autonome | Identique : courbe de capital, trades, Pine Script, idée et source |
| Split 60/20 + forward test | Split 60/20/20 (entraînement / validation / test final) + forward test sur les bougies postérieures à la promotion | Le test final ajoute un garde-fou supplémentaire |
| Automatisation par webhook | Le Pine généré envoie déjà un JSON dans `alert_message` | Branchement manuel, décision humaine |

## Installation

```bash
cd quant-lab
pip install -r requirements.txt     # pandas, numpy
python3 -m quantlab list
python3 -m quantlab run ema_cross --symbol BTCUSDT --tf 4h
open dashboard/index.html           # ou double-clic sur le fichier
```

Les données viennent de l'API publique `data-api.binance.vision` (aucune clé). Elles sont mises en
cache dans `data/`, qui n'est pas versionné.

## Lancer le desk avec Claude Code

```bash
cd quant-lab
claude
```

Puis dans Claude Code :

- `/quant-desk 8` : démarre 8 h de recherche (un cycle toutes les 10 minutes, journal dans `results/journal.md`)
- `/quant-cycle` : un seul cycle, à la main
- `/quant-review` : revue des candidates et des forward tests avant décision

`.claude/settings.json` autorise d'avance les commandes du labo, l'écriture dans `quantlab/strategies/`
et `results/`, et la recherche web, pour que la boucle ne s'arrête pas sur des demandes de permission.
Pour aller plus vite avec plusieurs agents en parallèle (l'« ultracode » de la vidéo), demande par
exemple : « use a workflow : un agent par famille de stratégies, chacun écrit et teste une idée ».

## Brancher TradingKit et TradingView (facultatif)

Les deux sont des serveurs MCP liés à ton compte. Le labo fonctionne sans eux.

- **TradingKit** : connecte-toi sur tradingkit.com, page *Account*, copie la commande d'installation
  du serveur MCP, colle-la dans Claude Code et demande « installe ce serveur MCP globalement ».
  Le jeton d'autorisation se colle quand Claude le demande. Ensuite, Claude peut rejouer le Pine
  généré sur le moteur TradingView pour comparer.
- **TradingView** : suis tradingview.com/mcp/docs (bêta, réservée aux offres payantes). Sert au
  forward test directement sur le graphique.

## Le protocole de validation

1. **Optimisation** sur les 60 premiers % des données, sur une grille limitée (50 combinaisons au plus).
2. **Sélection** : les 5 meilleurs réglages sont départagés sur la validation (20 % suivants).
3. **Test final** : les 20 % restants, jamais utilisés pour choisir.
4. **Critères** (`GATES` dans `quantlab/lab.py`) : au moins 30 trades en entraînement et 10 hors
   échantillon, Sharpe d'au moins 0,5 en validation et 0,3 en test, rendement positif, drawdown
   inférieur à 35 %, pas d'effondrement du Sharpe entre entraînement et validation.
5. **Forward test** : `python3 -m quantlab promote <run_id>` gèle les paramètres. La stratégie est
   ensuite mesurée uniquement sur les bougies apparues après cette date. Verdict après 30 jours et
   5 trades au minimum.

Frais par défaut : 0,06 % + 0,02 % de glissement par côté, soit 0,16 % par aller-retour. Le coût du
financement des positions short (perpétuels) n'est pas modélisé.

## Passer en réel (manuel, à tes risques)

1. Dans la mission control, onglet *Pine Script*, clique sur *Copier*.
2. Dans TradingView, ouvre l'éditeur Pine, colle le code, ajoute au graphique et vérifie que le
   backtest TradingView ressemble à celui du labo.
3. Crée une alerte sur la stratégie avec comme message `{{strategy.order.alert_message}}`, puis
   active *Webhook URL* et colle l'URL de ton service intermédiaire (Trigger.trade, 3Commas, ou un
   bot Telegram pour commencer sans argent réel).
4. Commence avec une petite somme et laisse tourner assez longtemps pour juger (loi des grands nombres).
   Diversifie entre stratégies peu corrélées plutôt que de changer de bot toutes les semaines.

## Structure

```
quant-lab/
├── CLAUDE.md                 règles du desk (lues par Claude Code)
├── .claude/commands/         /quant-desk, /quant-cycle, /quant-review
├── quantlab/
│   ├── data.py               téléchargement et cache Binance
│   ├── indicators.py         indicateurs identiques à Pine (ema, rma, rsi, atr, supertrend…)
│   ├── backtest.py           moteur, frais, métriques, liste des trades
│   ├── lab.py                walk-forward, critères, registre, forward test
│   ├── pine.py               génération du Pine v6 avec alertes webhook
│   ├── dashboard.py          mission control
│   └── strategies/           une stratégie par fichier (+ _template.py)
├── results/                  registry.json, runs/*.json, journal.md
└── dashboard/index.html      mission control générée
```
