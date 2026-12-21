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
import android.os.SystemClock
import android.util.DisplayMetrics
import android.view.WindowManager
import android.view.accessibility.AccessibilityEvent
import android.view.accessibility.AccessibilityNodeInfo
import android.view.accessibility.AccessibilityWindowInfo
import kotlinx.coroutines.delay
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

        private const val MAX_NODES = 160
        private const val MAX_DEPTH = 24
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
    private val traceLines = java.util.Collections.synchronizedList(mutableListOf<String>())
    private var floatingOverlay: AgentFloatingOverlay? = null
    private val agentOverlayListener: (JSONObject) -> Unit = { payload ->
        floatingOverlay?.update(payload)
    }

    fun recordTrace(line: String) {
        val clean = line.replace(Regex("[\\r\\n]+"), " ").take(120)
        synchronized(traceLines) {
            if (traceLines.size >= 14) traceLines.removeAt(0)
            traceLines.add(clean)
        }
    }

    fun clearTrace() {
        synchronized(traceLines) { traceLines.clear() }
    }

    fun getTraceText(): String = synchronized(traceLines) { traceLines.joinToString("\n") }

    private fun getNodeHint(node: AccessibilityNodeInfo): String =
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            try { node.hintText?.toString().orEmpty() } catch (_: Exception) { "" }
        } else ""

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
        floatingOverlay = AgentFloatingOverlay(this)
        DeviceAgentController.addListener(agentOverlayListener)
    }

    @Volatile
    var lastUiEventAtMs: Long = 0L
        private set

    override fun onAccessibilityEvent(event: AccessibilityEvent?) {
        // Zero hidden background monitoring: ignore ALL events when no explicit user task is active!
        if (!_taskActive.get()) return
        val type = event?.eventType ?: return
        if (type == AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED ||
            type == AccessibilityEvent.TYPE_WINDOW_CONTENT_CHANGED ||
            type == AccessibilityEvent.TYPE_VIEW_CLICKED ||
            type == AccessibilityEvent.TYPE_VIEW_FOCUSED
        ) {
            lastUiEventAtMs = SystemClock.uptimeMillis()
        }
        val pkg = event.packageName?.toString()?.trim().orEmpty()
        if (pkg.isNotEmpty() && pkg != packageName && !isSensitiveAppPackage(pkg)) {
            lastPackageName = pkg
        }
    }

    /**
     * Event-driven UI settle wait: returns as soon as the UI stops changing for settleDebounceMs
     * after a real AccessibilityEvent fires, cutting blind fixed sleeps down dramatically.
     */
    suspend fun awaitUiSettle(
        previousEventMs: Long,
        minWaitMs: Long = 160L,
        maxWaitMs: Long = 1400L,
        settleDebounceMs: Long = 110L
    ) {
        val started = SystemClock.uptimeMillis()
        var sawChange = false
        while (true) {
            val now = SystemClock.uptimeMillis()
            val elapsed = now - started
            if (elapsed >= maxWaitMs) return
            val lastEv = lastUiEventAtMs
            if (lastEv > previousEventMs) {
                sawChange = true
            }
            if (sawChange && elapsed >= minWaitMs && (now - lastEv) >= settleDebounceMs) {
                return
            }
            delay(55L)
        }
    }

    override fun onInterrupt() {
        // System accessibility interruptions can fire briefly on keyboard open or app switch;
        // clear stale cached node references without killing an active user-requested task.
        clearCachedNodes()
    }

    override fun onUnbind(intent: Intent?): Boolean {
        DeviceAgentController.removeListener(agentOverlayListener)
        floatingOverlay?.hide()
        floatingOverlay = null
        setTaskActive(false)
        instance = null
        _connectedFlow.value = false
        return super.onUnbind(intent)
    }

    override fun onDestroy() {
        DeviceAgentController.removeListener(agentOverlayListener)
        floatingOverlay?.hide()
        floatingOverlay = null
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
                    .sortedWith(
                        compareByDescending<AccessibilityWindowInfo> { it.isActive }
                            .thenByDescending { it.isFocused }
                            .thenByDescending { it.layer }
                    )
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

    /**
     * Uncapped native Android ViewId + BFS finder for opening Search inside WhatsApp /
     * WhatsApp Business / Instagram / YouTube / Telegram / Spotify even on deep Android 16 trees.
     */
    fun findAndTapSearchTrigger(targetPkg: String): Pair<Boolean, String> {
        if (!_taskActive.get()) return false to "Blocked: no active user-requested task."
        if (isDeviceLocked()) return false to "Blocked: unlock your device first."
        val root = findTargetWindowRoot() ?: return false to "Target app screen not ready yet."
        val activePkg = root.packageName?.toString().orEmpty()
        if (isSensitiveAppPackage(activePkg)) return false to "Blocked: sensitive app."

        val pkgsToCheck = linkedSetOf(activePkg, targetPkg, "com.whatsapp", "com.whatsapp.w4b")
            .filter { it.isNotBlank() }
        val viewIds = listOf(
            "menuitem_search",
            "my_search_bar",
            "search_bar",
            "search_container",
            "search_layout",
            "search_button",
            "search_icon",
            "action_search",
            "menu_item_search",
            "search_tab",
            "fab_search",
            "toolbar_search",
            "search_input",
            "home_search_box",
            "search_src_text"
        )

        var candidate: AccessibilityNodeInfo? = null
        outer@ for (p in pkgsToCheck) {
            for (id in viewIds) {
                val found = try {
                    root.findAccessibilityNodeInfosByViewId("$p:id/$id")
                } catch (_: Exception) {
                    null
                }
                if (!found.isNullOrEmpty()) {
                    for (n in found) {
                        val visible = try { n.isVisibleToUser } catch (_: Exception) { false }
                        if (visible) {
                            candidate = n
                            break@outer
                        }
                    }
                }
            }
        }

        // Full uncapped BFS fallback matching text/desc/resId (never drops after 80 nodes!)
        if (candidate == null) {
            val queue = ArrayDeque<AccessibilityNodeInfo>()
            queue.add(root)
            var visited = 0
            var bestFallback: AccessibilityNodeInfo? = null
            while (queue.isNotEmpty() && visited < 650) {
                val n = queue.removeFirst()
                visited++
                val visible = try { n.isVisibleToUser } catch (_: Exception) { false }
                if (!visible) continue
                val txt = try { n.text?.toString().orEmpty() } catch (_: Exception) { "" }
                val hint = getNodeHint(n)
                val desc = try { n.contentDescription?.toString().orEmpty() } catch (_: Exception) { "" }
                val rid = try { n.viewIdResourceName?.substringAfterLast("/").orEmpty() } catch (_: Exception) { "" }
                val combo = "$txt $hint $desc $rid".lowercase()
                if (!combo.contains("clear") && !combo.contains("back") && !combo.contains("voice") &&
                    !combo.contains("message") && !combo.contains("camera") &&
                    (combo.contains("ask meta ai or search") ||
                        (combo.contains("meta ai") && combo.contains("search")) ||
                        combo.contains("search or start") ||
                        combo.contains("search whatsapp") ||
                        combo.contains("search chats") ||
                        combo.contains("search contacts") ||
                        combo.contains("menuitem_search") ||
                        combo.contains("my_search_bar") ||
                        combo.contains("search_bar") ||
                        combo.contains("search_src_text") ||
                        desc.equals("Search", ignoreCase = true) ||
                        txt.equals("Search", ignoreCase = true) ||
                        hint.equals("Search", ignoreCase = true) ||
                        txt.equals("Search…", ignoreCase = true) ||
                        combo.contains("खोजें") ||
                        combo.contains("सर्च"))
                ) {
                    val isDirect = combo.contains("ask meta ai or search") ||
                        (combo.contains("meta ai") && combo.contains("search")) ||
                        combo.contains("search_src_text") ||
                        combo.contains("menuitem_search") || desc.equals("Search", ignoreCase = true) ||
                        txt.equals("Search", ignoreCase = true) || hint.equals("Search", ignoreCase = true) ||
                        combo.contains("my_search_bar")
                    if (isDirect) {
                        candidate = n
                        break
                    } else if (bestFallback == null) {
                        bestFallback = n
                    }
                }
                val cc = try { n.childCount } catch (_: Exception) { 0 }
                for (i in 0 until cc) {
                    try { n.getChild(i) } catch (_: Exception) { null }?.let { queue.add(it) }
                }
            }
            if (candidate == null) candidate = bestFallback
        }

        val target = candidate ?: run {
            recordTrace("search_open: NOT FOUND in pkg=$activePkg")
            return false to "Search button not visible yet."
        }
        val foundDesc = try { target.viewIdResourceName?.substringAfterLast("/") ?: target.className?.toString()?.substringAfterLast(".") ?: "node" } catch (_: Exception) { "node" }
        if (performClickUpTree(target)) {
            recordTrace("search_open: CLICK $foundDesc pkg=$activePkg")
            return true to "Opened Search bar"
        }
        val rect = Rect()
        return try {
            target.getBoundsInScreen(rect)
            if (rect.width() > 2 && rect.height() > 2) {
                val ok = dispatchTapGesture(rect.exactCenterX(), rect.exactCenterY(), 80L)
                recordTrace("search_open: GESTURE $foundDesc (${rect.centerX()},${rect.centerY()}) ok=$ok")
                ok to if (ok) "Tapped Search bar" else "Search tap gesture failed"
            } else {
                recordTrace("search_open: BAD BOUNDS $foundDesc")
                false to "Search bar bounds invalid."
            }
        } catch (_: Exception) {
            recordTrace("search_open: STALE $foundDesc")
            false to "Search bar became stale."
        }
    }

    /**
     * Forces a real touch gesture on the exact center coordinates of the search trigger
     * (handles custom WhatsApp/Compose/Meta AI search pills that swallow ACTION_CLICK).
     */
    fun forceTapSearchTriggerByGesture(targetPkg: String): Pair<Boolean, String> {
        if (!_taskActive.get()) return false to "Blocked: no active task."
        val root = findTargetWindowRoot() ?: return false to "Screen not ready."
        val activePkg = root.packageName?.toString().orEmpty()
        if (isSensitiveAppPackage(activePkg)) return false to "Blocked: sensitive app."

        val pkgsToCheck = linkedSetOf(activePkg, targetPkg, "com.whatsapp", "com.whatsapp.w4b").filter { it.isNotBlank() }
        var target: AccessibilityNodeInfo? = null
        outer@ for (p in pkgsToCheck) {
            for (id in listOf("my_search_bar", "menuitem_search", "search_bar", "search_container", "search_src_text", "action_search")) {
                val found = try { root.findAccessibilityNodeInfosByViewId("$p:id/$id") } catch (_: Exception) { null }
                val vis = found?.firstOrNull { try { it.isVisibleToUser } catch (_: Exception) { false } }
                if (vis != null) {
                    target = vis
                    break@outer
                }
            }
        }
        if (target == null) {
            val queue = ArrayDeque<AccessibilityNodeInfo>()
            queue.add(root)
            var visited = 0
            while (queue.isNotEmpty() && visited < 650) {
                val n = queue.removeFirst()
                visited++
                val visible = try { n.isVisibleToUser } catch (_: Exception) { false }
                if (!visible) continue
                val c = "${try { n.text?.toString().orEmpty() } catch (_: Exception) { "" }} ${getNodeHint(n)} ${try { n.contentDescription?.toString().orEmpty() } catch (_: Exception) { "" }} ${try { n.viewIdResourceName?.substringAfterLast("/").orEmpty() } catch (_: Exception) { "" }}".lowercase()
                if (!c.contains("clear") && !c.contains("back") && !c.contains("voice") &&
                    ((c.contains("ask meta ai") && c.contains("search")) || c.contains("search_bar") || c.contains("menuitem_search") || c.contains("search whatsapp") || c.contains("search or start") || c.trim() == "search")
                ) {
                    target = n
                    break
                }
                val cc = try { n.childCount } catch (_: Exception) { 0 }
                for (i in 0 until cc) {
                    try { n.getChild(i) } catch (_: Exception) { null }?.let { queue.add(it) }
                }
            }
        }
        val hit = target ?: return false to "Search bar not found for gesture tap."
        val rect = Rect()
        return try {
            hit.getBoundsInScreen(rect)
            if (rect.width() > 2 && rect.height() > 2) {
                val ok = dispatchTapGesture(rect.exactCenterX(), rect.exactCenterY(), 85L)
                recordTrace("search_gesture: (${rect.centerX()},${rect.centerY()}) ok=$ok")
                ok to if (ok) "Tapped Search bar" else "Gesture tap failed"
            } else {
                false to "Search bar bounds invalid."
            }
        } catch (_: Exception) {
            false to "Search bar stale."
        }
    }

    /**
     * Uncapped native Android finder for any visible search EditText (WhatsApp search_src_text,
     * Instagram/YouTube/Telegram search inputs) with ACTION_SET_TEXT + clipboard PASTE fallback + IME submit.
     */
    fun findAndTypeIntoSearchInput(targetPkg: String, query: String): Pair<Boolean, String> {
        if (!_taskActive.get()) return false to "Blocked: no active user-requested task."
        if (isDeviceLocked()) return false to "Blocked: unlock your device first."
        val root = findTargetWindowRoot() ?: return false to "Target app screen not ready yet."
        val activePkg = root.packageName?.toString().orEmpty()
        if (isSensitiveAppPackage(activePkg)) return false to "Blocked: sensitive app."

        val pkgsToCheck = linkedSetOf(activePkg, targetPkg, "com.whatsapp", "com.whatsapp.w4b")
            .filter { it.isNotBlank() }
        val inputIds = listOf(
            "search_src_text",
            "search_input",
            "search_bar_text",
            "search_edit_text",
            "action_bar_search_edit_text",
            "query_edit_text",
            "search_box",
            "search_input_text"
        )

        var target: AccessibilityNodeInfo? = null
        outer@ for (p in pkgsToCheck) {
            for (id in inputIds) {
                val found = try {
                    root.findAccessibilityNodeInfosByViewId("$p:id/$id")
                } catch (_: Exception) {
                    null
                }
                if (!found.isNullOrEmpty()) {
                    for (n in found) {
                        val visible = try { n.isVisibleToUser } catch (_: Exception) { false }
                        val edit = try { n.isEditable } catch (_: Exception) { false }
                        if (visible && edit && !n.isPassword) {
                            target = n
                            break@outer
                        }
                    }
                }
            }
        }

        // Uncapped BFS fallback for ANY visible non-password, non-composer EditText
        if (target == null) {
            val queue = ArrayDeque<AccessibilityNodeInfo>()
            queue.add(root)
            var visited = 0
            var anyEditable: AccessibilityNodeInfo? = null
            while (queue.isNotEmpty() && visited < 650) {
                val n = queue.removeFirst()
                visited++
                val visible = try { n.isVisibleToUser } catch (_: Exception) { false }
                if (!visible) continue
                val edit = try { n.isEditable } catch (_: Exception) { false }
                if (edit && !n.isPassword) {
                    val txt = try { n.text?.toString().orEmpty() } catch (_: Exception) { "" }
                    val hint = getNodeHint(n)
                    val desc = try { n.contentDescription?.toString().orEmpty() } catch (_: Exception) { "" }
                    val rid = try { n.viewIdResourceName?.substringAfterLast("/").orEmpty() } catch (_: Exception) { "" }
                    val combo = "$txt $hint $desc $rid".lowercase()
                    if (!isSensitiveNode(n, rid, desc) &&
                        !combo.contains("type a message") &&
                        rid != "entry"
                    ) {
                        if (combo.contains("search") || combo.contains("find") || combo.contains("query") || combo.contains("meta ai")) {
                            target = n
                            break
                        } else if (anyEditable == null) {
                            anyEditable = n
                        }
                    }
                }
                val cc = try { n.childCount } catch (_: Exception) { 0 }
                for (i in 0 until cc) {
                    try { n.getChild(i) } catch (_: Exception) { null }?.let { queue.add(it) }
                }
            }
            if (target == null) target = anyEditable
        }

        val input = target ?: return false to "Search input field not open yet."
        return try {
            input.performAction(AccessibilityNodeInfo.ACTION_CLICK)
            input.performAction(AccessibilityNodeInfo.ACTION_FOCUS)
            val setArgs = Bundle().apply {
                putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, query)
            }
            var ok = input.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, setArgs)
            if (!ok) {
                val cm = getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager
                val previousClip = try { cm?.primaryClip } catch (_: Exception) { null }
                try {
                    cm?.setPrimaryClip(ClipData.newPlainText("Xenosh Search", query))
                    input.performAction(AccessibilityNodeInfo.ACTION_FOCUS)
                    ok = input.performAction(AccessibilityNodeInfo.ACTION_PASTE)
                } finally {
                    if (previousClip != null) {
                        try { cm?.setPrimaryClip(previousClip) } catch (_: Exception) {}
                    }
                }
            }
            if (ok && Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                try {
                    input.performAction(AccessibilityNodeInfo.AccessibilityAction.ACTION_IME_ENTER.id)
                } catch (_: Exception) {}
            }
            ok to if (ok) "Typed \"$query\" into Search" else "Could not type into Search box"
        } catch (_: Exception) {
            false to "Search input changed while typing."
        }
    }

    /**
     * Checks uncapped active screen tree for a matching contact/result row (excluding the search input itself).
     */
    fun findMatchingResultNodeUncapped(query: String): AccessibilityNodeInfo? {
        val root = findTargetWindowRoot() ?: return null
        val qLower = query.trim().lowercase()
        if (qLower.length < 2) return null
        val firstToken = qLower.split(" ").firstOrNull { it.length >= 2 }.orEmpty()
        val queue = ArrayDeque<AccessibilityNodeInfo>()
        queue.add(root)
        var visited = 0
        var partialMatch: AccessibilityNodeInfo? = null
        while (queue.isNotEmpty() && visited < 650) {
            val n = queue.removeFirst()
            visited++
            val visible = try { n.isVisibleToUser } catch (_: Exception) { false }
            if (!visible) continue
            val edit = try { n.isEditable } catch (_: Exception) { false }
            val rid = try { n.viewIdResourceName?.substringAfterLast("/").orEmpty() } catch (_: Exception) { "" }
            if (!edit && !rid.contains("search_src_text")) {
                val txt = try { n.text?.toString().orEmpty() } catch (_: Exception) { "" }
                val desc = try { n.contentDescription?.toString().orEmpty() } catch (_: Exception) { "" }
                val combo = "$txt $desc".lowercase().trim()
                if (combo.contains(qLower)) return n
                if (partialMatch == null && firstToken.isNotEmpty() && combo.contains(firstToken) && combo.length <= 48) {
                    partialMatch = n
                }
            }
            val cc = try { n.childCount } catch (_: Exception) { 0 }
            for (i in 0 until cc) {
                try { n.getChild(i) } catch (_: Exception) { null }?.let { queue.add(it) }
            }
        }
        return partialMatch
    }

    fun hasVisibleMatchOnScreen(query: String): Boolean = findMatchingResultNodeUncapped(query) != null

    fun findAndTapMatchingResult(query: String): Pair<Boolean, String> {
        if (!_taskActive.get()) return false to "Blocked: no active user-requested task."
        val target = findMatchingResultNodeUncapped(query)
            ?: return false to "No result matching \"$query\" found yet."
        if (performClickUpTree(target)) {
            return true to "Opened \"$query\""
        }
        val rect = Rect()
        return try {
            target.getBoundsInScreen(rect)
            if (rect.width() > 2 && rect.height() > 2) {
                val ok = dispatchTapGesture(rect.exactCenterX(), rect.exactCenterY(), 80L)
                ok to if (ok) "Tapped \"$query\"" else "Could not tap \"$query\""
            } else {
                false to "Result bounds invalid."
            }
        } catch (_: Exception) {
            false to "Result became stale."
        }
    }

    fun hasOpenSearchInput(targetPkg: String): Boolean {
        val root = findTargetWindowRoot() ?: return false
        val activePkg = root.packageName?.toString().orEmpty()
        val pkgsToCheck = linkedSetOf(activePkg, targetPkg, "com.whatsapp", "com.whatsapp.w4b").filter { it.isNotBlank() }
        for (p in pkgsToCheck) {
            for (id in listOf("search_src_text", "search_input", "search_edit_text", "action_bar_search_edit_text")) {
                val found = try { root.findAccessibilityNodeInfosByViewId("$p:id/$id") } catch (_: Exception) { null }
                if (!found.isNullOrEmpty() && found.any { try { it.isVisibleToUser && it.isEditable } catch (_: Exception) { false } }) {
                    return true
                }
            }
        }
        val queue = ArrayDeque<AccessibilityNodeInfo>()
        queue.add(root)
        var visited = 0
        while (queue.isNotEmpty() && visited < 400) {
            val n = queue.removeFirst()
            visited++
            val visible = try { n.isVisibleToUser } catch (_: Exception) { false }
            val edit = try { n.isEditable } catch (_: Exception) { false }
            if (visible && edit && !n.isPassword) {
                val rid = try { n.viewIdResourceName?.substringAfterLast("/").orEmpty() } catch (_: Exception) { "" }
                val txt = try { n.text?.toString().orEmpty() } catch (_: Exception) { "" }
                val hint = getNodeHint(n)
                val desc = try { n.contentDescription?.toString().orEmpty() } catch (_: Exception) { "" }
                val c = "$txt $hint $desc $rid".lowercase()
                if (!c.contains("type a message") && rid != "entry" &&
                    (c.contains("search") || c.contains("find") || c.contains("query") || c.contains("meta ai"))
                ) {
                    return true
                }
            }
            val cc = try { n.childCount } catch (_: Exception) { 0 }
            for (i in 0 until cc) {
                try { n.getChild(i) } catch (_: Exception) { null }?.let { queue.add(it) }
            }
        }
        return false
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
