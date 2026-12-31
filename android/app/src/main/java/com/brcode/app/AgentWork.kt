/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */
package com.brcode.app

/** A working line without progress ends this long after its last sign, and the wake lock this long after that. */
const val AGENT_QUIET_MS = 120_000L

/** The longest the wake lock is ever taken for. */
const val WAKE_LEASE_MS = 2 * AGENT_QUIET_MS

/** How long the wake lock may stay held on battery, without a break, before one warning. */
const val LONG_HOLD_MS = 2 * 60 * 60_000L

private const val POST_GAP_MS = 1_000L
private const val ROWS = 5
private const val MAY_PAUSE = "May pause: running on battery"

data class AgentLine(
  val key: String,
  val agent: String,
  val title: String,
  val waiting: Boolean,
  val workedAt: Long = 0,
  val progress: Boolean = false,
)

data class AgentAlert(val key: String, val agent: String, val title: String, val waiting: Boolean)

data class AgentWork(
  val keepAwake: String = "whenPluggedIn",
  val lines: List<AgentLine> = emptyList(),
  val alerts: List<AgentAlert> = emptyList(),
  val releaseNow: Boolean = false,
)

/** What the ongoing notification says. A null title and no rows: no agent work. */
data class AgentView(
  val title: String? = null,
  val rows: List<String> = emptyList(),
  val mayPause: Boolean = false,
  /** The first waiting session: where a tap goes. */
  val waitingKey: String? = null,
) {
  val collapsed: String? get() = if (waitingKey == null && mayPause) MAY_PAUSE else rows.firstOrNull()
  val expanded: List<String> get() = if (mayPause) rows + MAY_PAUSE else rows
}

data class AgentStatus(
  val view: AgentView,
  val wakeUntil: Long?,
  val nextAt: Long?,
  /** Something is shown or the wake lock is still wanted: power changes matter. */
  val active: Boolean,
)

private val AgentLine.end: Long get() = if (progress) Long.MAX_VALUE else workedAt + AGENT_QUIET_MS

/** The latest time, up to now, at which a line was working. */
fun workedUntil(work: AgentWork, now: Long, before: Long): Long =
  maxOf(before, work.lines.filter { !it.waiting }.maxOfOrNull { minOf(now, it.end) } ?: 0)

/** The same across a new message: releaseNow forgets the past work, so nothing is held for it. */
fun workedUntilAfter(old: AgentWork, new: AgentWork, now: Long, before: Long): Long =
  if (new.releaseNow) 0 else workedUntil(old, now, before)

/**
 * The setting, or what a notification button chose while the setting does not say so yet. [choice]: true for
 * "Keep awake on battery", false for "Only while charging".
 */
fun effectiveMode(setting: String, choice: Boolean?): String =
  when {
    choice == true && setting == "whenPluggedIn" -> "always"
    choice == false && setting == "always" -> "whenPluggedIn"
    else -> setting
  }

/** The choice ends when a message carries another setting than the one it covers. */
fun choiceAfter(choice: Boolean?, setting: String): Boolean? =
  choice?.takeIf { setting == if (it) "whenPluggedIn" else "always" }

fun agentStatus(work: AgentWork, now: Long, pluggedIn: Boolean, choice: Boolean?, workedUntil: Long): AgentStatus {
  val mode = effectiveMode(work.keepAwake, choice)
  val working = work.lines.filter { !it.waiting && it.end > now }
  val waiting = work.lines.filter { it.waiting }
  val lines = waiting + working
  val holdUntil =
    when {
      working.any { it.progress } -> Long.MAX_VALUE
      working.isNotEmpty() -> working.maxOf { it.end } + AGENT_QUIET_MS
      workedUntil > 0 -> workedUntil + AGENT_QUIET_MS
      else -> 0
    }
  val allowed = mode == "always" || (mode == "whenPluggedIn" && pluggedIn)
  // shortcut: a progress line holds until JavaScript ends it, in renewed leases; add a ceiling if one ever sticks.
  val wakeUntil = if (allowed && holdUntil > now) minOf(holdUntil, now + WAKE_LEASE_MS) else null
  val changes =
    working.map { it.end } +
      holdUntil +
      (if (wakeUntil != null && wakeUntil < holdUntil) now + WAKE_LEASE_MS / 2 else Long.MAX_VALUE)
  val title =
    when {
      waiting.isNotEmpty() -> "${count(waiting.size, "agent")} waiting for you"
      working.isEmpty() -> null
      working.all { it.agent.isEmpty() } -> "${count(working.size, "terminal")} working"
      working.none { it.agent.isEmpty() } -> "${count(working.size, "agent")} working"
      else -> "${working.size} working" // agents and terminals: neither word is true of all
    }
  val more = if (lines.size > ROWS) listOf("+${lines.size - ROWS} more") else emptyList()
  return AgentStatus(
    AgentView(
      title,
      lines.take(ROWS).map(::row) + more,
      mode == "whenPluggedIn" && !pluggedIn && working.isNotEmpty(),
      waiting.firstOrNull()?.key,
    ),
    wakeUntil,
    changes.filter { it > now && it < Long.MAX_VALUE }.minOrNull(),
    lines.isNotEmpty() || holdUntil > now,
  )
}

