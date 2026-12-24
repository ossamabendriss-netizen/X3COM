import type { Annonce, AnnonceComplete, Publication } from "../modele.js";

/** Information que la plateforme exige et que l'annonce ne contient pas encore. */
export interface Question {
  cle: string;
  libelle: string;
  /** Réponses proposées. */
  choix?: { valeur: string; libelle: string }[];
  /** Vrai si une réponse hors de `choix` est acceptée. */
  libre: boolean;
  /** Vrai si l'IA peut répondre d'après les photos ; faux si seul le vendeur le peut. */
  pourIA: boolean;
  /** Vrai si la réponse vaut pour toutes les prochaines annonces du client. */
  memoriser?: boolean;
  reponse?: string;
}

export interface Connecteur {
  id: string;
  nom: string;
  /** automatique : l'outil met en ligne. assiste : l'outil prépare, le vendeur valide dans l'application. */
  mode: "automatique" | "assiste";
  /** Assisté : vrai si un script remplit le formulaire ; sinon le vendeur colle les textes préparés. */
  remplissage?: boolean;
  /** À savoir avant de choisir cette plateforme. */
  conseil?: string;
  /** Pourquoi la plateforme n'est pas utilisable pour ce client, ou undefined si elle l'est. */
  indisponible(client: string): Promise<{ raison: string; connexion?: string } | undefined>;
  /** Questions de la plateforme ; celles sans `reponse` bloquent la publication. */
  questions(client: string, annonce: AnnonceComplete, reponses: Record<string, string>): Promise<Question[]>;
  publier(client: string, annonce: AnnonceComplete, reponses: Record<string, string>): Promise<Publication>;
  /** Retire l'annonce ; rend faux si le vendeur doit le faire lui-même. */
  retirer(client: string, annonce: Annonce): Promise<boolean>;
}
