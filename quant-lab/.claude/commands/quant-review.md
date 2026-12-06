---
description: Revue humaine des candidates et des forward tests, avant toute mise en production
---
Prépare la revue des stratégies pour une décision humaine. Ne promeus rien et ne mets rien en production toi-même.

1. `python3 -m quantlab forward` puis `python3 -m quantlab status`.
2. Pour chaque stratégie en `candidate`, `forward_testing` ou `forward_pass` : métriques entraînement,
   validation, test et forward, nombre de trades, comparaison au buy & hold, risques (exposition, shorts,
   dépendance à une seule période de marché), et corrélation avec les autres stratégies retenues.
3. Relis le code Python et Pine de chacune : les deux implémentent-ils la même logique ? Y a-t-il des
   données futures ?
4. Termine par une recommandation par stratégie (continuer le forward test, abandonner, ou prête pour
   un essai avec une petite somme) et rappelle les étapes manuelles de README.md (TradingView, alerte, webhook).
