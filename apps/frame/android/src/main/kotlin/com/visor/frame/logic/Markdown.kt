package com.visor.frame.logic

/** Inline markdown: words, their styles, code, links and line breaks. */
sealed interface MdInline {
  data class Text(val text: String) : MdInline

  data class Styled(val style: MdStyle, val children: List<MdInline>) : MdInline

  data class Code(val text: String) : MdInline

  data class Link(val href: String, val children: List<MdInline>) : MdInline

  data object Break : MdInline
}

enum class MdStyle { STRONG, EM, STRIKE }

enum class MdAlign { LEFT, CENTER, RIGHT }

/** A reply's blocks. */
sealed interface MdBlock {
  data class Paragraph(val children: List<MdInline>) : MdBlock

  data class Heading(val level: Int, val children: List<MdInline>) : MdBlock

  data class Code(val lang: String?, val text: String) : MdBlock

  data class Items(val ordered: Boolean, val start: Int, val items: List<List<MdBlock>>) : MdBlock

  data class Quote(val blocks: List<MdBlock>) : MdBlock

  data object Rule : MdBlock

  data class Table(val align: List<MdAlign?>, val head: List<List<MdInline>>, val rows: List<List<List<MdInline>>>) : MdBlock
}

/**
 * A reply's markdown, as the frame shows it: paragraphs and line breaks, headings, bold, italic,
 * strikethrough, inline code, fenced code, lists nested in each other, quotes, rules, links (inline,
 * bare and images by their words) and tables. Anything else stays as its text. A reply is untrusted
 * text, so it never throws and each step only looks so far ahead: the work grows with the reply's
 * length times the nesting limits, never with its square.
 *
 * The web frame's `today/markdown.ts` is the same parser, line for line; both are tested against
 * `today/markdown-cases.ts`, which `tools/generate.ts` writes as [com.visor.frame.generated.FrameMarkdownCases].
 */
object Markdown {
  /** How deep quotes and lists nest; deeper, their markers are text. */
  private const val MAX_DEPTH = 6

  /** How deep emphasis and links nest; deeper, their markers are text. */
  private const val MAX_INLINE = 6

  /** How far a link's words, address and title may run. */
  private const val MAX_LABEL = 500
  private const val MAX_URL = 1000

  /**
   * A table wider than this shows as text; one with more cells, the header's included, ends there and
   * goes on as text. Each cell is a view here.
   */
  private const val MAX_COLUMNS = 12
  private const val MAX_CELLS = 200

  private const val PUNCTUATION = "!\"#$%&'()*+,-./:;<=>?@[\\]^_`{|}~"

  // What a bare address doesn't end on.
  private const val TRAILING = ".,:;!?'\"*_~"

  /** A reply's blocks. */
  fun parse(source: String): List<MdBlock> =
    blocks(source.replace("\r\n", "\n").replace('\r', '\n').replace("\t", "    ").split('\n'), 0)

  // Characters and lines.

  private fun isSpace(char: Char?) = char == ' ' || char == '\n' || char == ' '

  private fun isWordChar(char: Char?) = char != null && (Character.isLetter(char) || Character.isDigit(char))

  private fun isDigit(char: Char?) = char != null && char in '0'..'9'

  /** Without spaces either side; tabs are spaces by now. */
  private fun strip(line: String): String {
    var start = 0
    var end = line.length
    while (start < end && line[start] == ' ') start++
    while (end > start && line[end - 1] == ' ') end--
    return line.substring(start, end)
  }

  private fun indentOf(line: String): Int {
    var count = 0
    while (line.getOrNull(count) == ' ') count++
    return count
  }

  private fun isBlank(line: String) = indentOf(line) == line.length

  private fun nextFilled(lines: List<String>, from: Int): Int {
    var index = from
    while (index < lines.size && isBlank(lines[index])) index++
    return index
  }

  private fun runOf(source: String, at: Int, char: Char): Int {
    var end = at
    while (source.getOrNull(end) == char) end++
    return end - at
  }

  private fun runOfEnd(value: String, char: Char): Int {
    var count = 0
    while (value.getOrNull(value.length - 1 - count) == char) count++
    return count
  }

