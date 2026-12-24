package fr.photoannonce.clavier

import android.content.Context
import android.graphics.Color
import android.graphics.drawable.GradientDrawable
import android.inputmethodservice.InputMethodService
import android.os.Build
import android.view.Gravity
import android.view.View
import android.view.inputmethod.EditorInfo
import android.view.inputmethod.InputMethodManager
import android.widget.Button
import android.widget.LinearLayout
import android.widget.TextView

private const val DUREE = 15 * 60_000L

/**
 * Clavier qui écrit le titre, la description ou le prix de l'annonce dans le champ que le vendeur touche,
 * puis passe au champ suivant si le site le propose.
 * Il vérifie seulement que le champ est vide, n'en garde rien et n'envoie rien.
 */
class ServiceClavier : InputMethodService() {
  private fun dp(n: Int) = (n * resources.displayMetrics.density).toInt()

  private fun touche(nom: String, principale: Boolean, action: () -> Unit) = Button(this).apply {
    text = nom
    isAllCaps = false
    textSize = 16f
    minHeight = dp(52)
    setTextColor(if (principale) Color.WHITE else VERT)
    stateListAnimator = null
    background = GradientDrawable().apply {
      cornerRadius = dp(10).toFloat()
      setColor(if (principale) VERT else Color.WHITE)
      setStroke(dp(1), VERT)
    }
    setOnClickListener { action() }
  }

  private fun rangee(vararg touches: View) = LinearLayout(this).apply {
    for (t in touches) {
      addView(t, LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f).apply { setMargins(dp(4), dp(4), dp(4), dp(4)) })
    }
  }

  private val memoire
    get() = getSharedPreferences(TEXTES, Context.MODE_PRIVATE)

  private fun ecrire(cle: String) {
    val texte = memoire.getString(cle, "").orEmpty()
    if (texte.isEmpty() || currentInputConnection?.commitText(texte, 1) != true) return
    memoire.edit().putStringSet(ECRITS, memoire.getStringSet(ECRITS, emptySet()).orEmpty() + cle).apply()
  }

  /** Le vendeur vient de toucher un champ : s'il est vide et reconnu, le texte s'écrit, une seule fois par annonce. */
  override fun onStartInputView(champ: EditorInfo, reprise: Boolean) {
    super.onStartInputView(champ, reprise)
    if (reprise || System.currentTimeMillis() - memoire.getLong(ENVOI, 0) > DUREE) return
    val indice = "${champ.hintText ?: ""} ${champ.label ?: ""}"
    val cle = texteAttendu(champ.packageName, champ.inputType, champ.imeOptions, indice, memoire.getStringSet(ECRITS, emptySet()).orEmpty())
    // Sans réponse du champ, on ne sait pas s'il est vide : on n'écrit pas
    val vide = currentInputConnection?.run { getTextBeforeCursor(1, 0)?.isEmpty() == true && getTextAfterCursor(1, 0)?.isEmpty() == true }
    noter(champ, indice, cle, vide)
    if (cle != null && vide == true) {
      ecrire(cle)
      // Même effet que la touche « Suivant » : le champ suivant se remplit à son tour. Jamais « Valider » ni « Envoyer ».
      if (champ.imeOptions and EditorInfo.IME_MASK_ACTION == EditorInfo.IME_ACTION_NEXT) {
        currentInputConnection?.performEditorAction(EditorInfo.IME_ACTION_NEXT)
      }
    } else if (cle == null && memoire.getStringSet(ECRITS, emptySet()).orEmpty().size == CHAMPS.size && Build.VERSION.SDK_INT >= 28) {
      switchToPreviousInputMethod() // tout est écrit : le vendeur retrouve son clavier
    }
  }

  /** Version d'essai seulement : décrit le champ, jamais ce qu'il contient. */
  private fun noter(champ: EditorInfo, indice: String, cle: String?, vide: Boolean?) {
    if (!memoire.getBoolean(SUIVI, false)) return
    val ligne = "${champ.packageName} type=0x${champ.inputType.toString(16)} options=0x${champ.imeOptions.toString(16)} indice=\"${indice.trim()}\" choix=$cle vide=$vide"
    val lignes = memoire.getString(JOURNAL, "").orEmpty().lines().filter { it.isNotEmpty() }.takeLast(39) + ligne
    memoire.edit().putString(JOURNAL, lignes.joinToString("\n")).apply()
  }

  private fun effacer() {
    currentInputConnection?.run {
      performContextMenuAction(android.R.id.selectAll)
      commitText("", 1)
    }
  }

  private fun autreClavier() {
    if (Build.VERSION.SDK_INT >= 28 && switchToPreviousInputMethod()) return
    (getSystemService(Context.INPUT_METHOD_SERVICE) as InputMethodManager).showInputMethodPicker()
  }

  // Le champ du site reste visible, même téléphone à l'horizontale
  override fun onEvaluateFullscreenMode() = false

  override fun onCreateInputView(): View = LinearLayout(this).apply {
    orientation = LinearLayout.VERTICAL
    setBackgroundColor(Color.rgb(247, 246, 242))
    setPadding(dp(8), dp(8), dp(8), dp(8))
    addView(TextView(context).apply {
      text = "Touchez un champ : il se remplit. Sinon, choisissez ici."
      gravity = Gravity.CENTER
      setTextColor(Color.rgb(28, 27, 24))
    })
    addView(rangee(*CHAMPS.map { (cle, nom) -> touche(nom, true) { ecrire(cle) } }.toTypedArray()))
    addView(rangee(
      touche("Effacer le champ", false) { effacer() },
      touche("Clavier habituel", false) { autreClavier() }
    ))
    // Barre de navigation d'Android : depuis Android 15, le clavier s'étend dessous
    setOnApplyWindowInsetsListener { vue, marges ->
      @Suppress("DEPRECATION")
      vue.setPadding(dp(8), dp(8), dp(8), dp(8) + marges.systemWindowInsetBottom)
      marges
    }
  }

  private companion object {
    val VERT = Color.rgb(20, 83, 45)
  }
}
