import { type AnnonceComplete, ErreurUtilisateur } from "../modele.js";
import type { Connecteur } from "./types.js";

/**
 * Plateformes sans API ouverte aux particuliers : l'outil prépare l'annonce, le vendeur la
 * dépose lui-même, depuis son propre compte.
 *
 * Ne pas ajouter de script de remplissage sans avoir lu les conditions du site. Vinted interdit
 * tout « external software tool » et Facebook les accès automatisés : le vendeur risquerait la
 * suspension de son compte. Pour ces sites, l'outil n'agit jamais sur leurs pages.
 */
export const LIEN_DEPOT_LEBONCOIN = "https://www.leboncoin.fr/deposer-une-annonce";

const assistee = (id: string, nom: string, url?: string, { verifier, ...plus }: Pick<Connecteur, "remplissage" | "conseil"> & { verifier?: (a: AnnonceComplete) => void } = {}): Connecteur => ({
  id, nom, mode: "assiste", ...plus,
  indisponible: async () => undefined,
  questions: async () => [],
  publier: async (_client, annonce) => {
    verifier?.(annonce);
    return { statut: "a_deposer", ...(url ? { url } : {}), date: new Date().toISOString() };
  },
  retirer: async () => false
});

export const ASSISTEES: Connecteur[] = [
  assistee("leboncoin", "leboncoin", LIEN_DEPOT_LEBONCOIN, { remplissage: true }),
  assistee("vinted", "Vinted", "https://www.vinted.fr/items/new", { conseil: "Mode, maison, enfants, loisirs" }),
  assistee("facebook", "Facebook Marketplace", "https://www.facebook.com/marketplace/create/item", { conseil: "Vente près de chez vous" }),
  // Mise en ligne par API réservée aux comptes Amazon professionnels : le vendeur valide dans son espace vendeur
  assistee("amazon", "Amazon", "https://sellercentral.amazon.fr/product-search", {
    conseil: "Produits déjà au catalogue Amazon. Vêtements : neufs seulement",
    verifier: a => { if (a.etat === "pour_pieces") throw new ErreurUtilisateur("Amazon refuse les objets en panne ou pour pièces."); }
  }),
  assistee("vestiaire", "Vestiaire Collective", "https://fr.vestiairecollective.com/", { conseil: "Mode de marque et de luxe" }),
  assistee("beebs", "Beebs", "https://www.beebs.app/", { conseil: "Enfants et famille" }),
  assistee("paruvendu", "ParuVendu", "https://www.paruvendu.fr/depose-annonce-gratuite/"),
  assistee("etsy", "Etsy", "https://www.etsy.com/fr/sell", { conseil: "Fait main, ou vintage de plus de 20 ans" }),
  assistee("autre", "Autre site", undefined, { conseil: "Textes et photos prêts à coller où vous voulez" })
];
