# MCP Fournisseurs (GDM · Euromeuble · Elif Meubles)

Serveur MCP qui se connecte **avec ton compte client pro** aux applis grossistes
basées sur microstore.app et expose leur catalogue (produits, photos, prix pro)
avec le **prix particulier calculé ×1,5**.

## Outils

| Outil | Rôle |
|---|---|
| `connexion` | Ouvre Edge/Chrome sur web.microstore.app : tu te connectes (numéro + code SMS), la session est mémorisée |
| `boutiques` | Boutiques configurées / liées à ton compte |
| `categories` | Catégories d'une boutique |
| `produits` | Liste paginée, avec `…Particulier` = prix × 1,5 |
| `produit` | Détail d'un produit (photos, variantes) |
| `exporter_catalogue` | Tout le catalogue → `export/<boutique>/catalogue.json` + `photos/` |
| `requete_brute` | Appel GET libre à l'API (debug) |

## Export rapide (Windows)

1. Installer Node.js LTS (https://nodejs.org)
2. Double-cliquer sur `LANCER-EXPORT.bat`
3. Une fenêtre Edge s'ouvre sur web.microstore.app : te connecter (numéro, captcha, code SMS),
   puis ouvrir une boutique. La fenêtre se ferme et l'export démarre.
4. Résultat dans `export/<boutique>/catalogue.json` + `photos/`

La session est gardée dans `.session.json` (jamais commité) : les fois suivantes, plus besoin de se reconnecter.

## Installation comme serveur MCP

```bash
cd mcp-fournisseurs
npm install
```

Ajouter dans Claude Desktop / Claude Code (`claude mcp add` ou fichier de config) :

```json
{
  "mcpServers": {
    "fournisseurs": {
      "command": "node",
      "args": ["/chemin/vers/X3COM/mcp-fournisseurs/server.mjs"],
      "env": {
        "MS_SHOPS": "gdm,602158719713,611968309644",
        "PRICE_COEF": "1.5"
      }
    }
  }
}
```

Aucun mot de passe dans la config : la connexion se fait dans le navigateur.

## À vérifier au premier lancement

- Boutiques connues : `gdm` (GDM Design), `602158719713` (Euromeuble / EURODESIGN). `611968309644` (Elif Meubles / Tendance).
  si `categories` répond « introuvable », ouvre le lien de partage de la boutique
  dans l'appli (Partager → lien `xxx.microstore.app`) et mets le bon nom dans `MS_SHOPS`.
- Le format exact des réponses (noms des champs de prix) n'a pas pu être testé :
  `requete_brute` permet de l'inspecter, je l'ajusterai ensuite.

## Droits sur les photos

Les photos appartiennent aux fournisseurs. Avant de les publier sur un site
grand public, demande-leur l'autorisation (c'est courant pour un revendeur).

## Synchronisation automatique des 3 sites

Chaque nuit à 3 h (ou au démarrage du PC s'il était éteint), `SYNCHRO-NUIT.bat` :
récupère les catalogues des fournisseurs (sans photos), recalcule les prix TTC
(HT × `PRICE_COEF` 2 × TVA 1,2) et les catégories, puis met à jour la table `produits` de chaque site :
nouveaux produits ajoutés, prix modifiés mis à jour, produits retirés masqués (`actif = false`).
Garde-fou : si un fournisseur renvoie moins de la moitié du catalogue, rien n'est masqué.

- Installation : placer `sync-config.json` (fourni séparément, jamais commité) dans ce dossier, puis `INSTALLER-SYNCHRO.bat`.
- Lancer à la main / se reconnecter (code SMS) : `SYNCHRO-MAINTENANT.bat`.
- Journal : `logs/synchro.log`.
- Désinstaller : `schtasks /Delete /TN "Synchro Meubles" /F`.
