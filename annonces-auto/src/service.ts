import { randomBytes } from "node:crypto";
import type { Config } from "./config.js";
import type { Comparable, IA } from "./ia.js";
import { type Annonce, ChampsAnnonce, DESCRIPTION_MAX, ErreurUtilisateur, ETATS, exigerComplete, type Publication, TITRE_MAX } from "./modele.js";
import { Ebay } from "./plateformes/ebay.js";
import { EbayApi } from "./plateformes/ebay-api.js";
import { ASSISTEES, LIEN_DEPOT_LEBONCOIN } from "./plateformes/assistees.js";
import type { Connecteur, Question } from "./plateformes/types.js";
import { Stockage } from "./stockage.js";

export type Modifications = Partial<ChampsAnnonce>;

export interface PrixMarche { prix: number; min: number; max: number; sources: Comparable[] }

/** En dessous de trois offres, on ne peut pas parler de prix du marché. */
export function calculerPrix(trouves: Comparable[]): PrixMarche | null {
  const sources = [...new Map(trouves.map(c => [c.url, c])).values()].sort((a, b) => a.prix - b.prix);
  if (sources.length < 3) return null;
  const m = sources.length / 2;
  const mediane = (sources[Math.ceil(m) - 1]!.prix + sources[Math.floor(m)]!.prix) / 2;
  const prix = mediane >= 10 ? Math.round(mediane) : Math.max(0.5, Math.round(mediane * 2) / 2);
  return { prix, min: sources[0]!.prix, max: sources.at(-1)!.prix, sources };
}

/** Coeur de l'outil, commun à l'appli téléphone et aux serveurs MCP. */
export class Service {
  readonly stockage: Stockage;
  readonly ebayApi: EbayApi;
  readonly connecteurs: Map<string, Connecteur>;
  private enCours = new Set<string>();
  private aujourdhui = { jour: "", ia: 0, inscriptions: 0 };
  private depots = new Map<string, { client: string; ref: string; expire: number }>();

  constructor(private config: Config, private ia?: IA) {
    this.stockage = new Stockage(config.donnees);
    this.ebayApi = new EbayApi(config.ebay, this.stockage);
    // Nouvelle plateforme : une ligne dans assistees.ts, ou un Connecteur complet ajouté ici
    this.connecteurs = new Map([new Ebay(this.ebayApi, this.stockage), ...ASSISTEES].map((c: Connecteur) => [c.id, c]));
  }

  connecteur(id: string): Connecteur {
    const c = this.connecteurs.get(id);
    if (!c) throw new ErreurUtilisateur(`Plateforme inconnue : ${id}. Disponibles : ${[...this.connecteurs.keys()].join(", ")}.`);
    return c;
  }

  plateformes(client: string) {
    return Promise.all([...this.connecteurs.values()].map(async c => ({
      id: c.id, nom: c.nom, mode: c.mode, remplissage: c.remplissage ?? false, conseil: c.conseil, indisponible: await c.indisponible(client)
    })));
  }

  /** Compteurs du jour, tous clients réunis. Remis à zéro au redémarrage du serveur. */
  private compteurs() {
    const jour = new Date().toISOString().slice(0, 10);
    if (this.aujourdhui.jour !== jour) this.aujourdhui = { jour, ia: 0, inscriptions: 0 };
    return this.aujourdhui;
  }

  /** Crée un compte anonyme depuis l'appli. Rend son jeton d'accès. */
  async inscrire(): Promise<string> {
    if (!this.config.inscriptionLibre) throw new ErreurUtilisateur("Un lien d'accès personnel est nécessaire.", 403);
    const c = this.compteurs();
    if (c.inscriptions >= this.config.inscriptionsMaxParJour) throw new ErreurUtilisateur("Trop de nouveaux comptes aujourd'hui. Réessayez demain.", 429);
    c.inscriptions++;
    return this.stockage.donnerAcces(`u${randomBytes(12).toString("hex")}`);
  }

  async supprimerCompte(client: string) {
    await this.stockage.supprimerCompte(client);
    this.ebayApi.oublier(client);
    for (const [k, d] of this.depots) if (d.client === client) this.depots.delete(k);
  }

