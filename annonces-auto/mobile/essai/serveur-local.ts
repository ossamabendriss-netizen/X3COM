// Version de test : fait le travail du serveur dans le téléphone, avec le même code pour l'IA et le prix.
// Les annonces et la clé restent dans l'appli ; seuls les appels à l'IA sortent du téléphone.
import Anthropic from "@anthropic-ai/sdk";
import { IAClaude, type Photo } from "../../src/ia.js";
import { type Annonce, CATEGORIES, ChampsAnnonce, DESCRIPTION_MAX, ErreurUtilisateur, ETATS, exigerComplete, PHOTOS_MAX, TITRE_MAX } from "../../src/modele.js";
import { ASSISTEES } from "../../src/plateformes/assistees.js";
import { calculerPrix } from "../../src/prix.js";

type Locale = Annonce & { images: string[] };
interface Memoire { annonces: Locale[]; codePostal: string; ville: string; cle: string }

const memoire: Memoire = { annonces: [], codePostal: "", ville: "", cle: "" };
const natif = (message: object) => (window as any).ReactNativeWebView?.postMessage(JSON.stringify(message));

// IndexedDB écrit tout de suite. localStorage, lui, retarde les gros enregistrements :
// si Android ferme l'appli entre-temps (appareil photo ouvert, par exemple), tout est perdu.
const promesse = <T>(r: IDBRequest<T>) => new Promise<T>((ok, ko) => { r.onsuccess = () => ok(r.result); r.onerror = () => ko(r.error); });
const base = () => {
  const r = indexedDB.open("essai", 1);
  r.onupgradeneeded = () => { r.result.createObjectStore("memoire"); };
  return promesse(r);
};
/** Enregistre tout, sauf la clé, qui va dans le coffre du téléphone. */
async function garder() {
  try {
    const b = await base();
    const t = b.transaction("memoire", "readwrite");
    const { cle: _, ...reste } = memoire;
    t.objectStore("memoire").put(reste, "tout");
    await new Promise<void>((ok, ko) => { t.oncomplete = () => ok(); t.onerror = t.onabort = () => ko(t.error); });
    b.close();
  } catch (e) { signaler(`enregistrement impossible : ${e}`); }
}
function garderCle(cle: string) { memoire.cle = cle; natif({ type: "cle", cle }); }

/** Clé gardée dans le coffre du téléphone, demandée à l'appli. */
const lireCle = () => new Promise<string>(ok => {
  const delai = setTimeout(() => { signaler("clé : pas de réponse de l'appli"); ok(""); }, 4000);
  (window as any).recevoirCle = (cle: string) => { clearTimeout(delai); ok(cle); };
  natif({ type: "lire-cle" });
});

async function charger() {
  const cle = lireCle();
  try {
    const b = await base();
    Object.assign(memoire, await promesse(b.transaction("memoire").objectStore("memoire").get("tout")));
    b.close();
  } catch (e) { signaler(`lecture impossible : ${e}`); }
  memoire.cle = await cle;
  // Reprise des données de la version 1.0.0
  const ancienne = localStorage.getItem("essai");
  if (!ancienne) return;
  try {
    const { cle: ancienneCle, ...reste } = JSON.parse(ancienne) as Memoire;
    if (!memoire.annonces.length) { Object.assign(memoire, reste); await garder(); }
    if (!memoire.cle && ancienneCle) garderCle(ancienneCle);
  } catch { /* illisible */ }
  localStorage.removeItem("essai");
}

const vue = ({ images: _, ...a }: Locale) => a;
const photosDe = (a: Locale): Photo[] => a.images.map(b64 => ({ type: "image/jpeg", octets: { toString: () => b64 } as unknown as Buffer }));
const PLATEFORMES = [
  { id: "ebay", nom: "eBay", mode: "automatique", indisponible: { raison: "Indisponible dans cette version de test" } },
  { id: "shopify", nom: "Shopify", mode: "automatique", conseil: "Votre propre boutique, neuf ou occasion", indisponible: { raison: "Indisponible dans cette version de test" } },
  ...ASSISTEES.map(({ id, nom, mode, remplissage, conseil }) => ({ id, nom, mode, remplissage, conseil }))
];

