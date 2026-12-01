# MCP Fournisseurs (GDM · Euromeuble · Elif Meubles)

Serveur MCP qui se connecte **avec ton compte client pro** aux applis grossistes
basées sur microstore.app et expose leur catalogue (produits, photos, prix pro)
avec le **prix particulier calculé ×1,5**.

## Outils

| Outil | Rôle |
|---|---|
| `connexion` | Se connecte avec ton téléphone + mot de passe pro |
| `boutiques` | Boutiques configurées / liées à ton compte |
| `categories` | Catégories d'une boutique |
| `produits` | Liste paginée, avec `…Particulier` = prix × 1,5 |
| `produit` | Détail d'un produit (photos, variantes) |
| `exporter_catalogue` | Tout le catalogue → `export/<boutique>/catalogue.json` + `photos/` |
| `requete_brute` | Appel GET libre à l'API (debug) |

## Installation (sur ton ordinateur)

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
        "MS_PHONE": "6XXXXXXXX",
        "MS_COUNTRY_CODE": "33",
        "MS_PASSWORD": "ton-mot-de-passe",
        "MS_SHOPS": "gdm,602158719713,611968309644",
        "PRICE_COEF": "1.5"
      }
    }
  }
}
```

Le mot de passe reste dans ta config locale, il n'est jamais commité.

## À vérifier au premier lancement

- Boutiques connues : `gdm` (GDM Design), `602158719713` (Euromeuble / EURODESIGN). `611968309644` (Elif Meubles / Tendance).
  si `categories` répond « introuvable », ouvre le lien de partage de la boutique
  dans l'appli (Partager → lien `xxx.microstore.app`) et mets le bon nom dans `MS_SHOPS`.
- Le format exact des réponses (noms des champs de prix) n'a pas pu être testé :
  `requete_brute` permet de l'inspecter, je l'ajusterai ensuite.

## Droits sur les photos

Les photos appartiennent aux fournisseurs. Avant de les publier sur un site
grand public, demande-leur l'autorisation (c'est courant pour un revendeur).
