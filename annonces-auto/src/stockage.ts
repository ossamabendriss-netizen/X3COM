import { createHash, randomBytes } from "node:crypto";
import { mkdir, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { type Annonce, ErreurUtilisateur, PHOTOS_MAX } from "./modele.js";

export interface Compte {
  id: string;
  accesHash: string;
  codePostal?: string;
  ville?: string;
  ebay?: { refreshToken: string; expireLe: string };
  shopify?: { boutique: string; refreshToken: string };
  /** Choix mémorisés (conditions de vente eBay...) pour ne pas les redemander. */
  preferences: Record<string, string>;
  ia?: { jour: string; appels: number };
  /** Date à laquelle le client a accepté l'envoi de ses photos à l'IA. */
  accordIA?: string;
}

const ID = /^[a-z0-9_-]{1,40}$/;
const REF = /^[A-Z0-9]{8,40}$/;
const PHOTO = /^\d{1,2}\.(jpg|png)$/;
const TAILLE_MAX = 10 * 1024 * 1024;

const hacher = (jeton: string) => createHash("sha256").update(jeton).digest("hex");
const absent = (e: unknown) => (e as NodeJS.ErrnoException).code === "ENOENT";

/** Type réel d'une image d'après ses premiers octets (l'extension ne prouve rien). */
function extension(octets: Buffer): "jpg" | "png" {
  if (octets.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) return "jpg";
  if (octets.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "png";
  throw new ErreurUtilisateur("Photo refusée : seuls les formats JPEG et PNG sont acceptés.");
}

/** Stockage sur fichiers : donnees/<client>/compte.json et donnees/<client>/<ref>/. */
export class Stockage {
  private files = new Map<string, Promise<unknown>>();
  constructor(private racine: string) {}

  private dossier(client: string, ref?: string): string {
    if (!ID.test(client)) throw new ErreurUtilisateur("Identifiant client invalide (a-z, 0-9, - et _).");
    if (ref !== undefined && !REF.test(ref)) throw new ErreurUtilisateur("Référence d'annonce invalide.", 404);
    return ref === undefined ? join(this.racine, client) : join(this.racine, client, ref);
  }

  private async ecrire(chemin: string, donnees: unknown) {
    const tmp = `${chemin}.${randomBytes(4).toString("hex")}.tmp`;
    await writeFile(tmp, JSON.stringify(donnees, null, 2), { mode: 0o600 });
    await rename(tmp, chemin);
  }

  /** Exécute les modifications d'un même fichier l'une après l'autre. */
  private enSerie<T>(cle: string, action: () => Promise<T>): Promise<T> {
    const suite = (this.files.get(cle) ?? Promise.resolve()).then(action, action);
    const fin = suite.catch(() => {}).then(() => {
      if (this.files.get(cle) === fin) this.files.delete(cle);
    });
    this.files.set(cle, fin);
    return suite;
  }

  // ---- Comptes ----

  /** Crée le client, ou renouvelle son lien d'accès. Rend le jeton, jamais stocké en clair. */
  async donnerAcces(client: string): Promise<string> {
    const jeton = randomBytes(32).toString("base64url");
    await mkdir(this.dossier(client), { recursive: true, mode: 0o700 });
    const compte: Compte = (await this.compte(client).catch(() => undefined)) ?? { id: client, accesHash: "", preferences: {} };
    compte.accesHash = hacher(jeton);
    await this.ecrire(join(this.dossier(client), "compte.json"), compte);
    return `${client}.${jeton}`;
  }

  async compteParJeton(acces: string): Promise<Compte | undefined> {
    const [client = "", jeton = ""] = acces.split(".");
    if (!ID.test(client) || !jeton) return undefined;
    const compte = await this.compte(client).catch(() => undefined);
    return compte?.accesHash === hacher(jeton) ? compte : undefined;
  }

  async compte(client: string): Promise<Compte> {
    try {
      return JSON.parse(await readFile(join(this.dossier(client), "compte.json"), "utf8")) as Compte;
    } catch (e) {
      if (absent(e)) throw new ErreurUtilisateur(`Client « ${client} » inconnu. Créez-le avec : npm run client -- ${client}`, 404);
      throw e;
    }
  }

  modifierCompte(client: string, changer: (c: Compte) => void): Promise<Compte> {
    return this.enSerie(client, async () => {
      const compte = await this.compte(client);
      changer(compte);
      await this.ecrire(join(this.dossier(client), "compte.json"), compte);
      return compte;
    });
  }

  /** Efface définitivement le compte, ses annonces, ses photos et ses autorisations eBay et Shopify. */
  async supprimerCompte(client: string): Promise<void> {
    await this.enSerie(client, () => rm(this.dossier(client), { recursive: true }));
  }

  // ---- Annonces ----

  async creer(client: string, photos: Buffer[]): Promise<Annonce> {
    await this.compte(client);
    if (photos.length === 0) throw new ErreurUtilisateur("Ajoutez au moins une photo.");
    if (photos.length > PHOTOS_MAX) throw new ErreurUtilisateur(`${PHOTOS_MAX} photos maximum.`);
    const noms = photos.map((p, i) => {
      if (p.length > TAILLE_MAX) throw new ErreurUtilisateur("Photo trop lourde (10 Mo maximum).");
      return `${i + 1}.${extension(p)}`;
    });
    // Lettres et chiffres uniquement : la référence sert de SKU eBay
    const ref = (Date.now().toString(36) + randomBytes(4).toString("hex")).toUpperCase();
    const dossier = this.dossier(client, ref);
    await mkdir(dossier, { mode: 0o700 });
    await Promise.all(photos.map((p, i) => writeFile(join(dossier, noms[i]!), p, { mode: 0o600 })));
    const annonce: Annonce = {
      ref, creeeLe: new Date().toISOString(), photos: noms, avertissements: [], reponses: {}, publications: {}
    };
    await this.ecrire(join(dossier, "annonce.json"), annonce);
    return annonce;
  }

  async annonce(client: string, ref: string): Promise<Annonce> {
    try {
      return JSON.parse(await readFile(join(this.dossier(client, ref), "annonce.json"), "utf8")) as Annonce;
    } catch (e) {
      if (absent(e)) throw new ErreurUtilisateur("Annonce introuvable.", 404);
      throw e;
    }
  }

  modifierAnnonce(client: string, ref: string, changer: (a: Annonce) => void): Promise<Annonce> {
    return this.enSerie(`${client}/${ref}`, async () => {
      const annonce = await this.annonce(client, ref);
      changer(annonce);
      await this.ecrire(join(this.dossier(client, ref), "annonce.json"), annonce);
      return annonce;
    });
  }

  async annonces(client: string): Promise<Annonce[]> {
    await this.compte(client);
    const refs = (await readdir(this.dossier(client))).filter(n => REF.test(n));
    const liste = await Promise.all(refs.map(r => this.annonce(client, r).catch(() => undefined)));
    return liste.filter(a => a !== undefined).sort((a, b) => b.creeeLe.localeCompare(a.creeeLe));
  }

  cheminPhoto(client: string, ref: string, nom: string): string {
    if (!PHOTO.test(nom)) throw new ErreurUtilisateur("Photo introuvable.", 404);
    return join(this.dossier(client, ref), nom);
  }

  async lirePhotos(client: string, annonce: Annonce): Promise<{ nom: string; type: "image/jpeg" | "image/png"; octets: Buffer }[]> {
    return Promise.all(
      annonce.photos.map(async nom => ({
        nom,
        type: nom.endsWith(".png") ? ("image/png" as const) : ("image/jpeg" as const),
        octets: await readFile(this.cheminPhoto(client, annonce.ref, nom))
      }))
    );
  }
}
