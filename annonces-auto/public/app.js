import { resumeSuivi, tableauSuivi } from "./suivi.js";

const $ = id => document.getElementById(id);
const ecran = $("ecran");
let donnees; // plateformes, annonces, codePostal, etats, photosMax
let photos = []; // { blob, url }

// Dans l'appli des stores, certaines actions passent par le téléphone (voir mobile/App.tsx)
const dansAppli = Boolean(window.ReactNativeWebView);
// Clavier de l'appli Android, qui écrit l'annonce dans les autres applications
const avecClavier = dansAppli && /Android/.test(navigator.userAgent);
const demanderAppli = (type, contenu) => window.ReactNativeWebView.postMessage(JSON.stringify({ type, ...contenu }));

/** Crée un élément ; les textes passent par textContent, jamais par du HTML. */
function el(balise, attributs = {}, ...enfants) {
  const e = document.createElement(balise);
  for (const [k, v] of Object.entries(attributs)) {
    if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
    else if (k in e && k !== "list") e[k] = v;
    else e.setAttribute(k, v);
  }
  e.append(...enfants.flat().filter(x => x !== null && x !== undefined && x !== false));
  return e;
}
const bouton = (texte, action, principal) => el("button", { type: "button", className: "bouton" + (principal ? " principal" : ""), onclick: action }, texte);

function afficher(...contenu) {
  ecran.replaceChildren(...contenu.flat(2).filter(Boolean));
  $("retour").hidden = !ecran.querySelector("[data-retour]");
  scrollTo(0, 0);
}
const titre = texte => el("h2", { "data-retour": "" }, texte);

let minuteur;
function dire(texte) {
  $("message").textContent = texte;
  $("message").hidden = false;
  clearTimeout(minuteur);
  minuteur = setTimeout(() => { $("message").hidden = true; }, 7000);
}

// Un message lu ne suit pas le vendeur d'un écran à l'autre
addEventListener("click", () => { $("message").hidden = true; }, true);

async function api(chemin, corps, methode) {
  let r;
  try {
    r = await fetch("/api/" + chemin, corps === undefined ? {} : {
      method: methode ?? "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(corps)
    });
  } catch { throw new Error("Pas de connexion. Réessayez."); }
  const json = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(json.erreur ?? "Erreur du serveur."), { statut: r.status });
  return json;
}

/** Affiche l'attente pendant une action, et l'erreur si elle échoue. */
async function patienter(texte, action) {
  $("attente-texte").textContent = texte;
  $("attente").hidden = false;
  $("message").hidden = true;
  try { return await action(); } catch (e) { dire(e.message); return undefined; } finally { $("attente").hidden = true; }
}

// ---- Accueil ----

async function accueil() {
  try { donnees = await api("accueil"); } catch (e) {
    if (e.statut === 401) await bienvenue();
    else afficher(el("p", { className: "erreur" }, e.message), bouton("Réessayer", accueil, true));
    return;
  }
  for (const p of photos) URL.revokeObjectURL(p.url);
  photos = [];
  afficher(
    el("h2", {}, "Vendre un objet"),
    el("p", {}, "Prenez-le en photo : l'annonce est rédigée pour vous."),
    selecteurPhotos("Prendre une photo", true, true),
    selecteurPhotos("Choisir dans la galerie", false),
    donnees.annonces.length > 0 && [el("h3", {}, "Mes annonces"), el("p", { className: "doux" }, resumeSuivi(donnees.annonces)),
      donnees.annonces.map(carteAnnonce), bouton("Exporter le suivi", exporterSuivi)],
    el("p", { className: "pied" }, el("a", { href: "/confidentialite" }, "Confidentialité"),
      el("button", { type: "button", onclick: supprimerCompte }, "Supprimer mon compte"))
  );
}

