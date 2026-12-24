# ADR-001 : comment publier sur chaque site de vente

**Statut :** proposé
**Date :** 24 décembre 2026
**Décideur :** le propriétaire du projet

## Contexte

Le vendeur prend des photos, l'annonce se rédige au prix du marché, puis elle part sur les sites choisis. Il ne veut pas de copier-coller. Les sites, eux, n'offrent pas les mêmes possibilités :

| Site | Dépôt par API officielle | Règle à respecter |
|---|---|---|
| eBay | Oui, pour tout vendeur connecté | Ses contenus ne peuvent pas servir à suggérer des prix |
| leboncoin | Non pour les particuliers ; import de catalogue pour les professionnels | Pas d'utilisation du site pour le compte d'autrui |
| Vinted | Seulement pour des professionnels sélectionnés | Logiciels externes interdits |
| Facebook Marketplace | Seulement pour des sites de petites annonces partenaires | Accès automatisés interdits |

Contraintes : ne pas faire suspendre le compte d'un vendeur, ne jamais détenir son mot de passe, être accepté par Google Play et l'App Store, rester simple à maintenir pour une très petite équipe.

## Décision

**Une méthode par site, la plus automatique que ses règles permettent, derrière une interface commune (`Connecteur`).**

1. API officielle quand le vendeur y a droit : eBay.
2. Sinon, remplissage sur le téléphone du vendeur, qui valide lui-même : script pour leboncoin, clavier Android pour Vinted et Facebook.
3. Copier-coller en secours partout, et sur iPhone pour Vinted et Facebook.

## Options étudiées

### A. Robot sur le serveur, connecté aux comptes des vendeurs

| Critère | Évaluation |
|---|---|
| Complexité | Élevée : navigateurs à distance, captchas, pannes à chaque changement de site |
| Coût | Élevé |
| Montée en charge | Mauvaise : beaucoup de comptes depuis les mêmes adresses |
| Risque pour le vendeur | Élevé : suspension, mot de passe confié à un tiers |

**Pour :** aucun geste du vendeur.
**Contre :** interdit par Vinted et Facebook.

### B. API officielles uniquement

| Critère | Évaluation |
|---|---|
| Complexité | Faible |
| Coût | Faible |
| Montée en charge | Bonne |
| Risque pour le vendeur | Très faible |

**Pour :** fiable et durable.
**Contre :** seul eBay est ouvert à tous aujourd'hui ; ne répond pas à la demande.

### C. Une méthode par site (retenue)

| Critère | Évaluation |
|---|---|
| Complexité | Moyenne : trois mécanismes à maintenir |
| Coût | Faible : le remplissage se fait sur le téléphone |
| Montée en charge | Bonne |
| Risque pour le vendeur | Très faible sur eBay ; faible mais pas nul ailleurs |

**Pour :** tous les sites utilisables tout de suite, mot de passe jamais vu, passage à l'API possible site par site.
**Contre :** le vendeur garde quelques gestes ; expérience différente selon le site et le téléphone.

### D. Service d'accessibilité Android qui pilote les applications

| Critère | Évaluation |
|---|---|
| Complexité | Élevée : dépend de chaque écran des applications |
| Coût | Moyen |
| Montée en charge | Bonne |
| Risque pour le vendeur | Élevé : c'est un robot aux yeux des sites |

**Pour :** proche du « tout seul ».
**Contre :** mêmes interdictions que A, et risque de refus par Google Play.

## Arbitrages

- **Automatisme ou sécurité du compte.** A et D suppriment les derniers gestes, mais une suspension coûte bien plus au vendeur que quelques secondes par annonce.
- **Clavier ou copier-coller.** Le clavier évite les allers-retours entre applications. En échange, il faut l'activer une fois, et Android affiche alors un avertissement qui peut inquiéter. Le secours reste donc nécessaire.
- **Uniformité ou efficacité.** Une méthode unique serait plus simple à maintenir, mais alignerait eBay sur le site le plus fermé.

## Conséquences

**Plus facile :** ajouter un site à remplir à la main (une ligne dans `src/plateformes/assistees.ts`) ; remplacer un remplissage par une API sans toucher au reste.

**Plus difficile :** le script leboncoin et la reconnaissance des champs (`Choix.kt`) cassent si les sites changent ; Android et iPhone n'offrent pas la même chose.

**À revoir si :** Vinted ou Meta accorde un accès ; un site demande l'arrêt du remplissage ou modifie ses conditions ; Apple refuse le remplissage leboncoin ; le clavier reconnaît mal les champs sur de vrais téléphones.

## Points non prouvés

- Le clavier n'a pas encore été essayé dans les vraies applications Vinted et Facebook. Les champs qu'elles annoncent à Android peuvent différer de ce que `Choix.kt` attend.
- La lecture des conditions des sites est la nôtre, pas un avis juridique.
- eBay et leboncoin n'ont été testés qu'en simulation.

## Actions

1. [x] Compiler l'application Android et tester le choix du texte par champ (24 décembre 2026).
2. [ ] Essayer le clavier sur un vrai téléphone, dans Vinted puis Facebook. **S'il remplit mal les champs, garder ses touches et retirer l'écriture automatique.**
3. [ ] Publier une vraie annonce eBay et une vraie annonce leboncoin.
4. [ ] Demander l'accès Vinted Pro Integrations, avec un compte Pro.
5. [ ] Demander l'accord écrit de leboncoin avant l'envoi à Apple.
6. [ ] Faire relire les conditions des sites par un juriste avant de faire payer des clients.
7. [ ] Décider si l'iPhone justifie son propre clavier, selon la part de vendeurs concernés.