  /** Whether `value` starts with `prefix`, a lowercase ASCII one, in any case. */
  private fun startsWithAscii(value: String, prefix: String): Boolean {
    if (value.length < prefix.length) return false
    for (i in prefix.indices) {
      val code = value[i].code
      if ((if (code in 65..90) code + 32 else code) != prefix[i].code) return false
    }
    return true
  }

  // Inline: tokens first (text, code, links, breaks and runs of `*`, `_` or `~`), then the runs paired.

  private sealed interface Token {
    class Node(val inline: MdInline) : Token

    class Delim(val char: Char, val size: Int, val open: Boolean, val close: Boolean) : Token
  }

  /** Where the run of `size` backticks closing a code span starts, from `from`, or -1. */
  private fun closingTicks(source: String, from: Int, size: Int): Int {
    var at = source.indexOf('`', from)
    while (at >= 0) {
      var end = at
      while (source.getOrNull(end) == '`') end++
      if (end - at == size) return at
      at = source.indexOf('`', end)
    }
    return -1
  }

  private fun codeText(raw: String): String {
    val flat = raw.replace('\n', ' ')
    return if (flat.length >= 2 && flat.startsWith(' ') && flat.endsWith(' ') && strip(flat) != "") flat.substring(1, flat.length - 1) else flat
  }

  private class Found(val href: String, val end: Int, val label: String = "")

  /** `<https://…>` or `<mailto:…>`, its address and where it ends. */
  private fun autolinkAt(source: String, at: Int): Found? {
    val limit = minOf(source.length, at + MAX_URL)
    var end = at + 1
    while (end < limit && source[end] != '>' && source[end] != '<' && !isSpace(source[end])) end++
    if (source.getOrNull(end) != '>') return null
    val href = source.substring(at + 1, end)
    val scheme = listOf("http://", "https://", "mailto:").firstOrNull { startsWithAscii(href, it) }
    return if (scheme != null && href.length > scheme.length) Found(href, end + 1) else null
  }

  /** A link's destination after its `](`, with an optional title, up to its `)`. */
  private fun destinationAt(source: String, from: Int): Found? {
    var at = from
    while (source.getOrNull(at) == ' ') at++
    val href: String
    if (source.getOrNull(at) == '<') {
      val start = at + 1
      val limit = minOf(source.length, start + MAX_URL)
      at = start
      while (at < limit && source[at] != '>' && source[at] != '\n') at++
      if (source.getOrNull(at) != '>') return null
      href = source.substring(start, at)
      at++
    } else {
      val start = at
      val limit = minOf(source.length, start + MAX_URL)
      var parens = 0
      while (at < limit && !isSpace(source[at])) {
        val char = source[at]
        if (char == '\\') {
          at++
        } else if (char == '(') {
          parens++
        } else if (char == ')') {
          if (parens == 0) break
          parens--
        }
        at++
      }
      href = source.substring(start, minOf(at, source.length))
    }
    while (source.getOrNull(at) == ' ') at++
    val quote = source.getOrNull(at)
    if (quote != null && (quote == '"' || quote == '\'')) {
      val close = source.indexOf(quote, at + 1)
      if (close < 0 || close - at > MAX_LABEL) return null
      at = close + 1
      while (source.getOrNull(at) == ' ') at++
    }
    return if (source.getOrNull(at) == ')') Found(href, at + 1) else null
  }

  /** `[words](address)` from its `[`: the words, the address and where it ends. */
  private fun linkAt(source: String, at: Int): Found? {
    val limit = minOf(source.length, at + MAX_LABEL)
    var level = 0
    var end = at
    while (end < limit) {
      val char = source[end]
      if (char == '\\') {
        end++
      } else if (char == '[') {
        level++
      } else if (char == ']') {
        level--
        if (level == 0) break
      }
      end++
    }
    if (end >= limit || source.getOrNull(end) != ']' || source.getOrNull(end + 1) != '(') return null
    val destination = destinationAt(source, end + 2) ?: return null
    return Found(destination.href, destination.end, source.substring(at + 1, end))
  }