/** Fichier de suivi : partagé dans l'appli, téléchargé dans le navigateur. */
function exporterSuivi() {
  const nom = `suivi-annonces-${new Date().toLocaleDateString("sv-SE")}.csv`, texte = tableauSuivi(donnees);
  if (dansAppli) return demanderAppli("suivi", { nom, texte });
  const lien = el("a", { href: URL.createObjectURL(new Blob([texte], { type: "text/csv;charset=utf-8" })), download: nom });
  lien.click();
  setTimeout(() => URL.revokeObjectURL(lien.href), 10000);
  dire("Suivi téléchargé. Il s'ouvre dans Excel ou Google Sheets.");
}

async function bienvenue() {
  const { inscriptionLibre } = await api("ouverture").catch(() => ({}));
  if (!inscriptionLibre) return afficher(el("h2", {}, "Accès personnel"), el("p", {}, "Ouvrez le lien d'accès qui vous a été envoyé pour utiliser l'appli sur ce téléphone."));
  afficher(
    el("h2", {}, "Vendez en quelques photos"),
    el("p", {}, "Photographiez un objet : l'annonce et son prix sont préparés, puis publiés sur eBay ou prêts à déposer sur leboncoin, Vinted et d'autres sites."),
    bouton("Commencer", async () => {
      if (await patienter("Création de votre espace…", () => api("inscription", { accepte: true }))) accueil();
    }, true),
    el("p", { className: "doux", style: "margin-top:14px" }, "Sans e-mail ni mot de passe : votre espace reste sur ce téléphone. ", el("a", { href: "/confidentialite" }, "Confidentialité"))
  );
}

async function supprimerCompte() {
  if (!confirm("Supprimer définitivement votre compte, vos annonces et vos photos ? Les annonces déjà en ligne restent sur leurs sites : retirez-les d'abord.")) return;
  if (await patienter("Suppression…", () => api("compte", {}, "DELETE"))) { await accueil(); dire("Compte supprimé."); }
}

/** Accord demandé une fois, avant le premier envoi de photos à l'IA. */
function accordIA() {
  if (donnees.accordIA) return Promise.resolve(true);
  return new Promise(ok => afficher(
    titre("Rédaction par l'IA"),
    el("p", {}, "Pour rédiger l'annonce et chercher le prix du marché, vos photos et vos précisions sont envoyées à Claude, l'IA de la société Anthropic (États-Unis), qui peut les conserver 30 jours."),
    el("p", {}, "Évitez les photos où l'on voit une personne, une adresse ou un document."),
    el("p", {}, el("a", { href: "/confidentialite" }, "En savoir plus")),
    bouton("J'accepte", async () => {
      if (await patienter("Enregistrement…", () => api("accord-ia", {}))) { donnees.accordIA = true; ok(true); }
    }, true),
    bouton("Non, je remplis moi-même", () => ok(false))
  ));
}

function carteAnnonce(a) {
  const nomDe = id => donnees.plateformes.find(p => p.id === id)?.nom ?? id;
  const mots = { en_ligne: "en ligne", a_deposer: "à valider sur le site", retiree: "retirée" };
  const statuts = Object.entries(a.publications).map(([id, p]) => `${nomDe(id)} : ${mots[p.statut]}`).join(" · ");
  const lien = Object.values(a.publications).find(p => p.statut === "en_ligne" && p.url);
  return el("div", { className: "carte annonce" },
    el("img", { src: `/api/annonces/${a.ref}/photos/${a.photos[0]}`, alt: "", loading: "lazy" }),
    el("div", {}, el("strong", {}, a.titre ?? "Brouillon"),
      a.prix ? `${a.prix.toLocaleString("fr-FR")} €` : "", el("div", { className: "doux" }, a.vendue ? "Vendu" : statuts || "Pas encore publiée")),
    !a.vendue && el("div", { className: "actions" },
      bouton("Ouvrir", () => relecture(a, null)),
      lien && el("a", { className: "bouton", href: lien.url, target: "_blank", rel: "noopener" }, "Voir"),
      statuts && bouton("Vendu", () => vendu(a))));
}

