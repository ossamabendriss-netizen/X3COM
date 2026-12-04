#!/usr/bin/env node
// Convertit export/<boutique>/catalogue.json (format brut microstore) en catalogue compact pour le site Lovable :
//   { id, ref, nom, categorie, prix, photos[], description?, dimensions?, couleurs? }
// prix TTC = prix pro HT × PRICE_COEF (défaut 2) × TVA (défaut 1,2), arrondi à l'euro supérieur ; null si inconnu.
//
// Usage : node vers-site.mjs            → traite tous les dossiers de ./export
// Résultat : export/<boutique>/site-catalogue.json  (à coller dans src/data/catalogue.json du site)

import fs from "node:fs/promises";
import path from "node:path";

const COEF = Number(process.env.PRICE_COEF || 2); // prix réel ; le prix barré (x2,5) est calculé par le site (coefPrixBarre 1.25)
const TVA = Number(process.env.TVA || 1.2); // mettre TVA=1 si franchise en base de TVA
const root = path.resolve(process.argv[2] || "export");

const pick = (o, keys) => { for (const k of keys) if (o?.[k] != null && o[k] !== "") return o[k]; };

function images(o, acc = new Set()) {
  if (typeof o === "string" && /^https?:\/\/.*\.(jpe?g|png|webp)/i.test(o)) acc.add(o.split("?")[0]);
  else if (Array.isArray(o)) o.forEach((x) => images(x, acc));
  else if (o && typeof o === "object") Object.values(o).forEach((x) => images(x, acc));
  return [...acc];
}

function prixPro(g) {
  const direct = pick(g, ["price", "wholesalePrice", "salePrice", "minPrice", "unitPrice", "goodsPrice"]);
  const n = Number(typeof direct === "object" ? pick(direct, ["value", "amount", "price"]) : direct);
  if (Number.isFinite(n) && n > 0) return n;
  // sinon : premier champ numérique dont le nom contient "price"
  for (const [k, v] of Object.entries(g)) if (/price/i.test(k) && !/Particulier/.test(k) && Number(v) > 0) return Number(v);
  return null;
}

const nomCat = (g) => {
  const c = pick(g, ["categoryName", "category", "categoryNames", "goodsCategoryName"]);
  if (Array.isArray(c)) return String(c[0]?.name ?? c[0] ?? "Autres");
  if (c && typeof c === "object") return String(c.name ?? "Autres");
  return c ? String(c) : "Autres";
};

for (const d of await fs.readdir(root, { withFileTypes: true })) {
  if (!d.isDirectory()) continue;
  const src = path.join(root, d.name, "catalogue.json");
  let raw;
  try { raw = JSON.parse(await fs.readFile(src, "utf8")); } catch { continue; }
  const out = raw.map((g) => {
    const p = prixPro(g);
    const ref = String(pick(g, ["itemRef", "ref", "reference"]) ?? pick(g, ["goodsId", "id"]) ?? "");
    return {
      id: String(pick(g, ["goodsId", "id"]) ?? ref),
      ref,
      nom: String(pick(g, ["name", "goodsName", "title"]) ?? ref),
      categorie: nomCat(g),
      prix: p == null ? null : Math.ceil(p * COEF * TVA),
      photos: images(g).slice(0, 6),
      description: pick(g, ["description", "desc", "remark"]) || undefined,
      dimensions: pick(g, ["size", "dimensions", "spec"]) || undefined,
    };
  }).filter((x) => x.nom);
  const dest = path.join(root, d.name, "site-catalogue.json");
  await fs.writeFile(dest, JSON.stringify(out));
  const avecPrix = out.filter((x) => x.prix != null).length;
  console.log(`${d.name} : ${out.length} produits (${avecPrix} avec prix) → ${dest}`);
}