  /** Where a bare `http://` or `https://` address at `at` ends, without the punctuation that ends a sentence. */
  private fun bareUrlAt(source: String, at: Int): Int? {
    if (isWordChar(source.getOrNull(at - 1))) return null
    val scheme = if (source.startsWith("https://", at)) 8 else if (source.startsWith("http://", at)) 7 else 0
    if (scheme == 0) return null
    val limit = minOf(source.length, at + MAX_URL)
    var end = at + scheme
    var opened = 0
    var closed = 0
    while (end < limit && !isSpace(source[end]) && source[end] != '<' && source[end] != '>') {
      if (source[end] == '(') opened++ else if (source[end] == ')') closed++
      end++
    }
    while (true) {
      val last = source.getOrNull(end - 1)
      if (last != null && TRAILING.indexOf(last) >= 0) {
        end--
      } else if (last == ')' && closed > opened) {
        end--
        closed--
      } else {
        break
      }
    }
    return if (end > at + scheme) end else null
  }

  /** A run of `*`, `_` or `~` as a delimiter, or null when it's only text. */
  private fun delimiterAt(source: String, at: Int, char: Char, size: Int): Token.Delim? {
    if (if (char == '~') size != 2 else size > 3) return null
    val before = source.getOrNull(at - 1)
    val after = source.getOrNull(at + size)
    val open = after != null && !isSpace(after)
    val close = before != null && !isSpace(before)
    // An underscore inside a word, as in snake_case, is a letter.
    return if (char == '_') Token.Delim(char, size, open && !isWordChar(before), close && !isWordChar(after)) else Token.Delim(char, size, open, close)
  }

  private class Tokens {
    val list = ArrayList<Token>()
    val words = StringBuilder()

    fun push(token: Token) {
      if (words.isNotEmpty()) list.add(Token.Node(MdInline.Text(words.toString())))
      words.setLength(0)
      list.add(token)
    }

    fun done(): List<Token> {
      if (words.isNotEmpty()) list.add(Token.Node(MdInline.Text(words.toString())))
      return list
    }
  }

  /** A link, an image as a link or a bare address at `at`, and where it ends. */
  private fun linkTokenAt(source: String, at: Int, depth: Int): Pair<MdInline, Int>? {
    val char = source[at]
    if (char == '<') return autolinkAt(source, at)?.let { MdInline.Link(it.href, listOf(MdInline.Text(it.href))) to it.end }
    // An image shows its words as a link to it.
    val image = char == '!' && source.getOrNull(at + 1) == '['
    if (char == '[' || image) {
      val link = linkAt(source, if (image) at + 1 else at) ?: return null
      // Its words hold no links of their own; without words, the address stands in.
      val children = if (strip(link.label) != "") inline(link.label, depth + 1, false) else listOf(MdInline.Text(link.href))
      return MdInline.Link(link.href, children) to link.end
    }
    if (char == 'h') {
      val end = bareUrlAt(source, at) ?: return null
      val href = source.substring(at, end)
      return MdInline.Link(href, listOf(MdInline.Text(href))) to end
    }
    return null
  }

  private fun tokenize(source: String, depth: Int, links: Boolean): List<Token> {
    val tokens = Tokens()
    // Backtick runs with no closing run after them: none closes a later one either.
    val unclosedTicks = HashSet<Int>()
    var at = 0
    while (at < source.length) {
      val char = source[at]
      val next = source.getOrNull(at + 1)
      if (char == '\\' && next != null && PUNCTUATION.indexOf(next) >= 0) {
        tokens.words.append(next)
        at += 2
        continue
      }
      if (char == '\n') {
        tokens.push(Token.Node(MdInline.Break))
        at++
        continue
      }
      if (char == '`') {
        val size = runOf(source, at, '`')
        val end = if (size in unclosedTicks) -1 else closingTicks(source, at + size, size)
        if (end < 0) {
          unclosedTicks.add(size)
          tokens.words.append(source, at, at + size)
        } else {
          tokens.push(Token.Node(MdInline.Code(codeText(source.substring(at + size, end)))))
        }
        at = if (end < 0) at + size else end + size
        continue
      }
      if (links && (char == '<' || char == '[' || char == '!' || char == 'h')) {
        val found = linkTokenAt(source, at, depth)
        if (found != null) {
          tokens.push(Token.Node(found.first))
          at = found.second
          continue
        }
      }
      if (char == '*' || char == '_' || char == '~') {
        val size = runOf(source, at, char)
        val delimiter = delimiterAt(source, at, char, size)
        if (delimiter != null) tokens.push(delimiter) else tokens.words.append(source, at, at + size)
        at += size
        continue
      }
      tokens.words.append(char)
      at++
    }
    return tokens.done()
  }

