#!/usr/bin/env node
// Serveur MCP "fournisseurs" : accès en lecture aux catalogues pro GDM, Euromeuble et Elif Meubles
// (applis basées sur la plateforme microstore.app), avec ton propre compte client pro.
//
// Identifiants lus dans les variables d'environnement (jamais dans le code) :
//   MS_PHONE        numéro de téléphone du compte pro (ex. 612345678)
//   MS_COUNTRY_CODE indicatif sans "+" (défaut 33)
//   MS_PASSWORD     mot de passe du compte
//   MS_SHOPS        identifiants de boutiques séparés par des virgules (défaut gdm,602158719713,611968309644)
//   PRICE_COEF      coefficient de revente particulier (défaut 1.5)

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const API = "https://v2.microstore.app/api";
const COEF = Number(process.env.PRICE_COEF || 1.5);
const SHOPS = (process.env.MS_SHOPS || "gdm,602158719713,611968309644").split(",").map((s) => s.trim()).filter(Boolean);

let loginToken = "";
let accountId = "";

async function call(p, { method = "GET", query = {}, body, auth = true } = {}) {
  const url = new URL(API + p);
  const q = { ...query, terminal: "h5", bigScreen: "false", lang: "fr", defaultLang: "en" };
  if (auth) q.loginToken = loginToken;
  for (const [k, v] of Object.entries(q)) if (v !== undefined && v !== null) url.searchParams.set(k, String(v));
  const res = await fetch(url, {
    method,
    headers: body ? { "content-type": "application/json" } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json;
  try { json = JSON.parse(text); } catch { json = text; }
  if (res.status === 401) {
    try { await fs.unlink(SESSION_FILE); } catch {}
    throw new Error("Session expirée : relance l'export pour te reconnecter.");
  }
  if (!res.ok) throw new Error(`HTTP ${res.status} sur ${p} : ${text.slice(0, 300)}`);
  return json;
}

const unwrap = (r) => (r && typeof r === "object" && "data" in r ? r.data : r);

function rsaEncrypt(publicKey, plain) {
  let pem = publicKey.trim();
  if (!pem.includes("BEGIN")) pem = `-----BEGIN PUBLIC KEY-----\n${pem.match(/.{1,64}/g).join("\n")}\n-----END PUBLIC KEY-----`;
  return crypto.publicEncrypt({ key: pem, padding: crypto.constants.RSA_PKCS1_PADDING }, Buffer.from(plain)).toString("base64");
}

async function login() {
  const { MS_PHONE, MS_PASSWORD } = process.env;
  if (!MS_PHONE || !MS_PASSWORD) throw new Error("Définis MS_PHONE et MS_PASSWORD dans la config du serveur MCP.");
  const keyRes = await call("/system/security/key", { auth: false });
  const key = typeof keyRes === "string" ? keyRes : unwrap(keyRes)?.publicKey || unwrap(keyRes);
  const body = {
    loginSource: "PCWeb",
    phoneNumber: MS_PHONE,
    countryCode: process.env.MS_COUNTRY_CODE || "33",
  };
  if (typeof key === "string" && key.length > 50) body.data = rsaEncrypt(key, JSON.stringify({ password: MS_PASSWORD }));
  else body.password = MS_PASSWORD;
  const r = await call("/logins", { method: "POST", body, auth: false });
  if (r && r.success === false) throw new Error("Connexion refusée : " + (r.errorMessage || JSON.stringify(r).slice(0, 300)));
  const d = unwrap(r) || {};
  loginToken = d.loginToken || d.token || "";
  accountId = d.loginId || d.accountId || "";
  if (!loginToken) throw new Error("Pas de jeton reçu : " + JSON.stringify(r).slice(0, 300));
  return { accountId };
}

const SESSION_FILE = path.join(path.dirname(fileURLToPath(import.meta.url)), ".session.json");

async function loadSession() {
  if (process.env.MS_LOGIN_TOKEN) { loginToken = process.env.MS_LOGIN_TOKEN; return true; }
  try { const j = JSON.parse(await fs.readFile(SESSION_FILE, "utf8")); loginToken = j.loginToken; accountId = j.accountId || ""; return !!loginToken; }
  catch { return false; }
}

// Ouvre Edge/Chrome sur web.microstore.app : tu te connectes toi-même (numéro, captcha, code SMS),
// puis on récupère le jeton de session que le site envoie dans ses requêtes.
async function loginViaBrowser() {
  const { chromium } = await import("playwright-core");
  let browser;
  for (const opts of [{ channel: "msedge" }, { channel: "chrome" }, {}]) {
    try { browser = await chromium.launch({ ...opts, headless: false }); break; } catch {}
  }
  if (!browser) throw new Error("Ni Microsoft Edge ni Google Chrome trouvé sur ce PC.");
  const page = await browser.newPage();
  let token = "";
  page.on("request", (req) => {
    try {
      const u = new URL(req.url());
      const t = u.searchParams.get("loginToken");
      if (u.hostname.endsWith("microstore.app") && t) token = t;
      const m = u.pathname.match(/\/accounts\/(\d+)/);
      if (u.hostname.endsWith("microstore.app") && m) accountId = m[1];
    } catch {}
  });
  await page.goto("https://web.microstore.app/");
  console.log("\n>>> Connecte-toi dans la fenêtre du navigateur (numéro + code SMS).");
  console.log(">>> Une fois connecté, ouvre une des boutiques. La fenêtre se fermera toute seule.\n");
  const deadline = Date.now() + 10 * 60 * 1000;
  while (!token && Date.now() < deadline) await new Promise((r) => setTimeout(r, 1000));
  // laisse quelques secondes au site pour charger le compte (et récupérer l'identifiant du compte)
  for (let i = 0; i < 8 && !accountId; i++) await new Promise((r) => setTimeout(r, 1000));
  await browser.close();
  if (!token) throw new Error("Pas de connexion détectée après 10 minutes.");
  loginToken = token;
  await fs.writeFile(SESSION_FILE, JSON.stringify({ loginToken, accountId, date: new Date().toISOString() }));
  return { ok: true };
}

async function ensureLogin() {
  if (loginToken) return;
  if (await loadSession()) return;
  await login();
}

const companyCache = new Map();
async function companyId(shop) {
  if (shop.startsWith("c:")) return shop.slice(2); // companyId direct
  if (!companyCache.has(shop)) {
    const d = unwrap(await call(`/companies/msCompanyId/${shop}`));
    const id = d?.companyId ?? d?.id;
    if (!id) throw new Error(`Boutique "${shop}" introuvable : ${JSON.stringify(d).slice(0, 200)}`);
    companyCache.set(shop, String(id));
  }
  return companyCache.get(shop);
}

// Ajoute un champ "<nom>Particulier" = prix × COEF à côté de chaque champ numérique dont le nom contient "price".
function addRetailPrices(obj) {
  if (Array.isArray(obj)) return obj.map(addRetailPrices);
  if (!obj || typeof obj !== "object") return obj;
  const out = {};
  for (const [k, v] of Object.entries(obj)) {
    out[k] = addRetailPrices(v);
    const n = typeof v === "string" ? Number(v) : v;
    if (/price/i.test(k) && typeof n === "number" && Number.isFinite(n) && n > 0) out[k + "Particulier"] = Math.round(n * COEF * 100) / 100;
  }
  return out;
}

function findImages(obj, acc = new Set()) {
  if (typeof obj === "string" && /^https?:\/\/.*\.(jpe?g|png|webp)/i.test(obj)) acc.add(obj.split("?")[0]);
  else if (Array.isArray(obj)) obj.forEach((x) => findImages(x, acc));
  else if (obj && typeof obj === "object") Object.values(obj).forEach((x) => findImages(x, acc));
  return [...acc];
}

const asText = (x) => ({ content: [{ type: "text", text: typeof x === "string" ? x : JSON.stringify(x, null, 2) }] });
const shopArg = z.string().describe(`Boutique : ${SHOPS.join(", ")} (nom ou msId, ou "c:<companyId>")`);

const server = new McpServer({ name: "fournisseurs-meubles", version: "1.0.0" });

server.tool("connexion", "Ouvre le navigateur pour se connecter à microstore (numéro + code SMS) et mémorise la session.", {}, async () =>
  asText({ ...(await loginViaBrowser()), boutiques: SHOPS, coefficient: COEF }));

server.tool("boutiques", "Liste les boutiques fournisseurs liées au compte pro.", {}, async () => {
  await ensureLogin();
  const liees = accountId ? unwrap(await call(`/accounts/${accountId}/companies`)) : null;
  return asText({ configurees: SHOPS, lieesAuCompte: liees });
});

server.tool("categories", "Catégories de produits d'une boutique.", { boutique: shopArg }, async ({ boutique }) => {
  await ensureLogin();
  const id = await companyId(boutique);
  return asText(unwrap(await call(`/companies/${id}/goods/categories`, { query: { pageNumber: 1, pageSize: 200, displayDefaultGoods: true, fromHomepage: true } })));
});

const listShape = {
  boutique: shopArg,
  page: z.number().int().min(1).default(1),
  parPage: z.number().int().min(1).max(100).default(50),
  categorieId: z.string().optional(),
  recherche: z.string().optional(),
};
async function listGoods({ boutique, page, parPage, categorieId, recherche }) {
  await ensureLogin();
  const id = await companyId(boutique);
  return unwrap(await call(`/companies/${id}/goods`, {
    query: { pageNumber: page, pageSize: parPage, categoryId: categorieId, keyword: recherche },
  }));
}

server.tool("produits", `Liste les produits avec prix pro et prix particulier (×${COEF}).`, listShape, async (a) =>
  asText(addRetailPrices(await listGoods(a))));

server.tool("produit", "Détail d'un produit (photos, variantes, prix pro et particulier).", { boutique: shopArg, produitId: z.string() },
  async ({ boutique, produitId }) => {
    await ensureLogin();
    const id = await companyId(boutique);
    const detail = unwrap(await call(`/companies/${id}/goods/${produitId}`));
    let skus = null;
    try { skus = unwrap(await call(`/companies/${id}/goods/${produitId}/skus`)); } catch {}
    return asText(addRetailPrices({ detail, skus, photos: findImages(detail) }));
  });

// Trouve le premier tableau d'objets "produit" dans une réponse, quelle que soit sa forme.
function extractItems(r, depth = 0) {
  if (Array.isArray(r)) {
    if (r.length && typeof r[0] === "object" && r[0] && ("goodsId" in r[0] || "itemRef" in r[0] || "id" in r[0])) return r;
    for (const x of r) { const f = extractItems(x, depth + 1); if (f) return f; }
    return depth === 0 ? r : null;
  }
  if (r && typeof r === "object" && depth < 4) {
    for (const k of ["list", "goodsList", "goods", "records", "content", "items", "rows", "data"]) if (k in r) { const f = extractItems(r[k], depth + 1); if (f) return f; }
    for (const v of Object.values(r)) { const f = extractItems(v, depth + 1); if (f && f.length) return f; }
  }
  return depth === 0 ? [] : null;
}

async function exportShop({ boutique, dossier = "./export", photos = true, nom }) {
    const dir = path.resolve(dossier, (nom || boutique).replace(/[^\w. -]/g, "_"));
    await fs.mkdir(path.join(dir, "photos"), { recursive: true });
    const all = [];
    for (let page = 1; page <= 500; page++) {
      const r = await listGoods({ boutique, page, parPage: 100 });
      if (page === 1) await fs.writeFile(path.join(dir, "diagnostic-page1.json"), JSON.stringify(r, null, 2).slice(0, 200000));
      const items = extractItems(r);
      if (!items.length) break;
      all.push(...items);
      if (items.length < 100) break;
    }
    const saveCatalog = () => fs.writeFile(path.join(dir, "catalogue.json"), JSON.stringify(addRetailPrices(all), null, 2));
    await saveCatalog(); // catalogue enregistré tout de suite, avant les photos
    console.log(`${nom || boutique} : ${all.length} produits trouvés, catalogue enregistré.`);
    let nbPhotos = 0;
    if (photos) {
      const jobs = [];
      for (const g of all) {
        const ref = String(g.itemRef || g.goodsId || g.id || "produit").replace(/[^\w.-]/g, "_");
        g.photosLocales = [];
        findImages(g).forEach((u, i) => {
          const file = `${ref}_${i + 1}${path.extname(new URL(u).pathname) || ".jpg"}`;
          g.photosLocales.push(`photos/${file}`);
          jobs.push({ u, dest: path.join(dir, "photos", file) });
        });
      }
      let done = 0, next = 0;
      const worker = async () => {
        while (next < jobs.length) {
          const { u, dest } = jobs[next++];
          try {
            await fs.access(dest); nbPhotos++; // déjà téléchargée lors d'un essai précédent
          } catch {
            try {
              const res = await fetch(u, { signal: AbortSignal.timeout(30000) });
              if (res.ok) { await fs.writeFile(dest, Buffer.from(await res.arrayBuffer())); nbPhotos++; }
            } catch {}
          }
          if (++done % 50 === 0 || done === jobs.length) process.stdout.write(`\r  photos ${done}/${jobs.length}   `);
        }
      };
      await Promise.all(Array.from({ length: 8 }, worker));
      if (jobs.length) process.stdout.write("\n");
    }
    await saveCatalog();
    return { boutique, produits: all.length, photos: nbPhotos, fichier: path.join(dir, "catalogue.json") };
}

server.tool("exporter_catalogue",
  `Exporte tout le catalogue d'une boutique en JSON (prix ×${COEF}) et télécharge les photos dans un dossier local.`,
  { boutique: shopArg, dossier: z.string().default("./export"), photos: z.boolean().default(true) },
  async (a) => asText(await exportShop(a)));

server.tool("requete_brute", "Appel GET brut à l'API microstore (pour explorer un champ manquant).", { chemin: z.string().describe("ex. /companies/123/goods") },
  async ({ chemin }) => { await ensureLogin(); return asText(await call(chemin)); });

if (process.argv[2] === "export") {
  // Mode ligne de commande : node server.mjs export  → exporte les 3 boutiques dans ./export
  try {
    if (!(await loadSession()) || !accountId) await loginViaBrowser();
    console.log("Connecté.");
  } catch (e) { console.error("Échec de connexion :", e.message); process.exit(1); }
  let cibles = [];
  if (accountId) {
    try {
      const liees = extractItems(unwrap(await call(`/accounts/${accountId}/companies`)));
      await fs.mkdir("export", { recursive: true });
      await fs.writeFile(path.join("export", "boutiques-liees.json"), JSON.stringify(liees, null, 2));
      cibles = liees.map((c) => ({ boutique: "c:" + (c.companyId ?? c.id), nom: c.companyName || c.name || c.shopName || String(c.companyId ?? c.id) }))
        .filter((c) => c.boutique !== "c:undefined");
      console.log("Boutiques liées à ton compte :", cibles.map((c) => c.nom).join(", ") || "aucune");
    } catch (e) { console.error("Impossible de lister les boutiques liées :", e.message); }
  }
  if (!cibles.length) cibles = SHOPS.map((b) => ({ boutique: b }));
  for (const c of cibles) {
    try { console.log("OK", await exportShop(c)); }
    catch (e) { console.error(`Erreur sur ${c.nom || c.boutique} :`, e.message); }
  }
  console.log("Terminé. Résultats dans le dossier", path.resolve("export"));
} else if (process.argv[2] === "sync") {
  // Synchronisation : node server.mjs sync [--interactif]
  // Lit sync-config.json (à côté de ce fichier, jamais commité), met à jour les produits des sites. Pas de photos téléchargées.
  const { versProduitSite } = await import("./transform.mjs");
  const { syncSite } = await import("./site-sync.mjs");
  const dir = path.dirname(fileURLToPath(import.meta.url));
  const interactif = process.argv.includes("--interactif");
  await fs.mkdir(path.join(dir, "logs"), { recursive: true });
  const logFile = path.join(dir, "logs", "synchro.log");
  const log = async (m) => { console.log(m); await fs.appendFile(logFile, `${m}\n`); };
  await log(`\n=== Synchro ${new Date().toLocaleString("fr-FR")} ===`);

  let config;
  try { config = JSON.parse(await fs.readFile(path.join(dir, "sync-config.json"), "utf8")); }
  catch { await log("sync-config.json introuvable : place-le dans le dossier mcp-fournisseurs."); process.exit(1); }

  const connecter = async () => {
    if (!(await loadSession()) || !accountId) {
      if (!interactif) throw new Error("Session expirée");
      await loginViaBrowser();
    }
    return extractItems(unwrap(await call(`/accounts/${accountId}/companies`)));
  };
  let liees;
  try {
    try { liees = await connecter(); }
    catch (e) {
      // session refusée par le serveur (fichier supprimé par call) : une nouvelle connexion si quelqu'un est là
      if (!interactif || !/expir/i.test(e.message)) throw e;
      loginToken = ""; accountId = "";
      liees = await connecter();
    }
  } catch (e) {
    await log(`⚠ Reconnexion nécessaire (code SMS) : double-clique sur SYNCHRO-MAINTENANT.bat. (${e.message})`);
    process.exit(2);
  }

  let erreurs = 0;
  for (const c of liees) {
    const cid = String(c.companyId ?? c.id);
    const site = config.sites?.[cid];
    const nom = c.companyName || c.name || cid;
    if (!site) { await log(`- ${nom} (${cid}) : pas de site configuré, ignoré.`); continue; }
    try {
      const bruts = [];
      for (let page = 1; page <= 500; page++) {
        const items = extractItems(await listGoods({ boutique: "c:" + cid, page, parPage: 100 }));
        if (!items.length) break;
        bruts.push(...items);
        if (items.length < 100) break;
      }
      const vus = new Set();
      const produits = bruts.map(versProduitSite).filter((p) => p && !vus.has(p.id) && vus.add(p.id));
      const r = await syncSite(site, produits, log);
      await log(`- ${site.nom || nom} : ${r.total} produits, ${r.nouveaux} nouveaux, ${r.prixModifies} prix modifiés, ${r.reactives} réactivés, ${r.masques} masqués.`);
    } catch (e) { erreurs++; await log(`- ${nom} : ERREUR ${e.message}`); }
  }
  await log(erreurs ? `Terminé avec ${erreurs} erreur(s).` : "Terminé.");
  process.exit(erreurs ? 1 : 0);
} else {
  await server.connect(new StdioServerTransport());
}
