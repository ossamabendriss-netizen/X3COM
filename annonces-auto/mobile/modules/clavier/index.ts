import { requireOptionalNativeModule } from "expo";

export type Textes = { titre: string; description: string; prix: string };

type Clavier = {
  /** Textes que le clavier peut écrire. */
  definir(textes: Textes): void;
  /** Le clavier est activé dans les réglages du téléphone. */
  estActive(): boolean;
  /** Le clavier est celui utilisé en ce moment. */
  estChoisi(): boolean;
  /** Version d'essai : note le type des champs touchés, jamais leur contenu. */
  suivre(actif: boolean): void;
  journal(): string;
  ouvrirReglages(): void;
  choisir(): void;
};

/** Absent sur iPhone. */
export default requireOptionalNativeModule<Clavier>("ClavierAnnonce");
