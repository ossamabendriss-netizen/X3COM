import assert from "node:assert/strict";
import { after, beforeEach, test } from "node:test";
import type { AddressInfo } from "node:net";
import { fileURLToPath } from "node:url";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/client";
import { getDefaultEnvironment, StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { creerApp } from "../src/app.js";
import type { Config } from "../src/config.js";
import { calculerPrix } from "../src/prix.js";
import { Service } from "../src/service.js";
import { destination, injection, lireJeton } from "../mobile/regles.js";
import { fausseConfig, fausseIA, fauxEbay, JPEG } from "./faux.js";

let ebay: Awaited<ReturnType<typeof fauxEbay>>;
let service: Service;
let config: Config;
const C = "karim";

beforeEach(async () => {
  ebay?.fermer();
  ebay = await fauxEbay();
  config = await fausseConfig(ebay.base);
  service = new Service(config, fausseIA);
  await service.stockage.donnerAcces(C);
  await service.stockage.modifierCompte(C, c => { c.ebay = { refreshToken: "R", expireLe: "2030-01-01" }; c.accordIA = "2026-01-01"; });
});
after(() => ebay.fermer());

async function brouillon() {
  const { ref } = await service.stockage.creer(C, [JPEG, JPEG]);
  const r = await service.rediger(C, ref, "");
  assert.equal(r.prix, undefined, "le prix suggéré n'est pas validé d'office");
  await service.modifier(C, ref, { prix: 250, codePostal: "75011" });
  return ref;
}
const completer = (ref: string) => service.preparer(C, ref, "ebay", { "politique:livraison": "L2", "aspect:Opérateur": "Débloqué" });

test("eBay : l'IA répond à ce qu'elle voit, le vendeur au reste, puis mise en ligne", async () => {
  const ref = await brouillon();
  const q = await service.preparer(C, ref, "ebay");
  assert.deepEqual(q.filter(x => !x.reponse).map(x => x.cle), ["politique:livraison", "aspect:Opérateur"]);
  await assert.rejects(service.publier(C, ref, "ebay"), /À compléter/);
  assert.equal(ebay.etat.offres.size, 0);

  assert.ok((await completer(ref)).every(x => x.reponse));
  const p = await service.publier(C, ref, "ebay");
  assert.equal(p.url, "https://www.ebay.fr/itm/1100");
  const article = ebay.etat.articles.get(ref);
  assert.equal(article.condition, "USED_EXCELLENT"); // 3000 : seul état « occasion » accepté ici
  assert.equal(article.conditionDescription, "Bon état");
  assert.deepEqual(article.product.aspects, { Marque: ["Apple"], "Opérateur": ["Débloqué"] });
  assert.equal(article.product.imageUrls.length, 2);
  const offre = ebay.etat.offres.get(ref);
  assert.deepEqual(offre.pricingSummary.price, { currency: "EUR", value: "250.00" });
  assert.equal(offre.merchantLocationKey, "FR75011");
  assert.equal(offre.listingPolicies.fulfillmentPolicyId, "L2");

  // Le choix de livraison est mémorisé pour l'annonce suivante
  const suivante = await service.preparer(C, await brouillon(), "ebay");
  assert.deepEqual(suivante.filter(x => !x.reponse).map(x => x.cle), ["aspect:Opérateur"]);
});

test("eBay : une panne pendant la publication ne crée pas de doublon", async () => {
  const ref = await brouillon();
  await completer(ref);
  ebay.etat.panne = "/publish";
  await assert.rejects(service.publier(C, ref, "ebay"), /panne simulée/);
  ebay.etat.panne = "";
  await service.publier(C, ref, "ebay");
  await service.modifier(C, ref, { prix: 230 });
  await service.publier(C, ref, "ebay");
  assert.equal(ebay.etat.offres.size, 1);
  assert.equal(ebay.etat.offres.get(ref).pricingSummary.price.value, "230.00");
  assert.equal(ebay.etat.appels.filter(a => a.url.endsWith("/publish")).length, 2);
});

test("eBay : l'état n'est jamais embelli, la question est posée", async () => {
  ebay.etat.conditions = ["1000", "1500"];
  const ref = await brouillon();
  const q = await completer(ref);
  assert.deepEqual(q.filter(x => !x.reponse).map(x => x.cle), ["etat"]);
});

test("eBay : autorisation retirée, le client est invité à se reconnecter", async () => {
  const ref = await brouillon();
  ebay.etat.autorisation = false;
  await assert.rejects(service.preparer(C, ref, "ebay"), /Reconnectez/);
  assert.equal((await service.stockage.compte(C)).ebay, undefined);
});

test("leboncoin : jamais annoncé en ligne sans confirmation, et vente signalée", async () => {
  const ref = await brouillon();
  await completer(ref);
  await service.publier(C, ref, "ebay");
  assert.equal((await service.publier(C, ref, "leboncoin")).statut, "a_deposer");
  await service.confirmerDepot(C, ref, "leboncoin");
  assert.deepEqual(await service.vendu(C, ref), { retirees: ["eBay"], aRetirer: ["leboncoin"] });
  assert.equal(ebay.etat.offres.get(ref).status, "UNPUBLISHED");
  await assert.rejects(service.publier(C, ref, "ebay"), /vendu/);
});

test("coordonnées dans le texte refusées", async () => {
  const ref = await brouillon();
  for (const t of ["Appelez le 06 12 34 56 78 vite", "Ecrivez à moi@exemple.fr svp", "Voir https://exemple.fr"]) {
    await service.modifier(C, ref, { description: t });
    await assert.rejects(service.publier(C, ref, "leboncoin"), /Retirez/);
  }
});

test("web : accès protégé, clients cloisonnés, connexion eBay liée au client", async () => {
  const serveur = creerApp(service, config).listen(0);
  after(() => serveur.close());
  const base = `http://127.0.0.1:${(serveur.address() as AddressInfo).port}`;
  const entrer = async (id: string) => {
    const r = await fetch(`${base}/api/session`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ acces: await service.stockage.donnerAcces(id) }) });
    assert.match(r.headers.get("set-cookie")!, /HttpOnly/);
    return { cookie: r.headers.get("set-cookie")!.split(";")[0]! };
  };
  assert.equal((await fetch(`${base}/api/accueil`)).status, 401);
  assert.equal((await fetch(`${base}/api/accueil`, { headers: { cookie: "acces=karim.faux" } })).status, 401);
  const karim = await entrer(C);
  const lina = await entrer("lina");
  const ref = await brouillon();
  const photo = `${base}/api/annonces/${ref}/photos/1.jpg`;
  assert.equal((await fetch(photo, { headers: karim })).status, 200);
  assert.equal((await fetch(photo, { headers: lina })).status, 404);
  assert.equal((await fetch(`${base}/api/annonces/${ref}/photos/..%2Fannonce.json`, { headers: karim })).status, 404);

  const aller = async () => new URL((await fetch(`${base}/ebay/connexion`, { headers: karim, redirect: "manual" })).headers.get("location")!).searchParams.get("state");
  const retour = async (state: string | null, qui: { cookie: string }) => (await fetch(`${base}/ebay/retour?code=x&state=${state}`, { headers: qui, redirect: "manual" })).headers.get("location");
  assert.equal(await retour(await aller(), lina), "/?ebay=echec");
  assert.equal((await service.stockage.compte("lina")).ebay, undefined);
  assert.equal(await retour(await aller(), karim), "/?ebay=ok");
});

