package fr.photoannonce.clavier

import android.content.Context
import android.content.Intent
import android.os.Build
import android.provider.Settings
import android.view.inputmethod.InputMethodManager
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

internal const val TEXTES = "clavier-annonce"
internal const val ECRITS = "ecrits"
internal const val ENVOI = "envoi"
internal const val SUIVI = "suivi"
internal const val JOURNAL = "journal"
internal val CHAMPS = listOf("titre" to "Titre", "description" to "Description", "prix" to "Prix")

class ModuleClavier : Module() {
  private val contexte: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()
  private val claviers
    get() = contexte.getSystemService(Context.INPUT_METHOD_SERVICE) as InputMethodManager

  private fun estChoisi(): Boolean {
    val actuel = if (Build.VERSION.SDK_INT >= 34) {
      claviers.currentInputMethodInfo?.packageName
    } else {
      Settings.Secure.getString(contexte.contentResolver, Settings.Secure.DEFAULT_INPUT_METHOD)?.substringBefore('/')
    }
    return actuel == contexte.packageName
  }

  override fun definition() = ModuleDefinition {
    Name("ClavierAnnonce")

    Function("definir") { textes: Map<String, String> ->
      val edition = contexte.getSharedPreferences(TEXTES, Context.MODE_PRIVATE).edit()
      for ((cle, _) in CHAMPS) edition.putString(cle, textes[cle].orEmpty())
      // Nouvelle annonce : chaque texte pourra de nouveau s'écrire seul une fois
      edition.putStringSet(ECRITS, emptySet()).putLong(ENVOI, System.currentTimeMillis()).apply()
    }
    Function("suivre") { actif: Boolean ->
      contexte.getSharedPreferences(TEXTES, Context.MODE_PRIVATE).edit().putBoolean(SUIVI, actif).apply()
    }
    Function("journal") { contexte.getSharedPreferences(TEXTES, Context.MODE_PRIVATE).getString(JOURNAL, "") }
    Function("partagePossible") {
      (APPLIS_DE_VENTE + "com.facebook.lite").map { appli ->
        val gestion = contexte.packageManager
        if (gestion.getLaunchIntentForPackage(appli) == null) return@map "$appli absente"
        val partages = listOf(Intent.ACTION_SEND, Intent.ACTION_SEND_MULTIPLE).flatMap { action ->
          gestion.queryIntentActivities(Intent(action).setType("image/jpeg").setPackage(appli), 0)
            .map { "${action.substringAfterLast('.')} ${it.activityInfo.name.substringAfterLast('.')}" }
        }
        "$appli installée, partage : ${partages.joinToString(" ; ").ifEmpty { "refusé" }}"
      }
    }
    Function("estActive") { claviers.enabledInputMethodList.any { it.packageName == contexte.packageName } }
    Function("estChoisi") { estChoisi() }
    Function("ouvrirReglages") {
      contexte.startActivity(Intent(Settings.ACTION_INPUT_METHOD_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    }
    Function("choisir") { claviers.showInputMethodPicker() }
  }
}
