package com.visor.frame.ui

import android.annotation.SuppressLint
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.Path
import android.graphics.RectF
import android.graphics.Typeface
import android.text.Layout
import android.text.SpannableStringBuilder
import android.text.Spanned
import android.text.TextPaint
import android.text.style.CharacterStyle
import android.text.style.ClickableSpan
import android.text.style.LeadingMarginSpan
import android.text.style.LineBackgroundSpan
import android.text.style.LineHeightSpan
import android.text.style.MetricAffectingSpan
import android.text.style.RelativeSizeSpan
import android.text.style.StrikethroughSpan
import android.text.style.UpdateAppearance
import android.util.TypedValue
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.widget.HorizontalScrollView
import android.widget.LinearLayout
import android.widget.TableLayout
import android.widget.TableRow
import android.widget.TextView
import com.visor.frame.logic.MdAlign
import com.visor.frame.logic.MdBlock
import com.visor.frame.logic.MdInline
import com.visor.frame.logic.MdStyle

/**
 * A message drawn from its parsed markdown with the platform's text, one of Visor's replies or the
 * owner's in its bubble: each run of paragraphs, headings, lists, quotes and rules is one
 * [MarkdownText] with spans, and a code block or a table is a box of its own that scrolls sideways
 * when too wide. Its code sits on `ground`: the panel in a reply, the background in the owner's
 * bubble. Made once per message: the spans read the theme's colors as they draw, so nothing is made
 * again when the theme changes. The web frame's `today/Reply.tsx` draws the same sizes, in `em` of
 * the message's text.
 */
