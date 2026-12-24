// ==UserScript==
// @name         Photo → Annonce : remplissage leboncoin
// @namespace    __BASE_URL__
// @version      1.1.0
// @description  Remplit le formulaire de dépôt leboncoin avec l'annonce préparée. Vous relisez et validez.
// @match        https://*.leboncoin.fr/*
// @noframes
// @run-at       document-start
// @grant        GM.xmlHttpRequest
// @grant        GM.getValue
// @grant        GM.setValue
// @grant        GM.deleteValue
// @connect      __HOTE__
// @downloadURL  __BASE_URL__/leboncoin.user.js
// ==/UserScript==

/*
 * Ce script agit dans le navigateur du vendeur, sur son propre compte. Il ne lit ni ne
 * transmet aucun mot de passe, et ne contourne aucune vérification : si leboncoin en demande une,
 * c'est au vendeur d'y répondre. Il choisit l'état et le lieu dans les listes, mais n'appuie
 * jamais sur « Continuer » ni sur « Déposer ».
 */
(async () => {
  "use strict";
  const SERVEUR = "__BASE_URL__";
  const DUREE = 60 * 60 * 1000;

  // Jeton mis de côté avant tout : si le site redirige vers la connexion pendant le
  // téléchargement, la page suivante le reprend
  const recu = /^#photo-annonce=([\w-]{20,})$/.exec(location.hash)?.[1];
  if (recu) {
    history.replaceState(null, "", location.pathname + location.search);
    await GM.setValue("jeton", { valeur: recu, expire: Date.now() + 10 * 60 * 1000 });
    await GM.deleteValue("depot");
  }
  const jeton = await GM.getValue("jeton");
  if (jeton && jeton.expire < Date.now()) await GM.deleteValue("jeton");
  else if (jeton) {
    try {
      await GM.setValue("depot", { ...(await telecharger(jeton.valeur)), expire: Date.now() + DUREE });
      await GM.deleteValue("jeton");
    } catch (e) {
      // Panne réseau ou page quittée : le jeton reste, la page suivante réessaie
      if (e.definitif) await GM.deleteValue("jeton");
      await pret();
      panneau([e.message], () => {});
      return;
    }
  }
  const depot = await GM.getValue("depot");
  if (!depot) return;
  if (depot.expire < Date.now()) { await GM.deleteValue("depot"); return; }
  await pret();

  const CHAMPS = [
    { nom: "titre", motif: /\b(titre|subject|title)\b/i, valeur: depot.titre },
    { nom: "description", motif: /\b(description|body)\b/i, valeur: depot.description },
    { nom: "prix", motif: /\b(prix|price)\b/i, valeur: String(depot.prix).replace(".", ",") }
  ];
  const lieu = [depot.codePostal, depot.ville].filter(Boolean).join(" ");
  // Libellés de leboncoin ; entre deux, le moins flatteur
  const ETATS = {
    "Neuf": ["etat neuf", "neuf"], "Comme neuf": ["tres bon etat"], "Très bon état": ["tres bon etat"], "Bon état": ["bon etat"],
    "État satisfaisant": ["etat satisfaisant", "satisfaisant"], "Pour pièces / ne fonctionne pas": ["pour pieces", "pour pieces ou a reparer"]
  };
  const TOUS_ETATS = Object.values(ETATS).flat();
  let essaisLieu = 0;
  const faits = new Set();
  let arrete = false;
  const vue = panneau([], async () => { arrete = true; await GM.deleteValue("depot"); });

  while (!arrete) {
    if (/deposer-une-annonce/.test(location.pathname)) {
      vue.visible(true);
      for (const c of CHAMPS) {
        if (faits.has(c.nom)) continue;
        const e = trouver(c.motif);
        if (!e) continue;
        if (!e.value) ecrire(e, c.valeur); // ce que le vendeur a saisi n'est jamais écrasé
        faits.add(c.nom);
      }
      if (!faits.has("photos") && deposerPhotos()) faits.add("photos");
      if (!faits.has("état") && choisirEtat()) faits.add("état");
      if (!faits.has("lieu") && choisirLieu()) faits.add("lieu");
      const tous = ["photos", ...CHAMPS.map(c => c.nom), "état", "lieu"];
      const reste = tous.filter(n => !faits.has(n));
      vue.ecrire([
        faits.size ? `Rempli : ${[...faits].join(", ")}.` : "Annonce prête. Avancez dans le formulaire.",
        reste.length ? `À venir : ${reste.join(", ")}.` : "Tout est rempli.",
        `État : ${depot.etat}. Lieu : ${lieu}.`,
        "À vous : catégorie, puis relire et valider."
      ]);
    } else {
      vue.visible(false); // page de connexion ou autre : ne rien faire
    }
    await new Promise(ok => setTimeout(ok, 700));
  }

  function telecharger(j) {
    return new Promise((ok, ko) => GM.xmlHttpRequest({
      method: "GET", url: `${SERVEUR}/depot/${j}`, timeout: 60000,
      onload: r => {
        if (r.status !== 200) return ko(Object.assign(new Error("Ce lien a expiré. Retournez dans l'appli et appuyez de nouveau sur « Envoyer »."), { definitif: true }));
        try { ok(JSON.parse(r.responseText)); } catch { ko(new Error("Réponse illisible du serveur.")); }
      },
      onerror: () => ko(new Error("Serveur de l'appli injoignable.")),
      ontimeout: () => ko(new Error("Le serveur de l'appli met trop de temps à répondre."))
    }));
  }

  function pret() {
    return document.readyState === "loading" ? new Promise(ok => document.addEventListener("DOMContentLoaded", ok, { once: true })) : undefined;
  }

  function simplifier(t) { return (t ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ").trim(); }
  function visible(e) { return e.getClientRects().length > 0 && !e.closest("header, [role=search], #photo-annonce"); }
  function etiquette(e) {
    const liees = (e.getAttribute("aria-labelledby") ?? "").split(" ").map(id => id && document.getElementById(id)?.textContent);
    return simplifier([e.name, e.id, e.placeholder, e.getAttribute("aria-label"), ...liees, ...[...(e.labels ?? [])].map(l => l.textContent)].join(" ").replace(/[_-]/g, " "));
  }
  function appuyer(e) {
    for (const t of ["pointerdown", "mousedown", "pointerup", "mouseup"]) e.dispatchEvent(new MouseEvent(t, { bubbles: true, cancelable: true }));
    e.click();
  }
  function options() { return [...document.querySelectorAll("[role=option], [role=listbox] li")].filter(visible); }

  /** Choisit l'état de l'annonce ; un choix déjà fait par le vendeur est gardé. */
  function choisirEtat() {
    const voulus = ETATS[depot.etat] ?? [];
    const estVoulu = t => voulus.includes(simplifier(t));
    for (const s of document.querySelectorAll("select")) {
      const o = [...s.options].find(x => estVoulu(x.textContent));
      if (!o || !visible(s)) continue;
      if (!TOUS_ETATS.includes(simplifier(s.selectedOptions[0]?.textContent))) {
        Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value").set.call(s, o.value);
        for (const t of ["input", "change"]) s.dispatchEvent(new Event(t, { bubbles: true }));
      }
      return true;
    }
    const texte = r => r.labels?.[0]?.textContent || r.getAttribute("aria-label") || r.textContent;
    const radios = [...document.querySelectorAll("input[type=radio], [role=radio]")].filter(r => TOUS_ETATS.includes(simplifier(texte(r))));
    const radio = radios.find(r => estVoulu(texte(r)));
    if (radio) {
      if (!radios.some(r => r.checked || r.getAttribute("aria-checked") === "true")) radio.click();
      return true;
    }
    const ouverte = options().find(o => estVoulu(o.textContent));
    if (ouverte) { appuyer(ouverte); return true; }
    const liste = [...document.querySelectorAll("[role=combobox], button[aria-haspopup=listbox]")].find(e => visible(e) && /\b(etat|condition)\b/.test(etiquette(e)));
    if (!liste) return false;
    if (TOUS_ETATS.includes(simplifier(liste.value || liste.textContent))) return true;
    if (liste.getAttribute("aria-expanded") !== "true") appuyer(liste);
    return false; // la liste s'ouvre, le choix se fait au passage suivant
  }

  /** Écrit le lieu, puis prend la proposition du site si une seule correspond. */
  function choisirLieu() {
    const e = [...document.querySelectorAll("input")].find(x => ["text", "search"].includes(x.type) && !x.disabled && !x.readOnly && visible(x)
      && /\b(localisation|location|adresse|address|ville|city|code postal|zipcode)\b/.test(etiquette(x)) && !/mail/.test(etiquette(x)));
    if (!e) return false;
    if (essaisLieu === 0) {
      if (e.value) return true; // déjà rempli, par le vendeur ou par son compte
      e.focus();
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(e, lieu);
      e.dispatchEvent(new Event("input", { bubbles: true }));
    }
    const possibles = options().filter(o => o.textContent.includes(depot.codePostal) && (!depot.ville || simplifier(o.textContent).includes(simplifier(depot.ville))));
    if (possibles.length === 1) { appuyer(possibles[0]); return true; }
    return ++essaisLieu > 15; // environ 10 s : au vendeur de choisir
  }

  /** Champ visible correspondant au motif, repéré par son nom ou son étiquette. */
  function trouver(motif) {
    for (const e of document.querySelectorAll("input, textarea")) {
      if (e.tagName === "INPUT" && !["text", "number", "tel"].includes(e.type)) continue;
      if (e.disabled || e.readOnly || e.getClientRects().length === 0) continue;
      const indices = [e.name, e.id, e.placeholder, e.getAttribute("aria-label"), ...[...(e.labels ?? [])].map(l => l.textContent)].join(" ").replace(/[_-]/g, " ");
      if (/recherche|search/i.test(indices) || e.closest("header, [role=search]")) continue;
      if (motif.test(indices)) return e;
    }
    return undefined;
  }

  /** Saisie vue par le site comme une frappe au clavier. */
  function ecrire(e, valeur) {
    const proto = e.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, "value").set.call(e, valeur);
    for (const t of ["input", "change", "blur"]) e.dispatchEvent(new Event(t, { bubbles: true }));
  }

  function deposerPhotos() {
    const e = [...document.querySelectorAll("input[type=file]")].find(x => !x.disabled && (!x.accept || /image|jpe?g|png/i.test(x.accept)));
    if (!e) return false;
    if (e.files.length) return true;
    const transfert = new DataTransfer();
    for (const p of e.multiple ? depot.photos : depot.photos.slice(0, 1)) {
      transfert.items.add(new File([Uint8Array.from(atob(p.donnees), c => c.charCodeAt(0))], p.nom, { type: p.type }));
    }
    e.files = transfert.files;
    for (const t of ["input", "change"]) e.dispatchEvent(new Event(t, { bubbles: true }));
    return true;
  }

  function panneau(lignes, arreter) {
    const hote = document.createElement("div");
    hote.id = "photo-annonce";
    hote.style.cssText = "position:fixed;left:8px;right:8px;top:8px;z-index:2147483647;max-width:520px;margin:auto;pointer-events:none";
    const boite = document.createElement("div");
    boite.style.cssText = "background:#14532d;color:#fff;font:15px/1.4 system-ui,sans-serif;padding:12px 14px;border-radius:12px;box-shadow:0 4px 16px #0005";
    const texte = document.createElement("div");
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = "Fermer";
    b.style.cssText = "margin-top:8px;padding:8px 14px;min-height:40px;border:1px solid #fff;border-radius:8px;background:none;color:#fff;font:inherit;pointer-events:auto";
    b.addEventListener("click", () => { hote.remove(); decaler(); arreter(); });
    boite.append(texte, b);
    hote.attachShadow({ mode: "open" }).append(boite);
    document.body.append(hote);
    // La page est décalée vers le bas : le panneau ne cache ni champ ni bouton du site
    const marge = document.body.style.paddingTop;
    const decaler = () => { document.body.style.paddingTop = hote.offsetHeight ? `${hote.offsetHeight + 16}px` : marge; };
    const ecrireLignes = l => { const t = l.join("\n"); if (texte.textContent !== t) { texte.textContent = t; decaler(); } };
    texte.style.whiteSpace = "pre-line";
    ecrireLignes(lignes);
    return { ecrire: ecrireLignes, visible: v => { hote.style.display = v ? "" : "none"; decaler(); } };
  }
})();
