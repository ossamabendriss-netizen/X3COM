import { type Annonce, type AnnonceComplete, ErreurUtilisateur, type Etat, ETATS, type Publication } from "../modele.js";
import type { Stockage } from "../stockage.js";
import { type EbayApi, ErreurEbay } from "./ebay-api.js";
import type { Connecteur, Question } from "./types.js";

const SITE = "EBAY_FR";

/** Identifiants d'état eBay et leur nom dans l'API d'inventaire. */
const CONDITIONS: Record<string, string> = {
  "1000": "NEW", "1500": "NEW_OTHER", "1750": "NEW_WITH_DEFECTS", "2750": "LIKE_NEW",
  "2990": "PRE_OWNED_EXCELLENT", "3000": "USED_EXCELLENT", "3010": "PRE_OWNED_FAIR",
  "4000": "USED_VERY_GOOD", "5000": "USED_GOOD", "6000": "USED_ACCEPTABLE", "7000": "FOR_PARTS_OR_NOT_WORKING"
};
/**
 * États eBay possibles, du plus précis au plus général. 3000 est « Occasion » dans la plupart
 * des catégories ; l'état exact est toujours rappelé dans l'annonce. Jamais d'état supérieur au réel.
 */
const EQUIVALENCES: Record<Etat, string[]> = {
  neuf: ["1000"],
  comme_neuf: ["2750", "2990", "3000"],
  tres_bon: ["4000", "3000"],
  bon: ["5000", "3000"],
  satisfaisant: ["6000", "3010", "3000"],
  pour_pieces: ["7000"]
};

const POLITIQUES = [
  { cle: "politique:livraison", libelle: "Conditions de livraison eBay", chemin: "fulfillment_policy", liste: "fulfillmentPolicies", id: "fulfillmentPolicyId" },
  { cle: "politique:paiement", libelle: "Conditions de paiement eBay", chemin: "payment_policy", liste: "paymentPolicies", id: "paymentPolicyId" },
  { cle: "politique:retour", libelle: "Conditions de retour eBay", chemin: "return_policy", liste: "returnPolicies", id: "returnPolicyId" }
] as const;

interface Aspect {
  localizedAspectName: string;
  aspectConstraint?: { aspectRequired?: boolean; aspectMode?: string };
  aspectValues?: { localizedValue: string }[];
}
interface Offre { offerId: string; status?: string; listing?: { listingId?: string } }

