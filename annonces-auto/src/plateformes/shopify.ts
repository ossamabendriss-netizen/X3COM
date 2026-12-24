import { createHmac, timingSafeEqual } from "node:crypto";
import type { ConfigShopify } from "../config.js";
import { type Annonce, type AnnonceComplete, ErreurUtilisateur, ETATS, type Publication } from "../modele.js";
import type { Stockage } from "../stockage.js";
import type { Connecteur } from "./types.js";

const VERSION = "2026-10";
const DROITS = "write_products,write_inventory,read_locations,read_publications,write_publications";
const BOUTIQUE = /^[a-z0-9][a-z0-9-]*\.myshopify\.com$/;

/** Requêtes à l'API d'administration, vérifiées contre le schéma 2026-10. */
export const REQUETES = {
  contexte: `query($handle: String!) {
    location { id }
    publications(first: 50) { nodes { id name channels(first: 5) { nodes { handle } } } }
    productByIdentifier(identifier: { handle: $handle }) { id }
  }`,
  depots: `mutation($input: [StagedUploadInput!]!) {
    stagedUploadsCreate(input: $input) { stagedTargets { url resourceUrl parameters { name value } } userErrors { message } }
  }`,
  produit: `mutation($identifier: ProductSetIdentifiers, $input: ProductSetInput!) {
    productSet(synchronous: true, identifier: $identifier, input: $input) { product { id handle } userErrors { message } }
  }`,
  publier: `mutation($id: ID!, $input: [PublicationInput!]!) {
    publishablePublish(id: $id, input: $input) { userErrors { message } }
  }`,
  adresse: `query($id: ID!) { product(id: $id) { onlineStoreUrl } }`,
  archiver: `mutation($product: ProductUpdateInput!) {
    productUpdate(product: $product) { product { id } userErrors { message } }
  }`
};

interface Jeton { access_token: string; expires_in?: number; refresh_token?: string }

const echapper = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** Boutique Shopify du vendeur, neuf ou occasion : produit créé par l'API officielle. */
export class Shopify implements Connecteur {
  readonly id = "shopify";
  readonly nom = "Shopify";
  readonly mode = "automatique";
  readonly conseil = "Votre propre boutique, neuf ou occasion";
  private jetons = new Map<string, { valeur: string; expire: number }>();
  private renouvellements = new Map<string, Promise<string>>();

  constructor(private config: ConfigShopify, private baseUrl: string, private stockage: Stockage) {}

  get configure() { return Boolean(this.config.clientId && this.config.clientSecret); }

  async indisponible(client: string) {
    if (!this.configure) return { raison: "Shopify n'est pas encore configuré sur le serveur." };
    const { shopify } = await this.stockage.compte(client);
    return shopify ? undefined : { raison: "Connectez votre boutique Shopify.", connexion: "/shopify/connexion" };
  }

  // ---- Connexion ----

  /** « ma-boutique », « ma-boutique.myshopify.com » ou une adresse complète. */
  lireBoutique(saisie: string): string {
    const nom = saisie.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/^admin\.shopify\.com\/store\//, "").replace(/\/.*$/, "");
    const boutique = nom.includes(".") ? nom : `${nom}.myshopify.com`;
    if (!BOUTIQUE.test(boutique)) throw new ErreurUtilisateur("Indiquez l'adresse de la forme ma-boutique.myshopify.com, visible dans Shopify > Paramètres > Domaines.");
    return boutique;
  }

  urlConsentement(boutique: string, state: string): string {
    const q = new URLSearchParams({ client_id: this.config.clientId, scope: DROITS, redirect_uri: `${this.baseUrl}/shopify/retour`, state });
    return `https://${boutique}/admin/oauth/authorize?${q}`;
  }

  /** Vrai si le retour vient bien de Shopify (signature HMAC de ses paramètres). */
  retourAuthentique(params: URLSearchParams): boolean {
    const recu = Buffer.from(params.get("hmac") ?? "", "hex");
    const message = [...params].filter(([c]) => c !== "hmac").map(([c, v]) => `${c}=${v}`).sort().join("&");
    const attendu = createHmac("sha256", this.config.clientSecret).update(message).digest();
    return recu.length === attendu.length && timingSafeEqual(recu, attendu);
  }

