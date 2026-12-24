import type { Config } from "./config.js";

const texte = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** Page exigée par l'App Store et Google Play. À faire relire si le service change. */
export function pageConfidentialite({ editeur }: Config): string {
  return `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Confidentialité - Photo Annonce</title><link rel="stylesheet" href="/style.css"></head><body><main>
<h2>Confidentialité</h2>
<p>Responsable : ${texte(editeur.nom || "non renseigné")}. Contact : ${texte(editeur.contact || "non renseigné")}.</p>
<h3>Ce que nous conservons</h3>
<p>Vos photos (sans leur position GPS), les textes et prix de vos annonces, votre code postal, vos réponses aux questions des plateformes et, si vous connectez eBay ou Shopify, l'autorisation donnée par ce site. Nous ne recevons jamais vos mots de passe. Pas de publicité, pas de suivi, pas de revente de données.</p>
<h3>À qui ces données sont envoyées</h3>
<ul><li><strong>Anthropic (IA Claude, États-Unis)</strong>, seulement si vous l'acceptez dans l'appli : photos, précisions et textes de l'annonce, pour la rédiger et chercher le prix du marché sur le web. Anthropic peut les conserver 30 jours.</li>
<li><strong>eBay</strong>, quand vous y publiez : photos, textes, prix et code postal.</li>
<li><strong>Shopify</strong>, quand vous y publiez : photos, textes et prix, vers votre boutique.</li>
<li><strong>Les autres sites</strong> : vous y déposez l'annonce vous-même, depuis votre compte.</li></ul>
<h3>Durée et suppression</h3>
<p>Vos données sont gardées tant que votre compte existe. Pour tout effacer : appli, bas de l'accueil, « Supprimer mon compte ». L'effacement est immédiat. Sans accès à l'appli, écrivez au contact ci-dessus. Les annonces déjà en ligne sur d'autres sites sont à retirer sur ces sites.</p>
<h3>Vos droits</h3>
<p>Vous pouvez demander l'accès, la correction ou l'effacement de vos données au contact ci-dessus, et saisir la CNIL (cnil.fr).</p>
</main></body></html>`;
}
