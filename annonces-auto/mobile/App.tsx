import * as Clipboard from "expo-clipboard";
import Constants from "expo-constants";
import { File, Paths } from "expo-file-system";
import { Asset, requestPermissionsAsync } from "expo-media-library";
import * as Coffre from "expo-secure-store";
import { shareAsync } from "expo-sharing";
import { StatusBar } from "expo-status-bar";
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, Alert, AppState, BackHandler, KeyboardAvoidingView, Dimensions, Linking, PixelRatio, Platform, Pressable, Share, StyleSheet, Text, View } from "react-native";
import { SafeAreaProvider, SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { WebView, type WebViewMessageEvent } from "react-native-webview";
import clavier, { type Textes } from "./modules/clavier";
import { html as pageEssai } from "./page-essai.json";
import { BOUTON_SITE, destination, injection, lireJeton, RELEVE } from "./regles";
import { script } from "./script-leboncoin.json";

const { serveur, remplissageLeboncoin, essai } = Constants.expoConfig!.extra as { serveur: string; remplissageLeboncoin: boolean; essai?: boolean };
/** Version d'essai : ce qui s'est passé dans l'appli, à envoyer pour corriger un problème. */
const journal: string[] = [];
const noter = (texte: string) => { if (essai) journal.push(`${new Date().toLocaleTimeString("fr-FR")} ${texte}`); };
if (essai) clavier?.suivre(true);

const envoyerJournal = () => Share.share({ message: [
  `Photo Annonce, essai ${Constants.expoConfig!.version}`, `${Platform.OS} ${Platform.Version}`,
  clavier ? `clavier : activé ${clavier.estActive()}, choisi ${clavier.estChoisi()}` : "clavier absent",
  `applis de vente : ${clavier?.partagePossible().join(", ")}`,
  "--- appli", ...journal.slice(-80), "--- clavier", clavier?.journal() || "aucun champ touché"
].join("\n") });

const VERT = "#14532d";
const DEPOT = "https://www.leboncoin.fr/deposer-une-annonce";

type Demande = { type: "copier"; texte: string } | { type: "photos"; photos: string[] } | { type: "leboncoin"; url: string; depot?: unknown }
  | { type: "lire-cle" } | { type: "cle"; cle: string } | { type: "erreur"; texte: string } | { type: "suivi"; nom: string; texte: string }
  | { type: "remplir"; nom: string; url: string; photos: string[]; textes: Textes };

async function enregistrerPhotos(photos: string[]) {
  // À partir d'Android 13, ajouter une photo à la galerie ne demande aucune permission
  if (Platform.OS === "ios" || Number(Platform.Version) < 33) {
    const { granted } = await requestPermissionsAsync(true);
    if (!granted) throw new Error("Autorisez l'ajout de photos dans les réglages du téléphone.");
  }
  // La galerie montre la plus récente d'abord : la photo principale est enregistrée en dernier
  for (const [i, donnees] of [...photos.entries()].reverse()) {
    const fichier = new File(Paths.cache, `annonce-${Date.now()}-${i + 1}.jpg`);
    fichier.write(donnees, { encoding: "base64" });
    try { await Asset.create(fichier.uri); } finally { fichier.delete(); }
  }
}

/** Attend que le vendeur ait choisi notre clavier dans la liste d'Android. */
async function clavierChoisi() {
  for (let i = 0; i < 60 && !clavier!.estChoisi(); i++) await new Promise(r => setTimeout(r, 500));
  return clavier!.estChoisi();
}

const APPLIS = [
  { site: /vinted\./, nom: "Vinted", paquets: ["fr.vinted"] },
  { site: /facebook\./, nom: "Facebook", paquets: ["com.facebook.katana", "com.facebook.lite"] }
];
/** Les textes ne s'écrivent tout seuls que dans l'application du site, pas dans un navigateur. */
function continuerSansAppli(url: string): Promise<boolean> {
  const a = APPLIS.find(x => x.site.test(url));
  const absentes = clavier!.partagePossible();
  if (!a || !a.paquets.every(p => absentes.includes(`${p} absente`))) return Promise.resolve(true);
  return new Promise(ok => Alert.alert(`L'application ${a.nom} n'est pas installée`,
    `Avec elle, les textes s'écrivent quand vous touchez les champs. Sans elle, le site s'ouvre dans le navigateur et vous appuyez sur « Titre », « Description » et « Prix » en bas du clavier.`,
    [{ text: "Navigateur", onPress: () => ok(true) },
      { text: `Installer ${a.nom}`, onPress: () => { ok(false); void Linking.openURL(`https://play.google.com/store/apps/details?id=${a.paquets[0]}`); } }],
    { cancelable: true, onDismiss: () => ok(false) }));
}

type Remplir = Extract<Demande, { type: "remplir" }>;
let dejaDemande: Remplir | undefined;
let enAttente: Remplir | undefined; // reprise automatique une fois le clavier activé

async function remplirAilleurs(d: Remplir) {
  if (!d.url.startsWith("https://")) return;
  enAttente = undefined;
  if (!clavier) return void await Linking.openURL(d.url);
  if (d !== dejaDemande && !await continuerSansAppli(d.url)) return;
  dejaDemande = d;
  clavier.definir(d.textes);
  if (!clavier.estActive()) {
    return Alert.alert("Activez le clavier Photo Annonce",
      "À faire une seule fois. Dans la liste qui s'ouvre, activez « Photo Annonce », puis revenez ici : la suite est automatique.\n\nAndroid affiche le même avertissement pour tous les claviers. Celui-ci ne lit pas ce que vous tapez et n'envoie rien.",
      [{ text: "Plus tard", style: "cancel" }, { text: "Ouvrir les réglages", onPress: () => { enAttente = d; clavier!.ouvrirReglages(); } }]);
  }
  await enregistrerPhotos(d.photos);
  if (!clavier.estChoisi()) {
    clavier.choisir();
    if (!await clavierChoisi()) throw new Error("Choisissez « Photo Annonce » dans la liste des claviers, puis réessayez.");
  }
  await Linking.openURL(d.url);
}

function Contenu() {
  const page = useRef<WebView<{}>>(null);
  const actuelle = useRef(serveur);
  const [peutReculer, setPeutReculer] = useState(false);
  const [depot, setDepot] = useState<unknown>(); // annonce en cours de dépôt sur leboncoin
  const [ouvert, setOuvert] = useState(false);
  const leboncoin = useRef<WebView<{}>>(null);
  const [bandeau, setBandeau] = useState<string[]>([]);
  const [deplie, setDeplie] = useState(false);
  const [boutonSite, setBoutonSite] = useState<{ texte: string; actif: boolean } | null>(null);
  const siteRecule = useRef(false);
  const marges = useSafeAreaInsets();
  const fermerLeboncoin = () => { setOuvert(false); setBoutonSite(null); setBandeau([]); setDeplie(false); siteRecule.current = false; };
  const aInjecter = useMemo(() => (depot ? injection(script, depot) + (essai ? RELEVE : "") : undefined), [depot]);

  useEffect(() => {
    const ecoute = AppState.addEventListener("change", etat => {
      if (etat === "active" && enAttente && clavier?.estActive()) {
        remplirAilleurs(enAttente).catch(e => Alert.alert("Action impossible", e instanceof Error ? e.message : "Réessayez."));
      }
    });
    return () => ecoute.remove();
  }, []);

  useEffect(() => {
    const retour = BackHandler.addEventListener("hardwareBackPress", () => {
      if (ouvert) {
        if (siteRecule.current) leboncoin.current?.goBack(); else fermerLeboncoin();
        return true;
      }
      if (!peutReculer) return false;
      page.current?.goBack();
      return true;
    });
    return () => retour.remove();
  }, [peutReculer, ouvert]);

  const ouvrirLeboncoin = async (url: string, depotEssai?: unknown) => {
    if (essai && depotEssai) { setDepot(depotEssai); return setOuvert(true); }
    const jeton = lireJeton(url);
    if (!jeton) return;
    if (!remplissageLeboncoin) return void Linking.openURL(DEPOT);
    const r = await fetch(`${serveur}/depot/${jeton}`);
    if (!r.ok) throw new Error("Annonce introuvable. Appuyez de nouveau sur « Envoyer ».");
    setDepot(await r.json());
    setOuvert(true);
  };

  const recevoirLeboncoin = (texte: string) => {
    if (/^(champ|rempli) /.test(texte)) noter(`leboncoin ${texte}`);
    if (texte.startsWith("panneau ")) try { setBandeau(JSON.parse(texte.slice(8)) as string[]); } catch { /* message d'une autre origine */ }
    if (texte.startsWith("bouton ")) try { setBoutonSite(JSON.parse(texte.slice(7)) as typeof boutonSite); } catch { /* idem */ }
    if (texte === "fini") { noter("leboncoin : remplissage arrêté par le vendeur"); setDepot(undefined); }
  };

  const recevoir = async ({ nativeEvent }: WebViewMessageEvent) => {
    // Seules nos pages peuvent demander une action au téléphone
    if (!essai && !nativeEvent.url.startsWith(serveur + "/")) return;
    try {
      const d = JSON.parse(nativeEvent.data) as Demande;
      noter(d.type === "erreur" ? `ERREUR page : ${d.texte}` : `demande ${d.type}${d.type === "remplir" ? " " + d.nom : ""}`);
      if (essai && d.type === "lire-cle") {
        const cle = await Coffre.getItemAsync("cle").catch(e => { noter(`ERREUR lecture de la clé : ${String(e)}`); return null; });
        noter(`clé enregistrée : ${cle ? "oui" : "non"}`);
        page.current?.injectJavaScript(`window.recevoirCle(${JSON.stringify(cle ?? "")}); true;`);
      }
      if (essai && d.type === "cle") {
        if (d.cle) await Coffre.setItemAsync("cle", d.cle); else await Coffre.deleteItemAsync("cle");
        noter(d.cle ? "clé enregistrée dans le coffre" : "clé effacée (refusée par Anthropic ou compte supprimé)");
      }
      if (d.type === "copier") await Clipboard.setStringAsync(d.texte);
      if (d.type === "photos") {
        await enregistrerPhotos(d.photos);
        Alert.alert("Photos enregistrées", "Vous les trouverez dans la galerie du téléphone.");
      }
      if (d.type === "suivi" && /^[\w-]+\.csv$/.test(d.nom)) {
        const fichier = new File(Paths.cache, d.nom);
        fichier.write(d.texte);
        await shareAsync(fichier.uri, { mimeType: "text/csv", UTI: "public.comma-separated-values-text", dialogTitle: "Exporter le suivi" });
      }
      if (d.type === "remplir") await remplirAilleurs(d);
      if (d.type === "leboncoin") await ouvrirLeboncoin(d.url, d.depot);
    } catch (e) {
      noter(`ERREUR ${String(e)}`);
      Alert.alert("Action impossible", e instanceof Error ? e.message : "Réessayez.");
    }
  };

  if (serveur.includes("A-REMPLACER")) return <Text style={s.texte}>Adresse du serveur manquante : renseignez « serveur » dans app.json.</Text>;
  return (
    <>
      {essai && (
        <View style={s.barre}>
          <Text style={s.site}>Version de test {Constants.expoConfig!.version}</Text>
          <Pressable accessibilityRole="button" style={s.fermer} onPress={() => void envoyerJournal()}><Text style={s.boutonTexte}>Envoyer le journal</Text></Pressable>
        </View>
      )}
      <WebView<{}>
        ref={page}
        source={essai ? { html: pageEssai, baseUrl: serveur + "/" } : { uri: serveur }}
        style={s.page}
        originWhitelist={["https://*", "mailto:*", "about:blank"]}
        setSupportMultipleWindows={false}
        allowsBackForwardNavigationGestures
        onNavigationStateChange={n => { actuelle.current = n.url; setPeutReculer(n.canGoBack); }}
        onShouldStartLoadWithRequest={r => {
          const ou = destination(r.url, actuelle.current, serveur);
          if (ou === "dehors") Linking.openURL(r.url).catch(() => Alert.alert("Ouverture impossible"));
          return ou === "ici";
        }}
        onMessage={recevoir}
        startInLoadingState
        renderLoading={() => <View style={s.attente}><ActivityIndicator size="large" color={VERT} /></View>}
        renderError={() => (
          <View style={s.attente}>
            <Text style={s.texte}>Pas de connexion au service.</Text>
            <Pressable accessibilityRole="button" style={s.bouton} onPress={() => page.current?.reload()}><Text style={s.boutonTexte}>Réessayer</Text></Pressable>
          </View>
        )}
      />
      {ouvert && (
        <View style={s.dessus} onLayout={e => noter(`mesures appli : ${Math.round(e.nativeEvent.layout.width)}x${Math.round(e.nativeEvent.layout.height)}, écran ${Math.round(Dimensions.get("screen").height)}, marges ${Math.round(marges.top)}/${Math.round(marges.bottom)}, taille du texte ${PixelRatio.getFontScale()}`)}>
          <View style={s.barre}>
            <Pressable accessibilityRole="button" style={s.fermer} onPress={fermerLeboncoin}><Text style={s.boutonTexte}>Retour à l'appli</Text></Pressable>
            {boutonSite ? (
              <Pressable accessibilityRole="button" accessibilityState={{ disabled: !boutonSite.actif }} disabled={!boutonSite.actif} style={[s.avancer, !boutonSite.actif && s.inactif]}
                onPress={() => { noter(`appui sur « ${boutonSite.texte} »`); leboncoin.current?.injectJavaScript(`window.__appuyerSite && window.__appuyerSite(${JSON.stringify(boutonSite.texte)}); true;`); }}>
                <Text style={s.avancerTexte}>{boutonSite.texte}</Text>
              </Pressable>
            ) : <Text style={s.site}>leboncoin.fr</Text>}
          </View>
          {depot !== undefined && bandeau.length > 0 && (
            <View style={s.bandeau}>
              <Pressable accessibilityRole="button" accessibilityState={{ expanded: deplie }} style={s.fermer} onPress={() => setDeplie(!deplie)}>
                <Text style={s.site}>{bandeau[0]} {deplie ? "▲" : "▼"}</Text>
              </Pressable>
              {deplie && <Text style={s.site}>{bandeau.slice(1).join("\n")}</Text>}
              {deplie && (
                <Pressable accessibilityRole="button" style={s.fermer} onPress={() => leboncoin.current?.injectJavaScript("window.__arreterPhotoAnnonce && window.__arreterPhotoAnnonce(); true;")}>
                  <Text style={s.boutonTexte}>Arrêter le remplissage</Text>
                </Pressable>
              )}
            </View>
          )}
          <WebView<{}>
            ref={leboncoin}
            source={{ uri: DEPOT }}
            style={s.page}
            originWhitelist={["https://*", "about:*"]}
            setSupportMultipleWindows={false}
            textZoom={100} // une police agrandie ferait se chevaucher les boutons du site
            injectedJavaScript={BOUTON_SITE + "\n" + (aInjecter ?? "")}
            onNavigationStateChange={n => { siteRecule.current = n.canGoBack; }}
            onMessage={m => recevoirLeboncoin(m.nativeEvent.data)}
          />
        </View>
      )}
    </>
  );
}

/** Laisse libres les barres du téléphone et le clavier : les boutons en bas de page restent visibles. */
function Ecran({ children }: { children: ReactNode }) {
  return (
    <KeyboardAvoidingView behavior="padding" style={s.haut}>
      <SafeAreaView style={s.haut} edges={["top", "bottom"]}>{children}</SafeAreaView>
    </KeyboardAvoidingView>
  );
}

export default function App() {
  return (
    <SafeAreaProvider>
      <Ecran>
        <StatusBar style="light" />
        <Contenu />
      </Ecran>
    </SafeAreaProvider>
  );
}

const s = StyleSheet.create({
  haut: { flex: 1, backgroundColor: VERT },
  page: { flex: 1, backgroundColor: "#f7f6f2" },
  attente: { ...StyleSheet.absoluteFill, backgroundColor: "#f7f6f2", alignItems: "center", justifyContent: "center", padding: 24 },
  texte: { fontSize: 17, color: "#1c1b18", backgroundColor: "#f7f6f2", padding: 24, textAlign: "center" },
  bouton: { backgroundColor: VERT, borderRadius: 12, paddingVertical: 14, paddingHorizontal: 24 },
  boutonTexte: { color: "#fff", fontSize: 17, fontWeight: "600" },
  barre: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 16 },
  dessus: { ...StyleSheet.absoluteFill, backgroundColor: VERT },
  avancer: { minHeight: 44, justifyContent: "center", backgroundColor: "#fff", borderRadius: 10, paddingHorizontal: 18, marginVertical: 6 },
  inactif: { opacity: 0.45 },
  avancerTexte: { color: VERT, fontSize: 17, fontWeight: "700" },
  bandeau: { paddingHorizontal: 16, paddingBottom: 4, borderTopWidth: 1, borderTopColor: "#ffffff55" },
  fermer: { minHeight: 48, justifyContent: "center" },
  site: { color: "#fff", fontSize: 15 }
});
