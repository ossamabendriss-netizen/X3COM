import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const RACINE = join(dirname(fileURLToPath(import.meta.url)), "..");

export interface ConfigEbay {
  production: boolean;
  clientId: string;
  clientSecret: string;
  ruName: string;
  api: string;
  apim: string;
  auth: string;
}

export interface ConfigShopify {
  clientId: string;
  clientSecret: string;
  /** Remplace l'adresse de la boutique, pour les essais. */
  api?: string;
}

export interface Config {
  baseUrl: string;
  port: number;
  donnees: string;
  iaMaxParJour: number;
  /** Plafond tous clients confondus : borne la facture quand l'inscription est libre. */
  iaMaxTotalParJour: number;
  /** Vrai : chacun crée son compte depuis l'appli (nécessaire sur les stores). */
  inscriptionLibre: boolean;
  inscriptionsMaxParJour: number;
  editeur: { nom: string; contact: string };
  ebay: ConfigEbay;
  shopify: ConfigShopify;
}

export function lireConfig(): Config {
  const fichier = join(RACINE, ".env");
  if (existsSync(fichier)) process.loadEnvFile(fichier);
  const env = process.env;
  const mode = env.EBAY_ENV || "sandbox";
  if (mode !== "sandbox" && mode !== "production") {
    throw new Error(`EBAY_ENV doit valoir "sandbox" ou "production" (reçu : ${mode}).`);
  }
  const s = mode === "production" ? "" : "sandbox.";
  const port = Number(env.PORT || 8080);
  const inscriptionLibre = env.INSCRIPTION_LIBRE === "oui";
  const editeur = { nom: env.EDITEUR_NOM || "", contact: env.EDITEUR_CONTACT || "" };
  if (inscriptionLibre && !(editeur.nom && editeur.contact)) {
    throw new Error("INSCRIPTION_LIBRE=oui exige EDITEUR_NOM et EDITEUR_CONTACT : ils figurent dans la page de confidentialité.");
  }
  return {
    baseUrl: (env.BASE_URL || `http://localhost:${port}`).replace(/\/+$/, ""),
    port,
    donnees: resolve(RACINE, env.DONNEES || "donnees"),
    iaMaxParJour: Number(env.IA_MAX_PAR_JOUR || 60),
    iaMaxTotalParJour: Number(env.IA_MAX_TOTAL_PAR_JOUR || 1000),
    inscriptionLibre,
    inscriptionsMaxParJour: Number(env.INSCRIPTIONS_MAX_PAR_JOUR || 200),
    editeur,
    shopify: { clientId: env.SHOPIFY_CLIENT_ID || "", clientSecret: env.SHOPIFY_CLIENT_SECRET || "" },
    ebay: {
      production: mode === "production",
      clientId: env.EBAY_CLIENT_ID || "",
      clientSecret: env.EBAY_CLIENT_SECRET || "",
      ruName: env.EBAY_RUNAME || "",
      api: `https://api.${s}ebay.com`,
      apim: `https://apim.${s}ebay.com`,
      auth: `https://auth.${s}ebay.com`
    }
  };
}
