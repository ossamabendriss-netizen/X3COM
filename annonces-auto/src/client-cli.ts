import { lireConfig } from "./config.js";
import { Stockage } from "./stockage.js";

const id = process.argv[2];
if (!id) {
  console.error("Usage : npm run client -- <identifiant>   (ex. npm run client -- karim)");
  process.exit(1);
}
const config = lireConfig();
try {
  const acces = await new Stockage(config.donnees).donnerAcces(id);
  // Après le # : le jeton ne part ni dans les journaux du serveur ni dans l'en-tête Referer
  console.log(`Lien d'accès personnel de « ${id} », à ouvrir sur son téléphone (l'ancien lien ne marche plus) :\n${config.baseUrl}/#acces=${acces}`);
} catch (e) {
  console.error((e as Error).message);
  process.exit(1);
}
