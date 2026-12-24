import * as Clipboard from "expo-clipboard";
import Constants from "expo-constants";
import { File, Paths } from "expo-file-system";
import { Asset, requestPermissionsAsync } from "expo-media-library";
import * as Coffre from "expo-secure-store";
import { shareAsync } from "expo-sharing";
import { StatusBar } from "expo-status-bar";
import { useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, Alert, AppState, BackHandler, Linking, Modal, Platform, Pressable, Share, StyleSheet, Text, View } from "react-native";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import { WebView, type WebViewMessageEvent } from "react-native-webview";
import clavier, { type Textes } from "./modules/clavier";
import { html as pageEssai } from "./page-essai.json";
import { destination, injection, lireJeton, RELEVE } from "./regles";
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

type Remplir = Extract<Demande, { type: "remplir" }>;
let enAttente: Remplir | undefined; // reprise automatique une fois le clavier activé

async function remplirAilleurs(d: Remplir) {
  if (!d.url.startsWith("https://")) return;
  enAttente = undefined;
  if (!clavier) return void await Linking.openURL(d.url);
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
      if (!peutReculer) return false;
      page.current?.goBack();
      return true;
    });
    return () => retour.remove();
  }, [peutReculer]);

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
          <Text style={s.site}>Version de test</Text>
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
      <Modal visible={ouvert} animationType="slide" onRequestClose={() => setOuvert(false)}>
        <SafeAreaProvider>
          <SafeAreaView style={s.haut} edges={["top"]}>
            <View style={s.barre}>
              <Pressable accessibilityRole="button" style={s.fermer} onPress={() => setOuvert(false)}><Text style={s.boutonTexte}>Retour à l'appli</Text></Pressable>
              <Text style={s.site}>leboncoin.fr</Text>
            </View>
            {ouvert && (
              <WebView<{}>
                source={{ uri: DEPOT }}
                style={s.page}
                originWhitelist={["https://*", "about:*"]}
                setSupportMultipleWindows={false}
                injectedJavaScript={aInjecter}
                onMessage={m => { if (/^(champ|rempli) /.test(m.nativeEvent.data)) noter(`leboncoin ${m.nativeEvent.data}`); if (m.nativeEvent.data === "fini") { noter("leboncoin : remplissage arrêté par le vendeur"); setDepot(undefined); } }}
              />
            )}
          </SafeAreaView>
        </SafeAreaProvider>
      </Modal>
    </>
  );
}

export default function App() {
  return (
    <SafeAreaProvider>
      <SafeAreaView style={s.haut} edges={["top"]}>
        <StatusBar style="light" />
        <Contenu />
      </SafeAreaView>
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
  fermer: { minHeight: 48, justifyContent: "center" },
  site: { color: "#fff", fontSize: 15 }
});
