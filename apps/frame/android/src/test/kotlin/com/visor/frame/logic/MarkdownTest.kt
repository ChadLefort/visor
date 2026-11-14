package com.visor.frame.logic

import com.visor.frame.generated.FrameMarkdownCases
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/** The native parser against the web frame's markdown cases, `today/markdown-cases.ts`. */
class MarkdownTest {
  @Test
  fun showsEveryCaseAsTheWebFrameDoes() {
    for (case in FrameMarkdownCases.CASES) {
      assertEquals(case.name, case.shows, Markdown.describe(Markdown.parse(case.source)))
    }
  }

  @Test
  fun readsHostileRepliesQuickly() {
    // Once first, so the JIT's warm-up doesn't count.
    for (stress in FrameMarkdownCases.STRESS) Markdown.parse(stress.unit.repeat(stress.times / 10))
    for (stress in FrameMarkdownCases.STRESS) {
      val source = stress.unit.repeat(stress.times)
      val started = System.nanoTime()
      Markdown.parse(source)
      val ms = (System.nanoTime() - started) / 1_000_000
      assertTrue("${stress.name} took $ms ms", ms < 500)
    }
  }
}