test("leboncoin : le lien d'envoi expire", async () => {
  const ref = await brouillon();
  await assert.rejects(service.lienDepot(C, ref), /Préparez/);
  await service.publier(C, ref, "leboncoin");
  const jeton = (await service.lienDepot(C, ref)).split("#photo-annonce=")[1]!;
  const d = await service.lireDepot(jeton);
  assert.equal(d.photos.length, 2);
  assert.equal(d.prix, 250);
  const horloge = Date.now;
  Date.now = () => horloge() + 11 * 60_000;
  try { await assert.rejects(service.lireDepot(jeton), /expiré/); } finally { Date.now = horloge; }
});

test("prix du marché : médiane sourcée, jamais avec moins de trois offres", async () => {
  const offre = (prix: number, url = `https://x.fr/${prix}`) => ({ titre: "x", prix, url });
  assert.equal(calculerPrix([offre(10), offre(20)]), null);
  assert.equal(calculerPrix([offre(10), offre(20), offre(20)]), null, "la même page ne compte qu'une fois");
  assert.equal(calculerPrix([offre(900), offre(20), offre(22)])!.prix, 22, "un prix aberrant ne décale pas tout");
  assert.equal(calculerPrix([offre(3), offre(4), offre(3.4)])!.prix, 3.5);
  const ref = await brouillon();
  const m = await service.prixMarche(C, ref);
  assert.deepEqual([m!.prix, m!.min, m!.max, m!.sources.length], [255, 240, 300, 4]);
});

