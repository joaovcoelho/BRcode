/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */
package com.brcode.app

import androidx.collection.MutableIntObjectMap
import java.util.Random
import org.junit.Assert.assertEquals
import org.junit.Test

/** React Native keeps every view in this map; androidx.collection before 1.4.4 lost entries as views came and went. */
class ViewRegistryMapTest {
  @Test
  fun keepsEveryViewWhileOthersAreRemoved() {
    for (seed in 0L until 200L) {
      val random = Random(seed)
      val map = MutableIntObjectMap<Int>()
      val live = mutableListOf<Int>()
      var tag = 2
      repeat(200) {
        repeat(1 + random.nextInt(40)) {
          map[tag] = tag
          live += tag
          tag += 2
        }
        repeat(minOf(live.size, random.nextInt(if (live.size > 250) 80 else 30))) {
          map.remove(live.removeAt(random.nextInt(live.size)))
        }
        assertEquals("seed $seed", emptyList<Int>(), live.filter { map[it] == null })
      }
    }
  }
}
