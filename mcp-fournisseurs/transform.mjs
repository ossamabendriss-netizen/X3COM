// Conversion d'un produit brut microstore → produit du site (prix TTC, catégorie, nom propre).
// Utilisé par la synchronisation automatique.

export const COEF = Number(process.env.PRICE_COEF || 2); // marge sur le prix HT fournisseur
export const TVA = Number(process.env.TVA || 1.2);       // 1 si franchise en base de TVA

const pick = (o, keys) => { for (const k of keys) if (o?.[k] != null && o[k] !== "") return o[k]; };

function images(o, acc = new Set()) {
  if (typeof o === "string" && /^https?:\/\/.*\.(jpe?g|png|webp)/i.test(o)) acc.add(o.split("?")[0]);
  else if (Array.isArray(o)) o.forEach((x) => images(x, acc));
  else if (o && typeof o === "object") Object.values(o).forEach((x) => images(x, acc));
  return [...acc];
}

export function prixHT(g) {
  const direct = pick(g, ["price", "wholesalePrice", "salePrice", "minPrice", "unitPrice", "goodsPrice"]);
  const n = Number(typeof direct === "object" ? pick(direct, ["value", "amount", "price"]) : direct);
  if (Number.isFinite(n) && n > 0) return n;
  for (const [k, v] of Object.entries(g)) if (/price/i.test(k) && !/Particulier/.test(k) && Number(v) > 0) return Number(v);
  return null;
}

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
// limites de mots compatibles avec les accents
for (const r of RULES) r[1] = new RegExp(r[1].source.replace(/\\b/g, (m, i) => (i === 0 ? "(?<![\\p{L}\\d])" : "(?![\\p{L}\\d])")), "u");
const EXCLURE = /\b(AGRAFES?|RUBAN|SCOTCH|FILM ETIRABLE|ROULEAU)\b/; // fournitures pro, pas pour le site

const up = (s) => String(s ?? "").toUpperCase();
const titre = (s) => String(s).toLowerCase().replace(/(^|[\s\-'(])(\p{L})/gu, (m, a, b) => a + b.toUpperCase()).replace(/\b(\d+)X(\d+)/gi, "$1x$2");

/** Produit brut microstore → produit du site, ou null s'il ne doit pas être publié. */
export function versProduitSite(g) {
  const ref = String(pick(g, ["itemRef", "ref", "reference"]) ?? pick(g, ["goodsId", "id"]) ?? "");
  let nom = String(pick(g, ["name", "goodsName", "title"]) ?? ref);
  if (EXCLURE.test(`${up(nom)} ${up(ref)}`)) return null;
  // noms trop courts (ex. Elif : "Loft") : la référence est plus descriptive
  if (/\s/.test(ref) && up(ref).includes(up(nom).split(" ")[0]) && ref.length > nom.length + 3)
    nom = ref.replace(/^CAC\s+/i, "").replace(/\s+/g, " ");
  const description = pick(g, ["description", "desc", "remark"]);
  const txt = `${up(nom)} ${up(ref)}`;
  const txt2 = `${txt} ${up(description).slice(0, 200)}`;
  const categorie = (RULES.find(([, re]) => re.test(txt)) || RULES.find(([, re]) => re.test(txt2)) || ["Autres"])[0];
  const ht = prixHT(g);
  return {
    id: String(pick(g, ["goodsId", "id"]) ?? ref),
    ref,
    nom: titre(nom).trim(),
    categorie,
    prix: ht == null ? null : Math.ceil(ht * COEF * TVA),
    photos: images(g).slice(0, 6),
    description: description ? String(description).trim() : null,
    dimensions: pick(g, ["size", "dimensions", "spec"]) || null,
    actif: true,
  };
}
