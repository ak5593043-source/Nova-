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

    private const val MAX_SSE_RETRIES = 2
    private const val MAX_CONSECUTIVE_STALLS = 4
    private const val MAX_CONSECUTIVE_FAILURES = 3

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
        val searchSpec = parseSearchGoal(cleanGoal)
        val plannedSteps = buildNamedTaskPlan(cleanGoal, searchSpec)
        val failedActionCounts = mutableMapOf<String, Int>()
        var consecutiveFailures = 0
        var consecutiveNoChange = 0
        var lastObservedScreen = JSONObject().put("packageName", "unknown").put("nodeCount", 0)
        var failureReason = ""

        // Explicitly activate the Accessibility task gate & display transparent live notification with Stop button
        XenoshAccessibilityService.instance?.clearTrace()
        XenoshAccessibilityService.instance?.recordTrace("START goal=$cleanGoal spec=${searchSpec?.packageName}:${searchSpec?.query}")
        XenoshAccessibilityService.instance?.setTaskActive(true)
        AgentNotificationHelper.showActiveTask(
            appCtx,
            "Xenosh Phone Agent Active",
            formatNotificationSteps(plannedSteps, "Starting: $cleanGoal")
        )

        activeJob = scope.launch {
            try {
                var completed = false
                var stepNum = 0
                val targetPkg = searchSpec?.packageName.orEmpty()
                markPlannedStep(plannedSteps, 0, "running")
                emitState(
                    "running", "observe", cleanGoal, "Starting task: $cleanGoal",
                    stepsArray, plannedSteps, lastObservedScreen, failureReason
                )

                // Continuous unbounded loop: keeps going step after step until verified complete,
                // blocked by a safety gate, paused/stopped by user, or genuinely stalled.
                while (!stoppedFlag.get() && isActive) {
                    stepNum++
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
                            stepsArray,
                            plannedSteps
                        )
                        completed = true
                        break
                    }
                    observeSvc.setTaskActive(true)

                    // 1. OBSERVE (with extended cold-start wait when switching into a target app like WhatsApp)
                    val waitingForTarget = targetPkg.isNotBlank() && historyArray.length() >= 1
                    emitState(
                        "running",
                        "observe",
                        cleanGoal,
                        "Step $stepNum: Reading screen...",
                        stepsArray,
                        plannedSteps
                    )
                    var beforeState = observeSvc.captureCompactScreenState()
                    val maxTries = if (waitingForTarget) 6 else 4
                    var observeTries = 0
                    while (observeTries < maxTries &&
                        beforeState.optString("blockedReason", "").isBlank() &&
                        (
                            beforeState.optString("packageName", "unknown").let {
                                it == "unknown" || it == appCtx.packageName
                            } ||
                            (beforeState.optJSONArray("nodes")?.length() ?: 0) <= (if (waitingForTarget) 3 else 1) ||
                            (waitingForTarget && !packagesMatch(beforeState.optString("packageName", ""), targetPkg) && observeTries < 3)
                        )
                    ) {
                        observeTries++
                        val prevEv = observeSvc.lastUiEventAtMs
                        observeSvc.awaitUiSettle(prevEv, minWaitMs = 180L, maxWaitMs = 650L, settleDebounceMs = 95L)
                        if (stoppedFlag.get() || !isActive) break
                        beforeState = observeSvc.captureCompactScreenState()
                    }
                    val blockedReason = beforeState.optString("blockedReason", "")
                    lastObservedScreen = summarizeObservedScreen(beforeState)
                    if (blockedReason.isNotBlank()) {
                        failureReason = blockedReason
                        stepsArray.put(makeStepObj(stepNum, "observe", "security_gate", blockedReason, "error"))
                        emitState("stopped", "blocked", cleanGoal, blockedReason, stepsArray, plannedSteps, lastObservedScreen, failureReason)
                        completed = true
                        break
                    }
                    val beforeFp = observeSvc.computeScreenFingerprint(beforeState)

                    // 2. PLAN — check built-in reliable uncapped native multi-step search fast-path FIRST,
                    // then fall back seamlessly to Gemini /api/agent/step planner
                    val localPlan = tryLocalMultiStepAction(observeSvc, searchSpec, beforeState, historyArray)
                    val plan = if (localPlan != null) {
                        localPlan
                    } else {
                        emitState(
                            "running",
                            "plan",
                            cleanGoal,
                            "Step $stepNum: Planning next action...",
                            stepsArray,
                            plannedSteps
                        )
                        requestNextActionWithRetry(appCtx, cleanGoal, beforeState, historyArray, stepNum)
                    }
                    if (stoppedFlag.get() || !isActive) break

                    if (plan == null) {
                        emitState(
                            "error",
                            "error",
                            cleanGoal,
                            "Could not reach agent planner after retries.",
                            stepsArray,
                            plannedSteps
                        )
                        completed = true
                        break
                    }
                    if (plan.has("error")) {
                        emitState(
                            "error",
                            "error",
                            cleanGoal,
                            plan.optString("error", "Planner error"),
                            stepsArray,
                            plannedSteps
                        )
                        completed = true
                        break
                    }

                    val tool = plan.optString("tool", "")
                    val args = plan.optJSONObject("args") ?: JSONObject()
                    val reasoning = plan.optString("reasoning", tool)
                    val plannedIdx = plan.optInt("plannedStepIdx", -1)
                    var riskLevel = plan.optString("riskLevel", "safe")
                    var needsConfirm = plan.optBoolean("requiresConfirmation", false)
                    var confirmReason = plan.optString("confirmationReason", "")

                    // Terminal planning tools — NEVER accept premature finish_task before verifying objective!
                    if (tool == "finish_task") {
                        val prematureReason = verifyObjectiveIncompleteReason(searchSpec, beforeState, historyArray)
                        if (prematureReason != null && consecutiveNoChange < MAX_CONSECUTIVE_STALLS) {
                            historyArray.put(JSONObject().apply {
                                put("step", stepNum)
                                put("tool", "finish_task_rejected")
                                put("args", args)
                                put("result", "Rejected premature completion: $prematureReason")
                                put("verified", false)
                            })
                            stepsArray.put(makeStepObj(stepNum, "verify", "verify_objective", "Continuing: $prematureReason", "running"))
                            emitState(
                                "running",
                                "verify",
                                cleanGoal,
                                "Continuing task: $prematureReason",
                                stepsArray,
                                plannedSteps,
                                lastObservedScreen,
                                ""
                            )
                            observeSvc.awaitUiSettle(observeSvc.lastUiEventAtMs, minWaitMs = 150L, maxWaitMs = 450L)
                            continue
                        }
                        val summary = args.optString("summary", "Task completed.")
                        markAllPlannedStepsDone(plannedSteps)
                        stepsArray.put(makeStepObj(stepNum, "verify", tool, summary, "done"))
                        emitState("done", "verify", cleanGoal, summary, stepsArray, plannedSteps, lastObservedScreen, "")
                        AgentNotificationHelper.showActiveTask(
                            appCtx,
                            "Xenosh Task Complete ✓",
                            summary
                        )
                        completed = true
                        break
                    }
                    if (tool == "cannot_complete") {
                        val reason = args.optString("reason", "Stopped safely due to a screen restriction.")
                        failureReason = reason
                        stepsArray.put(makeStepObj(stepNum, "verify", tool, reason, "error"))
                        emitState("stopped", "error", cleanGoal, reason, stepsArray, plannedSteps, lastObservedScreen, failureReason)
                        completed = true
                        break
                    }

                    // Loop-breaker: never repeatedly execute the exact same failed action
                    val actionSignature = "$tool|${args.optString("node_id", "")}|${args.optString("text", "").take(32)}|${args.optString("package_name", "")}"
                    if ((failedActionCounts[actionSignature] ?: 0) >= 2) {
                        val msg = "Action \"$reasoning\" failed repeatedly. Stopped safely to avoid looping."
                        failureReason = msg
                        stepsArray.put(makeStepObj(stepNum, "verify", "loop_guard", msg, "error"))
                        emitState("error", "error", cleanGoal, msg, stepsArray, plannedSteps, lastObservedScreen, failureReason)
                        completed = true
                        break
                    }

                    if (plannedIdx >= 0) {
                        markPlannedStep(plannedSteps, plannedIdx, "running")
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

                    // 3. ACT (record event clock BEFORE action for reactive fast UI settle detection)
                    val preActionEventMs = actSvc.lastUiEventAtMs
                    emitState("running", "act", cleanGoal, "Step $stepNum: $reasoning", stepsArray, plannedSteps, lastObservedScreen, "")
                    AgentNotificationHelper.showActiveTask(
                        appCtx,
                        "Xenosh Agent · Step $stepNum",
                        formatNotificationSteps(plannedSteps, reasoning)
                    )
                    var (ok, detail) = executeTool(appCtx, actSvc, tool, args)

                    // Smart on-device recovery if search input needed one extra beat to open after tapping Search
                    if (!ok && (tool == "direct_search_type" || tool == "type_text")) {
                        actSvc.awaitUiSettle(preActionEventMs, minWaitMs = 220L, maxWaitMs = 680L)
                        val freshSvc = XenoshAccessibilityService.instance
                        if (freshSvc != null && !stoppedFlag.get()) {
                            val retryRes = if (tool == "direct_search_type") {
                                val targetPkgRetry = args.optString("package_name", targetPkg)
                                val qRetry = args.optString("text", searchSpec?.query.orEmpty())
                                var res = freshSvc.findAndTypeIntoSearchInput(targetPkgRetry, qRetry)
                                if (!res.first) {
                                    // Try a REAL touch gesture on the search bar center (handles custom pills that swallow ACTION_CLICK)!
                                    val preRetryEv = freshSvc.lastUiEventAtMs
                                    val tapped = freshSvc.forceTapSearchTriggerByGesture(targetPkgRetry)
                                    if (!tapped.first) freshSvc.findAndTapSearchTrigger(targetPkgRetry)
                                    freshSvc.awaitUiSettle(preRetryEv, minWaitMs = 260L, maxWaitMs = 950L)
                                    res = freshSvc.findAndTypeIntoSearchInput(targetPkgRetry, qRetry)
                                }
                                res
                            } else {
                                freshSvc.captureCompactScreenState()
                                val retryArgs = JSONObject(args.toString()).apply { remove("node_id") }
                                executeTool(appCtx, freshSvc, tool, retryArgs)
                            }
                            ok = retryRes.first
                            detail = retryRes.second
                        }
                    }

                    // Fast event-driven UI settle: moves straight to next step once UI stabilizes
                    when (tool) {
                        "launch_app" -> actSvc.awaitUiSettle(preActionEventMs, minWaitMs = 450L, maxWaitMs = 2800L, settleDebounceMs = 150L)
                        "direct_search_open" -> actSvc.awaitUiSettle(preActionEventMs, minWaitMs = 220L, maxWaitMs = 1100L, settleDebounceMs = 110L)
                        "direct_search_type" -> actSvc.awaitUiSettle(preActionEventMs, minWaitMs = 300L, maxWaitMs = 1200L, settleDebounceMs = 130L)
                        "wait" -> delay(args.optLong("ms", 600L).coerceIn(200L, 2000L))
                        "type_text" -> actSvc.awaitUiSettle(preActionEventMs, minWaitMs = 240L, maxWaitMs = 1000L, settleDebounceMs = 120L)
                        else -> actSvc.awaitUiSettle(preActionEventMs, minWaitMs = 180L, maxWaitMs = 900L, settleDebounceMs = 105L)
                    }

                    awaitIfPaused()
                    if (stoppedFlag.get() || !isActive) break

                    // 4. VERIFY
                    val verifySvc = XenoshAccessibilityService.instance
                    emitState("running", "verify", cleanGoal, "Step $stepNum: Verifying screen...", stepsArray, plannedSteps, lastObservedScreen, "")
                    val afterState = verifySvc?.captureCompactScreenState()
                    if (afterState != null) {
                        lastObservedScreen = summarizeObservedScreen(afterState)
                    }
                    val afterFp = if (verifySvc != null && afterState != null) {
                        verifySvc.computeScreenFingerprint(afterState)
                    } else beforeFp
                    val changed = beforeFp != afterFp
                    val verified = ok && (changed || tool == "wait" || tool == "read_screen" || tool == "type_text" || tool == "direct_search_type")

                    if (changed || tool == "type_text" || tool == "direct_search_type") {
                        consecutiveNoChange = 0
                    } else if (tool != "wait" && tool != "read_screen") {
                        consecutiveNoChange++
                    }

                    if (ok) {
                        consecutiveFailures = 0
                        failedActionCounts.remove(actionSignature)
                        if (plannedIdx >= 0) {
                            markPlannedStep(plannedSteps, plannedIdx, "done")
                        }
                    } else {
                        consecutiveFailures++
                        failedActionCounts[actionSignature] = (failedActionCounts[actionSignature] ?: 0) + 1
                        failureReason = detail
                    }

                    val tracePkg = afterState?.optString("packageName", "?") ?: "?"
                    val traceNodes = afterState?.optJSONArray("nodes")?.length() ?: 0
                    verifySvc?.recordTrace("#$stepNum $tool ok=$ok chg=$changed pkg=$tracePkg nodes=$traceNodes :: $detail")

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
                        put("ok", ok)
                        put("verified", verified)
                    })

                    emitState("running", "verify", cleanGoal, detail, stepsArray, plannedSteps, lastObservedScreen, if (ok) "" else failureReason)
                    AgentNotificationHelper.showActiveTask(
                        appCtx,
                        "Xenosh Agent · Step $stepNum",
                        formatNotificationSteps(plannedSteps, detail)
                    )

                    if (consecutiveFailures >= MAX_CONSECUTIVE_FAILURES) {
                        val msg = "Stopped after $MAX_CONSECUTIVE_FAILURES consecutive failures: $detail"
                        failureReason = msg
                        emitState("error", "error", cleanGoal, msg, stepsArray, plannedSteps, lastObservedScreen, failureReason)
                        completed = true
                        break
                    }
                    if (consecutiveNoChange >= MAX_CONSECUTIVE_STALLS) {
                        val msg = "Screen stopped changing after $MAX_CONSECUTIVE_STALLS actions. Paused safely so it doesn't loop."
                        failureReason = msg
                        emitState("stopped", "stalled", cleanGoal, msg, stepsArray, plannedSteps, lastObservedScreen, failureReason)
                        completed = true
                        break
                    }
                }

                if (!completed && !stoppedFlag.get()) {
                    emitState(
                        "stopped",
                        "stopped",
                        cleanGoal,
                        "Task stopped.",
                        stepsArray,
                        plannedSteps,
                        lastObservedScreen,
                        failureReason
                    )
                }
            } catch (_: CancellationException) {
                // Clean emergency stop exit
            } catch (e: Exception) {
                emitState("error", "error", cleanGoal, e.message ?: "Agent loop error.", stepsArray, plannedSteps)
            } finally {
                XenoshAccessibilityService.instance?.setTaskActive(false)
                if (JSONObject(lastSnapshotJson).optString("status") != "done") {
                    AgentNotificationHelper.cancel(appCtx)
                }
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
                "direct_search_open" -> {
                    val targetPkg = args.optString("package_name", "")
                    svc.findAndTapSearchTrigger(targetPkg)
                }
                "direct_search_type" -> {
                    val targetPkg = args.optString("package_name", "")
                    val query = args.optString("text", "")
                    svc.findAndTypeIntoSearchInput(targetPkg, query)
                }
                "direct_open_match" -> {
                    val query = args.optString("text", "")
                    svc.findAndTapMatchingResult(query)
                }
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

    private data class SearchGoalSpec(
        val appDisplayName: String,
        val appKey: String,
        val packageName: String,
        val query: String,
        val openFirstMatch: Boolean,
        val hasFollowUpAfterSearch: Boolean
    )

    private fun packagesMatch(actual: String, target: String): Boolean {
        if (actual.equals(target, ignoreCase = true)) return true
        if (target == "com.whatsapp" && actual == "com.whatsapp.w4b") return true
        return false
    }

    private fun parseSearchGoal(goal: String): SearchGoalSpec? {
        val lower = goal.lowercase().trim()
        val appMap = listOf(
            "whatsapp" to ("WhatsApp" to "com.whatsapp"),
            "watsep" to ("WhatsApp" to "com.whatsapp"),
            "watsapp" to ("WhatsApp" to "com.whatsapp"),
            "whatsap" to ("WhatsApp" to "com.whatsapp"),
            "व्हाट्सएप" to ("WhatsApp" to "com.whatsapp"),
            "व्हाट्सऐप" to ("WhatsApp" to "com.whatsapp"),
            "वाट्सऐप" to ("WhatsApp" to "com.whatsapp"),
            "instagram" to ("Instagram" to "com.instagram.android"),
            "insta" to ("Instagram" to "com.instagram.android"),
            "इंस्टाग्राम" to ("Instagram" to "com.instagram.android"),
            "youtube" to ("YouTube" to "com.google.android.youtube"),
            "यूट्यूब" to ("YouTube" to "com.google.android.youtube"),
            "telegram" to ("Telegram" to "org.telegram.messenger"),
            "टेलीग्राम" to ("Telegram" to "org.telegram.messenger"),
            "spotify" to ("Spotify" to "com.spotify.music"),
            "स्पॉटिफाई" to ("Spotify" to "com.spotify.music")
        )
        val matchedApp = appMap.firstOrNull { lower.contains(it.first) } ?: return null
        val hasSearchIntent = Regex(
            "\\b(search|find|dhundho|dhoondho|dhundh|nikalo|khojo)\\b|सर्च|ढूंढो|खोजो",
            RegexOption.IGNORE_CASE
        ).containsMatchIn(lower)
        if (!hasSearchIntent) return null

        // Extract clean person/search query from Hinglish/Hindi/English phrasing
        var q = goal
            // Strip leading "whatsapp kholo aur / open whatsapp and" (including Devanagari Hindi variants)
            .replace(Regex("^(?:open|launch|kholo|khol\\s*kar|kholke|khol|खोलो|खोलकर|खोल|ओपन)?\\s*(?:whatsapp|watsep|watsapp|whatsap|instagram|insta|youtube|telegram|spotify|व्हाट्सएप|व्हाट्सऐप|वाट्सऐप|इंस्टाग्राम|यूट्यूब|टेलीग्राम|स्पॉटिफाई)\\s*(?:open|kholo|khol\\s*kar|kholke|khol|खोलो|खोलकर|खोल|ओपन|pe|par|me|mein|पर|में)?\\s*(?:aur|phir|then|and|,|और|फिर)?\\s*", RegexOption.IGNORE_CASE), " ")
            // Strip trailing "ko search karo / search karke message bhejo..."
            .replace(Regex("\\s*(?:aur|phir|then|and|,|और|फिर)\\s+(?:usse|usko|use|message|massage|msg|dm|chat|text|call|video|bhejo|bhej|send|likho|play|bajao|chalao|open|मैसेज|भेज|कॉल).*$", RegexOption.IGNORE_CASE), " ")
            .replace(Regex("\\s*(?:karke|kar\\s*ke|करके)\\s+(?:message|massage|msg|dm|chat|text|call|video|bhejo|bhej|send|likho|play|bajao|chalao|open|मैसेज|भेज|कॉल).*$", RegexOption.IGNORE_CASE), " ")
            .replace(Regex("\\b(?:search|find|dhundho|dhoondho|dhundh|nikalo|khojo|karo|karna|kar|ko|ka|ki|ke|for|naam|contact|chat|please|plz|bhai|yaar|in|on|par|pe|me|mein)\\b|(?:^|(?<=\\s))(?:सर्च|ढूंढो|खोजो|खोलो|खोल|ओपन|करो|कर|दो|देना|को|का|की|के)(?=\\s|$|[.,!?।])", RegexOption.IGNORE_CASE), " ")
            .replace(Regex("[.,!?।]+"), " ")
            .replace(Regex("\\s+"), " ")
            .trim()

        if (q.length < 2) return null

        val hasFollowUp = Regex(
            "\\b(message|massage|msg|dm|text|bhejo|bhej|send|likho|call|video|play|bajao|chalao|comment|post|share|reply)\\b|मैसेज|भेज|कॉल|बजाओ|चलाओ",
            RegexOption.IGNORE_CASE
        ).containsMatchIn(lower)
        val wantsOpen = hasFollowUp || Regex(
            "\\b(open\\s*chat|chat\\s*kholo|profile\\s*kholo|open\\s*profile|kholo)\\b",
            RegexOption.IGNORE_CASE
        ).containsMatchIn(goal.substringAfter("search", "").ifBlank { "" })

        return SearchGoalSpec(
            appDisplayName = matchedApp.second.first,
            appKey = matchedApp.first,
            packageName = matchedApp.second.second,
            query = q.take(60),
            openFirstMatch = wantsOpen,
            hasFollowUpAfterSearch = hasFollowUp
        )
    }

    private fun buildNamedTaskPlan(goal: String, searchSpec: SearchGoalSpec?): JSONArray {
        val arr = JSONArray()
        fun add(idx: Int, title: String) {
            arr.put(JSONObject().apply {
                put("idx", idx)
                put("step", idx + 1)
                put("title", title)
                put("status", "pending")
            })
        }
        if (searchSpec != null) {
            add(0, "Open ${searchSpec.appDisplayName}")
            add(1, "Tap Search in ${searchSpec.appDisplayName}")
            add(2, "Type \"${searchSpec.query}\"")
            if (searchSpec.hasFollowUpAfterSearch) {
                add(3, "Open \"${searchSpec.query}\" chat")
                add(4, "Complete follow-up (with approval)")
            } else {
                add(3, "Verify \"${searchSpec.query}\" results")
            }
            return arr
        }
        val segments = goal
            .split(Regex("\\s+(?:aur|phir|then|uske\\s*baad|and)\\s+|,\\s*|और\\s+|फिर\\s+", RegexOption.IGNORE_CASE))
            .map { it.trim() }
            .filter { it.length >= 3 }
        if (segments.size >= 2) {
            segments.take(5).forEachIndexed { idx, seg ->
                add(idx, seg.replaceFirstChar { it.uppercase() }.take(44))
            }
        } else {
            add(0, "Read active screen")
            add(1, goal.replaceFirstChar { it.uppercase() }.take(44))
            add(2, "Verify screen result")
        }
        return arr
    }

    private fun markPlannedStep(planned: JSONArray, idx: Int, status: String) {
        if (idx < 0 || idx >= planned.length()) return
        try {
            if (status == "running") {
                for (i in 0 until idx) {
                    val prev = planned.optJSONObject(i) ?: continue
                    if (prev.optString("status") == "running") prev.put("status", "done")
                }
            }
            planned.optJSONObject(idx)?.put("status", status)
        } catch (_: Exception) {}
    }

    private fun markAllPlannedStepsDone(planned: JSONArray) {
        for (i in 0 until planned.length()) {
            try { planned.optJSONObject(i)?.put("status", "done") } catch (_: Exception) {}
        }
    }

    private fun formatNotificationSteps(planned: JSONArray, fallback: String): String {
        val parts = mutableListOf<String>()
        for (i in 0 until planned.length()) {
            val s = planned.optJSONObject(i) ?: continue
            val icon = when (s.optString("status")) {
                "done" -> "✓"
                "running" -> "▶"
                else -> "○"
            }
            parts.add("$icon ${s.optString("title")}")
        }
        return if (parts.isNotEmpty()) parts.joinToString("  •  ").take(140) else fallback
    }

    private fun hasHistoryTool(
        history: JSONArray,
        tool: String,
        textMustContain: String? = null,
        requireSucceeded: Boolean = true
    ): Boolean {
        for (i in 0 until history.length()) {
            val item = history.optJSONObject(i) ?: continue
            if (item.optString("tool") != tool) continue
            if (requireSucceeded && !item.optBoolean("ok", item.optBoolean("verified", false))) continue
            if (textMustContain == null) return true
            val typed = item.optJSONObject("args")?.optString("text", "").orEmpty()
            if (typed.contains(textMustContain, ignoreCase = true)) return true
        }
        return false
    }

    private fun tryLocalMultiStepAction(
        svc: XenoshAccessibilityService,
        spec: SearchGoalSpec?,
        screen: JSONObject,
        history: JSONArray
    ): JSONObject? {
        if (spec == null) return null
        val pkg = screen.optString("packageName", "")
        val nodes = screen.optJSONArray("nodes") ?: JSONArray()

        // Step 0: Open target app if not currently in foreground
        if (!packagesMatch(pkg, spec.packageName)) {
            if (!hasHistoryTool(history, "launch_app", requireSucceeded = false)) {
                return JSONObject().apply {
                    put("tool", "launch_app")
                    put("plannedStepIdx", 0)
                    put("reasoning", "Opening ${spec.appDisplayName}")
                    put("args", JSONObject().apply {
                        put("app_name", spec.appDisplayName)
                        put("package_name", spec.packageName)
                    })
                }
            }
            return null
        }

        val alreadyTyped =
            hasHistoryTool(history, "direct_search_type", spec.query, requireSucceeded = true) ||
                hasHistoryTool(history, "type_text", spec.query, requireSucceeded = true)
        val alreadyTappedSearch =
            hasHistoryTool(history, "direct_search_open", requireSucceeded = true) ||
                hasHistoryTool(history, "tap_node", requireSucceeded = true)

        // Step 2: If an editable search input is already open (uncapped native scan!), type query directly!
        if (!alreadyTyped && svc.hasOpenSearchInput(spec.packageName)) {
            return JSONObject().apply {
                put("tool", "direct_search_type")
                put("plannedStepIdx", 2)
                put("reasoning", "Typing \"${spec.query}\"")
                put("args", JSONObject().apply {
                    put("package_name", spec.packageName)
                    put("text", spec.query)
                })
            }
        }

        // Step 1: Open the Search bar / magnifying glass inside WhatsApp/Instagram/YouTube using uncapped ViewId + BFS!
        if (!alreadyTyped && !alreadyTappedSearch) {
            return JSONObject().apply {
                put("tool", "direct_search_open")
                put("plannedStepIdx", 1)
                put("reasoning", "Opening Search in ${spec.appDisplayName}")
                put("args", JSONObject().apply {
                    put("package_name", spec.packageName)
                    put("text", "Search")
                })
            }
        }

        // If Search was tapped once and the input just opened or is animating in, try typing immediately
        if (!alreadyTyped && alreadyTappedSearch) {
            return JSONObject().apply {
                put("tool", "direct_search_type")
                put("plannedStepIdx", 2)
                put("reasoning", "Typing \"${spec.query}\"")
                put("args", JSONObject().apply {
                    put("package_name", spec.packageName)
                    put("text", spec.query)
                })
            }
        }

        // Step 3: Query is already typed! Verify real results uncapped across the whole app hierarchy.
        if (alreadyTyped) {
            var isLoading = false
            for (i in 0 until nodes.length()) {
                val n = nodes.optJSONObject(i) ?: continue
                val cls = n.optString("cls", "").lowercase()
                val txt = n.optString("text", "").lowercase()
                if (cls.contains("progressbar") || txt.contains("searching") || txt.contains("loading")) {
                    isLoading = true
                    break
                }
            }
            if ((isLoading || nodes.length() <= 2) && !hasHistoryTool(history, "wait")) {
                return JSONObject().apply {
                    put("tool", "wait")
                    put("plannedStepIdx", 3)
                    put("reasoning", "Waiting for \"${spec.query}\" results")
                    put("args", JSONObject().apply {
                        put("ms", 950)
                        put("reason", "Waiting for search results to load")
                    })
                }
            }

            val hasMatch = svc.hasVisibleMatchOnScreen(spec.query)
            if (!spec.hasFollowUpAfterSearch) {
                if (spec.openFirstMatch && hasMatch) {
                    return JSONObject().apply {
                        put("tool", "direct_open_match")
                        put("plannedStepIdx", 3)
                        put("reasoning", "Opening \"${spec.query}\"")
                        put("args", JSONObject().apply {
                            put("text", spec.query)
                        })
                    }
                }
                val foundNote = if (hasMatch) {
                    "${spec.appDisplayName} me \"${spec.query}\" mil gaya — sab steps complete!"
                } else {
                    "${spec.appDisplayName} me \"${spec.query}\" search kar diya hai!"
                }
                return JSONObject().apply {
                    put("tool", "finish_task")
                    put("plannedStepIdx", 3)
                    put("reasoning", foundNote)
                    put("args", JSONObject().apply {
                        put("summary", foundNote)
                    })
                }
            } else if (hasMatch && !hasHistoryTool(history, "direct_open_match", spec.query) && !hasHistoryTool(history, "tap_node", spec.query)) {
                return JSONObject().apply {
                    put("tool", "direct_open_match")
                    put("plannedStepIdx", 3)
                    put("reasoning", "Opening \"${spec.query}\"")
                    put("args", JSONObject().apply {
                        put("text", spec.query)
                    })
                }
            }
        }

        // Fall back to Gemini planner for complex/follow-up/unusual layouts
        return null
    }

    private fun summarizeObservedScreen(state: JSONObject): JSONObject {
        val nodes = state.optJSONArray("nodes") ?: JSONArray()
        val preview = JSONArray()
        for (i in 0 until minOf(nodes.length(), 6)) {
            val n = nodes.optJSONObject(i) ?: continue
            val lbl = n.optString("text", "").ifBlank { n.optString("desc", "") }.trim()
            if (lbl.isNotEmpty()) preview.put(lbl.take(36))
        }
        return JSONObject().apply {
            put("packageName", state.optString("packageName", "unknown"))
            put("nodeCount", nodes.length())
            put("previewLabels", preview)
        }
    }

    private fun verifyObjectiveIncompleteReason(
        spec: SearchGoalSpec?,
        screen: JSONObject,
        history: JSONArray
    ): String? {
        if (spec == null) return null
        val pkg = screen.optString("packageName", "")
        if (!packagesMatch(pkg, spec.packageName)) {
            return "${spec.appDisplayName} is not open yet."
        }
        if (!hasHistoryTool(history, "type_text", spec.query) &&
            !hasHistoryTool(history, "direct_search_type", spec.query)
        ) {
            return "Still need to search for \"${spec.query}\" inside ${spec.appDisplayName}."
        }
        return null
    }

    private fun emitState(
        status: String,
        phase: String,
        goal: String,
        message: String,
        steps: JSONArray,
        plannedSteps: JSONArray? = null,
        lastObservedScreen: JSONObject? = null,
        failureReason: String = ""
    ) {
        var doneCount = 0
        for (i in 0 until steps.length()) {
            if (steps.optJSONObject(i)?.optString("status") == "done") doneCount++
        }
        val completedList = JSONArray()
        val remainingList = JSONArray()
        var currentStepTitle = message
        if (plannedSteps != null) {
            for (i in 0 until plannedSteps.length()) {
                val p = plannedSteps.optJSONObject(i) ?: continue
                val title = p.optString("title", "")
                when (p.optString("status", "pending")) {
                    "done" -> completedList.put(title)
                    "running" -> {
                        currentStepTitle = title
                        remainingList.put(title)
                    }
                    else -> remainingList.put(title)
                }
            }
        }
        emit(JSONObject().apply {
            put("status", status)
            put("executionStatus", status)
            put("phase", phase)
            put("goal", goal)
            put("currentTask", goal)
            put("currentStep", currentStepTitle)
            put("completedSteps", completedList)
            put("remainingSteps", remainingList)
            put("message", message)
            put("stepCount", steps.length())
            put("progressPct", computeProgressPct(status, phase, doneCount))
            put("accessibilityEnabled", XenoshAccessibilityService.isServiceEnabled())
            put("steps", snapshotSteps(steps))
            if (plannedSteps != null && plannedSteps.length() > 0) {
                put("plannedSteps", JSONArray(plannedSteps.toString()))
            }
            if (lastObservedScreen != null) {
                put("lastObservedScreen", JSONObject(lastObservedScreen.toString()))
            }
            if (failureReason.isNotBlank()) {
                put("failureReason", failureReason)
            }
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