  /** The inlines built so far, words next to words joined. */
  private class Out {
    private val list = ArrayList<MdInline>()
    private val words = StringBuilder()

    fun add(inline: MdInline) {
      if (inline is MdInline.Text) {
        words.append(inline.text)
        return
      }
      flush()
      list.add(inline)
    }

    fun done(): List<MdInline> {
      flush()
      return list
    }

    private fun flush() {
      if (words.isEmpty()) return
      list.add(MdInline.Text(words.toString()))
      words.setLength(0)
    }
  }

  private fun wrap(delimiter: Token.Delim, children: List<MdInline>): MdInline = when {
    delimiter.char == '~' -> MdInline.Styled(MdStyle.STRIKE, children)
    delimiter.size == 1 -> MdInline.Styled(MdStyle.EM, children)
    delimiter.size == 2 -> MdInline.Styled(MdStyle.STRONG, children)
    else -> MdInline.Styled(MdStyle.STRONG, listOf(MdInline.Styled(MdStyle.EM, children)))
  }

  /**
   * Pairs each run that opens with the first after it of the same character and length that closes,
   * the runs between them inside. A run with no such partner is text, and so is every later run of
   * its kind, which would look through the same tokens for nothing.
   */
  private fun build(tokens: List<Token>, from: Int, to: Int, depth: Int): List<MdInline> {
    val out = Out()
    val unmatched = HashSet<Int>()
    var at = from
    while (at < to) {
      val token = tokens[at]
      if (token is Token.Node) {
        out.add(token.inline)
        at++
        continue
      }
      val delimiter = token as Token.Delim
      val key = delimiter.char.code * 8 + delimiter.size
      if (delimiter.open && depth < MAX_INLINE && key !in unmatched) {
        var close = at + 1
        while (close < to) {
          val candidate = tokens[close]
          if (candidate is Token.Delim && candidate.close && candidate.char == delimiter.char && candidate.size == delimiter.size) break
          close++
        }
        if (close < to) {
          out.add(wrap(delimiter, build(tokens, at + 1, close, depth + 1)))
          at = close + 1
          continue
        }
        unmatched.add(key)
      }
      out.add(MdInline.Text(delimiter.char.toString().repeat(delimiter.size)))
      at++
    }
    return out.done()
  }

  /** A line's or a cell's inline markdown; a link's words, `links` false, hold no links. */
  private fun inline(source: String, depth: Int = 0, links: Boolean = true): List<MdInline> {
    if (depth > MAX_INLINE) return if (source.isEmpty()) emptyList() else listOf(MdInline.Text(source))
    val tokens = tokenize(source, depth, links)
    return build(tokens, 0, tokens.size, depth)
  }

  // Blocks: each line is looked at once at each nesting level.

  private class Fence(val indent: Int, val char: Char, val size: Int, val lang: String?)

  private fun fenceOf(line: String): Fence? {
    val indent = indentOf(line)
    val char = line.getOrNull(indent) ?: return null
    if (indent > 3 || (char != '`' && char != '~')) return null
    val size = runOf(line, indent, char)
    if (size < 3) return null
    val info = strip(line.substring(indent + size))
    // A backtick fence's info never holds a backtick: "```js```" is inline code.
    if (char == '`' && info.contains('`')) return null
    return Fence(indent, char, size, info.split(' ')[0].ifEmpty { null })
  }