class ReplyView(
  private val ui: Ui,
  parsed: List<MdBlock>,
  private val ground: String = "panel",
  private val widest: Int = ui.px(MAX_WIDTH),
  private val onLink: (href: String, words: String) -> Unit,
) : LinearLayout(ui.context) {
  private val em = TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, ui.textSize(SIZE), ui.context.resources.displayMetrics)
  // Code a step smaller than the words, never under the frame's 16 px.
  private val codeSize = maxOf(16f, ui.textSize(SIZE) * 0.9f)
  // The words' font at one em: where a line's baseline sits in its height.
  private val face = Paint().apply {
    typeface = ui.font(400)
    textSize = em
  }.fontMetrics
  private var text = SpannableStringBuilder()
  // The levels the next paragraph sits in, outermost first.
  private val levels = ArrayList<ReplyLevel>()
  // Whether nothing is drawn yet, so no gap goes above.
  private var first = true
  // A gap, in em, a quote or a list asked for above its next paragraph or box.
  private var pending = 0f

  init {
    orientation = VERTICAL
    blocks(parsed, item = false)
    flush()
  }

  override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) {
    val width = MeasureSpec.getSize(widthMeasureSpec)
    val capped = if (MeasureSpec.getMode(widthMeasureSpec) == MeasureSpec.UNSPECIFIED || width > widest) MeasureSpec.makeMeasureSpec(widest, MeasureSpec.AT_MOST) else widthMeasureSpec
    super.onMeasure(capped, heightMeasureSpec)
  }

  // A list right in an item sits under its words, as a tight list's does.
  private fun blocks(list: List<MdBlock>, item: Boolean) {
    for ((at, block) in list.withIndex()) block(block, at > 0 && !(item && block is MdBlock.Items))
  }

  private fun block(block: MdBlock, gap: Boolean) {
    when (block) {
      is MdBlock.Paragraph -> paragraph(gap) { inlines(block.children) }
      is MdBlock.Heading -> {
        val size = HEADING_SIZES[minOf(block.level, 3) - 1]
        paragraph(gap, size, HEADING_LINE) {
          val start = text.length
          inlines(block.children)
          span(FaceSpan(ui.font(600)), start)
          span(RelativeSizeSpan(size), start)
        }
      }
      MdBlock.Rule -> paragraph(gap) {
        text.append(' ')
        span(RuleSpan(ui), text.length - 1)
      }
      is MdBlock.Quote -> {
        if (gap) pending = maxOf(pending, GAP)
        levels += ReplyLevel(ui.px(QUOTE_BAR) + (em * QUOTE_GAP).toInt(), bar = true)
        blocks(block.blocks, item = false)
        levels.removeAt(levels.size - 1)
      }
      is MdBlock.Items -> items(block, gap)
      is MdBlock.Code -> box(code(block.text), gap)
      is MdBlock.Table -> box(table(block), gap)
    }
  }

  private fun items(block: MdBlock.Items, gap: Boolean) {
    val bullet = minOf(levels.count { !it.bar }, 2)
    // The first item takes the list's gap; each after it sits a little under the one before, so
    // one that wraps reads apart from the next.
    if (gap) pending = maxOf(pending, GAP)
    for ((index, item) in block.items.withIndex()) {
      if (index > 0) pending = maxOf(pending, ITEM_GAP)
      val level = ReplyLevel((em * LIST_INDENT).toInt(), bar = false, ReplyMarker(if (block.ordered) block.start + index else null, bullet))
      levels += level
      blocks(item, item = true)
      // An empty item still shows its marker.
      if (level.marker != null) paragraph(false) { text.append(' ') }
      levels.removeAt(levels.size - 1)
    }
  }

  /**
   * A paragraph in the current text: its words at `size` em, then its levels' edge, its lines'
   * height and the gap above it.
   */
  private inline fun paragraph(gap: Boolean, size: Float = 1f, line: Float = LINE, content: () -> Unit) {
    if (text.isNotEmpty()) text.append('\n')
    val start = text.length
    content()
    val above = (em * gapAbove(gap)).toInt()
    if (levels.isNotEmpty()) {
      span(LeadSpan(ui, levels.map { ReplyLevel(it.width, it.bar, it.marker) }, em, above), start)
      for (level in levels) level.marker = null
    }
    span(lines(size, line, above), start)
    first = false
  }

  /** The gap above the next block, in em: its own or the one a quote or a list asked for, and none above the first. */
  private fun gapAbove(gap: Boolean): Float {
    val above = if (first) 0f else maxOf(if (gap) GAP else 0f, pending)
    pending = 0f
    return above
  }

  /**
   * Lines `line` times their words' size tall, the words in the middle of each as CSS sets them:
   * a line with code or bold in it is as tall as any other.
   */
  private fun lines(size: Float, line: Float, above: Int): LineSpan {
    val height = Math.round(em * size * line)
    val ascent = Math.round((height + (face.ascent - face.descent) * size) / 2 - face.ascent * size)
    return LineSpan(ascent, height - ascent, above)
  }

  private fun span(what: Any, start: Int) {
    // An empty paragraph has nothing to hold its spans.
    if (text.length == start) text.append(' ')
    text.setSpan(what, start, text.length, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE)
  }

  private fun inlines(list: List<MdInline>, muted: Boolean = levels.any { it.bar }) {
    for (inline in list) {
      val start = text.length
      when (inline) {
        is MdInline.Text -> {
          text.append(inline.text)
          if (muted) span(ColorSpan(ui, "muted"), start)
        }
        MdInline.Break -> text.append('\n')
        is MdInline.Code -> {
          // A space that never breaks either side of it, on its ground, as the web frame's padding.
          text.append(CODE_PAD)
          val words = text.length
          text.append(inline.text)
          span(FaceSpan(ui.font(400, mono = true)), words)
          span(RelativeSizeSpan(codeSize / ui.textSize(SIZE)), words)
          text.append(CODE_PAD)
          span(CodeSpan(ui, ground), start)
        }
        is MdInline.Styled -> {
          inlines(inline.children, muted)
          if (text.length > start) {
            span(
              when (inline.style) {
                MdStyle.STRONG -> FaceSpan(ui.font(600))
                MdStyle.EM -> FaceSpan(null, ITALIC_SKEW)
                MdStyle.STRIKE -> StrikethroughSpan()
              },
              start,
            )
          }
        }
        is MdInline.Link -> {
          inlines(inline.children, muted = false)
          span(LinkSpan(ui, inline.href, plain(inline.children), onLink), start)
        }
      }
    }
  }

  /** A link's words as plain text, for its card. */
  private fun plain(list: List<MdInline>): String = list.joinToString("") {
    when (it) {
      is MdInline.Text -> it.text
      is MdInline.Code -> it.text
      MdInline.Break -> " "
      is MdInline.Styled -> plain(it.children)
      is MdInline.Link -> plain(it.children)
    }
  }

  /** The text so far as a view of its own, before a box or at the end. */
  private fun flush() {
    if (text.isEmpty()) return
    val view = MarkdownText(ui, SIZE)
    view.text = text
    addView(view, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT))
    text = SpannableStringBuilder()
  }

  /** A code block or a table, indented as its levels, under a gap. */
  private fun box(view: View, gap: Boolean) {
    flush()
    val above = (em * gapAbove(gap)).toInt()
    for (level in levels) level.marker = null
    addView(view, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT).apply {
      leftMargin = levels.sumOf { it.width }
      topMargin = above
    })
    first = false
  }

  // A code block as the app shows it: on its ground, inside a hairline.
  private fun code(code: String): View {
    val words = ui.text(SIZE, "text", mono = true, lines = 0).apply {
      text = code
      setTextSize(TypedValue.COMPLEX_UNIT_DIP, codeSize)
      setLineSpacing(0f, CODE_LINE)
      pad(ui, 16f, 12f)
    }
    return HorizontalScrollView(ui.context).apply {
      isHorizontalScrollBarEnabled = false
      isFillViewport = true
      ui.surface(this, ground, 12f, stroke = "border-subtle")
      addView(words)
    }
  }

  /** A table as real columns: 1 px lines between its cells, its header on the lighter panel. */
  private fun table(table: MdBlock.Table): View {
    val grid = TableLayout(ui.context)
    ui.bind(grid) { grid.setBackgroundColor(it["border-subtle"]) }
    grid.setPadding(1, 1, 0, 0)
    for ((index, cells) in (listOf(table.head) + table.rows).withIndex()) {
      val row = TableRow(ui.context)
      for ((column, cell) in cells.withIndex()) {
        row.addView(cell(cell, table.align.getOrNull(column), head = index == 0), TableRow.LayoutParams(TableRow.LayoutParams.WRAP_CONTENT, TableRow.LayoutParams.MATCH_PARENT).apply {
          setMargins(0, 0, 1, 1)
        })
      }
      grid.addView(row)
    }
    return HorizontalScrollView(ui.context).apply {
      isHorizontalScrollBarEnabled = false
      addView(grid)
    }
  }

  private fun cell(content: List<MdInline>, align: MdAlign?, head: Boolean): View {
    val saved = text
    text = SpannableStringBuilder()
    inlines(content, muted = false)
    val words = text
    text = saved
    return MarkdownText(ui, SIZE, if (head) 600 else 400).apply {
      text = words
      maxWidth = ui.px(CELL_MAX)
      setLineSpacing(0f, CELL_LINE)
      pad(ui, 12f, 8f)
      gravity = when (align) {
        MdAlign.CENTER -> Gravity.CENTER_HORIZONTAL
        MdAlign.RIGHT -> Gravity.END
        else -> Gravity.START
      }
      ui.surface(this, if (head) "panel-light" else "bg", 0f)
    }
  }

  internal companion object {
    /** The reply's text size, as the web frame's `.chat-visor`. */
    private const val SIZE = 19f
    private const val MAX_WIDTH = 850
    private const val LINE = 1.55f
    private const val HEADING_LINE = 1.3f
    private const val CODE_LINE = 1.45f
    private const val CELL_LINE = 1.3f
    private const val CELL_MAX = 360
    /** Between two blocks, in em, as the web frame's. */
    private const val GAP = 0.8f
    /** Between two items of a list, in em. */
    private const val ITEM_GAP = 0.25f
    private const val LIST_INDENT = 1.5f
    const val MARKER_GAP = 0.4f
    const val QUOTE_BAR = 3f
    const val QUOTE_GAP = 0.8f
    private const val ITALIC_SKEW = -0.22f
    private const val CODE_PAD = "\u00A0"
    private val HEADING_SIZES = floatArrayOf(1.3f, 1.15f, 1.05f)
  }
}