  private async compterIA(client: string) {
    if (!(await this.stockage.compte(client)).accordIA) throw new ErreurUtilisateur("Acceptez d'abord l'utilisation de l'IA, ou remplissez l'annonce à la main.", 403);
    const total = this.compteurs();
    if (total.ia >= this.config.iaMaxTotalParJour) throw new ErreurUtilisateur("L'IA a atteint sa limite du jour. Remplissez l'annonce à la main, ou réessayez demain.", 429);
    const { jour } = total;
    await this.stockage.modifierCompte(client, c => {
      const appels = c.ia?.jour === jour ? c.ia.appels : 0;
      if (appels >= this.config.iaMaxParJour) throw new ErreurUtilisateur("Limite d'utilisation de l'IA atteinte pour aujourd'hui.", 429);
      c.ia = { jour, appels: appels + 1 };
    });
    total.ia++;
  }

  /** L'IA lit les photos et remplit l'annonce. */
  async rediger(client: string, ref: string, note: string): Promise<Annonce & { prixSuggere: number | null }> {
    if (!this.ia) throw new ErreurUtilisateur("IA non configurée.");
    const annonce = await this.stockage.annonce(client, ref);
    const photos = await this.stockage.lirePhotos(client, annonce);
    await this.compterIA(client);
    const b = await this.ia.rediger(photos, note);
    const { codePostal } = await this.stockage.compte(client);
    const maj = await this.stockage.modifierAnnonce(client, ref, a => {
      a.titre = b.titre.slice(0, TITRE_MAX).trim();
      a.description = b.description.slice(0, DESCRIPTION_MAX).trim();
      a.etat = b.etat;
      a.avertissements = b.avertissements;
      if (codePostal) a.codePostal = codePostal;
    });
    // Le prix reste une suggestion : il n'est enregistré que lorsque le vendeur le valide
    return { ...maj, prixSuggere: b.prixSuggere };
  }

  /** Prix du marché : médiane des offres comparables trouvées sur le web, avec leurs sources. */
  async prixMarche(client: string, ref: string): Promise<PrixMarche | null> {
    if (!this.ia) throw new ErreurUtilisateur("IA non configurée.");
    const a = await this.stockage.annonce(client, ref);
    if (!a.titre || !a.description || !a.etat) throw new ErreurUtilisateur("Remplissez d'abord le titre, la description et l'état.");
    await this.compterIA(client);
    return calculerPrix(await this.ia.comparables({ titre: a.titre, description: a.description, etat: a.etat }));
  }

  async modifier(client: string, ref: string, m: Modifications): Promise<Annonce> {
    const r = ChampsAnnonce.partial().safeParse(m);
    if (!r.success) throw new ErreurUtilisateur("À corriger : " + r.error.issues.map(i => `${i.path.join(".")} (${i.message})`).join(", "));
    const { codePostal } = r.data;
    if (codePostal) await this.stockage.modifierCompte(client, c => { c.codePostal = codePostal; });
    return this.stockage.modifierAnnonce(client, ref, a => Object.assign(a, r.data));
  }

  /** Rend les questions de la plateforme, après que l'IA a répondu à celles qu'elle peut. */
  async preparer(client: string, ref: string, plateforme: string, reponses: Record<string, string> = {}, avecIA = true): Promise<Question[]> {
    const c = this.connecteur(plateforme);
    const bloque = await c.indisponible(client);
    if (bloque) throw new ErreurUtilisateur(bloque.raison);
    const annonce = exigerComplete(await this.stockage.annonce(client, ref));
    const acquis = { ...annonce.reponses[plateforme], ...reponses };
    let questions = await c.questions(client, annonce, acquis);
    // Deux tours : la catégorie d'abord, puis les caractéristiques propres à cette catégorie
    for (let tour = 0; tour < 2 && avecIA && this.ia; tour++) {
      const aRemplir = questions.filter(q => q.pourIA && !q.reponse);
      if (aRemplir.length === 0) break;
      try {
        await this.compterIA(client);
        const trouve = await this.ia.repondre(await this.stockage.lirePhotos(client, annonce), annonce, aRemplir);
        if (Object.keys(trouve).length === 0) break;
        Object.assign(acquis, trouve);
      } catch (e) {
        if (!(e instanceof ErreurUtilisateur)) throw e;
        break; // sans l'IA, le vendeur répond lui-même
      }
      questions = await c.questions(client, annonce, acquis);
    }
    await this.stockage.modifierAnnonce(client, ref, a => { a.reponses[plateforme] = acquis; });
    const memo = questions.filter(q => q.memoriser && q.reponse);
    if (memo.length) await this.stockage.modifierCompte(client, k => { for (const q of memo) k.preferences[q.cle] = q.reponse!; });
    return questions;
  }

