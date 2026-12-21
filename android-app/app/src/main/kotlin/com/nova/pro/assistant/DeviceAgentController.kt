package com.nova.pro.assistant

import android.content.Context
import android.content.Intent
import android.provider.Settings
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import org.json.JSONArray
import org.json.JSONObject
import java.io.BufferedReader
import java.io.IOException
import java.io.InputStreamReader
import java.net.HttpURLConnection
import java.net.SocketTimeoutException
import java.net.URL
import java.util.concurrent.CopyOnWriteArraySet
import java.util.concurrent.atomic.AtomicBoolean

/**
 * OpenRing-adapted (MIT) Observe -> Plan -> Act -> Verify automation engine.
 * - Dynamically resolves XenoshAccessibilityService on every step (handles mid-task disconnect/reconnect).
 * - Streams Gemini native Function Calling decisions from server `/api/agent/step` with SSE spec compliance
 *   and automatic exponential-backoff reconnection (up to 2 retries on transient network / 5xx / 429 drops).
 * - Enforces defense-in-depth confirmation gates BOTH server-side and client-side before public/external actions.
 * - Emits immutable JSON snapshot copies to prevent ConcurrentModificationException across threads.
 * - Supports live Pause, Resume, and Emergency Stop across Observe, Plan, Act, and Verify boundaries.
 */
object DeviceAgentController {

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private var activeJob: Job? = null

    private val pausedFlag = AtomicBoolean(false)
    private val stoppedFlag = AtomicBoolean(false)
    @Volatile
    private var resumeSignal: CompletableDeferred<Unit>? = null
    @Volatile
    private var confirmSignal: CompletableDeferred<Boolean>? = null

    private val listeners = CopyOnWriteArraySet<(JSONObject) -> Unit>()

    @Volatile
    private var lastSnapshotJson: String = JSONObject().put("status", "idle").toString()

    private const val MAX_STEPS = 12
    private const val MAX_SSE_RETRIES = 2

    private val CLIENT_EXTERNAL_RISK_REGEX = Regex(
        "\\b(send|post|publish|comment|reply|share|repost|retweet|tweet|submit|pay|buy|order|purchase|checkout|transfer|send\\s*money|delete|uninstall|deactivate|remove\\s*account|upload|confirm\\s*order|place\\s*order|send\\s*message|send\\s*dm)\\b|भेज|पोस्ट|कमेंट|शेयर|पेमेंट|डिलीट|खरीद",
        RegexOption.IGNORE_CASE
    )

    private val CLIENT_SENSITIVE_FIELD_REGEX = Regex(
        "\\b(password|passcode|pin|otp|cvv|card\\s*number|upi\\s*pin|verification\\s*code)\\b",
        RegexOption.IGNORE_CASE
    )

    fun addListener(listener: (JSONObject) -> Unit) {
        listeners.add(listener)
    }

    fun removeListener(listener: (JSONObject) -> Unit) {
        listeners.remove(listener)
    }

    fun getStatusJson(): String = lastSnapshotJson

    private fun emit(payload: JSONObject) {
        val serialized = payload.toString()
        lastSnapshotJson = serialized
        for (l in listeners) {
            try {
                // Deliver a fresh JSON copy per listener so UI threads never race on shared JSONObject/JSONArray
                l(JSONObject(serialized))
            } catch (_: Exception) {}
        }
    }

    private fun snapshotSteps(steps: JSONArray): JSONArray = JSONArray(steps.toString())

    fun pause() {
        pausedFlag.set(true)
        if (resumeSignal == null || resumeSignal?.isCompleted == true) {
            resumeSignal = CompletableDeferred()
        }
        emit(JSONObject(lastSnapshotJson).apply {
            put("status", "paused")
            put("phase", "paused")
        })
    }

    fun resume() {
        pausedFlag.set(false)
        resumeSignal?.complete(Unit)
        resumeSignal = null
        emit(JSONObject(lastSnapshotJson).apply {
            put("status", "running")
        })
    }

