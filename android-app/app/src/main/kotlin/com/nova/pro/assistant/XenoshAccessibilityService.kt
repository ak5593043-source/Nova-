package com.nova.pro.assistant

import android.accessibilityservice.AccessibilityService
import android.accessibilityservice.GestureDescription
import android.app.KeyguardManager
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.graphics.Path
import android.graphics.Rect
import android.os.Build
import android.os.Bundle
import android.util.DisplayMetrics
import android.view.WindowManager
import android.view.accessibility.AccessibilityEvent
import android.view.accessibility.AccessibilityNodeInfo
import android.view.accessibility.AccessibilityWindowInfo
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import org.json.JSONArray
import org.json.JSONObject
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.atomic.AtomicBoolean

/**
 * OpenRing-adapted (MIT) Android AccessibilityService for Xenosh/Jarvis.
 * - Extracts a compact semantic UI tree (max 80 meaningful/interactive nodes) for low-latency Gemini planning.
 * - Automatically skips Xenosh's own floating capsule window so the agent reads the underlying app!
 * - Redacts password/PIN/OTP fields (including hintText & viewId heuristics) before building model context.
 * - Performs ONLY permitted Accessibility interactions (click, long-click, scroll, setText, gesture tap/swipe, global nav).
 * - Uses Android 11–16 WindowMetrics instead of deprecated defaultDisplay.getRealMetrics().
 * - Properly cleans node references on onUnbind(), onInterrupt(), and onDestroy() to prevent memory leaks.
 */
class XenoshAccessibilityService : AccessibilityService() {

    companion object {
        @Volatile
        var instance: XenoshAccessibilityService? = null
            private set

        private val _connectedFlow = MutableStateFlow(false)
        val connectedFlow: StateFlow<Boolean> = _connectedFlow

        @Volatile
        var lastPackageName: String = ""
            private set

        private val _taskActive = AtomicBoolean(false)

        fun isServiceEnabled(): Boolean = instance != null
        fun isTaskActive(): Boolean = _taskActive.get()

        private const val MAX_NODES = 80
        private const val MAX_DEPTH = 16
        private const val MAX_TEXT_LEN = 90

        private val SENSITIVE_FIELD_REGEX =
            Regex("\\b(password|passwd|passcode|pin|otp|cvv|cvc|card\\s*number|upi\\s*pin|verification\\s*code)\\b", RegexOption.IGNORE_CASE)

        // Never read or automate banking, UPI, crypto, password manager, authenticator, or lock-screen packages
        private val BLOCKED_SENSITIVE_PACKAGES = Regex(
            "(upi|bank|banking|paytm|phonepe|tez|nbu\\.paisa|bhim|cred\\.app|icici|hdfc|sbi|axis|kotak|authenticator|authy|bitwarden|keepass|1password|lastpass|dashlane|wallet|metamask|binance|coinbase|zerodha|groww|angelbroking|systemui|keyguard)",
            RegexOption.IGNORE_CASE
        )

        fun isSensitiveAppPackage(pkg: String): Boolean {
            if (pkg.isBlank()) return false
            return BLOCKED_SENSITIVE_PACKAGES.containsMatchIn(pkg)
        }
    }

    private val nodeRefMap = ConcurrentHashMap<Int, AccessibilityNodeInfo>()

    fun setTaskActive(active: Boolean) {
        _taskActive.set(active)
        if (!active) {
            clearCachedNodes()
            lastPackageName = ""
        }
    }

    fun isDeviceLocked(): Boolean {
        return try {
            val km = getSystemService(Context.KEYGUARD_SERVICE) as? KeyguardManager
            km?.isKeyguardLocked == true
        } catch (_: Exception) {
            false
        }
    }

    override fun onServiceConnected() {
        super.onServiceConnected()
        _taskActive.set(false)
        instance = this
        _connectedFlow.value = true
    }