  private fun closesFence(line: String, fence: Fence): Boolean {
    val rest = strip(line)
    return indentOf(line) <= 3 && rest.length >= fence.size && runOf(rest, 0, fence.char) == rest.length
  }

  private fun headingOf(line: String): Pair<Int, String>? {
    val indent = indentOf(line)
    if (indent > 3) return null
    val level = runOf(line, indent, '#')
    val after = line.getOrNull(indent + level)
    if (level < 1 || level > 6 || (after != null && after != ' ')) return null
    var content = strip(line.substring(indent + level))
    val hashes = runOfEnd(content, '#')
    // A closing run of #s goes, when a space or nothing comes before it.
    if (hashes > 0 && (hashes == content.length || content[content.length - hashes - 1] == ' ')) {
      content = strip(content.substring(0, content.length - hashes))
    }
    return level to content
  }

  private fun isRule(line: String): Boolean {
    if (indentOf(line) > 3) return false
    val rest = strip(line)
    val char = rest.getOrNull(0) ?: return false
    if (char != '*' && char != '-' && char != '_') return false
    var count = 0
    for (each in rest) {
      if (each == char) count++ else if (each != ' ') return false
    }
    return count >= 3
  }

  private fun isQuote(line: String) = line.getOrNull(indentOf(line)) == '>'

  private class Item(val indent: Int, val ordered: Boolean, val number: Int, val column: Int, val content: String)

  /** A list item's marker, `-`, `*`, `+`, `1.` or `1)`, then a space or the line's end. */
  private fun itemOf(line: String): Item? {
    val indent = indentOf(line)
    val first = line.getOrNull(indent)
    var end = indent
    if (first == '-' || first == '*' || first == '+') {
      end++
    } else {
      while (isDigit(line.getOrNull(end)) && end - indent < 9) end++
      if (end == indent || (line.getOrNull(end) != '.' && line.getOrNull(end) != ')')) return null
      end++
    }
    val gap = runOf(line, end, ' ')
    if (gap == 0 && end < line.length) return null
    // Content past four spaces keeps them, as one space marks where it starts.
    val column = if (gap == 0 || gap > 4) end + 1 else end + gap
    val ordered = isDigit(first)
    return Item(
      indent,
      ordered,
      if (ordered) line.substring(indent, end - 1).toInt() else 1,
      column,
      line.substring(minOf(column, line.length)),
    )
  }

  private fun startsBlock(line: String, depth: Int) =
    fenceOf(line) != null || headingOf(line) != null || isRule(line) || (depth < MAX_DEPTH && (isQuote(line) || itemOf(line) != null))

  /** A table's row, split on its pipes; `\|` is a pipe in a cell. */
  private fun cellsOf(line: String): List<String> {
    var row = strip(line)
    if (row.startsWith("|")) row = row.substring(1)
    if (row.endsWith("|") && !row.endsWith("\\|")) row = row.substring(0, row.length - 1)
    val cells = ArrayList<String>()
    val cell = StringBuilder()
    var at = 0
    while (at < row.length) {
      val char = row[at]
      if (char == '\\' && row.getOrNull(at + 1) == '|') {
        cell.append('|')
        at++
      } else if (char == '|') {
        cells.add(strip(cell.toString()))
        cell.setLength(0)
      } else {
        cell.append(char)
      }
      at++
    }
    cells.add(strip(cell.toString()))
    return cells
  }

  /** `---`, `:--`, `--:` or `:-:`. */
  private fun isDelimiterCell(cell: String): Boolean {
    val start = if (cell.startsWith(":")) 1 else 0
    val end = if (cell.length > start && cell.endsWith(":")) cell.length - 1 else cell.length
    return end > start && runOf(cell, start, '-') == end - start
  }

  private fun alignOf(cell: String): MdAlign? {
    val left = cell.startsWith(":")
    val right = cell.endsWith(":")
    return if (left && right) MdAlign.CENTER else if (right) MdAlign.RIGHT else if (left) MdAlign.LEFT else null
  }