async function vendu(a) {
  if (!confirm("Marquer comme vendu et retirer l'annonce ?")) return;
  const r = await patienter("Retrait de l'annonce…", () => api(`annonces/${a.ref}/vendu`, {}));
  await accueil();
  if (r) dire([r.retirees.length && `Retirée de ${r.retirees.join(", ")}.`, r.aRetirer.length && `À retirer vous-même sur ${r.aRetirer.join(", ")}.`].filter(Boolean).join(" ") || "Marqué comme vendu.");
}

// ---- Photos ----

function selecteurPhotos(texte, camera, principal) {
  const champ = el("input", { type: "file", accept: "image/*", multiple: !camera, onchange: () => ajouterPhotos([...champ.files]) });
  if (camera) champ.setAttribute("capture", "environment");
  return el("label", { className: "bouton" + (principal ? " principal" : "") }, texte, champ);
}

/** Réduit à 1600 px et réencode : envoi rapide, et position GPS de la photo supprimée. */
async function reduire(fichier) {
  const image = await createImageBitmap(fichier, { imageOrientation: "from-image" });
  const echelle = Math.min(1, 1600 / Math.max(image.width, image.height));
  const toile = el("canvas", { width: Math.round(image.width * echelle), height: Math.round(image.height * echelle) });
  toile.getContext("2d").drawImage(image, 0, 0, toile.width, toile.height);
  image.close();
  const blob = await new Promise(ok => toile.toBlob(ok, "image/jpeg", 0.85));
  if (!blob) throw new Error("photo illisible");
  return { blob, url: URL.createObjectURL(blob) };
}

async function ajouterPhotos(fichiers) {
  if (fichiers.length === 0) return;
  const place = donnees.photosMax - photos.length;
  await patienter("Préparation des photos…", async () => {
    let illisibles = 0;
    for (const f of fichiers.slice(0, place)) {
      try { photos.push(await reduire(f)); } catch { illisibles++; }
    }
    if (illisibles) throw new Error("Une photo n'a pas pu être lue. Reprenez-la avec l'appareil photo.");
    if (fichiers.length > place) throw new Error(`${donnees.photosMax} photos maximum.`);
  });
  if (photos.length) ecranPhotos();
}

let note = "";
function ecranPhotos() {
  const zoneNote = el("textarea", { value: note, maxLength: 1000, style: "min-height:90px", placeholder: "Ex. : acheté en 2023, fonctionne, rayure au dos", oninput: () => { note = zoneNote.value; } });
  afficher(
    titre("Vos photos"),
    el("div", { className: "photos" }, photos.map((p, i) => el("div", {},
      el("img", { src: p.url, alt: `Photo ${i + 1}` }),
      el("button", { type: "button", "aria-label": `Retirer la photo ${i + 1}`, onclick: () => {
        URL.revokeObjectURL(p.url); photos.splice(i, 1);
        photos.length ? ecranPhotos() : accueil();
      } }, "×")))),
    el("p", { className: "doux" }, "Ajoutez l'étiquette, la référence et les défauts : l'annonce sera plus précise."),
    photos.length < donnees.photosMax && selecteurPhotos("Ajouter une photo", true),
    photos.length < donnees.photosMax && selecteurPhotos("Ajouter depuis la galerie", false),
    el("label", { className: "champ" }, "Ce que l'acheteur doit savoir ", el("small", {}, "(facultatif)"), zoneNote),
    bouton("Rédiger mon annonce", rediger, true)
  );
}

const enBase64 = blob => new Promise((ok, ko) => {
  const l = new FileReader();
  l.onload = () => ok(l.result.slice(l.result.indexOf(",") + 1));
  l.onerror = () => ko(new Error("Photo illisible."));
  l.readAsDataURL(blob);
});