test("autres sites : rien n'est déclaré en ligne, le vendeur dépose", async () => {
  const ref = await brouillon();
  for (const id of ["vinted", "facebook", "vestiaire", "beebs", "paruvendu", "etsy", "autre"]) {
    assert.equal((await service.publier(C, ref, id)).statut, "a_deposer");
  }
  assert.deepEqual((await service.plateformes(C)).filter(p => p.remplissage).map(p => p.id), ["leboncoin"]);
});

test("stores : inscription libre plafonnée, accord IA exigé, compte effaçable", async () => {
  const serveur = creerApp(service, config).listen(0);
  after(() => serveur.close());
  const base = `http://127.0.0.1:${(serveur.address() as AddressInfo).port}`;
  const appel = (chemin: string, method = "GET", headers = {}, corps?: object) => fetch(base + chemin, {
    method, headers: { "content-type": "application/json", ...headers }, ...(corps ? { body: JSON.stringify(corps) } : {})
  });
  assert.match(await (await appel("/confidentialite")).text(), /Test &lt;b&gt;/);
  const r = await appel("/api/inscription", "POST", {}, { accepte: true });
  assert.equal(r.status, 201);
  const moi = { cookie: r.headers.get("set-cookie")!.split(";")[0]! };
  const { ref } = await (await appel("/api/annonces", "POST", moi, { photos: [JPEG.toString("base64")] })).json() as { ref: string };
  assert.equal((await appel(`/api/annonces/${ref}/rediger`, "POST", moi, {})).status, 403);
  await appel("/api/accord-ia", "POST", moi, {});
  assert.equal((await appel(`/api/annonces/${ref}/rediger`, "POST", moi, {})).status, 200);
  assert.equal((await appel(`/api/annonces/${ref}/prix`, "POST", moi, {})).status, 200);
  assert.equal((await appel("/api/compte", "DELETE", moi)).status, 200);
  assert.equal((await appel("/api/accueil", "GET", moi)).status, 401);
  assert.equal((await appel("/api/inscription", "POST", {}, { accepte: true })).status, 201);
  assert.equal((await appel("/api/inscription", "POST", {}, { accepte: true })).status, 429);
  config.inscriptionLibre = false;
  assert.equal((await appel("/api/inscription", "POST", {}, { accepte: true })).status, 403);
});

test("limite quotidienne de l'IA", async () => {
  config.iaMaxParJour = 1;
  const { ref } = await service.stockage.creer(C, [JPEG]);
  await service.rediger(C, ref, "");
  await assert.rejects(service.rediger(C, ref, ""), /Limite/);
});

test("MCP : un serveur par plateforme, création puis publication", async () => {
  const photo = join(config.donnees, "p.jpg");
  await writeFile(photo, JPEG);
  const ouvrir = async (...args: string[]) => {
    const c = new Client({ name: "test", version: "1.0.0" });
    await c.connect(new StdioClientTransport({
      command: "node", args: [fileURLToPath(new URL("../dist/mcp.js", import.meta.url)), "--client", C, ...args],
      env: { ...getDefaultEnvironment(), DONNEES: config.donnees }
    }));
    return c;
  };
  const eb = await ouvrir("--plateforme", "ebay");
  assert.deepEqual((await eb.listTools()).tools.map(t => t.name).sort(), ["ebay_creer", "ebay_lister", "ebay_marquer_vendu", "ebay_preparer", "ebay_publier"]);
  await eb.close();

  const lbc = await ouvrir("--plateforme", "leboncoin");
  const appeler = async (name: string, a: object) => {
    const r = await lbc.callTool({ name, arguments: a as Record<string, unknown> });
    return { erreur: r.isError, texte: (r.content as any)[0].text as string };
  };
  const champs = { titre: "Vélo enfant 16 pouces", description: "Vélo rouge, pneus usés.", prix: 40, etat: "bon", codePostal: "69003", photos: [photo] };
  assert.ok((await appeler("leboncoin_creer", { ...champs, prix: -1 })).erreur);
  const { ref } = JSON.parse((await appeler("leboncoin_creer", champs)).texte);
  const p = JSON.parse((await appeler("leboncoin_publier", { ref })).texte);
  assert.equal(p.statut, "a_deposer");
  assert.equal(p.titre, champs.titre);
  await lbc.close();
});