  async terminerConnexion(client: string, boutique: string, code: string): Promise<void> {
    const j = await this.demanderJeton(boutique, { code, expiring: "1" });
    if (!j.refresh_token) throw new ErreurUtilisateur("Shopify n'a pas donné d'autorisation durable. Recommencez la connexion.");
    const refreshToken = j.refresh_token;
    await this.stockage.modifierCompte(client, c => { c.shopify = { boutique, refreshToken }; });
    this.retenir(client, j);
  }

  oublier(client: string) { this.jetons.delete(client); }

  private retenir(client: string, j: Jeton) {
    this.jetons.set(client, { valeur: j.access_token, expire: Date.now() + ((j.expires_in ?? 3600) - 120) * 1000 });
    return j.access_token;
  }

  private adresse(boutique: string, chemin: string) { return `${this.config.api || `https://${boutique}`}/admin/${chemin}`; }

  private async demanderJeton(boutique: string, corps: Record<string, string>): Promise<Jeton> {
    const r = await this.envoyer(this.adresse(boutique, "oauth/access_token"), {
      method: "POST", headers: { Accept: "application/json" },
      body: new URLSearchParams({ client_id: this.config.clientId, client_secret: this.config.clientSecret, ...corps })
    });
    if (r.status === 400 || r.status === 401) throw new ErreurUtilisateur("L'autorisation Shopify a expiré ou a été retirée. Reconnectez votre boutique.", 401);
    if (!r.ok) throw new ErreurUtilisateur(`Shopify ne répond pas correctement (${r.status}). Réessayez.`, 502);
    return (await r.json()) as Jeton;
  }

  /** Chaque renouvellement remplace le précédent : un seul à la fois par client. */
  private jeton(client: string): Promise<string> {
    const connu = this.jetons.get(client);
    if (connu && connu.expire > Date.now()) return Promise.resolve(connu.valeur);
    let encours = this.renouvellements.get(client);
    if (!encours) {
      encours = this.renouveler(client).finally(() => this.renouvellements.delete(client));
      this.renouvellements.set(client, encours);
    }
    return encours;
  }

  private async renouveler(client: string): Promise<string> {
    const { boutique, refreshToken } = await this.acces(client);
    let j: Jeton;
    try {
      j = await this.demanderJeton(boutique, { grant_type: "refresh_token", refresh_token: refreshToken });
    } catch (e) {
      if (e instanceof ErreurUtilisateur && e.statut === 401) {
        await this.stockage.modifierCompte(client, c => { delete c.shopify; });
        throw new ErreurUtilisateur(e.message); // 401 ferait croire à l'appli que sa propre session est perdue
      }
      throw e;
    }
    await this.stockage.modifierCompte(client, c => { if (c.shopify && j.refresh_token) c.shopify.refreshToken = j.refresh_token; });
    return this.retenir(client, j);
  }

  private async acces(client: string) {
    const { shopify } = await this.stockage.compte(client);
    if (!shopify) throw new ErreurUtilisateur("Connectez d'abord votre boutique Shopify.");
    return shopify;
  }

  private async envoyer(url: string, options: RequestInit): Promise<Response> {
    try { return await fetch(url, { ...options, signal: AbortSignal.timeout(30_000) }); } catch {
      throw new ErreurUtilisateur("Shopify est injoignable. Réessayez.", 502);
    }
  }

  private async demander<T>(client: string, query: string, variables: object): Promise<T> {
    const { boutique } = await this.acces(client);
    const r = await this.envoyer(this.adresse(boutique, `api/${VERSION}/graphql.json`), {
      method: "POST", headers: { "Content-Type": "application/json", "X-Shopify-Access-Token": await this.jeton(client) },
      body: JSON.stringify({ query, variables })
    });
    if (r.status === 401) this.oublier(client);
    if (!r.ok) throw new ErreurUtilisateur(`Shopify a refusé la demande (${r.status}). Réessayez, ou reconnectez votre boutique.`, 502);
    const { data, errors } = (await r.json()) as { data?: Record<string, any>; errors?: { message: string }[] };
    const refus = [...(errors ?? []), ...Object.values(data ?? {}).flatMap(x => x?.userErrors ?? [])];
    if (refus.length) throw new ErreurUtilisateur(`Shopify a refusé la demande : ${refus.map(e => e.message).join(" ")}`, 502);
    return data as T;
  }

  // ---- Publication ----

  async questions() { return []; }

  async publier(client: string, annonce: AnnonceComplete): Promise<Publication> {
    // Adresse fixe par annonce : une tentative interrompue est reprise au lieu de créer un doublon
    const handle = `annonce-${annonce.ref.toLowerCase()}`;
    const c = await this.demander<{
      location: { id: string } | null; productByIdentifier: { id: string } | null;
      publications: { nodes: { id: string; name: string; channels: { nodes: { handle: string }[] } | null }[] };
    }>(client, REQUETES.contexte, { handle });
    const vitrine = c.publications.nodes.find(p => p.channels?.nodes.some(x => x.handle === "online_store") || p.name === "Online Store");
    if (!c.location) throw new ErreurUtilisateur("Votre boutique Shopify n'a pas d'emplacement de stock. Ajoutez-en un dans Paramètres > Emplacements.");
    if (!vitrine) throw new ErreurUtilisateur("Le canal « Boutique en ligne » n'est pas actif sur votre Shopify.");

    const occasion = annonce.etat !== "neuf";
    const fichiers = await this.envoyerPhotos(client, annonce);
    const { productSet: { product } } = await this.demander<{ productSet: { product: { id: string; handle: string } } }>(client, REQUETES.produit, {
      identifier: c.productByIdentifier ? { id: c.productByIdentifier.id } : null,
      input: {
        title: annonce.titre, handle, status: "ACTIVE", tags: [occasion ? "Occasion" : "Neuf"],
        descriptionHtml: `<p>${echapper(annonce.description).replace(/\n/g, "<br>")}</p><p>État : ${ETATS[annonce.etat]}.</p>`,
        files: fichiers,
        productOptions: [{ name: "Title", values: [{ name: "Default Title" }] }],
        variants: [{
          optionValues: [{ optionName: "Title", name: "Default Title" }], price: annonce.prix.toFixed(2), sku: annonce.ref,
          inventoryPolicy: "DENY", inventoryItem: { tracked: true },
          inventoryQuantities: [{ locationId: c.location.id, name: "available", quantity: 1 }]
        }]
      }
    });
    await this.demander(client, REQUETES.publier, { id: product.id, input: [{ publicationId: vitrine.id }] });
    const { product: vu } = await this.demander<{ product: { onlineStoreUrl: string | null } | null }>(client, REQUETES.adresse, { id: product.id });
    const { boutique } = await this.acces(client);
    return { statut: "en_ligne", id: product.id, date: new Date().toISOString(), url: vu?.onlineStoreUrl ?? `https://${boutique}/products/${product.handle}` };
  }

  private async envoyerPhotos(client: string, annonce: Annonce) {
    const photos = await this.stockage.lirePhotos(client, annonce);
    const { stagedUploadsCreate: { stagedTargets } } = await this.demander<{
      stagedUploadsCreate: { stagedTargets: { url: string; resourceUrl: string; parameters: { name: string; value: string }[] }[] };
    }>(client, REQUETES.depots, {
      input: photos.map(p => ({ filename: p.nom, mimeType: p.type, httpMethod: "POST", resource: "IMAGE", fileSize: String(p.octets.length) }))
    });
    return Promise.all(photos.map(async (p, i) => {
      const cible = stagedTargets[i]!;
      const form = new FormData();
      for (const { name, value } of cible.parameters) form.set(name, value);
      form.set("file", new Blob([new Uint8Array(p.octets)], { type: p.type }), p.nom);
      const r = await this.envoyer(cible.url, { method: "POST", body: form });
      if (!r.ok) throw new ErreurUtilisateur(`Shopify a refusé une photo (${r.status}). Réessayez.`, 502);
      return { originalSource: cible.resourceUrl, contentType: "IMAGE", alt: annonce.titre };
    }));
  }

  async retirer(client: string, annonce: Annonce): Promise<boolean> {
    const id = annonce.publications.shopify?.id;
    if (!id) return false;
    await this.demander(client, REQUETES.archiver, { product: { id, status: "ARCHIVED" } });
    return true;
  }
}