async function rediger() {
  const avecIA = await accordIA();
  let annonce = await patienter("Envoi des photos…", async () =>
    api("annonces", { photos: await Promise.all(photos.map(p => enBase64(p.blob))) }));
  if (!annonce) return ecranPhotos();
  const remplie = avecIA && await patienter("L'IA regarde vos photos et rédige l'annonce…", () => api(`annonces/${annonce.ref}/rediger`, { note }));
  note = "";
  // Si l'IA échoue, le vendeur garde ses photos et remplit l'annonce lui-même
  relecture(remplie || annonce, remplie ? remplie.prixSuggere : null, Boolean(remplie));
}

// ---- Relecture et choix de l'application ----

/** Sites choisis la dernière fois, cochés d'avance. */
function sitesHabituels() {
  try { return JSON.parse(localStorage.getItem("sites")) ?? []; } catch { return []; }
}

function relecture(a, prixSuggere, chercherPrix) {
  const enTexte = n => String(n ?? "").replace(".", ",");
  let prixSaisi = false;
  const champ = (nom, controle, aide) => el("label", { className: "champ" }, nom, aide && el("small", {}, " " + aide), controle);
  const c = {
    titre: el("input", { value: a.titre ?? "", maxLength: 80 }),
    description: el("textarea", { value: a.description ?? "", maxLength: 3500 }),
    prix: el("input", { value: enTexte(a.prix), inputMode: "decimal", oninput: () => { prixSaisi = true; } }),
    codePostal: el("input", { value: a.codePostal ?? donnees.codePostal, inputMode: "numeric", maxLength: 5, autocomplete: "postal-code" }),
    ville: el("input", { value: a.ville ?? donnees.ville, maxLength: 60, autocomplete: "address-level2" }),
    etat: el("select", {}, el("option", { value: "" }, "Choisir…"), Object.entries(donnees.etats).map(([v, t]) => el("option", { value: v }, t))),
    categorie: el("select", {}, el("option", { value: "" }, "Je choisirai sur le site"), donnees.categories.map(t => el("option", { value: t }, t)))
  };
  c.etat.value = a.etat ?? "";
  c.categorie.value = a.categorie ?? "";
  const lire = () => ({
    titre: c.titre.value, description: c.description.value, etat: c.etat.value || undefined,
    prix: Number(c.prix.value.replace(/\s/g, "").replace(",", ".")) || undefined, codePostal: c.codePostal.value.trim() || undefined,
    ville: c.ville.value.trim() || undefined, categorie: c.categorie.value || null
  });
  const enregistrer = () => api(`annonces/${a.ref}`, lire(), "PATCH");

  // Le prix se remplit seul, sauf si le vendeur a commencé à taper le sien
  const marche = el("div", { className: "marche", role: "status" });
  const remplirPrix = async () => {
    prixSaisi = false;
    marche.replaceChildren(el("p", { className: "doux" }, "Recherche du prix du marché…"));
    let m = null, souci = "";
    try {
      await enregistrer();
      m = await api(`annonces/${a.ref}/prix`, {});
    } catch (e) { souci = e.message; }
    const prix = m?.prix ?? prixSuggere;
    if (prix && !prixSaisi) c.prix.value = enTexte(prix);
    const euros = n => `${n.toLocaleString("fr-FR")} €`;
    marche.replaceChildren(...(m ? [
      el("p", {}, el("strong", {}, `Prix du marché : ${euros(m.prix)}`), ` (${m.sources.length} offres, de ${euros(m.min)} à ${euros(m.max)})`),
      el("details", {}, el("summary", {}, "Voir les offres comparées"), el("ul", {}, m.sources.map(s => el("li", {},
        el("a", { href: s.url, target: "_blank", rel: "noopener noreferrer" }, s.titre), ` : ${euros(s.prix)}`)))),
      el("p", { className: "doux" }, "Ce sont des prix demandés : le prix de vente final est souvent un peu plus bas.")
    ] : [el("p", { className: "doux" }, (souci || "Pas assez d'offres comparables trouvées.") + (prixSuggere ? ` Prix estimé par l'IA : ${euros(prixSuggere)}, à vérifier.` : " Fixez le prix vous-même."))]),
      bouton("Chercher à nouveau", remplirPrix));
  };
  if (donnees.accordIA && !chercherPrix) marche.append(bouton("Chercher le prix du marché", remplirPrix));

  const applis = donnees.plateformes.map(p => {
    const deja = a.publications[p.id]?.statut === "en_ligne";
    const case_ = el("input", { type: "checkbox", value: p.id, disabled: Boolean(p.indisponible), checked: !p.indisponible && sitesHabituels().includes(p.id) });
    return el("label", { className: "choix" }, case_,
      el("span", {}, p.nom, el("small", {}, p.indisponible?.raison ?? (deja && p.mode === "automatique" ? "Déjà en ligne : sera mise à jour"
        : [p.conseil, p.mode === "automatique" ? "Mise en ligne automatique" : p.remplissage ? "Remplie pour vous, vous validez" : p.id !== "autre" && (avecClavier && ["vinted", "facebook"].includes(p.id) ? "Textes écrits au toucher, vous validez" : "Prête à coller, vous validez")].filter(Boolean).join(". ")))),
      p.indisponible?.connexion && el("a", { href: p.indisponible.connexion, onclick: async e => {
        e.preventDefault();
        // Le brouillon est gardé pendant l'aller-retour sur le site, même incomplet
        await enregistrer().catch(() => {});
        location.href = p.indisponible.connexion;
      } }, "Connecter"));
  });

  // Les sites les plus utilisés et ceux déjà cochés ; les autres sont repliés
  const estVisible = l => { const i = l.querySelector("input"); return i.checked || ["ebay", "leboncoin", "vinted", "facebook"].includes(i.value); };

  // Objet neuf : Amazon et Shopify passent au premier plan
  const listes = { visibles: el("div"), neuf: el("div"), autres: el("details") };
  const ranger = () => {
    const estNeuf = l => c.etat.value === "neuf" && ["amazon", "shopify"].includes(l.querySelector("input").value);
    const neufs = applis.filter(estNeuf), reste = applis.filter(l => !estNeuf(l));
    listes.neuf.replaceChildren(...(neufs.length ? [el("h3", {}, "Objet neuf"), ...neufs] : []));
    listes.visibles.replaceChildren(...reste.filter(estVisible));
    listes.autres.replaceChildren(el("summary", {}, "Autres sites"), ...reste.filter(l => !estVisible(l)));
  };
  c.etat.addEventListener("change", ranger);
  ranger();

  afficher(
    titre("Relisez votre annonce"),
    el("div", { className: "photos" }, a.photos.map(n => el("div", {}, el("img", { src: `/api/annonces/${a.ref}/photos/${n}`, alt: "" })))),
    a.avertissements.length > 0 && el("div", { className: "avis" }, "À vérifier :", el("ul", {}, a.avertissements.map(t => el("li", {}, t)))),
    champ("Titre", c.titre), champ("Description", c.description),
    champ("État", c.etat, "(vous en êtes responsable)"),
    champ("Catégorie", c.categorie, "(pour leboncoin)"),
    champ("Prix (€)", c.prix), marche,
    el("div", { className: "deux" }, champ("Code postal", c.codePostal), champ("Ville", c.ville)),
    el("p", { className: "doux", style: "margin-top:6px" }, "Le lieu est retenu pour vos prochaines annonces."),
    el("h3", {}, "Où la publier ?"), listes.visibles, listes.neuf, listes.autres,
    bouton("Publier", async () => {
      const choisies = applis.map(l => l.querySelector("input")).filter(i => i.checked).map(i => i.value);
      if (choisies.length === 0) return dire("Choisissez au moins une application.");
      try { localStorage.setItem("sites", JSON.stringify(choisies)); } catch { /* sans mémoire */ }
      const v = lire();
      if (!v.titre.trim() || !v.description.trim() || !v.etat || !v.prix || !v.codePostal) return dire("Remplissez le titre, la description, l'état, le prix et le code postal.");
      const maj = await patienter("Enregistrement…", enregistrer);
      if (maj) publierSur(maj, choisies, []);
    }, true)
  );
  if (chercherPrix) remplirPrix();
}