  async publier(client: string, ref: string, plateforme: string): Promise<Publication> {
    const c = this.connecteur(plateforme);
    const verrou = `${client}/${ref}/${plateforme}`;
    if (this.enCours.has(verrou)) throw new ErreurUtilisateur("Publication déjà en cours.", 409);
    this.enCours.add(verrou);
    try {
      const bloque = await c.indisponible(client);
      if (bloque) throw new ErreurUtilisateur(bloque.raison);
      const annonce = exigerComplete(await this.stockage.annonce(client, ref));
      if (annonce.vendue) throw new ErreurUtilisateur("Cet objet est marqué comme vendu.");
      const p = await c.publier(client, annonce, annonce.reponses[plateforme] ?? {});
      await this.stockage.modifierAnnonce(client, ref, a => { a.publications[plateforme] = p; });
      return p;
    } finally {
      this.enCours.delete(verrou);
    }
  }

  /** Lien ouvrant leboncoin chez le vendeur, où le script navigateur remplira le formulaire. */
  async lienDepot(client: string, ref: string): Promise<string> {
    const annonce = await this.stockage.annonce(client, ref);
    if (!annonce.publications.leboncoin) throw new ErreurUtilisateur("Préparez d'abord l'annonce pour leboncoin.");
    for (const [k, v] of this.depots) if (v.expire < Date.now()) this.depots.delete(k);
    const jeton = randomBytes(24).toString("base64url");
    this.depots.set(jeton, { client, ref, expire: Date.now() + 10 * 60_000 });
    return `${LIEN_DEPOT_LEBONCOIN}#photo-annonce=${jeton}`;
  }

  /** Contenu remis au script navigateur. Relisible 10 min : la connexion au site peut couper le premier essai. */
  async lireDepot(jeton: string) {
    const d = this.depots.get(jeton);
    if (!d || d.expire < Date.now()) throw new ErreurUtilisateur("Lien expiré.", 404);
    const a = exigerComplete(await this.stockage.annonce(d.client, d.ref));
    const photos = await this.stockage.lirePhotos(d.client, a);
    return {
      titre: a.titre, description: a.description, prix: a.prix, etat: ETATS[a.etat], codePostal: a.codePostal,
      photos: photos.map(p => ({ nom: p.nom, type: p.type, donnees: p.octets.toString("base64") }))
    };
  }

  /** Le vendeur confirme avoir déposé lui-même l'annonce (plateformes assistées). */
  async confirmerDepot(client: string, ref: string, plateforme: string): Promise<Annonce> {
    if (this.connecteur(plateforme).mode !== "assiste") throw new ErreurUtilisateur("Cette plateforme publie automatiquement.");
    return this.stockage.modifierAnnonce(client, ref, a => {
      const p = a.publications[plateforme];
      if (!p) throw new ErreurUtilisateur("Préparez d'abord l'annonce pour cette plateforme.");
      a.publications[plateforme] = { statut: "en_ligne", date: new Date().toISOString() };
    });
  }

  /** Objet vendu : retire l'annonce partout, pour ne pas la vendre deux fois. */
  async vendu(client: string, ref: string): Promise<{ retirees: string[]; aRetirer: string[] }> {
    const annonce = await this.stockage.modifierAnnonce(client, ref, a => { a.vendue = true; });
    const retirees: string[] = [];
    const aRetirer: string[] = [];
    for (const [id, p] of Object.entries(annonce.publications)) {
      if (p.statut !== "en_ligne") continue;
      const c = this.connecteur(id);
      let fait = false;
      try { fait = await c.retirer(client, annonce); } catch (e) { console.error(`Retrait ${id} :`, e); }
      if (fait) {
        retirees.push(c.nom);
        await this.stockage.modifierAnnonce(client, ref, a => { a.publications[id]!.statut = "retiree"; });
      } else {
        aRetirer.push(c.nom);
      }
    }
    return { retirees, aRetirer };
  }
}
