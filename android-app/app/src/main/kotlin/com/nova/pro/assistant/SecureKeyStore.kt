package com.nova.pro.assistant

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyPermanentlyInvalidatedException
import android.security.keystore.KeyProperties
import android.util.Base64
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/**
 * Hardware-backed Android Keystore AES-256-GCM vault for encrypting sensitive values
 * (such as optional user session tokens or user-provided keys) at rest on-device.
 * The master AES key never leaves the Android Keystore, and SharedPreferences
 * ciphertext is excluded from Android backup/device transfer via XML backup rules.
 */
object SecureKeyStore {

    private const val KEYSTORE_PROVIDER = "AndroidKeyStore"
    private const val KEY_ALIAS = "xenosh_agent_vault_aes256_v1"
    private const val PREFS_NAME = "xenosh_secure_vault"
    private const val TRANSFORMATION = "AES/GCM/NoPadding"
    private const val GCM_TAG_BITS = 128

    @Synchronized
    private fun getOrCreateSecretKey(forceRecreate: Boolean = false): SecretKey {
        val ks = KeyStore.getInstance(KEYSTORE_PROVIDER).apply { load(null) }
        if (forceRecreate && ks.containsAlias(KEY_ALIAS)) {
            ks.deleteEntry(KEY_ALIAS)
        } else {
            val existing = ks.getEntry(KEY_ALIAS, null) as? KeyStore.SecretKeyEntry
            if (existing != null) return existing.secretKey
        }

        val keyGenerator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, KEYSTORE_PROVIDER)
        val spec = KeyGenParameterSpec.Builder(
            KEY_ALIAS,
            KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT
        )
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setKeySize(256)
            .setRandomizedEncryptionRequired(true)
            .build()
        keyGenerator.init(spec)
        return keyGenerator.generateKey()
    }

    fun putSecret(context: Context, keyName: String, plainValue: String): Boolean {
        val safeName = keyName.trim().take(64)
        if (safeName.isEmpty() || plainValue.isEmpty()) return false
        return try {
            encryptAndSave(context, safeName, plainValue, forceRecreateKey = false)
        } catch (_: KeyPermanentlyInvalidatedException) {
            try {
                encryptAndSave(context, safeName, plainValue, forceRecreateKey = true)
            } catch (_: Exception) {
                false
            }
        } catch (_: Exception) {
            false
        }
    }

    private fun encryptAndSave(
        context: Context,
        safeName: String,
        plainValue: String,
        forceRecreateKey: Boolean
    ): Boolean {
        val cipher = Cipher.getInstance(TRANSFORMATION)
        cipher.init(Cipher.ENCRYPT_MODE, getOrCreateSecretKey(forceRecreateKey))
        val iv = cipher.iv
        val ciphertext = cipher.doFinal(plainValue.toByteArray(Charsets.UTF_8))
        val prefs = context.applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        prefs.edit()
            .putString("${safeName}_iv", Base64.encodeToString(iv, Base64.NO_WRAP))
            .putString("${safeName}_ct", Base64.encodeToString(ciphertext, Base64.NO_WRAP))
            .apply()
        return true
    }

    fun getSecret(context: Context, keyName: String): String? {
        val safeName = keyName.trim().take(64)
        if (safeName.isEmpty()) return null
        return try {
            val prefs = context.applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            val ivB64 = prefs.getString("${safeName}_iv", null) ?: return null
            val ctB64 = prefs.getString("${safeName}_ct", null) ?: return null
            val iv = Base64.decode(ivB64, Base64.NO_WRAP)
            val ciphertext = Base64.decode(ctB64, Base64.NO_WRAP)
            val cipher = Cipher.getInstance(TRANSFORMATION)
            cipher.init(Cipher.DECRYPT_MODE, getOrCreateSecretKey(), GCMParameterSpec(GCM_TAG_BITS, iv))
            val plain = cipher.doFinal(ciphertext)
            String(plain, Charsets.UTF_8)
        } catch (_: KeyPermanentlyInvalidatedException) {
            removeSecret(context, safeName)
            null
        } catch (_: Exception) {
            null
        }
    }

    fun removeSecret(context: Context, keyName: String) {
        val safeName = keyName.trim().take(64)
        if (safeName.isEmpty()) return
        val prefs = context.applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        prefs.edit()
            .remove("${safeName}_iv")
            .remove("${safeName}_ct")
            .apply()
    }

    fun hasSecret(context: Context, keyName: String): Boolean {
        val safeName = keyName.trim().take(64)
        if (safeName.isEmpty()) return false
        val prefs = context.applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        return prefs.contains("${safeName}_iv") && prefs.contains("${safeName}_ct")
    }
}
