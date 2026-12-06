import java.util.Properties

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

// Optional local overrides in android-app/local.properties (never commit private keys)
val localProps = Properties().apply {
    val file = rootProject.file("local.properties")
    if (file.exists()) {
        file.inputStream().use { load(it) }
    }
}

val defaultPublicBackendUrl =
    "https://jarvis-premium-personal-ai-assistant-404445835558.asia-east1.run.app"

val rawNovaApiBaseUrl: String = (
    localProps.getProperty("NOVA_API_BASE_URL")?.trim()?.trim('"')?.takeIf { it.isNotEmpty() }
        ?: System.getenv("NOVA_API_BASE_URL")?.trim()?.trim('"')?.takeIf { it.isNotEmpty() }
        ?: ""
).substringBefore("?").substringBefore("#").trimEnd('/')

val isPreviewBackendUrl: Boolean = Regex(
    "^https?://ais-(dev|pre)-[a-z0-9.-]+\\.run\\.app(/.*)?$",
    RegexOption.IGNORE_CASE
).matches(rawNovaApiBaseUrl)

val novaApiBaseUrl: String =
    if (rawNovaApiBaseUrl.startsWith("http://") || rawNovaApiBaseUrl.startsWith("https://")) {
        if (isPreviewBackendUrl) defaultPublicBackendUrl else rawNovaApiBaseUrl
    } else {
        defaultPublicBackendUrl
    }

// Public OAuth 2.0 Web Client ID (from Firebase Console -> Authentication -> Google Sign-In / firebase-applet-config.json)
val defaultGoogleWebClientId =
    "404445835558-69qas05cft9aiksob6bobnfai6ae724n.apps.googleusercontent.com"

val googleWebClientId: String = (
    localProps.getProperty("GOOGLE_WEB_CLIENT_ID")?.trim()?.trim('"')?.takeIf { it.isNotEmpty() }
        ?: System.getenv("GOOGLE_WEB_CLIENT_ID")?.trim()?.trim('"')?.takeIf { it.isNotEmpty() }
        ?: defaultGoogleWebClientId
)

android {
    namespace = "com.nova.pro.assistant"
    compileSdk = 35

    defaultConfig {
        applicationId = "com.nova.pro.assistant"
        minSdk = 24
        targetSdk = 35
        versionCode = 1
        versionName = "1.0.0"

        buildConfigField("String", "NOVA_API_BASE_URL", "\"$novaApiBaseUrl\"")
        buildConfigField("String", "GOOGLE_WEB_CLIENT_ID", "\"$googleWebClientId\"")
    }

    buildTypes {
        debug {
            isMinifyEnabled = false
        }
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro"
            )
        }
    }

    buildFeatures {
        buildConfig = true
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlinOptions {
        jvmTarget = "17"
    }

    packaging {
        resources {
            excludes += "/META-INF/{AL2.0,LGPL2.1}"
        }
    }
}

dependencies {
    // Core Android & UI
    implementation("androidx.core:core-ktx:1.15.0")
    implementation("androidx.appcompat:appcompat:1.7.0")
    implementation("androidx.activity:activity-ktx:1.9.3")
    implementation("androidx.lifecycle:lifecycle-runtime-ktx:2.8.7")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.9.0")

    // Secure local asset serving inside WebView (WebViewAssetLoader)
    implementation("androidx.webkit:webkit:1.12.1")

    // Chrome Custom Tabs for external links & safe browsing
    implementation("androidx.browser:browser:1.8.0")

    // Native Android Google Sign-In via Credential Manager (bypasses WebView 403 OAuth block)
    implementation("androidx.credentials:credentials:1.3.0")
    implementation("androidx.credentials:credentials-play-services-auth:1.3.0")
    implementation("com.google.android.libraries.identity.googleid:googleid:1.1.1")
}
