---
description: Un cycle du desk de recherche (idée -> stratégie -> walk-forward -> mission control)
---
Exécute UN cycle de recherche en suivant CLAUDE.md.

0. Si `results/desk.json` existe et que son champ `deadline` (UTC) est dépassé, écris une entrée de
   clôture dans `results/journal.md`, régénère la mission control et arrête la boucle. Ne fais rien d'autre.
1. Lis `python3 -m quantlab status` et les 30 dernières lignes de `results/journal.md` pour savoir ce
   qui a déjà été essayé. N'essaie pas une idée déjà rejetée sur le même marché.
2. Cherche UNE nouvelle idée (TradingView, arXiv q-fin, SSRN, Google Scholar ou classique), d'une
   famille peu représentée dans le registre. Note l'URL exacte.
3. Écris la stratégie dans `quantlab/strategies/` (Python + Pine identiques, grille de 50 combinaisons au plus).
4. Lance-la sur 2 ou 3 marchés et unités de temps pertinents avec `--idea`.
5. Si une candidate apparaît, relis son code à la recherche de biais (données futures, `shift`
   manquant) avant de la promouvoir avec `python3 -m quantlab promote <run_id>`.
6. Lance `python3 -m quantlab forward` puis `python3 -m quantlab paper tick` pour mettre à jour les forward tests et les comptes papier.
7. Ajoute une entrée à `results/journal.md` : idée, source, résultats, enseignement, prochaine piste.
8. Réponds en 3 lignes maximum : ce qui a été testé, les verdicts, la prochaine piste.
$ARGUMENTS
