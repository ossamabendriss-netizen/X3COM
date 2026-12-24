import { creerApp } from "./app.js";
import { lireConfig } from "./config.js";
import { IAClaude } from "./ia.js";
import { Service } from "./service.js";

const config = lireConfig();
creerApp(new Service(config, new IAClaude()), config).listen(config.port, () => {
  console.log(`Appli prête : ${config.baseUrl} (eBay : ${config.ebay.production ? "PRODUCTION, vraies annonces" : "sandbox, essais"})`);
});