/** A quote's bar or a list item's indent, with its marker until the item's first line takes it. */
internal class ReplyLevel(val width: Int, val bar: Boolean, var marker: ReplyMarker? = null)

/** A list item's marker: its number, or a bullet by how many lists it's in (disc, circle, square). */
internal class ReplyMarker(val number: Int?, val bullet: Int)

/** A paragraph's leading edge: a bar or an indent for each level, an item's marker on its first line. */
internal class LeadSpan(private val ui: Ui, private val levels: List<ReplyLevel>, private val em: Float, private val gap: Int) : LeadingMarginSpan {
  override fun getLeadingMargin(first: Boolean) = levels.sumOf { it.width }

  override fun drawLeadingMargin(c: Canvas, p: Paint, x: Int, dir: Int, top: Int, baseline: Int, bottom: Int, text: CharSequence, start: Int, end: Int, first: Boolean, layout: Layout?) {
    val opening = (text as? Spanned)?.getSpanStart(this) == start
    var at = x
    for (level in levels) {
      if (level.bar) {
        val style = p.style
        val color = p.color
        p.style = Paint.Style.FILL
        p.color = ui.tokens["border-strong"]
        c.drawRect(at.toFloat(), (if (opening) top + gap else top).toFloat(), (at + ui.px(ReplyView.QUOTE_BAR)).toFloat(), bottom.toFloat(), p)
        p.style = style
        p.color = color
      } else if (opening) {
        level.marker?.let { marker(c, p, it, at + level.width - em * ReplyView.MARKER_GAP, baseline.toFloat()) }
      }
      at += level.width
    }
  }