    override fun onAccessibilityEvent(event: AccessibilityEvent?) {
        // Zero hidden background monitoring: ignore ALL events when no explicit user task is active!
        if (!_taskActive.get()) return
        val pkg = event?.packageName?.toString()?.trim().orEmpty()
        if (pkg.isNotEmpty() && pkg != packageName && !isSensitiveAppPackage(pkg)) {
            lastPackageName = pkg
        }
    }

    override fun onInterrupt() {
        // System accessibility interruptions can fire briefly on keyboard open or app switch;
        // clear stale cached node references without killing an active user-requested task.
        clearCachedNodes()
    }

    override fun onUnbind(intent: Intent?): Boolean {
        setTaskActive(false)
        instance = null
        _connectedFlow.value = false
        return super.onUnbind(intent)
    }

    override fun onDestroy() {
        setTaskActive(false)
        instance = null
        _connectedFlow.value = false
        super.onDestroy()
    }

    private fun clearCachedNodes() {
        nodeRefMap.clear()
    }

    private fun getScreenDimensions(): Pair<Int, Int> {
        return try {
            val wm = getSystemService(WINDOW_SERVICE) as? WindowManager
            if (wm != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                val bounds = wm.currentWindowMetrics.bounds
                bounds.width().coerceAtLeast(360) to bounds.height().coerceAtLeast(640)
            } else {
                val metrics = DisplayMetrics()
                @Suppress("DEPRECATION")
                wm?.defaultDisplay?.getRealMetrics(metrics)
                metrics.widthPixels.coerceAtLeast(360) to metrics.heightPixels.coerceAtLeast(640)
            }
        } catch (_: Exception) {
            1080 to 2400
        }
    }

    /**
     * Finds the topmost interactive application window, deliberately skipping
     * Xenosh's own floating capsule overlay so Observe reads the target app beneath it.
     */
    private fun findTargetWindowRoot(): AccessibilityNodeInfo? {
        try {
            val windowList = windows
            if (!windowList.isNullOrEmpty()) {
                val sorted = windowList
                    .filter { it.type == AccessibilityWindowInfo.TYPE_APPLICATION }
                    .sortedByDescending { it.layer }
                var firstNonXenosh: AccessibilityNodeInfo? = null
                for (win in sorted) {
                    val r = try {
                        win.root
                    } catch (_: Exception) {
                        null
                    } ?: continue
                    val pkg = r.packageName?.toString().orEmpty()
                    if (pkg.isNotEmpty() && pkg != packageName) {
                        if (firstNonXenosh == null) firstNonXenosh = r
                        val childCount = try { r.childCount } catch (_: Exception) { 0 }
                        if (childCount > 0) return r
                    }
                }
                if (firstNonXenosh != null) return firstNonXenosh
            }
        } catch (_: Exception) {
            // Fall back to rootInActiveWindow
        }
        return try {
            val active = rootInActiveWindow
            if (active != null && active.packageName?.toString() != packageName) active else null
        } catch (_: Exception) {
            null
        }
    }

