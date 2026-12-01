#!/usr/bin/env node
// Importe (ou met à jour) un catalogue compact dans la table `produits` d'un site Lovable Cloud.
// Usage : SITE_URL=https://xxx.lovable.cloud SITE_KEY=sb_publishable_... IMPORT_KEY=... node importer-site.mjs catalogue.json
// IMPORT_KEY doit exister dans la table import_cles du site (illisible côté public).
import fs from "node:fs";

const { SITE_URL, SITE_KEY, IMPORT_KEY } = process.env;
if (!SITE_URL || !SITE_KEY || !IMPORT_KEY) throw new Error("SITE_URL, SITE_KEY et IMPORT_KEY sont requis");
const data = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));

const rows = data.map((p) => ({
  id: String(p.id),
  ref: p.ref ?? null,
  nom: p.nom,
  categorie: p.categorie || "Autres",
  prix: p.prix ?? null,
  photos: p.photos || [],
  description: p.description ?? null,
  dimensions: p.dimensions ?? null,
  actif: true,
}));

const headers = {
  apikey: SITE_KEY,
  Authorization: `Bearer ${SITE_KEY}`,
  "Content-Type": "application/json",
  Prefer: "resolution=merge-duplicates,return=minimal",
  "x-import-key": IMPORT_KEY,
};

let ok = 0;
for (let i = 0; i < rows.length; i += 200) {
  const lot = rows.slice(i, i + 200);
  const res = await fetch(`${SITE_URL}/rest/v1/produits?on_conflict=id`, { method: "POST", headers, body: JSON.stringify(lot) });
  if (!res.ok) throw new Error(`Lot ${i}: HTTP ${res.status} ${await res.text()}`);
  ok += lot.length;
  process.stdout.write(`\r${ok}/${rows.length}`);
}
console.log("\nImport terminé.");
