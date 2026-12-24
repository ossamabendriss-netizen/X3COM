// Copie le script leboncoin dans l'appli : Apple interdit de télécharger du code après la validation.
import { readFileSync, writeFileSync } from "node:fs";
const lire = f => readFileSync(new URL(f, import.meta.url), "utf8");
const script = lire("../navigateur/leboncoin.user.js").replace(/^[\s\S]*?\/\/ ==\/UserScript==\s*/, "");
writeFileSync(new URL("script-leboncoin.json", import.meta.url), JSON.stringify({ script }) + "\n");