// ---- Publication ----

/** Publie sur chaque application choisie, en ne demandant au vendeur que ce qui manque. */
async function publierSur(a, restantes, resultats) {
  const [id, ...suite] = restantes;
  if (!id) return bilan(a, resultats);
  const p = donnees.plateformes.find(x => x.id === id);
  const continuer = r => publierSur(a, suite, [...resultats, { p, ...r }]);

  const mettreEnLigne = async () => {
    let r;
    await patienter(p.mode === "automatique" ? `Mise en ligne sur ${p.nom}…` : `Préparation pour ${p.nom}…`, async () => {
      try { r = { publication: await api(`annonces/${a.ref}/${id}/publier`, {}) }; } catch (e) { r = { erreur: e.message }; }
    });
    return continuer(r);
  };
  const preparer = async (reponses, ia) => {
    let questions, erreur;
    await patienter(`Préparation pour ${p.nom}…`, async () => {
      try { questions = await api(`annonces/${a.ref}/${id}/preparer`, { reponses, ia }); } catch (e) { erreur = e.message; }
    });
    if (erreur) return continuer({ erreur });
    if (questions.every(q => q.reponse)) return mettreEnLigne();
    formulaire(questions);
  };
  const formulaire = questions => {
    const champs = questions.filter(q => !q.reponse || q.cle === "categorie").map((q, i) => {
      let c;
      if (q.libre) {
        const liste = el("datalist", { id: `liste${i}` }, (q.choix ?? []).map(x => el("option", { value: x.valeur })));
        c = el("input", { value: q.reponse ?? "", maxLength: 65, list: liste.id });
        return { q, c, vue: el("label", { className: "champ" }, q.libelle, c, liste) };
      }
      c = el("select", {}, el("option", { value: "" }, "Choisir…"), q.choix.map(x => el("option", { value: x.valeur }, x.libelle)));
      c.value = q.reponse ?? "";
      return { q, c, vue: el("label", { className: "champ" }, q.libelle, c) };
    });
    afficher(titre(`Encore un détail pour ${p.nom}`),
      el("p", {}, "Ces informations sont obligatoires et ne se voient pas sur les photos."),
      champs.map(x => x.vue),
      bouton("Continuer", () => {
        if (champs.some(x => !x.c.value.trim())) return dire("Répondez à toutes les questions.");
        const categorie = champs.find(x => x.q.cle === "categorie");
        // Une nouvelle catégorie amène de nouvelles questions : l'IA y répond d'abord
        preparer(Object.fromEntries(champs.map(x => [x.q.cle, x.c.value.trim()])), Boolean(categorie && categorie.c.value !== categorie.q.reponse));
      }, true));
  };
  return preparer({}, true);
}

