// Met à jour la table `produits` d'un site Lovable Cloud à partir de la liste à jour des produits.
// - produits nouveaux / modifiés : upsert
// - produits disparus chez le fournisseur : actif = false (masqués, jamais supprimés)

const enc = encodeURIComponent;

export async function syncSite(site, produits, log = console.log) {
  const base = `${site.url}/rest/v1/produits`;
  const headers = {
    apikey: site.cle,
    Authorization: `Bearer ${site.cle}`,
    "Content-Type": "application/json",
    "x-import-key": site.cleImport,
  };
  const req = async (url, opts = {}) => {
    const res = await fetch(url, { ...opts, headers: { ...headers, ...(opts.headers || {}) } });
    if (!res.ok) throw new Error(`HTTP ${res.status} ${url.split("?")[0]} : ${(await res.text()).slice(0, 300)}`);
    return res;
  };

  // état actuel du site (la clé d'import donne aussi accès aux produits masqués)
  const avant = new Map();
  for (let from = 0; ; from += 1000) {
    const res = await req(`${base}?select=id,prix,nom,categorie,actif&order=id`, { headers: { Range: `${from}-${from + 999}` } });
    const rows = await res.json();
    rows.forEach((r) => avant.set(r.id, r));
    if (rows.length < 1000) break;
  }

  let nouveaux = 0, prixModifies = 0, reactives = 0;
  for (const p of produits) {
    const a = avant.get(p.id);
    if (!a) nouveaux++;
    else {
      if (Number(a.prix) !== Number(p.prix)) prixModifies++;
      if (!a.actif) reactives++;
    }
  }

  for (let i = 0; i < produits.length; i += 200) {
    await req(`${base}?on_conflict=id`, {
      method: "POST",
      headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
      body: JSON.stringify(produits.slice(i, i + 200)),
    });
  }

  const ids = new Set(produits.map((p) => p.id));
  let aMasquer = [...avant.values()].filter((r) => r.actif && !ids.has(r.id)).map((r) => r.id);
  // garde-fou : si le fournisseur renvoie une liste vide ou presque, on ne masque rien
  if (aMasquer.length && produits.length < avant.size * 0.5) {
    log(`  ⚠ ${aMasquer.length} produits auraient été masqués mais la liste reçue semble incomplète (${produits.length}/${avant.size}) : rien n'est masqué.`);
    aMasquer = [];
  } else {
    for (let i = 0; i < aMasquer.length; i += 100) {
      const lot = aMasquer.slice(i, i + 100).map((id) => `"${String(id).replace(/"/g, '\\"')}"`).join(",");
      await req(`${base}?id=in.(${enc(lot)})`, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ actif: false }) });
    }
  }
  return { total: produits.length, nouveaux, prixModifies, reactives, masques: aMasquer.length };
}