  // Ending `gap` before the item's words: a number set right, a bullet centered.
  private fun marker(c: Canvas, p: Paint, marker: ReplyMarker, end: Float, baseline: Float) {
    val style = p.style
    val align = p.textAlign
    val number = marker.number
    if (number != null) {
      p.textAlign = Paint.Align.RIGHT
      c.drawText("$number.", end, baseline, p)
    } else {
      val radius = em * 0.17f
      val cx = end - radius
      val cy = baseline - em * 0.32f
      when (marker.bullet) {
        0 -> c.drawCircle(cx, cy, radius, p)
        1 -> {
          p.style = Paint.Style.STROKE
          p.strokeWidth = maxOf(1f, em * 0.07f)
          c.drawCircle(cx, cy, radius - p.strokeWidth / 2, p)
        }
        else -> c.drawRect(cx - radius, cy - radius, cx + radius, cy + radius, p)
      }
    }
    p.style = style
    p.textAlign = align
  }
}

/**
 * A paragraph's lines, each `ascent` above its baseline and `descent` below whatever its words, so
 * every line is as tall as the last, with the gap between blocks above the first.
 */
internal class LineSpan(private val ascent: Int, private val descent: Int, private val gap: Int) : LineHeightSpan {
  override fun chooseHeight(text: CharSequence, start: Int, end: Int, spanstartv: Int, lineHeight: Int, fm: Paint.FontMetricsInt) {
    val opening = (text as? Spanned)?.getSpanStart(this) == start
    fm.ascent = -ascent - if (opening) gap else 0
    fm.descent = descent
    fm.top = fm.ascent
    fm.bottom = fm.descent
  }
}