/** Demande la clé de l'IA, une seule fois. Elle n'est envoyée qu'à Anthropic. */
function demanderCle(): Promise<string> {
  return new Promise((ok, ko) => {
    const fond = document.createElement("div");
    fond.style.cssText = "position:fixed;inset:0;z-index:99;background:#f7f6f2;padding:24px 16px;overflow:auto";
    fond.innerHTML = `<form><h2>Clé de l'IA</h2>
      <p>La version de test appelle la vraie IA avec votre clé Anthropic, à créer sur platform.claude.com. Chaque annonce est facturée sur votre compte : fixez-y un plafond de dépense.</p>
      <label class="champ">Clé API<input name="cle" type="password" autocomplete="off" autocapitalize="off" placeholder="sk-ant-…"></label>
      <p class="doux">À saisir une seule fois : elle est gardée dans le coffre sécurisé du téléphone et n'est envoyée qu'à Anthropic. Ne la partagez avec personne.</p>
      <button class="bouton principal">Enregistrer</button><button type="button" class="bouton">Annuler</button></form>`;
    const champ = fond.querySelector("input")!;
    fond.querySelector("form")!.addEventListener("submit", e => {
      e.preventDefault();
      const cle = champ.value.trim();
      if (!cle.startsWith("sk-ant-")) return champ.setCustomValidity("La clé commence par sk-ant-"), void champ.reportValidity();
      fond.remove(); ok(cle);
    });
    champ.addEventListener("input", () => champ.setCustomValidity(""));
    fond.querySelector("button[type=button]")!.addEventListener("click", () => { fond.remove(); ko(new ErreurUtilisateur("Sans clé, choisissez « Non, je remplis moi-même ».")); });
    document.body.append(fond);
    champ.focus();
  });
}

async function avecIA<T>(action: (ia: IAClaude) => Promise<T>): Promise<T> {
  if (!memoire.cle) throw new ErreurUtilisateur("Clé de l'IA absente.");
  let refusee = false, sansCredit = false;
  const client = new Anthropic({
    apiKey: memoire.cle, dangerouslyAllowBrowser: true,
    fetch: async (u, o) => { const r = await vraiFetch(u, o); refusee ||= r.status === 401;
      sansCredit ||= r.status === 400 && /credit balance/i.test(await r.clone().text());
      return r;
    }
  });
  try { return await action(new IAClaude(client)); } catch (e) {
    if (sansCredit) throw new ErreurUtilisateur("Votre compte Anthropic n'a pas de crédit. Ajoutez-en sur platform.claude.com, menu « Billing ». Votre clé reste enregistrée. En attendant, remplissez l'annonce à la main.", 502);
    throw e;
  } finally {
    if (refusee) garderCle(""); // redemandée à la prochaine annonce
  }
}