test("appli mobile : adresses, jeton et script embarqué", async () => {
  const S = "https://appli.exemple.fr";
  const ou = (url: string, page = S + "/") => destination(url, page, S);
  assert.equal(ou(S + "/confidentialite"), "ici");
  assert.equal(ou("https://auth.ebay.com/oauth2/authorize?x"), "ici");
  assert.equal(ou("https://www.ebay.fr/securite", "https://signin.ebay.fr/ws"), "ici");
  assert.equal(ou("https://www.ebay.fr/itm/1100"), "dehors");
  assert.equal(ou("https://www.vinted.fr/items/new"), "dehors");
  assert.equal(ou("https://auth.ebay.com.pirate.fr/"), "dehors");
  assert.equal(ou("https://appli.exemple.fr.pirate.fr/"), "dehors");
  for (const u of ["http://appli.exemple.fr/", "javascript:alert(1)", "file:///etc/passwd", "intent://x"]) assert.equal(ou(u), "refus");
  assert.equal(lireJeton("https://www.leboncoin.fr/deposer-une-annonce#photo-annonce=" + "a".repeat(32)), "a".repeat(32));
  assert.equal(lireJeton("https://pirate.fr/#photo-annonce=" + "a".repeat(32)), undefined);
  const racine = new URL("../", import.meta.url);
  const { script } = JSON.parse(await readFile(new URL("mobile/script-leboncoin.json", racine), "utf8"));
  assert.ok((await readFile(new URL("navigateur/leboncoin.user.js", racine), "utf8")).endsWith(script), "relancer « npm run script » dans mobile/");
  new Function(injection(script, { titre: "\"'`</script>\u2028" }));
});

test("version d'essai : la page embarquée est à jour", async () => {
  const { pageEssai } = await import("../mobile/generer-essai.js");
  const { html } = JSON.parse(await readFile(new URL("../mobile/page-essai.json", import.meta.url), "utf8"));
  assert.equal(html, await pageEssai(), "relancer « npm run script » dans mobile/");
});

test("suivi exporté : une ligne par site, sans formule ni colonne cassée", async () => {
  const { tableauSuivi, resumeSuivi } = await import(new URL("../public/suivi.js", import.meta.url).href);
  const base = { prix: 25.5, etat: "bon", creeeLe: "2026-12-24T10:00:00Z" }, date = "2026-12-24T10:00:00Z";
  const annonces = [
    { ...base, titre: '=SOMME(A1);"x"', publications: { vinted: { statut: "en_ligne", date }, ebay: { statut: "en_ligne", date, url: "https://www.ebay.fr/itm/1" } } },
    { ...base, titre: "Lampe", vendue: true, publications: { vinted: { statut: "a_deposer", date } } },
    { creeeLe: date, publications: {} }
  ];
  const csv: string = tableauSuivi({ annonces, plateformes: [{ id: "vinted", nom: "Vinted" }, { id: "ebay", nom: "eBay" }], etats: { bon: "Bon état" } });
  const lignes = csv.trimEnd().split("\r\n");
  assert.equal(csv.charCodeAt(0), 0xfeff);
  assert.equal(lignes.length, 5);
  assert.equal(lignes[2], `"'=SOMME(A1);""x""";"25,5";"Bon état";"24/12/2026";"eBay";"En ligne";"24/12/2026";"https://www.ebay.fr/itm/1";"Non"`);
  assert.match(lignes[4]!, /^"Brouillon";"";"";.*"Pas encore publiée"/);
  assert.equal(resumeSuivi(annonces), "1 en ligne · 1 vendu");
});
