# Photo → Annonce

Le vendeur prend son objet en photo avec son téléphone. L'IA rédige l'annonce et la remplit au prix du marché, le vendeur relit, choisit les sites, puis appuie sur le bouton.

Utilisable dans le navigateur, ou comme application Android et iPhone : voir [mobile/STORE.md](mobile/STORE.md).

| Plateforme | Ce que fait l'outil | Ce que fait le vendeur |
|---|---|---|
| **eBay** | Met l'annonce en ligne par l'API officielle, et la retire quand l'objet est vendu | Connecte son compte une fois, répond aux questions obligatoires |
| **leboncoin** | Ouvre le site et remplit photos, titre, description, prix, état et lieu | Se connecte sur leboncoin, choisit la catégorie, **valide lui-même** |
| **Vinted, Facebook Marketplace, Vestiaire Collective, Beebs, ParuVendu, Etsy, autre site** | Prépare photos, titre, description et prix, et ouvre le site | Sur Android : touche un champ, le texte s'écrit. Ailleurs : colle chaque texte. Puis valide |

Vinted interdit tout logiciel externe sur son site et Facebook les accès automatisés : un script y ferait risquer la suspension du compte du vendeur, l'outil n'en utilise donc pas.

### Vinted et Facebook sans copier-coller (Android)

L'application Android contient un clavier, « Photo Annonce ». Après « Envoyer sur Vinted », les photos sont dans la galerie et Vinted s'ouvre. Le vendeur touche un champ vide : le titre, la description ou le prix s'y écrit, une seule fois par annonce et pendant 15 minutes. S'il se trompe de champ ou ne le reconnaît pas, le vendeur a les touches « Titre », « Description », « Prix » et « Effacer le champ ». Il choisit lui-même les photos et la catégorie, puis valide.

Le remplissage au toucher ne marche que dans les applications Vinted et Facebook (`Choix.kt`) ; ailleurs, on appuie sur une touche. Après avoir écrit, le clavier passe au champ suivant si le site le propose, puis rend la main au clavier habituel quand tout est écrit. Il n'appuie sur aucun bouton du site et ne valide jamais, mais les conditions de Vinted sont rédigées largement (« external software tools ») : le risque est faible, pas nul. iPhone : copier-coller pour l'instant.

Publication entièrement automatique, par les voies officielles :

- **Vinted Pro Integrations** : API réservée aux professionnels que Vinted sélectionne. À demander à Vinted avec un compte Pro.
- **Programme partenaire Facebook Marketplace** : réservé aux sites de petites annonces entre particuliers de l'Espace économique européen, avec leurs propres pages d'annonces. Gratuit au début, puis payé au clic.

Rakuten France a fermé sa place de marché.

leboncoin n'a pas d'API publique de dépôt, et ses conditions interdisent d'utiliser le site pour le compte d'autrui. Le script travaille donc dans le navigateur du vendeur, sur son propre compte. Il ne voit pas le mot de passe, choisit seulement l'état et le lieu dans les listes, n'appuie jamais sur « Déposer » et ne contourne aucune vérification. Les professionnels qui veulent un dépôt entièrement automatique peuvent demander à leboncoin l'import de catalogue (« Offre Agilité »).

## Installer

Il faut Node.js 20.12 ou plus.

```bash
cd annonces-auto
npm install
cp .env.example .env      # puis remplir les valeurs
npm test
npm run build && npm start
npm run client -- karim   # affiche le lien personnel de Karim
```

Le client ouvre son lien sur son téléphone. Relancer la commande crée un nouveau lien et désactive l'ancien.

Sur un vrai téléphone, l'appli doit être hébergée en **HTTPS**, avec cette adresse dans `BASE_URL`.

### Avec Docker

```bash
docker build -t annonces-auto .
docker run -d --name annonces -p 8080:8080 --env-file .env -e DONNEES=/donnees -v annonces:/donnees annonces-auto
docker exec annonces node dist/client-cli.js karim
```

## Configurer l'IA

Créer une clé sur <https://platform.claude.com> et la mettre dans `ANTHROPIC_API_KEY`. Chaque rédaction est facturée ; `IA_MAX_PAR_JOUR` limite le nombre d'appels par client.

Le modèle utilisé demande une conservation des données de 30 jours chez Anthropic.

### Prix du marché

L'IA cherche sur le web des offres du même objet, dans le même état. Le prix proposé est la **médiane** d'au moins trois offres, dont les liens sont affichés. Une adresse que la recherche n'a pas renvoyée est écartée. S'il y a moins de trois offres, l'outil le dit et propose l'estimation de l'IA. Le vendeur peut toujours changer le prix.

eBay est exclu de cette recherche : la licence de son API interdit de se servir de ses contenus pour suggérer des prix. Chaque recherche de prix est facturée par Anthropic, en plus de la rédaction.

### Suivi