private fun count(n: Int, what: String) = if (n == 1) "1 $what" else "$n ${what}s"

/** The title and the agent, without the agent when one of the two names holds the other. */
fun sessionName(title: String, agent: String): String =
  if (agent.isEmpty() || title.contains(agent, true) || agent.contains(title, true)) {
    title.ifEmpty { agent }
  } else {
    "$title - $agent"
  }

private fun row(line: AgentLine) =
  "${if (line.waiting) "Waiting for you" else "Working"}: ${sessionName(line.title, line.agent)}"

/** Lets the ongoing notification be posted at most once a second. */
class PostThrottle {
  private var last: Long? = null

  /** 0: post now, and this counts as a post. Else how long to wait before asking again. */
  fun delay(now: Long): Long {
    val wait = last?.let { it + POST_GAP_MS - now } ?: 0
    if (wait > 0) return wait
    last = now
    return 0
  }
}

/** One stretch of the wake lock held on battery: charging or a release starts it again. */
class BatteryHold {
  private var since: Long? = null
  private var warned = false

  val dueAt: Long? get() = since?.takeIf { !warned }?.plus(LONG_HOLD_MS)

  /** True once per stretch, when it reaches [LONG_HOLD_MS]. */
  fun update(now: Long, heldOnBattery: Boolean): Boolean {
    if (!heldOnBattery) {
      since = null
      warned = false
      return false
    }
    val start = since ?: now.also { since = it }
    if (warned || now - start < LONG_HOLD_MS) return false
    warned = true
    return true
  }
}

/** [shown] maps a session key to its alert's `waiting`. A swiped alert stays in it, so it is not posted again. */
fun alertChanges(shown: Map<String, Boolean>, alerts: List<AgentAlert>): Pair<Set<String>, List<AgentAlert>> =
  (shown.keys - alerts.map { it.key }.toSet()) to alerts.filter { shown[it.key] != it.waiting }

/** Broken or unknown input is no work. */
fun parseAgentWork(json: String): AgentWork =
  runCatching {
    val root = JsonText(json).whole() as Map<*, *>
    AgentWork(
      root["keepAwake"] as? String ?: "whenPluggedIn",
      objects(root["lines"]).mapNotNull { o ->
        val state = o["state"]
        if (state != "waiting" && state != "working") return@mapNotNull null
        AgentLine(
          o["key"] as? String ?: return@mapNotNull null,
          o["agent"] as? String ?: "",
          o["title"] as? String ?: "",
          state == "waiting",
          (o["workedAt"] as? Double)?.toLong() ?: 0,
          o["progress"] == true,
        )
      },
      objects(root["alerts"]).mapNotNull { o ->
        val state = o["state"]
        if (state != "waiting" && state != "finished") return@mapNotNull null
        AgentAlert(
          o["key"] as? String ?: return@mapNotNull null,
          o["agent"] as? String ?: "",
          o["title"] as? String ?: "",
          state == "waiting",
        )
      },
      root["releaseNow"] == true,
    )
  }.getOrDefault(AgentWork())

private fun objects(value: Any?): List<Map<*, *>> = (value as? List<*>)?.filterIsInstance<Map<*, *>>().orEmpty()

/** org.json is only a stub in JVM unit tests, so this reads the JSON itself. */
private class JsonText(private val text: String) {
  private var at = 0

  fun whole(): Any? = value().also { require(next() == null) }

  private fun next(): Char? {
    while (at < text.length && text[at].isWhitespace()) at++
    return text.getOrNull(at)
  }

  private fun take(c: Char): Boolean = (next() == c).also { if (it) at++ }

  private fun value(): Any? =
    when (next()) {
      '{' -> {
        at++
        val map = mutableMapOf<String, Any?>()
        if (!take('}')) {
          do {
            require(next() == '"')
            val key = string()
            require(take(':'))
            map[key] = value()
          } while (take(','))
          require(take('}'))
        }
        map
      }
      '[' -> {
        at++
        val list = mutableListOf<Any?>()
        if (!take(']')) {
          do list.add(value()) while (take(','))
          require(take(']'))
        }
        list
      }
      '"' -> string()
      else -> {
        val start = at
        while (at < text.length && text[at] !in ",]}" && !text[at].isWhitespace()) at++
        when (val word = text.substring(start, at)) {
          "true" -> true
          "false" -> false
          "null" -> null
          else -> word.toDouble()
        }
      }
    }

  private fun string(): String {
    at++
    val out = StringBuilder()
    while (text[at] != '"') {
      var c = text[at++]
      if (c == '\\') {
        c =
          when (val e = text[at++]) {
            'n' -> '\n'
            't' -> '\t'
            'r' -> '\r'
            'b' -> '\b'
            'f' -> '\u000C'
            'u' -> text.substring(at, at + 4).toInt(16).toChar().also { at += 4 }
            else -> e
          }
      }
      out.append(c)
    }
    at++
    return out.toString()
  }
}
