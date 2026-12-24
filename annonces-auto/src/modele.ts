import * as z from "zod/v4";

/** Erreur dont le message peut être montré tel quel à l'utilisateur. */
export class ErreurUtilisateur extends Error {
  constructor(message: string, readonly statut = 400) {
    super(message);
  }
}

export const ETATS = {
  neuf: "Neuf",
  comme_neuf: "Comme neuf",
  tres_bon: "Très bon état",
  bon: "Bon état",
  satisfaisant: "État satisfaisant",
  pour_pieces: "Pour pièces / ne fonctionne pas"
} as const;
export type Etat = keyof typeof ETATS;
export const CLES_ETATS = Object.keys(ETATS) as [Etat, ...Etat[]];

/** Catégories de leboncoin. Une catégorie que le site ne propose pas reste au choix du vendeur. */
export const CATEGORIES = [
  "Ameublement", "Électroménager", "Arts de la table", "Décoration", "Linge de maison", "Bricolage", "Jardin & Plantes",
  "Vêtements", "Chaussures", "Accessoires & Bagagerie", "Montres & Bijoux",
  "Équipement bébé", "Mobilier enfant", "Vêtements bébé", "Jeux & Jouets",
  "Téléphones & Objets connectés", "Accessoires téléphone & Objets connectés", "Ordinateurs", "Accessoires informatique", "Tablettes & Liseuses",
  "Photo, audio & vidéo", "Consoles", "Jeux vidéo", "Livres", "CD - Musique", "DVD - Films", "Instruments de musique",
  "Vélos", "Sport & Plein air", "Collection", "Antiquités"
] as const;

export const TITRE_MAX = 80; // limite eBay
export const DESCRIPTION_MAX = 3500; // marge sous les 4000 caractères d'eBay
export const PHOTOS_MAX = 10;

export const ChampsAnnonce = z.object({
  titre: z.string().trim().min(5).max(TITRE_MAX).describe("Titre, 80 caractères maximum"),
  description: z.string().trim().min(10).max(DESCRIPTION_MAX).describe("Description honnête, défauts compris"),
  prix: z.number().positive().max(100_000).describe("Prix en euros"),
  etat: z.enum(CLES_ETATS).describe("État réel de l'objet"),
  codePostal: z.string().regex(/^\d{5}$/, "code postal à 5 chiffres").describe("Code postal français"),
  ville: z.string().trim().max(60).optional().describe("Ville où se trouve l'objet"),
  categorie: z.enum(CATEGORIES).nullish().describe("Catégorie leboncoin")
});
export type ChampsAnnonce = z.infer<typeof ChampsAnnonce>;

export type StatutPublication = "en_ligne" | "a_deposer" | "retiree";

export interface Publication {
  statut: StatutPublication;
  id?: string;
  url?: string;
  date: string;
}

export interface Annonce extends Partial<ChampsAnnonce> {
  ref: string;
  creeeLe: string;
  /** Noms de fichiers, dans le dossier de l'annonce. */
  photos: string[];
  avertissements: string[];
  /** Réponses aux questions propres à chaque plateforme. */
  reponses: Record<string, Record<string, string>>;
  publications: Record<string, Publication>;
  vendue?: boolean;
}

export type AnnonceComplete = Annonce & ChampsAnnonce;

const INTERDITS: [RegExp, string][] = [
  [/(?<!\d)(?:\+33|0033|0)[\s.-]?[1-9](?:[\s.-]?\d{2}){4}(?!\d)/, "un numéro de téléphone"],
  [/[^\s@]+@[^\s@]+\.[a-z]{2,}/i, "une adresse e-mail"],
  [/https?:\/\/|www\./i, "un lien internet"]
];

/** Vérifie qu'une annonce est complète et respecte les règles communes aux plateformes. */
export function exigerComplete(annonce: Annonce): AnnonceComplete {
  const r = ChampsAnnonce.safeParse(annonce);
  if (!r.success) {
    throw new ErreurUtilisateur(
      "Annonce incomplète : " + r.error.issues.map(i => `${i.path.join(".")} (${i.message})`).join(", ")
    );
  }
  if (annonce.photos.length === 0) throw new ErreurUtilisateur("Ajoutez au moins une photo.");
  const texte = `${r.data.titre}\n${r.data.description}`;
  for (const [motif, quoi] of INTERDITS) {
    if (motif.test(texte)) {
      throw new ErreurUtilisateur(`Retirez ${quoi} du titre ou de la description : les plateformes refusent ces annonces.`);
    }
  }
  return { ...annonce, ...r.data };
}
