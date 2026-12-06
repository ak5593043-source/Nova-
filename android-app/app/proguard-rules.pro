# Keep JavaScriptInterface methods used by NOVA frontend inside WebView
-keepclassmembers class com.nova.pro.assistant.NovaWebBridge {
    @android.webkit.JavascriptInterface <methods>;
}

# Keep Credential Manager & Google Identity classes
-keep class androidx.credentials.** { *; }
-keep class com.google.android.libraries.identity.googleid.** { *; }