const echapper = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export class Ebay implements Connecteur {
  readonly id = "ebay";
  readonly nom = "eBay";
  readonly mode = "automatique";
  private memoire = new Map<string, { valeur: Promise<any>; expire: number }>();

  constructor(private api: EbayApi, private stockage: Stockage) {}

  async indisponible(client: string) {
    if (!this.api.configure) return { raison: "eBay n'est pas encore configuré sur le serveur." };
    const { ebay } = await this.stockage.compte(client);
    return ebay ? undefined : { raison: "Connectez votre compte eBay.", connexion: "/ebay/connexion" };
  }

  /** Données de référence eBay, qui changent rarement : gardées 12 h. */
  private reference<T>(chemin: string): Promise<T> {
    const connu = this.memoire.get(chemin);
    if (connu && connu.expire > Date.now()) return connu.valeur;
    const valeur = this.api.appeler<T>("GET", chemin);
    this.memoire.set(chemin, { valeur, expire: Date.now() + 12 * 3600_000 });
    valeur.catch(() => this.memoire.delete(chemin));
    return valeur;
  }

  private async arbre(): Promise<string> {
    const r = await this.reference<{ categoryTreeId: string }>(
      `/commerce/taxonomy/v1/get_default_category_tree_id?marketplace_id=${SITE}`
    );
    return `/commerce/taxonomy/v1/category_tree/${r.categoryTreeId}`;
  }

  async questions(client: string, annonce: AnnonceComplete, reponses: Record<string, string>): Promise<Question[]> {
    const questions = await this.questionsPolitiques(client, reponses);

    const { categorySuggestions = [] } = (await this.reference<{
      categorySuggestions?: { category: { categoryId: string; categoryName: string }; categoryTreeNodeAncestors?: { categoryName: string }[] }[];
    } | undefined>(`${await this.arbre()}/get_category_suggestions?q=${encodeURIComponent(annonce.titre)}`)) ?? {};
    const choix = categorySuggestions.map(s => ({
      valeur: s.category.categoryId,
      libelle: [...(s.categoryTreeNodeAncestors ?? []).map(a => a.categoryName).reverse(), s.category.categoryName].join(" > ")
    }));
    // Un titre retouché peut changer les suggestions : la catégorie déjà choisie reste valable
    const choisie = reponses.categorie;
    if (choisie && !choix.some(c => c.valeur === choisie)) choix.push({ valeur: choisie, libelle: `Catégorie ${choisie}` });
    if (choix.length === 0) throw new ErreurUtilisateur("eBay ne trouve aucune catégorie pour ce titre. Rendez-le plus précis.");
    questions.push({ cle: "categorie", libelle: "Catégorie eBay", choix, libre: false, pourIA: true, ...(choisie ? { reponse: choisie } : {}) });
    if (!choisie) return questions;

    questions.push(...(await this.questionsEtat(annonce, choisie, reponses)));
    const { aspects = [] } = (await this.reference<{ aspects?: Aspect[] } | undefined>(
      `${await this.arbre()}/get_item_aspects_for_category?category_id=${encodeURIComponent(choisie)}`
    )) ?? {};
    for (const a of aspects.filter(x => x.aspectConstraint?.aspectRequired)) {
      const cle = `aspect:${a.localizedAspectName}`;
      const libre = a.aspectConstraint?.aspectMode !== "SELECTION_ONLY";
      const valeurs = (a.aspectValues ?? []).map(v => v.localizedValue);
      const reponse = reponses[cle]?.trim();
      questions.push({
        cle, libelle: a.localizedAspectName, libre, pourIA: true,
        choix: (libre ? valeurs.slice(0, 200) : valeurs).map(v => ({ valeur: v, libelle: v })),
        ...(reponse && (libre || valeurs.includes(reponse)) ? { reponse } : {})
      });
    }
    return questions;
  }

  private async questionsPolitiques(client: string, reponses: Record<string, string>): Promise<Question[]> {
    const { preferences } = await this.stockage.compte(client);
    return Promise.all(POLITIQUES.map(async p => {
      const r = await this.api.appeler<Record<string, any[]>>("GET", `/sell/account/v1/${p.chemin}?marketplace_id=${SITE}`, { client });
      const choix = (r[p.liste] ?? []).map(x => ({ valeur: String(x[p.id]), libelle: String(x.name) }));
      if (choix.length === 0) {
        throw new ErreurUtilisateur(
          `${p.libelle} : aucune n'existe sur votre compte. Créez-la une fois sur eBay (Mon eBay > Compte > Conditions de vente), puis réessayez.`
        );
      }
      const voulu = reponses[p.cle] ?? preferences[p.cle];
      const reponse = choix.length === 1 ? choix[0]!.valeur : choix.find(c => c.valeur === voulu)?.valeur;
      return { cle: p.cle, libelle: p.libelle, choix, libre: false, pourIA: false, memoriser: true, ...(reponse ? { reponse } : {}) };
    }));
  }

  /** Aucune question si la catégorie accepte un équivalent honnête de l'état déclaré. */
  private async questionsEtat(annonce: AnnonceComplete, categorie: string, reponses: Record<string, string>): Promise<Question[]> {
    const acceptes = await this.etatsAcceptes(categorie);
    if (acceptes.length === 0 || EQUIVALENCES[annonce.etat].some(id => acceptes.some(a => a.valeur === id))) return [];
    const reponse = acceptes.find(a => a.valeur === reponses.etat)?.valeur;
    return [{
      cle: "etat", libelle: `État eBay (« ${ETATS[annonce.etat]} » n'existe pas dans cette catégorie)`,
      choix: acceptes, libre: false, pourIA: false, ...(reponse ? { reponse } : {})
    }];
  }

  private async etatsAcceptes(categorie: string) {
    const filtre = encodeURIComponent(`categoryIds:{${categorie}}`);
    const r = await this.reference<{
      itemConditionPolicies?: { categoryId: string; itemConditions?: { conditionId: string; conditionDescription: string }[] }[];
    } | undefined>(`/sell/metadata/v1/marketplace/${SITE}/get_item_condition_policies?filter=${filtre}`);
    const regle = r?.itemConditionPolicies?.find(p => p.categoryId === categorie);
    return (regle?.itemConditions ?? [])
      .filter(c => CONDITIONS[c.conditionId])
      .map(c => ({ valeur: c.conditionId, libelle: c.conditionDescription }));
  }

  async publier(client: string, annonce: AnnonceComplete, reponses: Record<string, string>): Promise<Publication> {
    const questions = await this.questions(client, annonce, reponses);
    const manque = questions.filter(q => !q.reponse);
    if (manque.length) throw new ErreurUtilisateur(`À compléter pour eBay : ${manque.map(q => q.libelle).join(", ")}.`);
    const rep = Object.fromEntries(questions.map(q => [q.cle, q.reponse!]));
    const categorie = rep.categorie!;

    const acceptes = (await this.etatsAcceptes(categorie)).map(a => a.valeur);
    const conditionId = rep.etat ?? EQUIVALENCES[annonce.etat].find(id => acceptes.includes(id)) ?? EQUIVALENCES[annonce.etat].at(-1)!;

    const imageUrls: string[] = [];
    for (const p of await this.stockage.lirePhotos(client, annonce)) {
      imageUrls.push(await this.api.envoyerPhoto(client, p.octets, p.type, p.nom));
    }
    const lieu = await this.lieu(client, annonce.codePostal);

    const sku = annonce.ref;
    const description = `${annonce.description}\n\nÉtat : ${ETATS[annonce.etat]}.`;
    await this.api.appeler("PUT", `/sell/inventory/v1/inventory_item/${sku}`, {
      client,
      corps: {
        availability: { shipToLocationAvailability: { quantity: 1 } },
        condition: CONDITIONS[conditionId],
        ...(annonce.etat === "neuf" ? {} : { conditionDescription: ETATS[annonce.etat] }),
        product: {
          title: annonce.titre, description, imageUrls,
          aspects: Object.fromEntries(
            Object.entries(rep).filter(([c]) => c.startsWith("aspect:")).map(([c, v]) => [c.slice(7), [v]])
          )
        }
      }
    });

    const contenu = {
      availableQuantity: 1, categoryId: categorie, merchantLocationKey: lieu, listingDuration: "GTC",
      listingDescription: echapper(description).replace(/\n/g, "<br>"),
      listingPolicies: {
        fulfillmentPolicyId: rep["politique:livraison"], paymentPolicyId: rep["politique:paiement"], returnPolicyId: rep["politique:retour"]
      },
      pricingSummary: { price: { currency: "EUR", value: annonce.prix.toFixed(2) } }
    };
    // Une offre peut exister après une tentative interrompue : on la reprend au lieu d'en créer une autre
    const existante = await this.offre(client, sku);
    let offerId: string;
    if (existante) {
      offerId = existante.offerId;
      await this.api.appeler("PUT", `/sell/inventory/v1/offer/${offerId}`, { client, corps: contenu });
    } else {
      const cree = await this.api.appeler<{ offerId: string }>("POST", "/sell/inventory/v1/offer", {
        client, corps: { sku, marketplaceId: SITE, format: "FIXED_PRICE", ...contenu }
      });
      offerId = cree.offerId;
    }
    const listingId = existante?.status === "PUBLISHED" && existante.listing?.listingId
      ? existante.listing.listingId
      : (await this.api.appeler<{ listingId: string }>("POST", `/sell/inventory/v1/offer/${offerId}/publish`, { client })).listingId;
    return {
      statut: "en_ligne", id: listingId, date: new Date().toISOString(),
      url: `https://www.${this.api.config.production ? "ebay.fr" : "sandbox.ebay.com"}/itm/${listingId}`
    };
  }

  async retirer(client: string, annonce: Annonce): Promise<boolean> {
    const offre = await this.offre(client, annonce.ref);
    if (offre?.status === "PUBLISHED") {
      await this.api.appeler("POST", `/sell/inventory/v1/offer/${offre.offerId}/withdraw`, { client });
    }
    return true;
  }

  private async offre(client: string, sku: string): Promise<Offre | undefined> {
    const r = await this.siExiste(this.api.appeler<{ offers?: Offre[] }>(
      "GET", `/sell/inventory/v1/offer?sku=${sku}&marketplace_id=${SITE}`, { client }
    ));
    return r?.offers?.[0];
  }

  private async lieu(client: string, codePostal: string): Promise<string> {
    const cle = `FR${codePostal}`;
    const chemin = `/sell/inventory/v1/location/${cle}`;
    if (!(await this.siExiste(this.api.appeler<object>("GET", chemin, { client })))) {
      await this.api.appeler("POST", chemin, {
        client,
        corps: { location: { address: { postalCode: codePostal, country: "FR" } }, locationTypes: ["WAREHOUSE"], merchantLocationStatus: "ENABLED", name: cle }
      });
    }
    return cle;
  }

  private async siExiste<T>(appel: Promise<T>): Promise<T | undefined> {
    try { return await appel; } catch (e) {
      if (e instanceof ErreurEbay && e.statutEbay === 404) return undefined;
      throw e;
    }
  }
}