/** A rule: a hairline across the middle of its line's words. */
internal class RuleSpan(private val ui: Ui) : LineBackgroundSpan {
  override fun drawBackground(canvas: Canvas, paint: Paint, left: Int, right: Int, top: Int, baseline: Int, bottom: Int, text: CharSequence, start: Int, end: Int, lineNumber: Int) {
    val color = paint.color
    paint.color = ui.tokens["border-subtle"]
    val y = (baseline + (paint.ascent() + paint.descent()) / 2f).toInt().toFloat()
    canvas.drawRect(left.toFloat(), y, right.toFloat(), y + 1, paint)
    paint.color = color
  }
}

/** A typeface, or a slant for italics: the frame's fonts are upright only. */
internal class FaceSpan(private val face: Typeface?, private val skew: Float = 0f) : MetricAffectingSpan() {
  override fun updateMeasureState(textPaint: TextPaint) = apply(textPaint)

  override fun updateDrawState(tp: TextPaint) = apply(tp)

  private fun apply(paint: TextPaint) {
    if (face != null) paint.typeface = face
    if (skew != 0f) paint.textSkewX = skew
  }
}

/** A token's color, read as it draws, so it follows the theme. */
internal class ColorSpan(private val ui: Ui, private val token: String) : CharacterStyle(), UpdateAppearance {
  override fun updateDrawState(tp: TextPaint) {
    tp.color = ui.tokens[token]
  }
}

/**
 * Inline code, as the app shows it: the theme's string color, on a rounded `ground` that
 * [MarkdownText] draws behind each line of it.
 */
internal class CodeSpan(private val ui: Ui, val ground: String) : CharacterStyle(), UpdateAppearance {
  override fun updateDrawState(tp: TextPaint) {
    tp.color = ui.tokens["string"]
  }
}

/** A link: the accent, underlined; a tap hands its address and words to the chat. */
class LinkSpan(private val ui: Ui, val href: String, val words: String, private val onTap: (href: String, words: String) -> Unit) : ClickableSpan() {
  override fun onClick(widget: View) = onTap(href, words)

  override fun updateDrawState(ds: TextPaint) {
    ds.color = ui.tokens["accent"]
    ds.isUnderlineText = true
  }
}

/**
 * A reply's text, its inline code on rounded grounds. A finger down on a link, or within a few
 * pixels of one, takes the touch and a lift on the same link taps it; anywhere else the touch goes
 * on to the scroll behind, so the text is never a tap target itself.
 */
class MarkdownText(private val ui: Ui, size: Float, weight: Int = 400) : TextView(ui.context) {
  private var pressed: LinkSpan? = null
  // Inline code's grounds, worked out once for each layout of the text.
  private var grounds: List<CodeGround> = emptyList()
  private var groundsOf: Layout? = null
  private var groundsWidth = 0
  private val groundPaint = Paint(Paint.ANTI_ALIAS_FLAG)
  private val codePaint = TextPaint()

  init {
    setTextSize(TypedValue.COMPLEX_UNIT_DIP, ui.textSize(size))
    typeface = ui.font(weight)
    includeFontPadding = false
    ui.bind(this) { setTextColor(it["text"]) }
  }

  override fun onDraw(canvas: Canvas) {
    val layout = layout
    if (layout != null) {
      if (layout !== groundsOf || layout.width != groundsWidth) {
        grounds = groundsIn(layout)
        groundsOf = layout
        groundsWidth = layout.width
      }
      if (grounds.isNotEmpty()) {
        canvas.save()
        canvas.translate(totalPaddingLeft.toFloat(), totalPaddingTop.toFloat())
        for (ground in grounds) {
          groundPaint.color = ui.tokens[ground.token]
          canvas.drawPath(ground.shape, groundPaint)
        }
        canvas.restore()
      }
    }
    super.onDraw(canvas)
  }