    private fun isSensitiveNode(node: AccessibilityNodeInfo, resId: String, desc: String): Boolean {
        if (node.isPassword) return true
        val hint = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            try { node.hintText?.toString().orEmpty() } catch (_: Exception) { "" }
        } else ""
        return SENSITIVE_FIELD_REGEX.containsMatchIn(resId) ||
            SENSITIVE_FIELD_REGEX.containsMatchIn(desc) ||
            SENSITIVE_FIELD_REGEX.containsMatchIn(hint)
    }

    /**
     * Builds a compact semantic JSON snapshot of the active screen for the
     * Observe phase of the Observe -> Plan -> Act -> Verify loop.
     * Strictly gated to explicit user-requested tasks on unlocked, non-financial screens.
     */
    fun captureCompactScreenState(): JSONObject {
        clearCachedNodes()
        val (screenW, screenH) = getScreenDimensions()
        if (!_taskActive.get()) {
            return JSONObject().apply {
                put("packageName", "idle")
                put("blockedReason", "No explicit user task is active.")
                put("screenWidth", screenW)
                put("screenHeight", screenH)
                put("nodes", JSONArray())
            }
        }
        if (isDeviceLocked()) {
            return JSONObject().apply {
                put("packageName", "locked")
                put("blockedReason", "Device is locked. Automation is blocked on the lock screen.")
                put("screenWidth", screenW)
                put("screenHeight", screenH)
                put("nodes", JSONArray())
            }
        }
        val root = findTargetWindowRoot()

        val pkgName = try {
            root?.packageName?.toString().orEmpty().ifBlank { lastPackageName.ifBlank { "unknown" } }
        } catch (_: Exception) {
            lastPackageName.ifBlank { "unknown" }
        }
        if (isSensitiveAppPackage(pkgName)) {
            return JSONObject().apply {
                put("packageName", pkgName)
                put("blockedReason", "Sensitive banking, payment, authenticator, or password app detected. Automation refused.")
                put("screenWidth", screenW)
                put("screenHeight", screenH)
                put("nodes", JSONArray())
            }
        }
        val nodesArray = JSONArray()
        var nextId = 1

        fun walk(node: AccessibilityNodeInfo?, depth: Int) {
            if (node == null || depth > MAX_DEPTH || nodesArray.length() >= MAX_NODES) return
            val visible = try {
                node.isVisibleToUser
            } catch (_: Exception) {
                return
            }
            if (!visible) return

            val bounds = Rect()
            try {
                node.getBoundsInScreen(bounds)
            } catch (_: Exception) {
                return
            }
            val hasValidBounds = bounds.width() > 2 && bounds.height() > 2

            val resId = try {
                node.viewIdResourceName?.substringAfterLast("/")?.take(64).orEmpty()
            } catch (_: Exception) { "" }
            val desc = try {
                node.contentDescription?.toString()?.replace(Regex("[\\r\\n\\t]+"), " ")?.trim().orEmpty()
                    .take(MAX_TEXT_LEN)
            } catch (_: Exception) { "" }
            val isSensitive = isSensitiveNode(node, resId, desc)
            val rawText = try {
                node.text?.toString()?.replace(Regex("[\\r\\n\\t]+"), " ")?.trim().orEmpty()
            } catch (_: Exception) { "" }
            val text = if (isSensitive && rawText.isNotEmpty()) "[REDACTED]" else rawText.take(MAX_TEXT_LEN)

            val clickable = try { node.isClickable } catch (_: Exception) { false }
            val editable = try { node.isEditable } catch (_: Exception) { false }
            val scrollable = try { node.isScrollable } catch (_: Exception) { false }
            val checkable = try { node.isCheckable } catch (_: Exception) { false }

            val meaningful = hasValidBounds && (
                text.isNotEmpty() || desc.isNotEmpty() || clickable || editable || scrollable || checkable
            )

            // Synthesize child text labels onto empty clickable rows (e.g., WhatsApp/Instagram chat items)
            var effectiveText = text
            if (effectiveText.isEmpty() && desc.isEmpty() && clickable && !editable && !isSensitive) {
                val collected = mutableListOf<String>()
                fun collectChildText(n: AccessibilityNodeInfo?, lvl: Int) {
                    if (n == null || lvl > 2 || collected.size >= 3) return
                    val ct = try {
                        n.text?.toString()?.replace(Regex("[\\r\\n\\t]+"), " ")?.trim().orEmpty()
                    } catch (_: Exception) { "" }
                    if (ct.isNotEmpty() && !n.isPassword) {
                        collected.add(ct.take(36))
                    }
                    val cc = try { n.childCount } catch (_: Exception) { 0 }
                    for (j in 0 until minOf(cc, 6)) {
                        collectChildText(try { n.getChild(j) } catch (_: Exception) { null }, lvl + 1)
                    }
                }
                val cc = try { node.childCount } catch (_: Exception) { 0 }
                for (j in 0 until minOf(cc, 6)) {
                    collectChildText(try { node.getChild(j) } catch (_: Exception) { null }, 1)
                }
                if (collected.isNotEmpty()) {
                    effectiveText = collected.joinToString(" · ").take(MAX_TEXT_LEN)
                }
            }

            if (meaningful) {
                val id = nextId++
                nodeRefMap[id] = node
                val obj = JSONObject().apply {
                    put("id", id)
                    put("cls", try { node.className?.toString()?.substringAfterLast(".")?.take(36) } catch (_: Exception) { null } ?: "View")
                    if (effectiveText.isNotEmpty()) put("text", effectiveText)
                    if (desc.isNotEmpty()) put("desc", desc)
                    if (resId.isNotEmpty()) put("resId", resId)
                    put("bounds", JSONArray(listOf(bounds.left, bounds.top, bounds.right, bounds.bottom)))
                    if (clickable) put("click", true)
                    if (editable) put("edit", true)
                    if (scrollable) put("scroll", true)
                    if (checkable) {
                        put("check", true)
                        put("checked", try { node.isChecked } catch (_: Exception) { false })
                    }
                    if (isSensitive) put("pw", true)
                }
                nodesArray.put(obj)
            }

            val count = try { node.childCount } catch (_: Exception) { 0 }
            for (i in 0 until count) {
                if (nodesArray.length() >= MAX_NODES) break
                val child = try { node.getChild(i) } catch (_: Exception) { null }
                walk(child, depth + 1)
            }
        }

        walk(root, 0)

        return JSONObject().apply {
            put("packageName", pkgName)
            put("screenWidth", screenW)
            put("screenHeight", screenH)
            put("nodes", nodesArray)
        }
    }

    /**
     * Lightweight hash/fingerprint of current screen used in the Verify phase
     * to check whether the last action actually changed the UI state.
     */
    fun computeScreenFingerprint(state: JSONObject): String {
        val pkg = state.optString("packageName", "")
        val nodes = state.optJSONArray("nodes") ?: return pkg
        val sb = StringBuilder(pkg).append('|').append(nodes.length())
        val limit = minOf(nodes.length(), 18)
        for (i in 0 until limit) {
            val n = nodes.optJSONObject(i) ?: continue
            sb.append(';').append(n.optString("text", "")).append(':').append(n.optString("desc", ""))
        }
        return sb.toString()
    }

    fun getNodeLabel(nodeId: Int?): String {
        val node = nodeId?.let { nodeRefMap[it] } ?: return ""
        return try {
            val resId = node.viewIdResourceName?.substringAfterLast("/").orEmpty()
            val t = node.text?.toString().orEmpty()
            val d = node.contentDescription?.toString().orEmpty()
            listOf(t, d, resId).filter { it.isNotBlank() }.joinToString(" ")
        } catch (_: Exception) {
            ""
        }
    }

    fun isNodeSensitive(nodeId: Int?): Boolean {
        val node = nodeId?.let { nodeRefMap[it] } ?: return false
        return try {
            val resId = node.viewIdResourceName?.substringAfterLast("/").orEmpty()
            val d = node.contentDescription?.toString().orEmpty()
            isSensitiveNode(node, resId, d)
        } catch (_: Exception) {
            false
        }
    }

    fun tapNodeOrCoords(nodeId: Int?, labelFallback: String?, x: Float?, y: Float?): Pair<Boolean, String> {
        if (!_taskActive.get()) return false to "Blocked: no active user-requested task."
        if (isDeviceLocked()) return false to "Blocked: unlock your device first."
        val activePkg = try { findTargetWindowRoot()?.packageName?.toString().orEmpty() } catch (_: Exception) { "" }
        if (isSensitiveAppPackage(activePkg)) return false to "Blocked: refusing automation inside sensitive app."
        val target = resolveNode(nodeId, labelFallback)
        if (target != null) {
            val resId = try { target.viewIdResourceName?.substringAfterLast("/").orEmpty() } catch (_: Exception) { "" }
            val desc = try { target.contentDescription?.toString().orEmpty() } catch (_: Exception) { "" }
            if (isSensitiveNode(target, resId, desc)) {
                return false to "Blocked: password/OTP field interaction denied."
            }
            val clicked = performClickUpTree(target)
            if (clicked) return true to "Tapped ${labelFallback ?: "node #$nodeId"}"
            val rect = Rect()
            try {
                target.getBoundsInScreen(rect)
            } catch (_: Exception) {
                return false to "Target element became stale; re-observing."
            }
            if (rect.width() > 2 && rect.height() > 2) {
                val ok = dispatchTapGesture(rect.exactCenterX(), rect.exactCenterY(), 75L)
                return ok to if (ok) "Tapped element center" else "Tap gesture failed"
            }
        }
        if (x != null && y != null && x > 0f && y > 0f) {
            val (w, h) = getScreenDimensions()
            val ok = dispatchTapGesture(x.coerceIn(1f, (w - 1).toFloat()), y.coerceIn(1f, (h - 1).toFloat()), 75L)
            return ok to if (ok) "Tapped coordinates" else "Coordinate tap failed"
        }
        return false to "Target UI element not found on current screen."
    }

    fun longPressNodeOrCoords(nodeId: Int?, labelFallback: String?, x: Float?, y: Float?): Pair<Boolean, String> {
        if (!_taskActive.get()) return false to "Blocked: no active user-requested task."
        if (isDeviceLocked()) return false to "Blocked: unlock your device first."
        val activePkg = try { findTargetWindowRoot()?.packageName?.toString().orEmpty() } catch (_: Exception) { "" }
        if (isSensitiveAppPackage(activePkg)) return false to "Blocked: refusing automation inside sensitive app."
        val target = resolveNode(nodeId, labelFallback)
        if (target != null) {
            val resId = try { target.viewIdResourceName?.substringAfterLast("/").orEmpty() } catch (_: Exception) { "" }
            val desc = try { target.contentDescription?.toString().orEmpty() } catch (_: Exception) { "" }
            if (isSensitiveNode(target, resId, desc)) {
                return false to "Blocked: password/OTP field interaction denied."
            }
            val performed = try {
                target.performAction(AccessibilityNodeInfo.ACTION_LONG_CLICK)
            } catch (_: Exception) { false }
            if (performed) return true to "Long-pressed node"
            val rect = Rect()
            try { target.getBoundsInScreen(rect) } catch (_: Exception) {
                return false to "Target element became stale."
            }
            if (rect.width() > 2 && rect.height() > 2) {
                val ok = dispatchTapGesture(rect.exactCenterX(), rect.exactCenterY(), 680L)
                return ok to if (ok) "Long-pressed element center" else "Long-press gesture failed"
            }
        }
        if (x != null && y != null && x > 0f && y > 0f) {
            val (w, h) = getScreenDimensions()
            val ok = dispatchTapGesture(x.coerceIn(1f, (w - 1).toFloat()), y.coerceIn(1f, (h - 1).toFloat()), 680L)
            return ok to if (ok) "Long-pressed coordinates" else "Long-press failed"
        }
        return false to "Long-press target not found."
    }

    fun typeTextIntoNode(nodeId: Int?, text: String, clearFirst: Boolean): Pair<Boolean, String> {
        if (!_taskActive.get()) return false to "Blocked: no active user-requested task."
        if (isDeviceLocked()) return false to "Blocked: unlock your device first."
        val activePkg = try { findTargetWindowRoot()?.packageName?.toString().orEmpty() } catch (_: Exception) { "" }
        if (isSensitiveAppPackage(activePkg)) return false to "Blocked: refusing typing inside sensitive app."
        val target = nodeId?.let { nodeRefMap[it] } ?: findFirstEditableNode()
            ?: return false to "No editable text field found on screen."
        val resId = try { target.viewIdResourceName?.substringAfterLast("/").orEmpty() } catch (_: Exception) { "" }
        val desc = try { target.contentDescription?.toString().orEmpty() } catch (_: Exception) { "" }
        if (isSensitiveNode(target, resId, desc)) {
            return false to "Blocked: refusing to type into a password, PIN, or OTP field."
        }
        return try {
            // Focus + click first so Compose/WebView/WhatsApp inputs accept SET_TEXT reliably
            if (!target.isFocused) {
                target.performAction(AccessibilityNodeInfo.ACTION_CLICK)
                target.performAction(AccessibilityNodeInfo.ACTION_FOCUS)
            }
            if (clearFirst) {
                val clearArgs = Bundle().apply {
                    putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, "")
                }
                target.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, clearArgs)
            }
            val args = Bundle().apply {
                putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, text)
            }
            var ok = target.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, args)
            if (!ok) {
                // Fast clipboard paste fallback for custom editors that ignore ACTION_SET_TEXT
                val cm = getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager
                val previousClip = try { cm?.primaryClip } catch (_: Exception) { null }
                try {
                    cm?.setPrimaryClip(ClipData.newPlainText("Xenosh Input", text))
                    target.performAction(AccessibilityNodeInfo.ACTION_FOCUS)
                    ok = target.performAction(AccessibilityNodeInfo.ACTION_PASTE)
                } finally {
                    if (previousClip != null) {
                        try { cm?.setPrimaryClip(previousClip) } catch (_: Exception) {}
                    }
                }
            }
            ok to if (ok) "Entered text into field" else "Could not enter text into field"
        } catch (_: Exception) {
            false to "Text field changed during typing."
        }
    }

    fun submitInputImeAction(nodeId: Int?): Boolean {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) return false
        val target = nodeId?.let { nodeRefMap[it] } ?: findFirstEditableNode() ?: return false
        return try {
            target.performAction(AccessibilityNodeInfo.AccessibilityAction.ACTION_IME_ENTER.id)
        } catch (_: Exception) {
            false
        }
    }

    fun scrollDirection(direction: String, nodeId: Int?): Pair<Boolean, String> {
        if (!_taskActive.get()) return false to "Blocked: no active user-requested task."
        if (isDeviceLocked()) return false to "Blocked: unlock your device first."
        val dir = direction.lowercase()
        val node = nodeId?.let { nodeRefMap[it] } ?: findFirstScrollableNode()
        if (node != null && (dir == "down" || dir == "up")) {
            val action = if (dir == "down") {
                AccessibilityNodeInfo.ACTION_SCROLL_FORWARD
            } else {
                AccessibilityNodeInfo.ACTION_SCROLL_BACKWARD
            }
            val ok = try { node.performAction(action) } catch (_: Exception) { false }
            if (ok) return true to "Scrolled $dir"
        }
        val (wInt, hInt) = getScreenDimensions()
        val w = wInt.toFloat()
        val h = hInt.toFloat()
        val (sx, sy, ex, ey) = when (dir) {
            "up" -> listOf(w * 0.5f, h * 0.30f, w * 0.5f, h * 0.78f)
            "left" -> listOf(w * 0.80f, h * 0.5f, w * 0.20f, h * 0.5f)
            "right" -> listOf(w * 0.20f, h * 0.5f, w * 0.80f, h * 0.5f)
            else -> listOf(w * 0.5f, h * 0.78f, w * 0.5f, h * 0.28f)
        }
        val ok = dispatchSwipeGesture(sx, sy, ex, ey, 280L)
        return ok to if (ok) "Swiped $dir" else "Scroll failed"
    }

    fun performGlobalNav(action: String): Pair<Boolean, String> {
        if (!_taskActive.get()) return false to "Blocked: no active user-requested task."
        if (isDeviceLocked()) return false to "Blocked: unlock your device first."
        val code = when (action.lowercase()) {
            "back" -> GLOBAL_ACTION_BACK
            "home" -> GLOBAL_ACTION_HOME
            "recents" -> GLOBAL_ACTION_RECENTS
            "notifications" -> GLOBAL_ACTION_NOTIFICATIONS
            "quick_settings" -> GLOBAL_ACTION_QUICK_SETTINGS
            else -> return false to "Unsupported navigation action: $action"
        }
        val ok = try { performGlobalAction(code) } catch (_: Exception) { false }
        return ok to if (ok) "Performed $action" else "Navigation $action failed"
    }

    private fun resolveNode(nodeId: Int?, labelFallback: String?): AccessibilityNodeInfo? {
        if (nodeId != null) {
            nodeRefMap[nodeId]?.let { return it }
        }
        val needle = labelFallback?.trim()?.lowercase().orEmpty()
        if (needle.isNotEmpty()) {
            var startsMatch: AccessibilityNodeInfo? = null
            var containsMatch: AccessibilityNodeInfo? = null
            for (n in nodeRefMap.values) {
                try {
                    val t = n.text?.toString()?.lowercase().orEmpty()
                    val d = n.contentDescription?.toString()?.lowercase().orEmpty()
                    if (t == needle || d == needle) return n
                    if (startsMatch == null && (t.startsWith(needle) || d.startsWith(needle))) {
                        startsMatch = n
                    } else if (containsMatch == null && (t.contains(needle) || d.contains(needle))) {
                        containsMatch = n
                    }
                } catch (_: Exception) {}
            }
            return startsMatch ?: containsMatch
        }
        return null
    }

    private fun performClickUpTree(start: AccessibilityNodeInfo): Boolean {
        var cur: AccessibilityNodeInfo? = start
        var hops = 0
        while (cur != null && hops < 5) {
            try {
                if (cur.isClickable && cur.performAction(AccessibilityNodeInfo.ACTION_CLICK)) {
                    return true
                }
                cur = cur.parent
            } catch (_: Exception) {
                return false
            }
            hops++
        }
        return false
    }

    private fun findFirstEditableNode(): AccessibilityNodeInfo? =
        nodeRefMap.values.firstOrNull {
            try {
                it.isEditable && !it.isPassword && it.isVisibleToUser &&
                    !isSensitiveNode(it, it.viewIdResourceName.orEmpty(), it.contentDescription?.toString().orEmpty())
            } catch (_: Exception) {
                false
            }
        }

    private fun findFirstScrollableNode(): AccessibilityNodeInfo? =
        nodeRefMap.values.firstOrNull {
            try { it.isScrollable && it.isVisibleToUser } catch (_: Exception) { false }
        }

    private fun dispatchTapGesture(x: Float, y: Float, durationMs: Long): Boolean {
        return try {
            val path = Path().apply { moveTo(x, y) }
            val stroke = GestureDescription.StrokeDescription(path, 0L, durationMs)
            val gesture = GestureDescription.Builder().addStroke(stroke).build()
            dispatchGesture(gesture, null, null)
        } catch (_: Exception) {
            false
        }
    }

    private fun dispatchSwipeGesture(sx: Float, sy: Float, ex: Float, ey: Float, durationMs: Long): Boolean {
        return try {
            val path = Path().apply {
                moveTo(sx, sy)
                lineTo(ex, ey)
            }
            val stroke = GestureDescription.StrokeDescription(path, 0L, durationMs)
            val gesture = GestureDescription.Builder().addStroke(stroke).build()
            dispatchGesture(gesture, null, null)
        } catch (_: Exception) {
            false
        }
    }
}
