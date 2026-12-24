// Réunit les pages de l'appli et le serveur local en un seul document, pour la version de test.
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const chemin = (f: string) => fileURLToPath(new URL(f, import.meta.url));
const lire = (f: string) => readFileSync(chemin(f), "utf8");

export async function pageEssai(): Promise<string> {
  const { outputFiles } = await build({
    entryPoints: [chemin("essai/serveur-local.ts")], absWorkingDir: chemin(".."), bundle: true, minify: true, write: false,
    platform: "browser", format: "iife", target: "chrome100", legalComments: "none", charset: "utf8", tsconfigRaw: "{}"
  });
  const enScript = (js: string) => js.replaceAll("</script", "<\\/script");
  return lire("../public/index.html")
    .replace(/<link rel="(manifest|icon)"[^>]*>\n/g, "")
    .replace(/<link rel="stylesheet"[^>]*>/, () => `<style>${lire("../public/style.css")}</style>`)
    .replace(/<script type="module"[^>]*><\/script>/, () =>
      `<script>${enScript(outputFiles[0]!.text)}</script>\n<script type="module">${enScript(lire("../public/app.js"))}</script>`);
}

if (process.argv[1]?.endsWith("generer-essai.ts")) {
  pageEssai().then(html => writeFileSync(chemin("page-essai.json"), JSON.stringify({ html }) + "\n"));
}