  /** A table's header and its delimiter row at `at`, as its columns' alignments. */
  private fun tableAt(lines: List<String>, at: Int): List<MdAlign?>? {
    val head = lines.getOrNull(at) ?: ""
    val delimiter = lines.getOrNull(at + 1)
    if (!head.contains('|') || delimiter == null || !delimiter.contains('|')) return null
    val cells = cellsOf(delimiter)
    if (cells.size > MAX_COLUMNS || !cells.all(::isDelimiterCell)) return null
    return if (cellsOf(head).size == cells.size) cells.map(::alignOf) else null
  }

  private class Parsed(val block: MdBlock, val next: Int)

  private fun table(lines: List<String>, at: Int, align: List<MdAlign?>): Parsed {
    fun fit(line: String): List<List<MdInline>> {
      val cells = cellsOf(line)
      return align.indices.map { inline(cells.getOrNull(it) ?: "") }
    }
    val rows = ArrayList<List<List<MdInline>>>()
    val most = MAX_CELLS / align.size - 1
    var next = at + 2
    while (next < lines.size && rows.size < most && !isBlank(lines[next]) && lines[next].contains('|')) {
      rows.add(fit(lines[next]))
      next++
    }
    return Parsed(MdBlock.Table(align, fit(lines[at]), rows), next)
  }

  private fun fence(lines: List<String>, at: Int, fence: Fence): Parsed {
    val body = ArrayList<String>()
    var next = at + 1
    // An unclosed fence runs to the end.
    while (next < lines.size && !closesFence(lines[next], fence)) {
      val line = lines[next]
      body.add(line.substring(minOf(fence.indent, indentOf(line))))
      next++
    }
    return Parsed(MdBlock.Code(fence.lang, body.joinToString("\n")), next + 1)
  }

  private fun quote(lines: List<String>, at: Int, depth: Int): Parsed {
    val body = ArrayList<String>()
    var next = at
    while (next < lines.size) {
      val line = lines[next]
      if (isQuote(line)) {
        val rest = line.substring(indentOf(line) + 1)
        body.add(if (rest.startsWith(" ")) rest.substring(1) else rest)
      } else if (!isBlank(line) && !isBlank(body.lastOrNull() ?: "") && !startsBlock(line, depth)) {
        // A paragraph's lazy line, without its `>`.
        body.add(line)
      } else {
        break
      }
      next++
    }
    return Parsed(MdBlock.Quote(blocks(body, depth + 1)), next)
  }

  /** Whether `line` belongs to `item`: indented to its content, or an item nested deeper. */
  private fun continues(line: String, item: Item) =
    indentOf(line) >= item.column || (indentOf(line) > item.indent && itemOf(line) != null)

  /** One item's lines from `at`, without its marker and indent, and where it ends. */
  private fun itemLines(lines: List<String>, at: Int, item: Item, depth: Int): Pair<List<String>, Int> {
    val body = arrayListOf(item.content)
    var next = at + 1
    while (next < lines.size) {
      val line = lines[next]
      if (isBlank(line)) {
        val filled = nextFilled(lines, next)
        if (filled >= lines.size || !continues(lines[filled], item)) break
        while (next < filled) {
          body.add("")
          next++
        }
        continue
      }
      if (continues(line, item)) {
        body.add(line.substring(minOf(indentOf(line), item.column)))
      } else if (!isBlank(body.last()) && !startsBlock(line, depth)) {
        body.add(line)
      } else {
        break
      }
      next++
    }
    return body to next
  }

  private fun list(lines: List<String>, at: Int, depth: Int, first: Item): Parsed {
    val items = ArrayList<List<MdBlock>>()
    var next = at
    while (next < lines.size) {
      val line = lines[next]
      val item = itemOf(line)
      if (item == null || item.ordered != first.ordered || isRule(line)) break
      val (body, end) = itemLines(lines, next, item, depth)
      items.add(blocks(body, depth + 1))
      next = end
      // Blank lines between two items of the list.
      val filled = nextFilled(lines, next)
      val sibling = itemOf(lines.getOrNull(filled) ?: "")
      if (filled > next && (sibling?.ordered != first.ordered || isRule(lines.getOrNull(filled) ?: ""))) break
      next = filled
    }
    return Parsed(MdBlock.Items(first.ordered, first.number, items), next)
  }

