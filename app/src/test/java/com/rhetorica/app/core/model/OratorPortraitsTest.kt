package com.rhetorica.app.core.model

import com.rhetorica.app.data.local.DictionaryEntity
import kotlinx.serialization.json.Json
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test
import java.io.File

class OratorPortraitsTest {

    private val json = Json { ignoreUnknownKeys = true }

    private val seedDir: File = listOf(
        File("src/main/assets/data/seed"),
        File("app/src/main/assets/data/seed"),
    ).firstOrNull { it.isDirectory }
        ?: File("src/main/assets/data/seed")

    @Test
    fun `portrait slugs stay in sync with every dictionary name`() {
        val dictionaries = loadDictionaries()
        val expected = dictionaries.associate { dictionary ->
            dictionary.id to slugFromName(dictionary.name)
        }

        assertEquals(expected, OratorPortraits.allSlugs())
        dictionaries.forEach { dictionary ->
            assertEquals(dictionary.name, expected[dictionary.id], OratorPortraits.slugFor(dictionary.id))
        }
    }

    @Test
    fun `unknown orator ids have no slug`() {
        assertNull(OratorPortraits.slugFor(null))
        assertNull(OratorPortraits.slugFor(0L))
        assertNull(OratorPortraits.slugFor(9_999L))
    }

    @Test
    fun `monogram uses initials and drops courtesy titles`() {
        assertEquals("MLK", OratorPortraits.monogram("Martin Luther King Jr."))
        assertEquals("AL", OratorPortraits.monogram("Abraham Lincoln"))
        assertEquals("DE", OratorPortraits.monogram("Demosthenes"))
        assertEquals("MI", OratorPortraits.monogram("Mr. Miyagi"))
        assertEquals("JFK", OratorPortraits.monogram("John F. Kennedy"))
        assertEquals("FDR", OratorPortraits.monogram("Franklin D. Roosevelt"))
        assertEquals("RBG", OratorPortraits.monogram("Ruth Bader Ginsburg"))
        assertEquals("JJB", OratorPortraits.monogram("James J. Braddock"))
        assertEquals("EI", OratorPortraits.monogram("Elizabeth I"))
        assertEquals("MX", OratorPortraits.monogram("Malcolm X"))
        assertEquals("WC", OratorPortraits.monogram("  winston   churchill "))
        assertEquals("?", OratorPortraits.monogram(null))
        assertEquals("?", OratorPortraits.monogram("   "))
        assertEquals("?", OratorPortraits.monogram("Mr."))
        assertEquals("?", OratorPortraits.monogram("Jr."))
        assertEquals("?", OratorPortraits.monogram("Mr. Jr."))
    }

    @Test
    fun `every seed orator has a short letter monogram`() {
        loadDictionaries().forEach { dictionary ->
            val mark = OratorPortraits.monogram(dictionary.name)
            assertTrue(
                "${dictionary.name} -> $mark",
                mark.matches(Regex("[A-Z]{1,3}")),
            )
        }
    }

    private fun slugFromName(name: String): String {
        return name.lowercase()
            .replace(".", "")
            .replace(Regex("[^a-z0-9]+"), "_")
            .trim('_')
    }

    private fun loadDictionaries(): List<DictionaryEntity> {
        val dictFile = File(seedDir, "dictionaries.json")
        if (!dictFile.exists()) {
            fail("dictionaries.json not found at ${dictFile.absolutePath}")
        }
        return json.decodeFromString<List<DictionaryEntity>>(dictFile.readText())
    }
}
