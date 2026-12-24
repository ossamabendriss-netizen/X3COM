// Tableau de suivi des annonces, au format CSV lu par Excel, Google Sheets et LibreOffice.
const STATUTS = { en_ligne: "En ligne", a_deposer: "À valider sur le site", retiree: "Retirée" };
const jour = date => date ? new Date(date).toLocaleDateString("fr-FR") : "";
const nombre = n => n === undefined ? "" : String(n).replace(".", ",");

/** Un titre commençant par = + - @ serait lu comme une formule par le tableur. */
const cellule = v => {
  const t = String(v ?? "");
  return `"${(/^[=+\-@\t\r]/.test(t) ? "'" + t : t).replaceAll('"', '""')}"`;
};

/** Une ligne par article et par site. */
export function tableauSuivi({ annonces, plateformes, etats }) {
  const lignes = [["Article", "Prix demandé (€)", "État", "Créé le", "Site", "Statut", "Depuis le", "Lien", "Vendu"]];
  for (const a of annonces) {
    const debut = [a.titre ?? "Brouillon", nombre(a.prix), etats[a.etat] ?? "", jour(a.creeeLe)];
    const sites = Object.entries(a.publications);
    for (const [id, p] of sites.length ? sites : [["", null]]) {
      lignes.push([...debut, plateformes.find(x => x.id === id)?.nom ?? id, p ? STATUTS[p.statut] : "Pas encore publiée", jour(p?.date), p?.statut === "en_ligne" ? p.url : "", a.vendue ? "Oui" : "Non"]);
    }
  }
  return "\uFEFF" + lignes.map(l => l.map(cellule).join(";")).join("\r\n") + "\r\n";
}

/** Résumé affiché sur l'accueil. */
export function resumeSuivi(annonces) {
  const compter = (n, un, plusieurs) => n > 0 && `${n} ${n > 1 ? plusieurs : un}`;
  const actives = annonces.filter(a => !a.vendue);
  const aStatut = (a, s) => Object.values(a.publications).some(p => p.statut === s);
  return [compter(actives.filter(a => aStatut(a, "en_ligne")).length, "en ligne", "en ligne"),
    compter(actives.filter(a => aStatut(a, "a_deposer")).length, "à valider", "à valider"),
    compter(annonces.length - actives.length, "vendu", "vendus")].filter(Boolean).join(" · ");
}
