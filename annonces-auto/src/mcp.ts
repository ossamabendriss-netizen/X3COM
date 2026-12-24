#!/usr/bin/env node
/**
 * Serveurs MCP. Un serveur par plateforme avec --plateforme ebay | leboncoin | vinted | ...,
 * ou un seul serveur pour toutes les plateformes sans l'option.
 * --client <id> : client pour lequel ce serveur travaille.
 */
import { readFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { McpServer } from "@modelcontextprotocol/server";
import { serveStdio } from "@modelcontextprotocol/server/stdio";
import * as z from "zod/v4";
import { lireConfig } from "./config.js";
import { type Annonce, ChampsAnnonce, ErreurUtilisateur, PHOTOS_MAX } from "./modele.js";
import { Service } from "./service.js";

const { values } = parseArgs({ options: { client: { type: "string" }, plateforme: { type: "string" } } });
// Pas d'IA interne : c'est le Claude connecté à ce serveur qui rédige et répond aux questions
const service = new Service(lireConfig());
if (!values.client) {
  console.error(`Usage : node dist/mcp.js --client <identifiant> [--plateforme ${[...service.connecteurs.keys()].join("|")}]`);
  process.exit(1);
}
const client = values.client;
try {
  await service.stockage.compte(client);
  if (values.plateforme) service.connecteur(values.plateforme);
} catch (e) {
  console.error((e as Error).message);
  process.exit(1);
}
const ids = (values.plateforme ? [values.plateforme] : [...service.connecteurs.keys()]) as [string, ...string[]];
const prefixe = values.plateforme ?? "annonces";

const rendre = (donnees: unknown) => ({ content: [{ type: "text" as const, text: JSON.stringify(donnees, null, 2) }] });
const resume = (a: Annonce) => ({ ref: a.ref, titre: a.titre, prix: a.prix, vendue: a.vendue ?? false, publications: a.publications });

function creerServeur(): McpServer {
  const s = new McpServer({ name: `${prefixe}-mcp-server`, version: "1.0.0" });
  const ref = z.string().describe("Référence de l'annonce, donnée par la création ou la liste");
  const plateforme = ids.length === 1
    ? z.enum(ids).default(ids[0]).describe("Plateforme de vente")
    : z.enum(ids).describe("Plateforme de vente choisie par l'utilisateur");

  s.registerTool(`${prefixe}_lister`, {
    title: "Lister les annonces",
    description: "Liste les 50 annonces les plus récentes du client, avec leur statut sur chaque plateforme, et dit quelles plateformes sont prêtes.",
    inputSchema: z.strictObject({}),
    annotations: { readOnlyHint: true, openWorldHint: false }
  }, async () => {
    const annonces = await service.stockage.annonces(client);
    return rendre({
      plateformes: (await service.plateformes(client)).filter(p => ids.includes(p.id)),
      total: annonces.length, annonces: annonces.slice(0, 50).map(resume)
    });
  });

  s.registerTool(`${prefixe}_creer`, {
    title: "Créer une annonce",
    description: "Enregistre un brouillon d'annonce à partir de photos présentes sur cette machine. Ne publie rien. N'écris que ce que montrent les photos ou ce que dit le vendeur, défauts compris ; demande-lui l'état en cas de doute. Prix : cherche sur le web (hors eBay) ce que demandent les vendeurs du même objet dans le même état, prends la médiane d'au moins trois offres et montre tes sources au vendeur ; ne présente jamais une estimation comme un prix du marché.",
    inputSchema: ChampsAnnonce.extend({
      photos: z.array(z.string()).min(1).max(PHOTOS_MAX).describe("Chemins absolus de photos JPEG ou PNG")
    }).strict(),
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false }
  }, async ({ photos, ...champs }) => {
    const octets = await Promise.all(photos.map(p => readFile(p).catch(() => {
      throw new ErreurUtilisateur(`Photo illisible : ${p}`);
    })));
    const a = await service.stockage.creer(client, octets);
    return rendre(resume(await service.modifier(client, a.ref, champs)));
  });

  s.registerTool(`${prefixe}_preparer`, {
    title: "Préparer la publication",
    description: "Donne les informations que la plateforme exige encore. Une question sans « reponse » bloque la publication : rappelle cet outil avec tes réponses jusqu'à ce que « pret » soit vrai. Le choix de la catégorie peut faire apparaître de nouvelles questions. Si « pourIA » est faux, demande la réponse au vendeur. Ne publie rien.",
    inputSchema: z.strictObject({
      ref, plateforme,
      reponses: z.record(z.string(), z.string()).default({}).describe("Réponses, par « cle » de question")
    }),
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true }
  }, async a => {
    const questions = await service.preparer(client, a.ref, a.plateforme, a.reponses, false);
    return rendre({
      pret: questions.every(q => q.reponse),
      questions: questions.map(q => ({ ...q, choix: q.reponse ? undefined : q.choix?.slice(0, 100), autresChoix: q.reponse ? undefined : Math.max(0, (q.choix?.length ?? 0) - 100) }))
    });
  });

  s.registerTool(`${prefixe}_publier`, {
    title: "Publier l'annonce",
    description: "Publie l'annonce sur la plateforme, après l'accord du vendeur sur le texte et le prix. Statut « en_ligne » : c'est fait. Statut « a_deposer » (toutes sauf eBay et Shopify) : rien n'est encore en ligne, le vendeur doit valider dans l'application ; donne-lui le titre, la description, le prix et le lien. Sans risque de doublon si on le relance.",
    inputSchema: z.strictObject({ ref, plateforme }),
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: true }
  }, async a => {
    const p = await service.publier(client, a.ref, a.plateforme);
    if (p.statut !== "a_deposer") return rendre(p);
    const n = await service.stockage.annonce(client, a.ref);
    return rendre({
      ...p, titre: n.titre, description: n.description, prix: n.prix,
      photos: n.photos.map(f => service.stockage.cheminPhoto(client, n.ref, f))
    });
  });

  s.registerTool(`${prefixe}_marquer_vendu`, {
    title: "Marquer comme vendu",
    description: "Marque l'objet comme vendu et retire l'annonce de TOUTES les plateformes automatiques, pour éviter de le vendre deux fois. « aRetirer » liste celles que le vendeur doit retirer lui-même.",
    inputSchema: z.strictObject({ ref }),
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: true }
  }, async a => rendre(await service.vendu(client, a.ref)));

  if (ids.some(id => service.connecteur(id).mode === "assiste")) {
    s.registerTool(`${prefixe}_confirmer_depot`, {
      title: "Confirmer le dépôt",
      description: "À appeler seulement quand le vendeur dit avoir lui-même mis l'annonce en ligne.",
      inputSchema: z.strictObject({ ref, plateforme }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false }
    }, async a => rendre(resume(await service.confirmerDepot(client, a.ref, a.plateforme))));
  }
  return s;
}

serveStdio(creerServeur);
console.error(`${prefixe}-mcp-server prêt pour « ${client} »`);
