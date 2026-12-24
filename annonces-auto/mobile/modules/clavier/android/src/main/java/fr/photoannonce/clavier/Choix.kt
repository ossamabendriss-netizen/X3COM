package fr.photoannonce.clavier

import android.text.InputType
import android.view.inputmethod.EditorInfo

/** Applications de vente où un champ touché se remplit sans appuyer sur une touche. */
internal val APPLIS_DE_VENTE = setOf("fr.vinted", "com.facebook.katana")
private val HORS_SUJET = Regex("recherch|search|comment|messag|répon|marque|brand|mail|passe|password|code|adresse|téléphone", RegexOption.IGNORE_CASE)
private val INDICES = listOf(
  "description" to Regex("descri|décri", RegexOption.IGNORE_CASE),
  "titre" to Regex("titre|title", RegexOption.IGNORE_CASE),
  "prix" to Regex("prix|price|€", RegexOption.IGNORE_CASE)
)

/** Texte à écrire dans le champ que le vendeur vient de toucher, ou null s'il n'y a pas de réponse sûre. */
internal fun texteAttendu(appli: String?, type: Int, options: Int, indice: String, dejaEcrits: Set<String>): String? {
  if (appli !in APPLIS_DE_VENTE || HORS_SUJET.containsMatchIn(indice)) return null
  val action = options and EditorInfo.IME_MASK_ACTION
  if (action == EditorInfo.IME_ACTION_SEARCH || action == EditorInfo.IME_ACTION_SEND) return null
  val trouve = INDICES.firstOrNull { (_, motif) -> motif.containsMatchIn(indice) }?.first ?: when (type and InputType.TYPE_MASK_CLASS) {
    InputType.TYPE_CLASS_NUMBER -> if (type and InputType.TYPE_MASK_VARIATION == 0) "prix" else null
    InputType.TYPE_CLASS_TEXT -> when {
      type and InputType.TYPE_MASK_VARIATION !in setOf(InputType.TYPE_TEXT_VARIATION_NORMAL, InputType.TYPE_TEXT_VARIATION_LONG_MESSAGE) -> null
      type and InputType.TYPE_TEXT_FLAG_MULTI_LINE != 0 -> "description"
      else -> "titre"
    }
    else -> null
  }
  return trouve?.takeIf { it !in dejaEcrits }
}
