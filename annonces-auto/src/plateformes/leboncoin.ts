import type { Connecteur } from "./types.js";

/**
 * leboncoin n'a pas d'API publique de dépôt, et ses CGU interdisent d'utiliser le site
 * « pour le compte ou au profit d'autrui ». L'outil prépare donc tout, et le vendeur
 * valide lui-même, depuis son propre compte, dans l'application leboncoin.
 */
export const LIEN_DEPOT_LEBONCOIN = "https://www.leboncoin.fr/deposer-une-annonce";

export const leboncoin: Connecteur = {
  id: "leboncoin",
  nom: "leboncoin",
  mode: "assiste",
  indisponible: async () => undefined,
  questions: async () => [],
  publier: async () => ({ statut: "a_deposer", url: LIEN_DEPOT_LEBONCOIN, date: new Date().toISOString() }),
  retirer: async () => false
};
