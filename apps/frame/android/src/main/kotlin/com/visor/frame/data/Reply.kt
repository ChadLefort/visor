package com.visor.frame.data

sealed interface ReplyInline {
  data class Text(val text: String) : ReplyInline

  data class Styled(val style: ReplyStyle, val children: List<ReplyInline>) : ReplyInline

  data class Code(val text: String) : ReplyInline

  data class Link(val href: String, val children: List<ReplyInline>) : ReplyInline

  data object Break : ReplyInline
}

enum class ReplyStyle { STRONG, EM, STRIKE }

enum class ReplyAlign { LEFT, CENTER, RIGHT }

data class ReplyCell(val align: ReplyAlign?, val children: List<ReplyInline>)

sealed interface ReplyBlock {
  data class Paragraph(val children: List<ReplyInline>) : ReplyBlock

  data class Heading(val level: Int, val children: List<ReplyInline>) : ReplyBlock

  data class Code(val text: String) : ReplyBlock

  data class Items(val ordered: Boolean, val start: Int, val items: List<List<ReplyBlock>>) : ReplyBlock

  data class Quote(val blocks: List<ReplyBlock>) : ReplyBlock

  data object Rule : ReplyBlock

  data class Table(val head: List<ReplyCell>, val rows: List<List<ReplyCell>>) : ReplyBlock
}

internal fun replyBlocks(message: JsonFields): List<ReplyBlock> =
  if (message.has("blocks")) message.list("blocks", ::replyBlock) else listOf(ReplyBlock.Paragraph(plainLines(message.string("text"))))

private fun plainLines(text: String): List<ReplyInline> = text.lines().flatMapIndexed { index, line ->
  if (index == 0) listOf(ReplyInline.Text(line)) else listOf(ReplyInline.Break, ReplyInline.Text(line))
}

internal fun replyBlock(j: JsonFields): ReplyBlock = when (val kind = j.string("kind")) {
  "paragraph" -> ReplyBlock.Paragraph(children(j))
  "heading" -> ReplyBlock.Heading(j.number("level").toInt(), children(j))
  "code" -> ReplyBlock.Code(j.string("text"))
  "list" -> ReplyBlock.Items(j.boolean("ordered"), j.number("start").toInt(), j.lists("items", ::replyBlock))
  "quote" -> ReplyBlock.Quote(j.list("blocks", ::replyBlock))
  "rule" -> ReplyBlock.Rule
  "table" -> ReplyBlock.Table(j.list("head", ::cell), j.lists("rows", ::cell))
  else -> throw BadSection("$kind isn't a block")
}

private fun children(j: JsonFields) = j.list("children", ::inline)

private fun cell(j: JsonFields) =
  ReplyCell(j.stringOrNull("align")?.let { align -> ReplyAlign.entries.firstOrNull { it.name.lowercase() == align } }, children(j))

private fun inline(j: JsonFields): ReplyInline = when (val kind = j.string("kind")) {
  "text" -> ReplyInline.Text(j.string("text"))
  "code" -> ReplyInline.Code(j.string("text"))
  "strong" -> ReplyInline.Styled(ReplyStyle.STRONG, children(j))
  "em" -> ReplyInline.Styled(ReplyStyle.EM, children(j))
  "strike" -> ReplyInline.Styled(ReplyStyle.STRIKE, children(j))
  "link" -> ReplyInline.Link(j.string("href"), children(j))
  "break" -> ReplyInline.Break
  else -> throw BadSection("$kind isn't part of a line")
}
