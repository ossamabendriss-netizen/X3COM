import type { Comparable } from "./ia.js";

export interface PrixMarche { prix: number; min: number; max: number; sources: Comparable[] }

/** En dessous de trois offres, on ne peut pas parler de prix du marché. */
export function calculerPrix(trouves: Comparable[]): PrixMarche | null {
  const sources = [...new Map(trouves.map(c => [c.url, c])).values()].sort((a, b) => a.prix - b.prix);
  if (sources.length < 3) return null;
  const m = sources.length / 2;
  const mediane = (sources[Math.ceil(m) - 1]!.prix + sources[Math.floor(m)]!.prix) / 2;
  const prix = mediane >= 10 ? Math.round(mediane) : Math.max(0.5, Math.round(mediane * 2) / 2);
  return { prix, min: sources[0]!.prix, max: sources.at(-1)!.prix, sources };
}
