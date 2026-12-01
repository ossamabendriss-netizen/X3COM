#!/usr/bin/env node
// Range les produits d'un site-catalogue.json en catégories à partir du nom / de la référence / de la description.
// Usage : node categoriser.mjs entree.json sortie.json
import fs from "node:fs";
const [, , src, dest] = process.argv;
const RULES = [
  ["Matelas & sommiers", /\b(MATELAS|SOMMIERS?|SURMATELAS|PACK|MOUSSE)\b/],
  ["Chambre", /\b(LITS?|CHEVETS?|ARMOIRES?|COMMODES?|T[EÊ]TE DE LIT|DRESSING|BAZA|CHAMBRES?|COFFRE|COIFFEUSES?)\b/],
  ["Canapés & fauteuils", /\b(CANAP[EÉ]S?|FAUTEUILS?|BANQUETTES?|SALON|POUFS?|M[EÉ]RIDIENNE|ANGLE|RELAX)\b/],
  ["Tables basses", /\b(TABLES? BASSES?|GIGOGNES?|GU[EÉ]RIDONS?|BOUT DE CANAP[EÉ])\b/],
  ["Tables à manger", /\b(TABLES?|TABLA|ENSEMBLE \w+ .*4\+1)\b/],
  ["Chaises & tabourets", /\b(CHAISES?|TABOURETS?)\b/],
  ["Rangements", /\b(BUFFETS?|CONSOLES?|MEUBLES?|[EÉ]TAG[EÈ]RES?|VAISSELIERS?|BAHUTS?|BIBLIOTH[EÈ]QUES?|VITRINES?|BUREAUX?|BUREUA|TV|MTV|COLONNES?|SALLE DE BAIN)\b/],
  ["Décoration", /\b(VASES?|CADRES?|MIROIRS?|PLANTES?|COUPELLES?|LUSTRES?|LAMPES?|LAMPADAIRES?|TABLEAUX?|BOUGEOIRS?|STATUES?|SCULPTURES?|HORLOGES?|CHEMIN[EÉ]ES?|TAPIS|COUSSINS?|PLATEAUX?|D[EÉ]CO\w*)\b/],
];
for (const r of RULES) r[1] = new RegExp(r[1].source.replace(/\\b/g, (m, i) => (i === 0 ? "(?<![\\p{L}\\d])" : "(?![\\p{L}\\d])")), "u");
const EXCLURE = /\b(AGRAFES?|RUBAN|SCOTCH|FILM ETIRABLE|ROULEAU)\b/;
const norm = (s) => String(s || "").toUpperCase();
const titre = (s) => String(s).toLowerCase().replace(/(^|[\s\-'(])(\p{L})/gu, (m, a, b) => a + b.toUpperCase()).replace(/\b(\d+)X(\d+)/gi, "$1x$2");
const data = JSON.parse(fs.readFileSync(src, "utf8")).filter((p) => !EXCLURE.test(`${String(p.nom).toUpperCase()} ${String(p.ref).toUpperCase()}`));
const count = {};
for (const p of data) {
  // noms trop courts (ex. Elif : "Loft") : la référence est plus descriptive
  if (/\s/.test(p.ref || "") && norm(p.ref).includes(norm(p.nom).split(" ")[0]) && String(p.ref).length > String(p.nom).length + 3)
    p.nom = String(p.ref).replace(/^CAC\s+/i, "").replace(/\s+/g, " ");
  const txt = `${norm(p.nom)} ${norm(p.ref)}`;
  const txt2 = `${txt} ${norm(p.description).slice(0, 200)}`;
  p.categorie = (RULES.find(([, re]) => re.test(txt)) || RULES.find(([, re]) => re.test(txt2)) || ["Autres"])[0];
  p.nom = titre(p.nom).trim();
  if (p.description) p.description = String(p.description).trim();
  count[p.categorie] = (count[p.categorie] || 0) + 1;
}
fs.writeFileSync(dest, JSON.stringify(data));
console.log(dest, data.length, JSON.stringify(count));