function bilan(a, resultats) {
  const cartes = resultats.map(({ p, publication, erreur }) => {
    if (erreur) return el("div", { className: "carte" }, el("strong", {}, p.nom), el("p", { className: "erreur" }, erreur), bouton("Corriger l'annonce", () => relecture(a, null)));
    if (publication.statut === "en_ligne") return el("div", { className: "carte" }, el("strong", {}, `En ligne sur ${p.nom}`),
      el("a", { className: "bouton", href: publication.url, target: "_blank", rel: "noopener" }, "Voir l'annonce"));
    return depotAssiste(a, p, publication);
  });
  const enchaines = avecClavier ? resultats.filter(r => r.publication?.statut === "a_deposer" && r.publication.url) : [];
  if (enchaines.length === 0) return afficher(titre("Résultat"), cartes, bouton("Terminé", accueil));
  // Une seule question à l'écran ; le détail par site reste accessible
  const suite = el("div", { "aria-live": "polite" });
  const simples = cartes.filter((_, i) => !enchaines.includes(resultats[i]));
  const detail = el("details", {}, el("summary", {}, "Copier les textes ou voir chaque site"), cartes.filter(c => !simples.includes(c)));
  afficher(titre("Publication"), suite, simples, detail);
  enChaine(a, enchaines, suite);
}