    fun emergencyStop(context: Context? = null) {
        stoppedFlag.set(true)
        pausedFlag.set(false)
        resumeSignal?.complete(Unit)
        resumeSignal = null
        confirmSignal?.complete(false)
        confirmSignal = null
        activeJob?.cancel()
        activeJob = null
        XenoshAccessibilityService.instance?.setTaskActive(false)
        context?.let { AgentNotificationHelper.cancel(it.applicationContext) }
        emit(JSONObject(lastSnapshotJson).apply {
            put("status", "stopped")
            put("phase", "stopped")
            put("message", "Emergency stop activated. All screen actions cancelled.")
            remove("pendingConfirmation")
        })
    }

    fun resolveConfirmation(approved: Boolean) {
        confirmSignal?.complete(approved)
        confirmSignal = null
    }

    private fun computeProgressPct(status: String, phase: String, completedSteps: Int): Int {
        if (status == "done") return 100
        val stageBase = when (phase) {
            "observe" -> 14
            "plan" -> 28
            "show" -> 42
            "confirm" -> 54
            "act" -> 68
            "verify" -> 82
            else -> 0
        }
        val stepBoost = (completedSteps * 4).coerceAtMost(14)
        // Never falsely report 100% until finish_task explicitly sets status="done"
        return (stageBase + stepBoost).coerceIn(0, 96)
    }

