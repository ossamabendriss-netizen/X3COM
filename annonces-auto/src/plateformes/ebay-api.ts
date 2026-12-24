import { type ConfigEbay } from "../config.js";
import { ErreurUtilisateur } from "../modele.js";
import type { Stockage } from "../stockage.js";

const SCOPE_APP = "https://api.ebay.com/oauth/api_scope";
const SCOPES_VENDEUR = [
  "https://api.ebay.com/oauth/api_scope/sell.inventory",
  "https://api.ebay.com/oauth/api_scope/sell.account.readonly"
].join(" ");

interface Jeton { access_token: string; expires_in: number; refresh_token?: string; refresh_token_expires_in?: number }

export class ErreurEbay extends ErreurUtilisateur {
  constructor(readonly statutEbay: number, detail: string) {
    super(`eBay a refusé la demande (${statutEbay}) : ${detail}`, 502);
  }
}

/** Accès HTTP à eBay : jetons OAuth, délais et messages d'erreur. */
export class EbayApi {
  private jetons = new Map<string, { valeur: string; expire: number }>();
  constructor(readonly config: ConfigEbay, private stockage: Stockage) {}

  get configure(): boolean {
    return Boolean(this.config.clientId && this.config.clientSecret && this.config.ruName);
  }

  urlConsentement(state: string): string {
    const q = new URLSearchParams({
      client_id: this.config.clientId, redirect_uri: this.config.ruName,
      response_type: "code", scope: SCOPES_VENDEUR, state
    });
    return `${this.config.auth}/oauth2/authorize?${q}`;
  }

  async terminerConnexion(client: string, code: string): Promise<void> {
    const j = await this.demanderJeton({ grant_type: "authorization_code", code, redirect_uri: this.config.ruName });
    if (!j.refresh_token) throw new ErreurUtilisateur("eBay n'a pas donné d'autorisation durable. Recommencez la connexion.");
    const refreshToken = j.refresh_token;
    const expireLe = new Date(Date.now() + (j.refresh_token_expires_in ?? 0) * 1000).toISOString();
    // Un autre compte eBay a peut-être été choisi : ses conditions de vente sont différentes
    await this.stockage.modifierCompte(client, c => {
      c.ebay = { refreshToken, expireLe };
      c.preferences = {};
    });
    this.jetons.delete(client);
  }

  oublier(client: string) { this.jetons.delete(client); }

  private async demanderJeton(corps: Record<string, string>): Promise<Jeton> {
    const { clientId, clientSecret, api } = this.config;
    return (await this.envoyer(`${api}/identity/v1/oauth2/token`, {
      method: "POST",
      headers: { Authorization: "Basic " + Buffer.from(`${clientId}:${clientSecret}`).toString("base64") },
      body: new URLSearchParams(corps)
    })) as Jeton;
  }

  /** Jeton du vendeur, ou de l'application si `client` est absent. */
  private async jeton(client?: string): Promise<string> {
    const cle = client ?? ""; // un identifiant client n'est jamais vide
    const connu = this.jetons.get(cle);
    if (connu && connu.expire > Date.now()) return connu.valeur;
    let corps: Record<string, string> = { grant_type: "client_credentials", scope: SCOPE_APP };
    if (client !== undefined) {
      const { ebay } = await this.stockage.compte(client);
      if (!ebay) throw new ErreurUtilisateur("Connectez d'abord votre compte eBay.");
      corps = { grant_type: "refresh_token", refresh_token: ebay.refreshToken, scope: SCOPES_VENDEUR };
    }
    let j: Jeton;
    try {
      j = await this.demanderJeton(corps);
    } catch (e) {
      if (client !== undefined && e instanceof ErreurEbay && e.statutEbay === 400) {
        await this.stockage.modifierCompte(client, c => { delete c.ebay; });
        throw new ErreurUtilisateur("L'autorisation eBay a expiré ou a été retirée. Reconnectez votre compte eBay.");
      }
      throw e;
    }
    this.jetons.set(cle, { valeur: j.access_token, expire: Date.now() + (j.expires_in - 120) * 1000 });
    return j.access_token;
  }

  async appeler<T>(methode: string, chemin: string, o: { client?: string; corps?: unknown } = {}): Promise<T> {
    const headers: Record<string, string> = {
      Authorization: `Bearer ${await this.jeton(o.client)}`,
      Accept: "application/json", "Accept-Language": "fr-FR"
    };
    if (o.corps !== undefined) {
      headers["Content-Type"] = "application/json";
      headers["Content-Language"] = "fr-FR";
    }
    return (await this.envoyer(this.config.api + chemin, {
      method: methode, headers, ...(o.corps === undefined ? {} : { body: JSON.stringify(o.corps) })
    })) as T;
  }

  async envoyerPhoto(client: string, octets: Buffer, type: string, nom: string): Promise<string> {
    const form = new FormData();
    form.set("image", new Blob([new Uint8Array(octets)], { type }), nom);
    const r = (await this.envoyer(`${this.config.apim}/commerce/media/v1_beta/image/create_image_from_file`, {
      method: "POST", headers: { Authorization: `Bearer ${await this.jeton(client)}` }, body: form
    })) as { imageUrl: string };
    return r.imageUrl;
  }

  private async envoyer(url: string, init: RequestInit): Promise<unknown> {
    let reponse: Response;
    let texte: string;
    try {
      reponse = await fetch(url, { ...init, signal: AbortSignal.timeout(45_000) });
      texte = await reponse.text();
    } catch (e) {
      console.error("eBay injoignable :", e);
      throw new ErreurUtilisateur("eBay ne répond pas. Réessayez : aucune annonce ne sera créée en double.", 502);
    }
    let json: any;
    try { json = texte ? JSON.parse(texte) : undefined; } catch { /* réponse non JSON */ }
    if (!reponse.ok) {
      const erreurs = (json?.errors ?? []) as { errorId?: number; message?: string; longMessage?: string }[];
      const detail = erreurs.map(e => e.longMessage || e.message).filter(Boolean).join(" ; ")
        || json?.error_description || "erreur sans explication";
      throw new ErreurEbay(reponse.status, detail);
    }
    return json;
  }
}
