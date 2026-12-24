# Mettre l'application sur Google Play et l'App Store

L'application affiche le service hébergé (`annonces-auto/`) et ajoute ce qu'un navigateur ne fait pas : enregistrer les photos dans la galerie, copier les textes, remplir leboncoin sans extension à installer et, sur Android, écrire l'annonce dans Vinted et Facebook avec son propre clavier.

## 1. Ce qu'il faut avoir

- Le service hébergé en **HTTPS** (voir [../README.md](../README.md)), avec dans son `.env` : `INSCRIPTION_LIBRE=oui`, `EDITEUR_NOM`, `EDITEUR_CONTACT`, et des plafonds d'IA adaptés à votre budget.
- Un compte **Google Play Console** (payant, une fois) et un compte **Apple Developer** (payant, chaque année).
- Un compte gratuit sur <https://expo.dev>, qui fabrique les applications en ligne : **pas besoin de Mac**.

## 2. Régler l'application

Dans `app.json` :

- `extra.serveur` : l'adresse HTTPS du service, sans `/` à la fin ;
- `ios.bundleIdentifier` et `android.package` : un identifiant à vous, par exemple `fr.votresociete.photoannonce`. **Il ne peut plus changer après la première publication** ;
- `name` : le nom affiché. N'y mettez pas le nom d'une plateforme (marques déposées).

## 3. Fabriquer et envoyer

```bash
cd annonces-auto/mobile
npm install
npx eas-cli login
npx eas-cli init

npx eas-cli build --platform android --profile essai        # un APK à installer sur votre téléphone
npx eas-cli build --platform all --profile production       # versions pour les stores
npx eas-cli submit --platform ios
npx eas-cli submit --platform android                       # le tout premier envoi se fait à la main dans Play Console
```

Essayez la version « essai » sur un vrai téléphone avant d'envoyer quoi que ce soit.

Après une modification de `navigateur/leboncoin.user.js` : `npm run script`, puis une nouvelle version. Apple interdit de télécharger du code après la validation, le script est donc inclus dans l'application.

## Version de test, sans hébergement

`ESSAI=1` produit « Annonce Essai », installée à côté de la vraie application. Le travail du serveur se fait dans le téléphone (`essai/serveur-local.ts`) : vraie IA et vrai prix du marché avec la clé Anthropic saisie dans l'appli, vraies applications Vinted et Facebook, vrai site leboncoin. eBay est absent, car sa connexion demande le service hébergé.

```bash
npm run script
ESSAI=1 npx expo prebuild --clean -p android
cd android && ESSAI=1 ./gradlew :app:assembleRelease
```

« Envoyer le journal » partage les erreurs et le type des champs touchés, jamais leur contenu ni la clé. **Ne pas distribuer cette version à des clients** : chacun devrait fournir sa propre clé.

## 4. Ce que demandent les stores

| Demande | Réponse |
|---|---|
| Politique de confidentialité | `https://VOTRE-SERVEUR/confidentialite` |
| Suppression du compte | Dans l'appli, bas de l'accueil ; expliquée sur la même page |
| Données collectées | Photos, contenu des annonces, code postal. Pas de publicité ni de suivi |
| Partage avec une IA | Oui, Anthropic, après un accord demandé dans l'appli |
| Compte de démonstration | Inutile : bouton « Commencer ». Donnez un compte eBay d'essai si l'examinateur le demande |

**Clavier (Android)** : précisez dans la fiche et dans la section confidentialité qu'il écrit les textes de l'annonce, ne lit pas ce qui est tapé et n'envoie rien.

**Google Play** : un compte personnel créé après le 13 novembre 2023 doit d'abord faire un test fermé avec au moins **12 testeurs pendant 14 jours d'affilée**.

## 5. Risques de refus

- **leboncoin (Apple, règle 5.2.2)** : Apple peut exiger la preuve que le site autorise cette utilisation. Demandez l'accord écrit de leboncoin. Sans lui, le plus sûr est de mettre `remplissageLeboncoin` à `false` dans `app.json` : l'application ouvre alors leboncoin et le vendeur colle les textes, comme pour Vinted. Dans ce cas, mettez aussi `remplissage: false` pour leboncoin dans `src/plateformes/assistees.ts`, pour que l'écran corresponde.
- **« Simple site web » (Apple, règle 4.2)** : décrivez à l'examinateur la prise de photo, la galerie et la publication eBay.

## Texte pour la fiche

> **Photo Annonce : vendre en quelques photos**
>
> Photographiez un objet : le titre, la description et le prix du marché se remplissent. Relisez, puis publiez sur eBay, ou retrouvez tout prêt à déposer sur vos autres sites de vente. Une fois l'objet vendu, l'annonce eBay est retirée en un geste.
>
> Application indépendante, sans lien avec les sites cités.

## Bon à savoir

Le compte est anonyme et reste sur le téléphone : désinstaller l'application fait perdre l'accès aux annonces.