    fun startTask(context: Context, goal: String) {
        val cleanGoal = goal.trim().take(600)
        if (cleanGoal.isEmpty()) return

        if (XenoshAccessibilityService.instance == null) {
            emit(JSONObject().apply {
                put("status", "error")
                put("phase", "error")
                put("goal", cleanGoal)
                put("progressPct", 0)
                put("accessibilityEnabled", false)
                put("message", "Enable Xenosh Accessibility Service in Android Settings first. On Android 16 sideloaded APKs: Settings → Apps → Xenosh → ⋮ → Allow restricted settings.")
                put("steps", JSONArray())
            })
            return
        }

        // Cancel any previous run safely
        activeJob?.cancel()
        confirmSignal?.complete(false)
        confirmSignal = null
        stoppedFlag.set(false)
        pausedFlag.set(false)
        resumeSignal = null

        val appCtx = context.applicationContext
        val stepsArray = JSONArray()
        val historyArray = JSONArray()

        // Explicitly activate the Accessibility task gate & display transparent live notification with Stop button
        XenoshAccessibilityService.instance?.setTaskActive(true)
        AgentNotificationHelper.showActiveTask(
            appCtx,
            "Xenosh Phone Agent Active",
            "Task: $cleanGoal"
        )

        activeJob = scope.launch {
            try {
                emitState("running", "observe", cleanGoal, "Starting task: $cleanGoal", stepsArray)

                var completed = false

                for (stepNum in 1..MAX_STEPS) {
                    if (stoppedFlag.get() || !isActive) break
                    awaitIfPaused()
                    if (stoppedFlag.get() || !isActive) break

                    // Always resolve live AccessibilityService instance (handles mid-task toggle/reconnect)
                    val observeSvc = XenoshAccessibilityService.instance
                    if (observeSvc == null) {
                        emitState(
                            "error",
                            "error",
                            cleanGoal,
                            "Accessibility Service disconnected. Re-enable Xenosh in Settings to continue.",
                            stepsArray
                        )
                        completed = true
                        break
                    }
                    observeSvc.setTaskActive(true)

                    // 1. OBSERVE
                    emitState("running", "observe", cleanGoal, "Step $stepNum: Observing screen...", stepsArray)
                    AgentNotificationHelper.showActiveTask(
                        appCtx,
                        "Xenosh Agent · Step $stepNum",
                        "Observing screen for: $cleanGoal"
                    )
                    var beforeState = observeSvc.captureCompactScreenState()
                    // Cold-start guard: wait until target app actually replaces Xenosh/splash and renders nodes
                    var observeTries = 0
                    while (observeTries < 3 &&
                        beforeState.optString("blockedReason", "").isBlank() &&
                        (beforeState.optString("packageName", "unknown").let { it == "unknown" || it == appCtx.packageName } ||
                            (beforeState.optJSONArray("nodes")?.length() ?: 0) <= 1)
                    ) {
                        observeTries++
                        delay(750L)
                        if (stoppedFlag.get() || !isActive) break
                        beforeState = observeSvc.captureCompactScreenState()
                    }
                    val blockedReason = beforeState.optString("blockedReason", "")
                    if (blockedReason.isNotBlank()) {
                        stepsArray.put(makeStepObj(stepNum, "observe", "security_gate", blockedReason, "error"))
                        emitState("stopped", "blocked", cleanGoal, blockedReason, stepsArray)
                        completed = true
                        break
                    }
                    val beforeFp = observeSvc.computeScreenFingerprint(beforeState)

                    // 2. PLAN (server /api/agent/step SSE with retries & deterministic fast-path)
                    emitState("running", "plan", cleanGoal, "Step $stepNum: Planning next action...", stepsArray)
                    val plan = requestNextActionWithRetry(appCtx, cleanGoal, beforeState, historyArray, stepNum)
                    if (stoppedFlag.get() || !isActive) break

                    if (plan == null) {
                        emitState("error", "error", cleanGoal, "Could not reach Gemini agent planner after retries.", stepsArray)
                        completed = true
                        break
                    }
                    if (plan.has("error")) {
                        emitState("error", "error", cleanGoal, plan.optString("error", "Planner error"), stepsArray)
                        completed = true
                        break
                    }

                    val tool = plan.optString("tool", "")
                    val args = plan.optJSONObject("args") ?: JSONObject()
                    val reasoning = plan.optString("reasoning", tool)
                    var riskLevel = plan.optString("riskLevel", "safe")
                    var needsConfirm = plan.optBoolean("requiresConfirmation", false)
                    var confirmReason = plan.optString("confirmationReason", "")

                    // Terminal planning tools
                    if (tool == "finish_task") {
                        val summary = args.optString("summary", "Task completed.")
                        stepsArray.put(makeStepObj(stepNum, "verify", tool, summary, "done"))
                        emitState("done", "verify", cleanGoal, summary, stepsArray)
                        completed = true
                        break
                    }
                    if (tool == "cannot_complete") {
                        val reason = args.optString("reason", "Stopped safely due to a screen restriction.")
                        stepsArray.put(makeStepObj(stepNum, "verify", tool, reason, "error"))
                        emitState("stopped", "error", cleanGoal, reason, stepsArray)
                        completed = true
                        break
                    }

                    // Client-side defense-in-depth risk check before ANY UI interaction
                    val targetNodeId = if (args.has("node_id")) args.optInt("node_id") else null
                    val targetLabel = listOf(
                        observeSvc.getNodeLabel(targetNodeId),
                        args.optString("text", ""),
                        args.optString("content_desc", "")
                    ).filter { it.isNotBlank() }.joinToString(" ")

                    if (tool == "tap_node" || tool == "long_press" || tool == "type_text") {
                        if (observeSvc.isNodeSensitive(targetNodeId) || CLIENT_SENSITIVE_FIELD_REGEX.containsMatchIn(targetLabel)) {
                            riskLevel = "blocked"
                            confirmReason = "Blocked: password, PIN, or OTP fields cannot be automated."
                        } else if (!needsConfirm && CLIENT_EXTERNAL_RISK_REGEX.containsMatchIn(targetLabel) &&
                            (tool != "type_text" || args.optBoolean("press_enter", false))
                        ) {
                            riskLevel = "confirm"
                            needsConfirm = true
                            confirmReason = "About to interact with \"${targetLabel.take(48)}\", which may post, send, share, pay, or delete."
                        }
                    }

                    // Blocked credential fields are ALWAYS refused
                    if (riskLevel == "blocked") {
                        val msg = confirmReason.ifBlank { "Blocked: password/OTP fields cannot be automated." }
                        stepsArray.put(makeStepObj(stepNum, "act", tool, msg, "error"))
                        emitState("stopped", "blocked", cleanGoal, msg, stepsArray)
                        completed = true
                        break
                    }

                    // Mandatory Confirmation Gate for externally visible actions
                    if (needsConfirm || tool == "ask_user_confirmation") {
                        val summary = args.optString("action_summary", confirmReason.ifBlank { reasoning })
                        val target = args.optString("target", "")
                        val preview = args.optString("content_preview", "")

                        val deferred = CompletableDeferred<Boolean>()
                        confirmSignal = deferred

                        emit(JSONObject().apply {
                            put("status", "awaiting_confirmation")
                            put("phase", "confirm")
                            put("goal", cleanGoal)
                            put("progressPct", computeProgressPct("awaiting_confirmation", "confirm", stepsArray.length()))
                            put("accessibilityEnabled", true)
                            put("message", summary)
                            put("steps", snapshotSteps(stepsArray))
                            put("pendingConfirmation", JSONObject().apply {
                                put("summary", summary)
                                put("target", target)
                                put("preview", preview)
                                put("reason", confirmReason)
                            })
                        })

                        val approved = deferred.await()
                        confirmSignal = null
                        if (stoppedFlag.get() || !isActive) break

                        if (!approved) {
                            stepsArray.put(makeStepObj(stepNum, "act", tool, "Cancelled by user", "error"))
                            emitState("stopped", "cancelled", cleanGoal, "Action cancelled by user.", stepsArray)
                            completed = true
                            break
                        }

                        if (tool == "ask_user_confirmation") {
                            historyArray.put(JSONObject().apply {
                                put("step", stepNum)
                                put("tool", tool)
                                put("args", args)
                                put("result", "User explicitly approved this action.")
                                put("verified", true)
                            })
                            stepsArray.put(makeStepObj(stepNum, "act", tool, "Approved: $summary", "done"))
                            continue
                        }
                    }

                    awaitIfPaused()
                    if (stoppedFlag.get() || !isActive) break

                    val actSvc = XenoshAccessibilityService.instance
                    if (actSvc == null) {
                        emitState("error", "error", cleanGoal, "Accessibility Service disconnected before acting.", stepsArray)
                        completed = true
                        break
                    }

                    // 3. ACT
                    emitState("running", "act", cleanGoal, "Step $stepNum: $reasoning", stepsArray)
                    val (ok, detail) = executeTool(appCtx, actSvc, tool, args)

                    // Brief settle delay for animations/transitions (longer for cold-start app launches like WhatsApp)
                    val waitMs = if (tool == "launch_app") 1850L else if (tool == "wait") {
                        args.optLong("ms", 750L).coerceIn(250L, 2500L)
                    } else 680L
                    delay(waitMs)

                    awaitIfPaused()
                    if (stoppedFlag.get() || !isActive) break

                    // 4. VERIFY
                    val verifySvc = XenoshAccessibilityService.instance
                    emitState("running", "verify", cleanGoal, "Step $stepNum: Verifying screen...", stepsArray)
                    val afterFp = if (verifySvc != null) {
                        verifySvc.computeScreenFingerprint(verifySvc.captureCompactScreenState())
                    } else beforeFp
                    val changed = beforeFp != afterFp
                    val verified = ok && (changed || tool == "wait" || tool == "read_screen")

                    stepsArray.put(
                        makeStepObj(
                            stepNum,
                            "verify",
                            tool,
                            if (verified) detail else "$detail (no visible change)",
                            if (ok) "done" else "error"
                        )
                    )

                    historyArray.put(JSONObject().apply {
                        put("step", stepNum)
                        put("tool", tool)
                        put("args", args)
                        put("result", detail)
                        put("verified", verified)
                    })

                    emitState("running", "verify", cleanGoal, detail, stepsArray)
                }

                if (!completed && !stoppedFlag.get()) {
                    emitState(
                        "stopped",
                        "done",
                        cleanGoal,
                        "Stopped after reaching $MAX_STEPS steps safely.",
                        stepsArray
                    )
                }
            } catch (_: CancellationException) {
                // Clean emergency stop exit
            } catch (e: Exception) {
                emitState("error", "error", cleanGoal, e.message ?: "Agent loop error.", stepsArray)
            } finally {
                XenoshAccessibilityService.instance?.setTaskActive(false)
                AgentNotificationHelper.cancel(appCtx)
                confirmSignal = null
                activeJob = null
            }
        }
    }