async function repondre(methode: string, chemin: string, corps: any): Promise<unknown> {
  if (chemin === "accueil") {
    return { plateformes: PLATEFORMES, annonces: memoire.annonces.map(vue), codePostal: memoire.codePostal, ville: memoire.ville, etats: ETATS, categories: CATEGORIES, photosMax: PHOTOS_MAX, accordIA: Boolean(memoire.cle) };
  }
  if (chemin === "accord-ia") { garderCle(await demanderCle()); return { ok: true }; }
  if (chemin === "compte") { Object.assign(memoire, { annonces: [], codePostal: "", ville: "" }); garderCle(""); await garder(); return { ok: true }; }
  if (chemin === "annonces") {
    const a: Locale = {
      ref: "t" + Date.now(), creeeLe: new Date().toISOString(), images: corps.photos,
      photos: corps.photos.map((_: string, i: number) => `${i + 1}.jpg`), avertissements: [], reponses: {}, publications: {}
    };
    memoire.annonces.unshift(a); await garder();
    return vue(a);
  }
  const [, ref, action, verbe] = chemin.split("/");
  const a = memoire.annonces.find(x => x.ref === ref);
  if (!a) throw new ErreurUtilisateur("Annonce introuvable.", 404);
  if (!action && methode === "PATCH") {
    const r = ChampsAnnonce.partial().safeParse(corps);
    if (!r.success) throw new ErreurUtilisateur("À corriger : " + r.error.issues.map(i => `${i.path.join(".")} (${i.message})`).join(", "));
    Object.assign(a, r.data);
    if (r.data.codePostal) Object.assign(memoire, { codePostal: r.data.codePostal, ville: r.data.ville ?? "" });
    await garder();
    return vue(a);
  }
  if (action === "rediger") {
    const b = await avecIA(ia => ia.rediger(photosDe(a), corps.note));
    Object.assign(a, { titre: b.titre.slice(0, TITRE_MAX).trim(), description: b.description.slice(0, DESCRIPTION_MAX).trim(), etat: b.etat, categorie: b.categorie, avertissements: b.avertissements });
    await garder();
    return { ...vue(a), prixSuggere: b.prixSuggere };
  }
  if (action === "prix") {
    const { titre, description, etat } = a;
    if (!titre || !description || !etat) throw new ErreurUtilisateur("Remplissez d'abord le titre, la description et l'état.");
    return calculerPrix(await avecIA(ia => ia.comparables({ titre, description, etat })));
  }
  if (action === "vendu") {
    const aRetirer = ASSISTEES.filter(p => a.publications[p.id]?.statut === "en_ligne").map(p => p.nom);
    a.vendue = true; await garder();
    return { retirees: [], aRetirer };
  }
  const p = ASSISTEES.find(x => x.id === action);
  if (!p) throw new ErreurUtilisateur("Site inconnu.", 404);
  const complete = exigerComplete(a);
  if (verbe === "preparer") return [];
  if (verbe === "publier") { a.publications[p.id] = await p.publier("", complete, {}); await garder(); return a.publications[p.id]; }
  if (verbe === "confirmer") { a.publications[p.id] = { statut: "en_ligne", date: new Date().toISOString() }; await garder(); return vue(a); }
  if (verbe === "lien") return {
    url: a.publications[p.id]?.url,
    depot: {
      titre: complete.titre, description: complete.description, prix: complete.prix, etat: ETATS[complete.etat], codePostal: complete.codePostal, ville: complete.ville, categorie: complete.categorie,
      photos: a.images.map((donnees, i) => ({ nom: a.photos[i], type: "image/jpeg", donnees }))
    }
  };
  throw new ErreurUtilisateur("Demande inconnue.", 404);
}

const image = (adresse: string) => {
  const [, ref, nom] = /^\/api\/annonces\/([^/]+)\/photos\/(.+)$/.exec(adresse) ?? [];
  const a = memoire.annonces.find(x => x.ref === ref);
  return a && nom ? "data:image/jpeg;base64," + a.images[a.photos.indexOf(nom)] : undefined;
};
const vraiFetch = window.fetch.bind(window);
const pret = charger();
window.fetch = async (entree, options = {}) => {
  const adresse = String(entree);
  if (!adresse.startsWith("/api/")) return vraiFetch(entree, options);
  const donnees = image(adresse);
  if (donnees) return vraiFetch(donnees);
  const rendre = (json: unknown, status = 200) => new Response(JSON.stringify(json), { status, headers: { "Content-Type": "application/json" } });
  try {
    await pret;
    return rendre(await repondre(options.method ?? "GET", adresse.slice(5), JSON.parse(String(options.body ?? "{}"))));
  } catch (e) {
    if (e instanceof ErreurUtilisateur) return rendre({ erreur: e.message }, e.statut);
    signaler((e as Error).stack);
    return rendre({ erreur: "Erreur dans la version de test. Envoyez le journal." }, 500);
  }
};
const src = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, "src")!;
Object.defineProperty(HTMLImageElement.prototype, "src", { ...src, set(v: string) { src.set!.call(this, image(v) ?? v); } });

history.replaceState = () => {}; // la page n'a pas de vraie adresse
addEventListener("click", e => {
  if (!(e.target as Element).closest?.('a[href="/confidentialite"]')) return;
  e.preventDefault();
  alert("Version de test : annonces et clé restent dans cette appli. Les photos et textes ne partent que vers l'IA d'Anthropic, et vers les sites où vous publiez.");
}, true);

function signaler(texte: unknown) {
  // Le journal est fait pour être partagé : jamais de clé dedans
  natif({ type: "erreur", texte: String(texte).replace(/sk-ant-[\w-]+/g, "sk-ant-…").slice(0, 600) });
}
const consoleErreur = console.error;
console.error = (...a: unknown[]) => { consoleErreur(...a); signaler(a.map(String).join(" ")); };
addEventListener("error", e => signaler(`${e.message} (ligne ${e.lineno})`));
addEventListener("unhandledrejection", e => signaler(e.reason?.stack ?? e.reason));
