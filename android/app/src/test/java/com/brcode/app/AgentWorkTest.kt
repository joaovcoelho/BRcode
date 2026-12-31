/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */
package com.brcode.app

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class AgentWorkTest {
  private val t = 1_000_000L
  private val q = AGENT_QUIET_MS

  private fun working(at: Long = t, progress: Boolean = false, key: String = "a") =
    AgentLine(key, "Test Agent", "Fix login", false, at, progress)

  private fun waiting(key: String = "a") = AgentLine(key, "Test Agent", "Fix login", true)

  private fun work(vararg lines: AgentLine, mode: String = "always") = AgentWork(mode, lines.toList())

  /** Plays messages and ticks the way the service does. */
  private inner class Play {
    var now = t
    private var current = AgentWork()
    private var until = 0L

    fun send(at: Long, next: AgentWork): AgentStatus {
      until = workedUntilAfter(current, next, at, until)
      current = next
      return at(at)
    }

    fun at(time: Long, pluggedIn: Boolean = false): AgentStatus {
      now = time
      until = workedUntil(current, time, until)
      return agentStatus(current, time, pluggedIn, null, until)
    }
  }

  @Test fun workingThenSilent() {
    val play = Play()
    val start = play.send(t, work(working()))
    assertEquals(t + 2 * q, start.wakeUntil)
    assertEquals(t + q, start.nextAt)
    val ended = play.at(t + q)
    assertEquals(AgentView(), ended.view)
    assertEquals(t + 2 * q, ended.wakeUntil)
    assertNull(play.at(t + 2 * q).wakeUntil)
    assertEquals(false, play.at(t + 2 * q).active)
  }

  @Test fun workingWaitingWorking() {
    val play = Play()
    play.send(t, work(working(progress = true)))
    val wait = play.send(t + 10_000, work(waiting()))
    assertEquals("1 agent waiting for you", wait.view.title)
    assertEquals(t + 10_000 + q, wait.wakeUntil)
    assertNull(play.at(t + 10_000 + q).wakeUntil)
    val again = play.send(t + 500_000, work(working(t + 500_000)))
    assertEquals(t + 500_000 + 2 * q, again.wakeUntil)
    assertEquals("1 agent working", again.view.title)
  }

  @Test fun progressWithoutNewsStaysAwakeInLeases() {
    val play = Play()
    play.send(t, work(working(progress = true)))
    val later = play.at(t + 60 * q)
    assertEquals(t + 60 * q + WAKE_LEASE_MS, later.wakeUntil)
    assertEquals(t + 60 * q + WAKE_LEASE_MS / 2, later.nextAt)
    assertEquals(listOf("Working: Fix login - Test Agent"), later.view.rows)
  }

  @Test fun twoSessions() {
    val play = Play()
    val both = play.send(t, work(working(key = "b"), waiting()))
    assertEquals("1 agent waiting for you", both.view.title)
    assertEquals(
      listOf("Waiting for you: Fix login - Test Agent", "Working: Fix login - Test Agent"),
      both.view.rows,
    )
    assertEquals("2 agents working", play.send(t, work(working(), working(key = "b"))).view.title)
    // The first end redraws; the later one decides the wake lock.
    val staggered = play.send(t + q / 2, work(working(t), working(t + q / 2, key = "b")))
    assertEquals(t + q, staggered.nextAt)
    assertEquals(t + q / 2 + WAKE_LEASE_MS, staggered.wakeUntil)
  }

  @Test fun modesAndPower() {
    fun at(mode: String, pluggedIn: Boolean, choice: Boolean? = null) =
      agentStatus(work(working(), mode = mode), t, pluggedIn, choice, t)
    assertNull(at("never", true).wakeUntil)
    assertNull(at("never", true, true).wakeUntil)
    assertEquals(t + 2 * q, at("always", false).wakeUntil)
    assertEquals(false, at("always", false).view.mayPause)
    assertEquals(t + 2 * q, at("whenPluggedIn", true).wakeUntil)
    assertEquals(false, at("whenPluggedIn", true).view.mayPause)
    assertNull(at("whenPluggedIn", false).wakeUntil)
    assertEquals(true, at("whenPluggedIn", false).view.mayPause)
    assertEquals(t + 2 * q, at("whenPluggedIn", false, true).wakeUntil)
    assertEquals(false, at("whenPluggedIn", false, true).view.mayPause)
    assertNull(at("always", false, false).wakeUntil)
    assertEquals(true, at("always", false, false).view.mayPause)
    assertEquals(t + 2 * q, at("always", true, false).wakeUntil)
  }

  @Test fun aChoiceLastsUntilTheSettingMoves() {
    assertEquals(true, choiceAfter(true, "whenPluggedIn"))
    assertNull(choiceAfter(true, "always"))
    assertNull(choiceAfter(true, "never"))
    assertEquals(false, choiceAfter(false, "always"))
    assertNull(choiceAfter(false, "whenPluggedIn"))
  }

  @Test fun releaseNow() {
    val play = Play()
    play.send(t, work(working(progress = true)))
    val gone = play.send(t + 5_000, AgentWork("always", releaseNow = true))
    assertNull(gone.wakeUntil)
    assertNull(gone.nextAt)
  }

  @Test fun atMostFiveRows() {
    val view = agentStatus(work(*Array(7) { waiting("$it") }), t, false, null, 0).view
    assertEquals(6, view.rows.size)
    assertEquals("+2 more", view.rows.last())
    assertEquals("7 agents waiting for you", view.title)
  }

  @Test fun terminalsOnly() {
    val line = AgentLine("t", "", "bash", false, t)
    val view = agentStatus(work(line), t, false, null, 0).view
    assertEquals(listOf("Working: bash"), view.rows)
    assertEquals("1 terminal working", view.title)
    assertEquals("2 agents working", agentStatus(work(line, working()), t, false, null, 0).view.title)
  }

  @Test fun agentNameIsLeftOutWhenTheTitleSaysIt() {
    assertEquals("Fix login - Test Agent", sessionName("Fix login", "Test Agent"))
    assertEquals("claude code", sessionName("claude code", "Claude Code"))
    assertEquals("Codex: fix login", sessionName("Codex: fix login", "codex"))
    assertEquals("Kilo", sessionName("Kilo", "Kilo Code"))
    assertEquals("bash", sessionName("bash", ""))
    assertEquals("Codex", sessionName("", "Codex"))
  }

  @Test fun collapsedLineAndTapTarget() {
    val waits = agentStatus(work(working(), waiting("w"), mode = "whenPluggedIn"), t, false, null, 0).view
    assertEquals("Waiting for you: Fix login - Test Agent", waits.collapsed)
    assertEquals("w", waits.waitingKey)
    assertEquals("May pause: running on battery", waits.expanded.last())
    val pauses = agentStatus(work(working(), mode = "whenPluggedIn"), t, false, null, 0).view
    assertEquals("May pause: running on battery", pauses.collapsed)
    assertNull(pauses.waitingKey)
    assertEquals("Working: Fix login - Test Agent", agentStatus(work(working()), t, false, null, 0).view.collapsed)
  }

  @Test fun atMostOnePostASecond() {
    val posts = PostThrottle()
    var due: Long? = null
    val posted = mutableListOf<Long>()
    // 10 changes in 1 s, then the deferred one fires.
    for (i in 0 until 10) {
      val wait = posts.delay(i * 100L)
      if (wait == 0L) posted.add(i * 100L) else due = i * 100L + wait
    }
    assertEquals(1000L, due)
    assertEquals(0L, posts.delay(due!!))
    assertEquals(listOf(0L), posted)
  }

  @Test fun oneWarningPerStretchOnBattery() {
    val hold = BatteryHold()
    val minute = 60_000L
    assertEquals(false, hold.update(0, true))
    assertEquals(LONG_HOLD_MS, hold.dueAt)
    assertEquals(false, hold.update(119 * minute, true))
    assertEquals(true, hold.update(120 * minute, true))
    assertEquals(false, hold.update(240 * minute, true))
    assertNull(hold.dueAt)
    // Plugged in or released: the count starts again.
    assertEquals(false, hold.update(241 * minute, false))
    assertEquals(false, hold.update(242 * minute, true))
    assertEquals(false, hold.update(361 * minute, true))
    assertEquals(true, hold.update(362 * minute, true))
  }

  @Test fun alertsArePostedOnceAndRemoved() {
    val alert = AgentAlert("a", "Test Agent", "Fix login", true)
    assertEquals(emptySet<String>() to listOf(alert), alertChanges(emptyMap(), listOf(alert)))
    assertEquals(emptySet<String>() to emptyList<AgentAlert>(), alertChanges(mapOf("a" to true), listOf(alert)))
    assertEquals(emptySet<String>() to listOf(alert), alertChanges(mapOf("a" to false), listOf(alert)))
    assertEquals(setOf("a") to emptyList<AgentAlert>(), alertChanges(mapOf("a" to true), emptyList()))
  }

  @Test fun parses() {
    val json =
      """{"keepAwake":"never","releaseNow":true,
        "lines":[{"key":"a","agent":"","title":"a \"b\" \u00e9\n","state":"working","workedAt":1767000000123,"progress":true},
          {"key":"x","state":"sleeping"},{"state":"waiting"},7],
        "alerts":[{"key":"b","agent":"A","title":"T","state":"finished"}]}"""
    assertEquals(
      AgentWork(
        "never",
        listOf(AgentLine("a", "", "a \"b\" \u00e9\n", false, 1767000000123, true)),
        listOf(AgentAlert("b", "A", "T", false)),
        true,
      ),
      parseAgentWork(json),
    )
  }

  @Test fun brokenInputIsNoWork() {
    listOf("", "null", "[]", "{", "{\"lines\":[", "{\"a\":\"b", "{} x", "{a:1}", "[".repeat(100_000)).forEach {
      assertEquals(it.take(20), AgentWork(), parseAgentWork(it))
    }
    assertEquals(AgentWork(), parseAgentWork("""{"lines":5,"alerts":null}"""))
  }
}