    private suspend fun awaitIfPaused() {
        while (pausedFlag.get() && !stoppedFlag.get()) {
            val sig = resumeSignal ?: CompletableDeferred<Unit>().also { resumeSignal = it }
            sig.await()
        }
    }

    private fun executeTool(
        context: Context,
        svc: XenoshAccessibilityService,
        tool: String,
        args: JSONObject
    ): Pair<Boolean, String> {
        return try {
            when (tool) {
                "launch_app" -> {
                    val pkg = args.optString("package_name", "").trim()
                    val appName = args.optString("app_name", "").trim()
                    val resolvedPkg = pkg.ifBlank { resolveKnownPackage(appName) }
                    if (resolvedPkg == "com.android.settings" || appName.equals("settings", ignoreCase = true)) {
                        context.startActivity(Intent(Settings.ACTION_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
                        return true to "Opened Settings"
                    }
                    if (resolvedPkg.isBlank()) return false to "Unknown app: $appName"
                    val launch = context.packageManager.getLaunchIntentForPackage(resolvedPkg)
                        ?: if (resolvedPkg == "com.whatsapp") {
                            context.packageManager.getLaunchIntentForPackage("com.whatsapp.w4b")
                        } else {
                            null
                        }
                    if (launch == null) {
                        return false to "$appName is not installed."
                    }
                    launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                    context.startActivity(launch)
                    true to "Opened ${appName.ifBlank { resolvedPkg }}"
                }
                "read_screen" -> true to "Screen snapshot refreshed"
                "tap_node" -> {
                    val nodeId = if (args.has("node_id")) args.optInt("node_id") else null
                    val label = args.optString("text", "").ifBlank { args.optString("content_desc", "") }.ifBlank { null }
                    val x = if (args.has("x")) args.optDouble("x").toFloat() else null
                    val y = if (args.has("y")) args.optDouble("y").toFloat() else null
                    svc.tapNodeOrCoords(nodeId, label, x, y)
                }
                "long_press" -> {
                    val nodeId = if (args.has("node_id")) args.optInt("node_id") else null
                    val label = args.optString("text", "").ifBlank { null }
                    val x = if (args.has("x")) args.optDouble("x").toFloat() else null
                    val y = if (args.has("y")) args.optDouble("y").toFloat() else null
                    svc.longPressNodeOrCoords(nodeId, label, x, y)
                }
                "type_text" -> {
                    val nodeId = if (args.has("node_id")) args.optInt("node_id") else null
                    val text = args.optString("text", "")
                    val clearFirst = args.optBoolean("clear_first", true)
                    val pressEnter = args.optBoolean("press_enter", false)
                    val res = svc.typeTextIntoNode(nodeId, text, clearFirst)
                    if (res.first && pressEnter) {
                        svc.submitInputImeAction(nodeId)
                    }
                    res
                }
                "scroll" -> {
                    val dir = args.optString("direction", "down")
                    val nodeId = if (args.has("node_id")) args.optInt("node_id") else null
                    svc.scrollDirection(dir, nodeId)
                }
                "navigate" -> svc.performGlobalNav(args.optString("action", "back"))
                "wait" -> true to (args.optString("reason", "Waited briefly"))
                else -> false to "Unsupported tool: $tool"
            }
        } catch (e: Exception) {
            false to (e.message ?: "Action failed safely.")
        }
    }

    private fun resolveKnownPackage(name: String): String {
        return when (name.lowercase().trim()) {
            "instagram", "insta" -> "com.instagram.android"
            "whatsapp", "watsep" -> "com.whatsapp"
            "youtube", "yt" -> "com.google.android.youtube"
            "spotify" -> "com.spotify.music"
            "maps", "google maps" -> "com.google.android.apps.maps"
            "telegram" -> "org.telegram.messenger"
            "chrome" -> "com.android.chrome"
            "calculator" -> "com.google.android.calculator"
            "calendar" -> "com.google.android.calendar"
            "clock" -> "com.google.android.deskclock"
            "settings" -> "com.android.settings"
            "play store", "playstore" -> "com.android.vending"
            "messages", "sms" -> "com.google.android.apps.messaging"
            else -> ""
        }
    }

    private suspend fun requestNextActionWithRetry(
        context: Context,
        goal: String,
        screenState: JSONObject,
        history: JSONArray,
        stepNumber: Int
    ): JSONObject? {
        var lastResult: JSONObject? = null
        for (attempt in 0..MAX_SSE_RETRIES) {
            if (stoppedFlag.get()) return null
            val (result, retryable) = requestNextActionFromServer(context, goal, screenState, history, stepNumber)
            lastResult = result
            if (!retryable || attempt == MAX_SSE_RETRIES) {
                return result
            }
            val backoffMs = if (attempt == 0) 900L else 2200L
            emit(JSONObject(lastSnapshotJson).apply {
                put("status", "running")
                put("phase", "plan")
                put("message", "Connection hiccup — retrying step $stepNumber (${attempt + 1}/$MAX_SSE_RETRIES)...")
            })
            delay(backoffMs)
        }
        return lastResult
    }

    /**
     * Returns Pair(resultJsonOrNull, shouldRetry).
     */
    private fun requestNextActionFromServer(
        context: Context,
        goal: String,
        screenState: JSONObject,
        history: JSONArray,
        stepNumber: Int
    ): Pair<JSONObject?, Boolean> {
        var conn: HttpURLConnection? = null
        return try {
            val url = URL("${BuildConfig.NOVA_API_BASE_URL}/api/agent/step")
            conn = (url.openConnection() as HttpURLConnection).apply {
                requestMethod = "POST"
                connectTimeout = 10000
                readTimeout = 28000
                doOutput = true
                setRequestProperty("Content-Type", "application/json")
                setRequestProperty("Accept", "text/event-stream")
                SecureKeyStore.getSecret(context, "auth_bearer")?.let { token ->
                    setRequestProperty("Authorization", "Bearer $token")
                }
            }

            val body = JSONObject().apply {
                put("goal", goal)
                put("screenState", screenState)
                put("history", history)
                put("stepNumber", stepNumber)
            }
            conn.outputStream.use { it.write(body.toString().toByteArray(Charsets.UTF_8)) }

            val code = conn.responseCode
            if (code !in 200..299) {
                val errBody = try {
                    conn.errorStream?.bufferedReader(Charsets.UTF_8)?.use { it.readText() }.orEmpty()
                } catch (_: Exception) { "" }
                val parsedMsg = try {
                    JSONObject(errBody).optString("error", "").takeIf { it.isNotBlank() }
                } catch (_: Exception) { null }
                val retryable = code == 429 || code in 500..504
                return JSONObject().put("error", parsedMsg ?: "Agent server returned HTTP $code") to retryable
            }

            var actionObj: JSONObject? = null
            var errorText: String? = null
            var currentEvent = ""
            BufferedReader(InputStreamReader(conn.inputStream, Charsets.UTF_8)).use { br ->
                var line: String?
                while (br.readLine().also { line = it } != null) {
                    if (stoppedFlag.get()) break
                    val l = line.orEmpty()
                    if (l.isEmpty()) {
                        currentEvent = ""
                    } else if (l.startsWith("event:")) {
                        currentEvent = l.substringAfter("event:").trim()
                    } else if (l.startsWith("data:")) {
                        val raw = l.substringAfter("data:").trim()
                        if (raw.isEmpty()) continue
                        try {
                            val obj = JSONObject(raw)
                            when (currentEvent) {
                                "action" -> actionObj = obj
                                "error" -> errorText = obj.optString("error", "Planner error")
                            }
                        } catch (_: Exception) {}
                    }
                }
            }
            when {
                actionObj != null -> actionObj to false
                errorText != null -> JSONObject().put("error", errorText) to false
                else -> null to true
            }
        } catch (_: SocketTimeoutException) {
            JSONObject().put("error", "Planner timed out waiting for Gemini.") to true
        } catch (e: IOException) {
            JSONObject().put("error", e.message ?: "Network interrupted while contacting planner.") to true
        } catch (e: Exception) {
            JSONObject().put("error", e.message ?: "Unexpected planner error.") to false
        } finally {
            try { conn?.disconnect() } catch (_: Exception) {}
        }
    }

    private fun emitState(
        status: String,
        phase: String,
        goal: String,
        message: String,
        steps: JSONArray
    ) {
        var doneCount = 0
        for (i in 0 until steps.length()) {
            if (steps.optJSONObject(i)?.optString("status") == "done") doneCount++
        }
        emit(JSONObject().apply {
            put("status", status)
            put("phase", phase)
            put("goal", goal)
            put("message", message)
            put("progressPct", computeProgressPct(status, phase, doneCount))
            put("accessibilityEnabled", XenoshAccessibilityService.isServiceEnabled())
            put("steps", snapshotSteps(steps))
        })
    }

    private fun makeStepObj(
        step: Int,
        phase: String,
        tool: String,
        summary: String,
        status: String
    ): JSONObject = JSONObject().apply {
        put("id", "s$step")
        put("step", step)
        put("phase", phase)
        put("tool", tool)
        put("summary", summary)
        put("status", status)
    }
}