« Exporter le suivi », sur l'accueil, produit un fichier CSV pour Excel ou Google Sheets : une ligne par article et par site, avec prix, statut, date, lien et « Vendu ». Sauf sur eBay et Shopify, le statut « En ligne » est celui que le vendeur a confirmé : l'outil n'interroge pas les sites.

## Configurer eBay

1. Créer un compte sur <https://developer.ebay.com>, puis un jeu de clés. Commencer par **Sandbox** (essais, aucune vraie annonce).
2. Copier l'App ID dans `EBAY_CLIENT_ID` et le Cert ID dans `EBAY_CLIENT_SECRET`.
3. Dans « User Tokens », créer un **RuName** dont l'adresse d'acceptation est `BASE_URL/ebay/retour`, et le copier dans `EBAY_RUNAME`.
4. Pour les vraies annonces : clés **Production** et `EBAY_ENV=production`. eBay demande d'abord de traiter les notifications de suppression de compte (« Marketplace account deletion »), ou d'en demander l'exemption. L'outil ne fournit pas ce point de réception.

Chaque vendeur doit avoir créé une fois, dans son compte eBay, ses conditions de vente : livraison, paiement et retours.

En Sandbox, les catégories proposées par eBay sont fantaisistes. C'est normal.

## Configurer Shopify

1. Sur <https://dev.shopify.com>, créer une application **autonome** (non intégrée à l'administration Shopify).
2. Autoriser l'adresse de redirection `BASE_URL/shopify/retour`, en https.
3. Copier l'identifiant et le secret dans `SHOPIFY_CLIENT_ID` et `SHOPIFY_CLIENT_SECRET`.
4. Choisir le mode de distribution. Pour servir plusieurs vendeurs, Shopify exige une distribution publique, avec examen de l'application.

Le vendeur connecte sa boutique une fois. Chaque objet y devient un produit en un seul exemplaire, avec l'étiquette « Neuf » ou « Occasion » ; il est archivé quand l'objet est marqué « Vendu ». Le poids n'est pas renseigné : à compléter dans Shopify si les frais de port en dépendent.

## Amazon

Amazon accepte l'occasion, sauf les vêtements (neufs seulement, compte professionnel) et les objets en panne. D'autres catégories demandent son accord. Le produit doit en général exister dans son catalogue. L'API officielle est réservée aux comptes vendeurs professionnels : l'outil ouvre donc l'espace vendeur et prépare les textes. Un `Connecteur` par API reste possible pour un vendeur professionnel.

## Activer le remplissage leboncoin (une fois par téléphone)

- **Android** : installer Firefox, puis l'extension Violentmonkey.
- **iPhone** : installer l'app « Userscripts », puis l'activer dans Réglages > Safari > Extensions.

Ouvrir ensuite `BASE_URL/leboncoin.user.js` dans ce navigateur, accepter l'installation, et y ouvrir l'appli.

À savoir :

- Si l'application leboncoin est installée, le téléphone peut l'ouvrir à la place du site. Le script n'y fonctionne pas : appuyer longuement sur le lien et choisir d'ouvrir dans le navigateur.
- Si leboncoin modifie son formulaire, un champ peut rester vide. Le panneau vert indique ce qui manque ; « Remplir à la main », dans l'appli, permet de copier les textes. Les champs sont repérés dans `navigateur/leboncoin.user.js` (`CHAMPS`).

## Serveurs MCP

Un serveur par plateforme, à brancher dans Claude :

```bash
npm run build
claude mcp add ebay-karim      -- node "$PWD/dist/mcp.js" --client karim --plateforme ebay
claude mcp add leboncoin-karim -- node "$PWD/dist/mcp.js" --client karim --plateforme leboncoin
claude mcp add vinted-karim    -- node "$PWD/dist/mcp.js" --client karim --plateforme vinted
```

Plateformes : `ebay`, `leboncoin`, `vinted`, `facebook`, `shopify`, `amazon`, `vestiaire`, `beebs`, `paruvendu`, `etsy`, `autre`. Seuls eBay et Shopify mettent en ligne tout seuls.

Outils : `…_lister`, `…_creer`, `…_preparer`, `…_publier`, `…_marquer_vendu`, et `…_confirmer_depot` (toutes sauf eBay et Shopify). Ces serveurs lisent le même `.env` et les mêmes annonces que l'appli : ils tournent sur la même machine. Le client connecte d'abord son compte eBay dans l'appli.

## Ajouter une plateforme

Site à remplir à la main : une ligne dans `src/plateformes/assistees.ts`. Site avec une API officielle : écrire un `Connecteur` (`src/plateformes/types.ts`) sur le modèle de `ebay.ts`, puis l'ajouter dans `src/service.ts`. Lire d'abord les conditions du site.

## Données

`donnees/` contient les annonces, les photos et les autorisations eBay des clients. Sauvegarder ce dossier, le protéger, ne jamais le publier. Il est exclu de Git, comme `.env`.