  /**
   * A rounded box behind each line a code span is on, as tall as its font's letters and a little
   * more: round at the span's two ends, and square where it wraps onto the next line.
   */
  private fun groundsIn(layout: Layout): List<CodeGround> {
    val spanned = text as? Spanned ?: return emptyList()
    val found = ArrayList<CodeGround>()
    for (span in spanned.getSpans(0, spanned.length, CodeSpan::class.java)) {
      val start = spanned.getSpanStart(span)
      val end = spanned.getSpanEnd(span)
      // The code's own font and size, which its first letter has, after the space before it.
      codePaint.set(paint)
      for (style in spanned.getSpans(start + 1, start + 2, MetricAffectingSpan::class.java)) style.updateMeasureState(codePaint)
      val pad = codePaint.textSize * CODE_GROUND_PAD
      val radius = codePaint.textSize * CODE_GROUND_RADIUS
      for (line in layout.getLineForOffset(start)..layout.getLineForOffset(end - 1)) {
        val lineStart = layout.getLineStart(line)
        val lineEnd = layout.getLineEnd(line)
        val opens = if (start >= lineStart) radius else 0f
        val closes = if (end <= lineEnd) radius else 0f
        val baseline = layout.getLineBaseline(line)
        val box = RectF(
          layout.getPrimaryHorizontal(maxOf(start, lineStart)),
          baseline + codePaint.ascent() - pad,
          // An offset at a line's end is the next line's start to the layout, so there the line's
          // own extent, less the indent it counts in, from where the line starts.
          if (end >= lineEnd) layout.getPrimaryHorizontal(lineStart) + layout.getLineMax(line) - layout.getParagraphLeft(line) else layout.getPrimaryHorizontal(end),
          baseline + codePaint.descent() + pad,
        )
        val shape = Path()
        shape.addRoundRect(box, floatArrayOf(opens, opens, closes, closes, closes, closes, opens, opens), Path.Direction.CW)
        found += CodeGround(shape, span.ground)
      }
    }
    return found
  }

  /** The link under `x`, `y` in this view, or one a little either side on the same line. */
  fun linkAt(x: Float, y: Float): LinkSpan? {
    val spanned = text as? Spanned ?: return null
    val layout = layout ?: return null
    val left = x - totalPaddingLeft + scrollX
    val down = y - totalPaddingTop + scrollY
    if (down < 0 || down > layout.height) return null
    val line = layout.getLineForVertical(down.toInt())
    val slop = ui.pxf(LINK_SLOP)
    for (dx in floatArrayOf(0f, -slop, slop)) {
      val across = left + dx
      if (across < layout.getLineLeft(line) || across > layout.getLineRight(line)) continue
      val offset = layout.getOffsetForHorizontal(line, across)
      spanned.getSpans(offset, offset, LinkSpan::class.java).firstOrNull()?.let { return it }
    }
    return null
  }

  @SuppressLint("ClickableViewAccessibility")
  override fun onTouchEvent(event: MotionEvent): Boolean {
    when (event.actionMasked) {
      MotionEvent.ACTION_DOWN -> pressed = linkAt(event.x, event.y)
      MotionEvent.ACTION_UP -> {
        val link = pressed
        pressed = null
        if (link != null && linkAt(event.x, event.y) === link) {
          link.onClick(this)
          return true
        }
      }
      MotionEvent.ACTION_CANCEL -> pressed = null
    }
    return pressed != null
  }

  private class CodeGround(val shape: Path, val token: String)

  private companion object {
    /** How far beside a link a finger may land, in px. */
    const val LINK_SLOP = 12f
    /** Above and below inline code's letters, in em of the code, as the web frame's padding. */
    const val CODE_GROUND_PAD = 0.05f
    const val CODE_GROUND_RADIUS = 0.3f
  }
}