/** Dans l'appli Android, les sites s'ouvrent l'un après l'autre sans repasser par la liste. */
function enChaine(a, depots, zone) {
  const ouvrir = i => {
    const { p, publication } = depots[i], suivant = depots[i + 1]?.p;
    const avancer = async enLigne => {
      if (enLigne && !await patienter("Enregistrement…", () => api(`annonces/${a.ref}/${p.id}/confirmer`, {}))) return;
      if (suivant) return ouvrir(i + 1);
      await accueil();
      dire("C'est fini. Marquez l'objet « Vendu » quand il est parti.");
    };
    zone.replaceChildren(el("div", { className: "carte" },
      depots.length > 1 && el("p", { className: "doux" }, `Site ${i + 1} sur ${depots.length}`),
      el("h3", { style: "margin-top:0" }, `Annonce publiée sur ${p.nom} ?`),
      bouton(suivant ? `Oui, ouvrir ${suivant.nom}` : "Oui, terminer", () => avancer(true), true),
      bouton(suivant ? `Non, ouvrir ${suivant.nom}` : "Non, terminer", () => avancer(false)),
      bouton(`Rouvrir ${p.nom}`, () => envoyerSur(a, p, publication))));
    scrollTo(0, 0);
    envoyerSur(a, p, publication);
  };
  ouvrir(0);
}

const photosEnBase64 = a => Promise.all(a.photos.map(async n => enBase64(await (await fetch(`/api/annonces/${a.ref}/photos/${n}`)).blob())));

/** Dans l'appli : ouvre le site, prêt à être rempli. */
const envoyerSur = (a, p, publication) => patienter(`Ouverture de ${p.nom}…`, async () => {
  if (p.remplissage) return demanderAppli("leboncoin", await api(`annonces/${a.ref}/${p.id}/lien`, {}));
  demanderAppli("remplir", { nom: p.nom, url: publication.url, photos: await photosEnBase64(a),
    textes: { titre: a.titre, description: a.description, prix: String(a.prix).replace(".", ",") } });
});

