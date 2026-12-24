/** Décisions de l'appli, sans dépendance au téléphone pour pouvoir être testées. */

const hote = (url: string) => { try { return new URL(url).hostname; } catch { return ""; } };
const estHttps = (url: string) => url.startsWith("https://");

/**
 * Où ouvrir une adresse demandée par la page principale. Notre serveur et les connexions eBay
 * et Shopify restent dans l'appli ; tout le reste part vers le navigateur ou l'application concernée.
 */
export function destination(url: string, pageActuelle: string, serveur: string): "ici" | "dehors" | "refus" {
  if (url === "about:blank") return "ici";
  if (url.startsWith("mailto:")) return "dehors";
  if (!estHttps(url)) return "refus";
  if (hote(url) === hote(serveur)) return "ici";
  // auth.ebay.com puis signin.ebay.fr, etc. : une fois la connexion commencée, on la laisse aller au bout
  if (/^(auth|signin)(\.sandbox)?\.ebay\.[a-z.]{2,6}$/.test(hote(url))) return "ici";
  if (/(^|\.)ebay\.[a-z.]{2,6}$/.test(hote(pageActuelle))) return "ici";
  if (/^(admin|accounts)\.shopify\.com$/.test(hote(url))) return "ici";
  if (/^https:\/\/[a-z0-9-]+\.myshopify\.com\/admin\//.test(url)) return "ici";
  return "dehors";
}

/** Jeton de dépôt contenu dans le lien fourni par le serveur. */
export const lireJeton = (url: string) => /^https:\/\/www\.leboncoin\.fr\/deposer-une-annonce#photo-annonce=([\w-]{20,})$/.exec(url)?.[1];

/** Le script du navigateur, avec un équivalent des fonctions que lui donne l'extension. */
export function injection(script: string, depot: unknown): string {
  return `(function () {
if (!/(^|\\.)leboncoin\\.fr$/.test(location.hostname) || window.__photoAnnonce) return;
window.__photoAnnonce = true;
const depotAppli = ${JSON.stringify(depot)};
const envoyer = m => window.ReactNativeWebView.postMessage(m);
let affiche = "";
const afficher = lignes => { const t = "panneau " + JSON.stringify(lignes); if (t !== affiche) { affiche = t; envoyer(t); } };
const GM = {
  panneau: (lignes, arreter) => {
    window.__arreterPhotoAnnonce = arreter;
    afficher(lignes);
    return { ecrire: afficher, visible: v => { if (!v) afficher([]); } };
  },
  getValue: async c => (c === "depot" ? depotAppli : undefined),
  setValue: async () => {},
  deleteValue: async c => { if (c === "depot") window.ReactNativeWebView.postMessage("fini"); },
  noter: nom => window.ReactNativeWebView.postMessage("rempli " + nom),
  xmlHttpRequest: () => {}
};
${script}
})(); true;`;
}

/** Version de test : relève le nom des champs du formulaire leboncoin, jamais leur contenu. */
export const RELEVE = `
(function () {
if (!/(^|\\.)leboncoin\\.fr$/.test(location.hostname) || window.__releve) return;
window.__releve = true;
const vus = new Set();
let etape = "";
setInterval(() => {
  if (!/deposer-une-annonce/.test(location.pathname)) return;
  const titre = [...document.querySelectorAll("h1, h2, legend")].filter(e => e.getClientRects().length).map(e => e.textContent.trim()).join(" | ").slice(0, 140);
  if (titre !== etape) { etape = titre; window.ReactNativeWebView.postMessage("champ étape : " + titre); }
  for (const e of document.querySelectorAll("input, textarea, select, [role=combobox], [role=radio], [role=listbox]")) {
    const nom = [e.tagName, e.type, e.getAttribute("role"), e.name, e.placeholder, e.getAttribute("aria-label"), e.labels && e.labels[0] && e.labels[0].textContent,
      (e.type === "radio" || e.getAttribute("role") === "combobox") && !(e.labels && e.labels.length) && e.parentElement && "près de : " + e.parentElement.textContent.trim().slice(0, 60)]
      .filter(Boolean).join(" / ").slice(0, 140);
    if (vus.has(nom) || vus.size > 60 || e.type === "password") continue;
    vus.add(nom);
    window.ReactNativeWebView.postMessage("champ " + nom);
  }
}, 1500);
})(); true;`;
