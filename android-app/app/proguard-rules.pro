# Keep JavaScriptInterface class & methods used by Xenosh/NOVA frontend inside WebView
-keep class com.nova.pro.assistant.NovaWebBridge { *; }
-keepclassmembers class com.nova.pro.assistant.NovaWebBridge {
    @android.webkit.JavascriptInterface <methods>;
}

# Keep OpenRing-adapted agent & Android system components for R8 release builds
-keep class com.nova.pro.assistant.XenoshAccessibilityService { *; }
-keep class com.nova.pro.assistant.ScreenCaptureService { *; }
-keep class com.nova.pro.assistant.NovaReminderReceiver { *; }
-keep class com.nova.pro.assistant.AgentStopReceiver { *; }
-keep class com.nova.pro.assistant.AgentNotificationHelper { *; }
-keep class com.nova.pro.assistant.AgentFloatingOverlay { *; }
-keep class com.nova.pro.assistant.AssistOverlayActivity { *; }
-keep class com.nova.pro.assistant.AssistAuroraView { *; }
-keep class com.nova.pro.assistant.GeminiPillBorderLayout { *; }
-keep class com.nova.pro.assistant.GeminiPillRimView { *; }
-keep class com.nova.pro.assistant.GeminiSparkleView { *; }
-keep class com.nova.pro.assistant.GoogleMicIconView { *; }
-keep class com.nova.pro.assistant.ScreenShareIconView { *; }
-keep class com.nova.pro.assistant.FullAppIconView { *; }
-keep class com.nova.pro.assistant.CloseIconView { *; }
-keep class com.nova.pro.assistant.SendIconView { *; }
-keep class com.nova.pro.assistant.DeviceAgentController { *; }
-keep class com.nova.pro.assistant.SecureKeyStore { *; }

# Keep WebView asset loader & Chrome Custom Tabs
-keep class androidx.webkit.** { *; }

# Keep Credential Manager & Google Identity classes
-keep class androidx.credentials.** { *; }
-keep class com.google.android.libraries.identity.googleid.** { *; }