function depotAssiste(a, p, publication) {
  const copier = (nom, texte) => {
    const b = bouton(`Copier ${nom}`, async () => {
      try {
        if (dansAppli) demanderAppli("copier", { texte }); else await navigator.clipboard.writeText(texte);
        b.textContent = `Copié : ${nom}`;
      } catch { dire("Copie refusée par le téléphone."); }
    });
    return b;
  };
  // Fichiers chargés d'avance : le partage doit partir aussitôt après l'appui
  const partage = bouton("Enregistrer les photos", async () => {
    if (dansAppli) return demanderAppli("photos", { photos: partage.donnees });
    try { await navigator.share({ files: partage.fichiers }); } catch (e) { if (e.name !== "AbortError") dire("Partage impossible sur ce téléphone."); }
  });
  partage.hidden = true;
  Promise.all(a.photos.map(async n => {
    const b = await (await fetch(`/api/annonces/${a.ref}/photos/${n}`)).blob();
    return new File([b], n, { type: b.type });
  })).then(async f => {
    if (dansAppli) { partage.donnees = await Promise.all(f.map(enBase64)); partage.hidden = false; return; }
    partage.fichiers = f; partage.hidden = !navigator.canShare?.({ files: f });
  }).catch(() => {});
  // Beaucoup de sites n'ont qu'un champ de texte : l'annonce entière, prix compris, tient en une copie
  const entiere = `${a.titre}\n\n${a.description}\n\nÉtat : ${donnees.etats[a.etat]}\nPrix : ${a.prix.toLocaleString("fr-FR")} €`;
  const aLaMain = [partage, copier("le titre", a.titre), copier("la description", a.description), copier("le prix", String(a.prix).replace(".", ",")),
    copier("toute l'annonce", entiere),
    publication.url && el("a", { className: "bouton principal", href: publication.url, target: "_blank", rel: "noopener" }, `Ouvrir ${p.nom}`)];
  const envoyer = bouton(`Envoyer sur ${p.nom}`, () => envoyerSur(a, p, publication), true);
  const enLigne = bouton("C'est en ligne", async e => {
    if (await patienter("Enregistrement…", () => api(`annonces/${a.ref}/${p.id}/confirmer`, {}))) { e.target.textContent = "Noté : en ligne"; e.target.disabled = true; }
  });
  if (!p.remplissage && avecClavier && publication.url) return el("div", { className: "carte" }, el("strong", {}, `${p.nom} : prête à déposer`),
    el("p", { className: "doux" }, `Les photos vont dans votre galerie et ${p.nom} s'ouvre. Touchez le titre : les textes s'écrivent. Si un champ reste vide, touchez-le, ou appuyez sur « Titre », « Description » ou « Prix » en bas de l'écran. Vous choisissez les photos et la catégorie, puis vous validez.`),
    envoyer, el("details", {}, el("summary", {}, "Remplir par copier-coller"), aLaMain), enLigne);
  if (!p.remplissage) return el("div", { className: "carte" }, el("strong", {}, `${p.nom} : prête à coller`),
    el("p", { className: "doux" }, "Enregistrez les photos, ouvrez le site, puis revenez ici copier chaque texte. Vous validez vous-même, depuis votre compte."), aLaMain, enLigne);
  return el("div", { className: "carte" }, el("strong", {}, `${p.nom} : prête, il reste à valider`),
    el("p", { className: "doux" }, `${p.nom} s'ouvre et vous demande de vous connecter si besoin. Photos, titre, description et prix se remplissent seuls ; vous relisez et validez.`),
    bouton(`Envoyer sur ${p.nom}`, () => {
      if (dansAppli) return envoyerSur(a, p, publication);
      // Onglet ouvert avant l'appel au serveur, sinon le téléphone le bloque
      const onglet = window.open("", "_blank");
      patienter(`Ouverture de ${p.nom}…`, async () => {
        try {
          const { url } = await api(`annonces/${a.ref}/${p.id}/lien`, {});
          if (onglet) { onglet.opener = null; onglet.location.replace(url); } else location.assign(url);
        } catch (e) { onglet?.close(); throw e; }
      });
    }, true),
    !dansAppli && el("details", {}, el("summary", {}, "Première fois : activer le remplissage"),
      el("ol", {},
        el("li", {}, "Android : installez Firefox, puis son extension Violentmonkey. iPhone : installez l'app gratuite « Userscripts », puis activez-la dans Réglages > Safari > Extensions."),
        el("li", {}, el("a", { href: "/leboncoin.user.js", target: "_blank" }, "Ouvrez ce script"), " dans ce navigateur et acceptez l'installation."),
        el("li", {}, "Revenez ici et appuyez sur « Envoyer ». Utilisez toujours ce navigateur pour vendre."))),
    el("details", {}, el("summary", {}, "Remplir à la main"),
      aLaMain),
    enLigne);
}

// ---- Démarrage ----

$("retour").addEventListener("click", accueil);

async function demarrer() {
  const acces = /^#acces=(.+)$/.exec(location.hash)?.[1];
  const retour = new URLSearchParams(location.search);
  history.replaceState(null, "", "/");
  if (acces) await api("session", { acces }).catch(e => dire(e.message));
  await accueil();
  for (const [id, nom] of [["ebay", "eBay"], ["shopify", "Shopify"]]) {
    if (retour.get(id) === "ok") dire(`Compte ${nom} connecté. Ouvrez votre annonce pour la publier.`);
    if (retour.get(id) === "echec") dire(`La connexion ${nom} n'a pas abouti. Réessayez.`);
  }
}
addEventListener("hashchange", demarrer);
demarrer();
