import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Config } from "../src/config.js";
import type { IA } from "../src/ia.js";

export const JPEG = Buffer.from(
  "/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=", "base64");

/** Faux eBay : reproduit les règles documentées dont dépend le connecteur. */
export async function fauxEbay() {
  const etat = {
    appels: [] as { m: string; url: string; corps: any; entetes: any }[],
    offres: new Map<string, any>(), articles: new Map<string, any>(), lieux: new Set<string>(),
    panne: "", livraisons: [{ fulfillmentPolicyId: "L1", name: "Colissimo" }, { fulfillmentPolicyId: "L2", name: "Mondial Relay" }],
    conditions: ["1000", "3000", "7000"], autorisation: true
  };
  const serveur = createServer(async (req, res) => {
    const morceaux: Buffer[] = [];
    for await (const m of req) morceaux.push(m as Buffer);
    const brut = Buffer.concat(morceaux);
    const url = new URL(req.url!, "http://x");
    const type = req.headers["content-type"] ?? "";
    const corps = type.includes("json") ? JSON.parse(brut.toString()) : type.includes("urlencoded") ? Object.fromEntries(new URLSearchParams(brut.toString())) : brut;
    etat.appels.push({ m: req.method!, url: req.url!, corps, entetes: req.headers });
    const rendre = (s: number, o?: unknown) => { res.writeHead(s, { "content-type": "application/json" }); res.end(o === undefined ? "" : JSON.stringify(o)); };
    const erreur = (s: number, m: string) => rendre(s, { errors: [{ errorId: 1, longMessage: m }] });
    const p = url.pathname;
    if (etat.panne && p.endsWith(etat.panne)) return erreur(500, "panne simulée");
    if (p === "/identity/v1/oauth2/token") {
      if (corps.grant_type === "client_credentials") return rendre(200, { access_token: "app", expires_in: 7200 });
      if (!etat.autorisation) return rendre(400, { error: "invalid_grant", error_description: "refusé" });
      return rendre(200, { access_token: "vendeur", expires_in: 7200, refresh_token: "R", refresh_token_expires_in: 47304000 });
    }
    const vendeur = req.headers.authorization === "Bearer vendeur";
    if (p.startsWith("/commerce/taxonomy") || p.startsWith("/sell/metadata")) {
      if (req.headers.authorization !== "Bearer app") return erreur(403, "mauvais jeton");
      if (p.endsWith("get_default_category_tree_id")) return rendre(200, { categoryTreeId: "71" });
      if (p.endsWith("get_category_suggestions")) return rendre(200, { categorySuggestions: [
        { category: { categoryId: "9355", categoryName: "Téléphones" }, categoryTreeNodeAncestors: [{ categoryName: "Téléphonie" }] },
        { category: { categoryId: "20349", categoryName: "Coques" } }] });
      if (p.endsWith("get_item_aspects_for_category")) return rendre(200, { aspects: [
        { localizedAspectName: "Marque", aspectConstraint: { aspectRequired: true, aspectMode: "FREE_TEXT" }, aspectValues: [{ localizedValue: "Apple" }] },
        { localizedAspectName: "Opérateur", aspectConstraint: { aspectRequired: true, aspectMode: "SELECTION_ONLY" }, aspectValues: [{ localizedValue: "Débloqué" }, { localizedValue: "Orange" }] },
        { localizedAspectName: "Couleur", aspectConstraint: { aspectRequired: false } }] });
      return rendre(200, { itemConditionPolicies: [{ categoryId: "9355", itemConditions: etat.conditions.map(c => ({ conditionId: c, conditionDescription: `Etat ${c}` })) }] });
    }
    if (!vendeur) return erreur(401, "jeton vendeur requis");
    if (p.endsWith("/fulfillment_policy")) return rendre(200, { fulfillmentPolicies: etat.livraisons });
    if (p.endsWith("/payment_policy")) return rendre(200, { paymentPolicies: [{ paymentPolicyId: "P1", name: "eBay" }] });
    if (p.endsWith("/return_policy")) return rendre(200, { returnPolicies: [{ returnPolicyId: "R1", name: "14 jours" }] });
    if (p.endsWith("/create_image_from_file")) return rendre(201, { imageUrl: "https://i.ebayimg.com/x.jpg" });
    if (p.includes("/inventory/") && (req.method === "PUT" || (req.method === "POST" && p.endsWith("/offer"))) && req.headers["content-language"] !== "fr-FR") return erreur(400, "Content-Language");
    const lieu = /\/location\/(\w+)$/.exec(p)?.[1];
    if (lieu) {
      if (req.method === "GET") return etat.lieux.has(lieu) ? rendre(200, {}) : erreur(404, "absent");
      etat.lieux.add(lieu); return rendre(204);
    }
    const sku = /\/inventory_item\/(\w+)$/.exec(p)?.[1];
    if (sku) { etat.articles.set(sku, corps); return rendre(204); }
    if (p.endsWith("/offer") && req.method === "GET") {
      const o = etat.offres.get(url.searchParams.get("sku")!);
      return o ? rendre(200, { offers: [o] }) : erreur(404, "absent");
    }
    if (p.endsWith("/offer")) {
      if (etat.offres.has(corps.sku)) return erreur(400, "offre en double");
      etat.offres.set(corps.sku, { ...corps, offerId: `O${etat.offres.size + 1}`, status: "UNPUBLISHED" });
      return rendre(201, { offerId: etat.offres.get(corps.sku).offerId });
    }
    const [, id, action] = /\/offer\/(\w+)(?:\/(\w+))?$/.exec(p) ?? [];
    const offre = [...etat.offres.values()].find(o => o.offerId === id);
    if (!offre) return erreur(404, "absent");
    if (action === "publish") { offre.status = "PUBLISHED"; offre.listing = { listingId: "1100" }; return rendre(200, { listingId: "1100" }); }
    if (action === "withdraw") { offre.status = "UNPUBLISHED"; return rendre(200, {}); }
    Object.assign(offre, corps); return rendre(204);
  });
  await new Promise<void>(ok => serveur.listen(0, "127.0.0.1", ok));
  return { etat, base: `http://127.0.0.1:${(serveur.address() as AddressInfo).port}`, fermer: () => { serveur.closeAllConnections(); serveur.close(); } };
}

export async function fausseConfig(base: string): Promise<Config> {
  return {
    baseUrl: "http://localhost", port: 0, donnees: await mkdtemp(join(tmpdir(), "annonces-")), iaMaxParJour: 20,
    iaMaxTotalParJour: 1000, inscriptionLibre: true, inscriptionsMaxParJour: 2, editeur: { nom: "Test <b>", contact: "contact@exemple.fr" },
    ebay: { production: true, clientId: "id", clientSecret: "secret", ruName: "RU", api: base, apim: base, auth: base },
    shopify: { clientId: "cs", clientSecret: "ss", api: base }
  };
}

export const fausseIA: IA = {
  rediger: async () => ({
    titre: "iPhone 13 128 Go noir", description: "iPhone 13 noir, petite rayure visible au dos.", etat: "bon",
    prixSuggere: 280, categorie: "Téléphones & Objets connectés", avertissements: ["Vérifiez la capacité de la batterie."]
  }),
  comparables: async () => [240, 300, 260, 250].map((prix, i) => ({ titre: `iPhone 13 n°${i}`, prix, url: `https://exemple.fr/${i}` })),
  repondre: async (_p, _a, questions) => Object.fromEntries(questions.flatMap(q =>
    q.cle === "categorie" ? [[q.cle, "9355"]] : q.cle === "aspect:Marque" ? [[q.cle, "Apple"]] : []))
};
