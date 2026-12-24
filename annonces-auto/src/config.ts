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

export interface Config {
  baseUrl: string;
  port: number;
  donnees: string;
  iaMaxParJour: number;
  ebay: ConfigEbay;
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
  return {
    baseUrl: (env.BASE_URL || `http://localhost:${port}`).replace(/\/+$/, ""),
    port,
    donnees: resolve(RACINE, env.DONNEES || "donnees"),
    iaMaxParJour: Number(env.IA_MAX_PAR_JOUR || 60),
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
