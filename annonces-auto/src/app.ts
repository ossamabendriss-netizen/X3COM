import { randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import express, { type NextFunction, type Request, type Response } from "express";
import * as z from "zod/v4";
import { type Config, RACINE } from "./config.js";
import { ErreurUtilisateur, ETATS, PHOTOS_MAX } from "./modele.js";
import { pageConfidentialite } from "./confidentialite.js";
import type { Service } from "./service.js";

const Creation = z.object({ photos: z.array(z.string()).min(1).max(PHOTOS_MAX) });
const Note = z.object({ note: z.string().max(1000).default("") });
const Preparation = z.object({ reponses: z.record(z.string(), z.string().max(200)).default({}), ia: z.boolean().default(true) });

function lire<S extends z.ZodType>(schema: S, corps: unknown): z.infer<S> {
  const r = schema.safeParse(corps ?? {});
  if (!r.success) throw new ErreurUtilisateur("Demande invalide.");
  return r.data;
}

export function creerApp(service: Service, config: Config) {
  const app = express();
  const securise = config.baseUrl.startsWith("https://");
  const { stockage } = service;
  const cookie = { httpOnly: true, sameSite: "lax", secure: securise, path: "/" } as const;
  const ouvrirSession = (res: Response, acces: string) => res.cookie("acces", acces, { ...cookie, maxAge: 180 * 24 * 3600_000 });
  const connexions = new Map<string, { client: string; expire: number }>();
  app.disable("x-powered-by");

  app.use((_req, res, next) => {
    res.set({
      "Content-Security-Policy": "default-src 'self'; img-src 'self' blob: data:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'",
      "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer"
    });
    next();
  });
  app.get("/sante", (_req, res) => { res.json({ ok: true }); });
  app.use(express.static(join(RACINE, "public")));

  // Le script s'installe avec l'adresse de ce serveur, seule adresse qu'il a le droit de contacter
  app.get("/leboncoin.user.js", async (_req, res) => {
    const script = await readFile(join(RACINE, "navigateur", "leboncoin.user.js"), "utf8");
    res.type("text/javascript").send(
      script.replaceAll("__BASE_URL__", config.baseUrl).replaceAll("__HOTE__", new URL(config.baseUrl).hostname)
    );
  });
  // Sans cookie : appelé depuis leboncoin, avec un jeton aléatoire valable 10 minutes
  app.get("/depot/:jeton", async (req, res) => {
    res.set("Cache-Control", "no-store").json(await service.lireDepot(req.params.jeton));
  });

  app.get("/confidentialite", (_req, res) => { res.type("html").send(pageConfidentialite(config)); });
  app.get("/api/ouverture", (_req, res) => { res.json({ inscriptionLibre: config.inscriptionLibre }); });
  app.post("/api/inscription", express.json(), async (req, res) => {
    if (req.body?.accepte !== true) throw new ErreurUtilisateur("Demande invalide."); // JSON exigé : un autre site ne peut pas l'envoyer
    ouvrirSession(res, await service.inscrire()).status(201).json({ ok: true });
  });
  app.post("/api/session", express.json(), async (req, res) => {
    const acces = String(req.body?.acces ?? "");
    if (!(await stockage.compteParJeton(acces))) throw new ErreurUtilisateur("Lien d'accès invalide ou remplacé.", 401);
    ouvrirSession(res, acces).json({ ok: true });
  });

  // Tout ce qui suit exige un client identifié
  const identifier = async (req: Request, res: Response, next: NextFunction) => {
    const acces = /(?:^|;\s*)acces=([^;]+)/.exec(req.headers.cookie ?? "")?.[1] ?? "";
    const compte = await stockage.compteParJeton(acces);
    if (!compte) throw new ErreurUtilisateur("Ouvrez votre lien d'accès personnel.", 401);
    res.locals.client = compte.id;
    res.locals.acces = acces;
    next();
  };
  app.use(["/api", "/ebay"], identifier);
  app.use("/api", express.json({ limit: "20mb" }));
  const client = (res: Response) => res.locals.client as string;

  app.get("/ebay/connexion", (_req, res) => {
    if (!service.ebayApi.configure) throw new ErreurUtilisateur("eBay n'est pas encore configuré sur le serveur.");
    for (const [k, v] of connexions) if (v.expire < Date.now()) connexions.delete(k);
    const state = randomBytes(24).toString("base64url");
    connexions.set(state, { client: client(res), expire: Date.now() + 15 * 60_000 });
    res.redirect(service.ebayApi.urlConsentement(state));
  });
  app.get("/ebay/retour", async (req, res) => {
    const state = String(req.query.state ?? "");
    const attente = connexions.get(state);
    connexions.delete(state);
    const valide = attente && attente.expire > Date.now() && attente.client === client(res) && typeof req.query.code === "string";
    if (!valide) { res.redirect("/?ebay=echec"); return; }
    try {
      await service.ebayApi.terminerConnexion(client(res), req.query.code as string);
      res.redirect("/?ebay=ok");
    } catch (e) {
      console.error("Connexion eBay :", e);
      res.redirect("/?ebay=echec");
    }
  });

  app.get("/api/accueil", async (_req, res) => {
    const [plateformes, annonces, compte] = await Promise.all([
      service.plateformes(client(res)), stockage.annonces(client(res)), stockage.compte(client(res))
    ]);
    ouvrirSession(res, res.locals.acces); // prolongée à chaque visite : un compte sans lien ne doit pas se perdre
    res.json({ plateformes, annonces, codePostal: compte.codePostal ?? "", ville: compte.ville ?? "", etats: ETATS, photosMax: PHOTOS_MAX, accordIA: Boolean(compte.accordIA) });
  });
  app.post("/api/accord-ia", async (_req, res) => {
    await stockage.modifierCompte(client(res), c => { c.accordIA = new Date().toISOString(); });
    res.json({ ok: true });
  });
  app.delete("/api/compte", async (_req, res) => {
    await service.supprimerCompte(client(res));
    res.clearCookie("acces", cookie).json({ ok: true });
  });
  app.post("/api/annonces", async (req, res) => {
    const { photos } = lire(Creation, req.body);
    res.status(201).json(await stockage.creer(client(res), photos.map(p => Buffer.from(p, "base64"))));
  });
  app.post("/api/annonces/:ref/rediger", async (req, res) => {
    res.json(await service.rediger(client(res), req.params.ref, lire(Note, req.body).note));
  });
  app.post("/api/annonces/:ref/prix", async (req, res) => {
    res.json(await service.prixMarche(client(res), req.params.ref));
  });
  app.patch("/api/annonces/:ref", async (req, res) => {
    res.json(await service.modifier(client(res), req.params.ref, req.body ?? {}));
  });
  app.post("/api/annonces/:ref/vendu", async (req, res) => {
    res.json(await service.vendu(client(res), req.params.ref));
  });
  app.post("/api/annonces/:ref/:plateforme/preparer", async (req, res) => {
    const { reponses, ia } = lire(Preparation, req.body);
    res.json(await service.preparer(client(res), req.params.ref, req.params.plateforme, reponses, ia));
  });
  app.post("/api/annonces/:ref/:plateforme/publier", async (req, res) => {
    res.json(await service.publier(client(res), req.params.ref, req.params.plateforme));
  });
  app.post("/api/annonces/:ref/leboncoin/lien", async (req, res) => {
    res.json({ url: await service.lienDepot(client(res), req.params.ref) });
  });
  app.post("/api/annonces/:ref/:plateforme/confirmer", async (req, res) => {
    res.json(await service.confirmerDepot(client(res), req.params.ref, req.params.plateforme));
  });
  app.get("/api/annonces/:ref/photos/:nom", (req, res) => {
    res.set("Cache-Control", "private, max-age=86400");
    res.sendFile(stockage.cheminPhoto(client(res), req.params.ref, req.params.nom), { dotfiles: "allow" });
  });

  app.use((e: any, _req: Request, res: Response, next: NextFunction) => {
    if (res.headersSent) return next(e);
    if (e instanceof ErreurUtilisateur) return void res.status(e.statut).json({ erreur: e.message });
    const statut = Number(e?.statusCode ?? e?.status);
    if (statut === 413) return void res.status(413).json({ erreur: "Photos trop lourdes. Envoyez-en moins." });
    if (statut >= 400 && statut < 500) return void res.status(statut).json({ erreur: "Demande invalide." });
    console.error(e);
    res.status(500).json({ erreur: "Erreur du serveur. Réessayez." });
  });
  return app;
}
