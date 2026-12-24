package fr.photoannonce.clavier

import android.text.InputType.*
import android.view.inputmethod.EditorInfo
import org.junit.Assert.assertEquals
import org.junit.Test

class ChoixTest {
  private val long = TYPE_CLASS_TEXT or TYPE_TEXT_FLAG_MULTI_LINE
  private fun choix(type: Int, indice: String = "", appli: String = "fr.vinted", options: Int = 0, deja: Set<String> = emptySet()) =
    texteAttendu(appli, type, options, indice, deja)

  @Test fun champsDeVente() {
    assertEquals("titre", choix(TYPE_CLASS_TEXT))
    assertEquals("description", choix(long))
    assertEquals("titre", choix(long, "Titre"))
    assertEquals("prix", choix(TYPE_CLASS_NUMBER or TYPE_NUMBER_FLAG_DECIMAL))
    assertEquals("prix", choix(TYPE_CLASS_TEXT, "Prix", "com.facebook.katana"))
  }

  @Test fun champsIgnores() {
    assertEquals(null, choix(TYPE_CLASS_TEXT, appli = "com.whatsapp"))
    assertEquals(null, choix(TYPE_CLASS_TEXT or TYPE_TEXT_VARIATION_PASSWORD))
    assertEquals(null, choix(TYPE_CLASS_TEXT or TYPE_TEXT_VARIATION_EMAIL_ADDRESS))
    assertEquals(null, choix(TYPE_CLASS_NUMBER or TYPE_NUMBER_VARIATION_PASSWORD))
    assertEquals(null, choix(long, "Écrire un commentaire…", "com.facebook.katana"))
    assertEquals(null, choix(TYPE_CLASS_TEXT, options = EditorInfo.IME_ACTION_SEARCH))
    assertEquals(null, choix(TYPE_CLASS_TEXT, deja = setOf("titre")))
  }
}