  private fun paragraph(lines: List<String>, at: Int, depth: Int): Parsed {
    val body = arrayListOf(strip(lines[at]))
    var next = at + 1
    while (next < lines.size && !isBlank(lines[next]) && !startsBlock(lines[next], depth) && tableAt(lines, next) == null) {
      body.add(strip(lines[next]))
      next++
    }
    return Parsed(MdBlock.Paragraph(inline(body.joinToString("\n"))), next)
  }

  /** The block at `at`, which always takes at least that line, and where the next one starts. */
  private fun blockAt(lines: List<String>, at: Int, depth: Int): Parsed {
    val line = lines[at]
    fenceOf(line)?.let { return fence(lines, at, it) }
    headingOf(line)?.let { (level, content) -> return Parsed(MdBlock.Heading(level, inline(content)), at + 1) }
    if (isRule(line)) return Parsed(MdBlock.Rule, at + 1)
    if (depth < MAX_DEPTH && isQuote(line)) return quote(lines, at, depth)
    val item = if (depth < MAX_DEPTH) itemOf(line) else null
    if (item != null) return list(lines, at, depth, item)
    tableAt(lines, at)?.let { return table(lines, at, it) }
    return paragraph(lines, at, depth)
  }

  private fun blocks(lines: List<String>, depth: Int): List<MdBlock> {
    val blocks = ArrayList<MdBlock>()
    var at = 0
    while (at < lines.size) {
      if (isBlank(lines[at])) {
        at++
        continue
      }
      val parsed = blockAt(lines, at, depth)
      blocks.add(parsed.block)
      at = parsed.next
    }
    return blocks
  }

  // The blocks as compact HTML-like text, which the shared cases compare on both frames.

  private fun escape(value: String) = value.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;").replace("\"", "&quot;")

  private fun describeInline(inlines: List<MdInline>): String = inlines.joinToString("") { inline ->
    when (inline) {
      is MdInline.Text -> escape(inline.text)
      is MdInline.Code -> "<code>${escape(inline.text)}</code>"
      MdInline.Break -> "<br>"
      is MdInline.Link -> "<a href=\"${escape(inline.href)}\">${describeInline(inline.children)}</a>"
      is MdInline.Styled -> {
        val tag = when (inline.style) {
          MdStyle.STRONG -> "b"
          MdStyle.EM -> "i"
          MdStyle.STRIKE -> "s"
        }
        "<$tag>${describeInline(inline.children)}</$tag>"
      }
    }
  }

  private fun describeCells(tag: String, cells: List<List<MdInline>>, align: List<MdAlign?>) =
    "<tr>" + cells.withIndex().joinToString("") { (column, cell) ->
      val side = align.getOrNull(column)?.name?.lowercase()
      "<$tag${side?.let { " align=\"$it\"" } ?: ""}>${describeInline(cell)}</$tag>"
    } + "</tr>"

  private fun describeBlock(block: MdBlock): String = when (block) {
    is MdBlock.Paragraph -> "<p>${describeInline(block.children)}</p>"
    is MdBlock.Heading -> "<h${block.level}>${describeInline(block.children)}</h${block.level}>"
    is MdBlock.Code -> "<pre${block.lang?.let { " lang=\"${escape(it)}\"" } ?: ""}>${escape(block.text)}</pre>"
    is MdBlock.Items -> {
      val tag = if (block.ordered) "ol" else "ul"
      val start = if (block.ordered && block.start != 1) " start=\"${block.start}\"" else ""
      "<$tag$start>${block.items.joinToString("") { "<li>${describe(it)}</li>" }}</$tag>"
    }
    is MdBlock.Quote -> "<blockquote>${describe(block.blocks)}</blockquote>"
    MdBlock.Rule -> "<hr>"
    is MdBlock.Table -> "<table>${describeCells("th", block.head, block.align)}${block.rows.joinToString("") { describeCells("td", it, block.align) }}</table>"
  }

  /** The blocks as compact HTML-like text, for the shared cases. */
  fun describe(blocks: List<MdBlock>): String = blocks.joinToString("") { describeBlock(it) }
}
