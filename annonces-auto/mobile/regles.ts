/** Décisions de l'appli, sans dépendance au téléphone pour pouvoir être testées. */

const hote = (url: string) => { try { return new URL(url).hostname; } catch { return ""; } };
const estHttps = (url: string) => url.startsWith("https://");

/**
 * Où ouvrir une adresse demandée par la page principale. Notre serveur et la connexion eBay
 * restent dans l'appli ; tout le reste part vers le navigateur ou l'application concernée.
 */
export function destination(url: string, pageActuelle: string, serveur: string): "ici" | "dehors" | "refus" {
  if (url === "about:blank") return "ici";
  if (url.startsWith("mailto:")) return "dehors";
  if (!estHttps(url)) return "refus";
  if (hote(url) === hote(serveur)) return "ici";
  // auth.ebay.com puis signin.ebay.fr, etc. : une fois la connexion commencée, on la laisse aller au bout
  if (/^(auth|signin)(\.sandbox)?\.ebay\.[a-z.]{2,6}$/.test(hote(url))) return "ici";
  if (/(^|\.)ebay\.[a-z.]{2,6}$/.test(hote(pageActuelle))) return "ici";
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
const GM = {
  getValue: async c => (c === "depot" ? depotAppli : undefined),
  setValue: async () => {},
  deleteValue: async c => { if (c === "depot") window.ReactNativeWebView.postMessage("fini"); },
  xmlHttpRequest: () => {}
};
${script}
})(); true;`;
}
