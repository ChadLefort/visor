import Foundation
import Testing

@testable import VisorKit

@Test func wrapSelectionTogglesMarkersAndRestoresSelection() {
  let wrapped = MarkdownFormatAction.bold.apply(to: MarkdownEdit(text: "hello world", start: 6, end: 11))

  #expect(wrapped == MarkdownEdit(text: "hello **world**", start: 8, end: 13))

  let unwrapped = MarkdownFormatAction.bold.apply(to: wrapped)

  #expect(unwrapped == MarkdownEdit(text: "hello world", start: 6, end: 11))

  let empty = MarkdownFormatAction.code.apply(to: MarkdownEdit(text: "run ", start: 4, end: 4))

  #expect(empty == MarkdownEdit(text: "run `code`", start: 5, end: 9))

  let link = MarkdownFormatAction.link.apply(to: MarkdownEdit(text: "see docs now", start: 4, end: 8))

  #expect(link == MarkdownEdit(text: "see [docs](https://) now", start: 5, end: 9))
}

@Test func prefixLinesAddsAndRemovesMarkersAcrossSelectedLines() {
  let numbered = MarkdownFormatAction.numbers.apply(to: MarkdownEdit(text: "one\ntwo\nthree", start: 0, end: 13))

  #expect(numbered.text == "1. one\n2. two\n3. three")

  let unnumbered = MarkdownFormatAction.numbers.apply(to: numbered)

  #expect(unnumbered.text == "one\ntwo\nthree")

  let tasks = MarkdownFormatAction.tasks.apply(to: MarkdownEdit(text: "ship\ntest", start: 1, end: 7))

  #expect(tasks.text == "- [ ] ship\n- [ ] test")
}

@Test func continueMarkupContinuesListsTasksQuotesAndExitsEmptyItems() {
  let bullet = MarkdownEditing.continueMarkupOnNewline(MarkdownEdit(text: "- useEffect", start: 11, end: 11))

  #expect(bullet == MarkdownEdit(text: "- useEffect\n- ", start: 14, end: 14))

  let numbered = MarkdownEditing.continueMarkupOnNewline(MarkdownEdit(text: "1. first", start: 8, end: 8))

  #expect(numbered == MarkdownEdit(text: "1. first\n2. ", start: 12, end: 12))

  let task = MarkdownEditing.continueMarkupOnNewline(MarkdownEdit(text: "- [x] done", start: 10, end: 10))

  #expect(task == MarkdownEdit(text: "- [x] done\n- [ ] ", start: 17, end: 17))

  let quote = MarkdownEditing.continueMarkupOnNewline(MarkdownEdit(text: "> note", start: 6, end: 6))

  #expect(quote == MarkdownEdit(text: "> note\n> ", start: 9, end: 9))

  let emptyQuote = MarkdownEditing.continueMarkupOnNewline(MarkdownEdit(text: "hi\n> ", start: 5, end: 5))

  #expect(emptyQuote == MarkdownEdit(text: "hi\n", start: 3, end: 3))

  let emptyBullet = MarkdownEditing.continueMarkupOnNewline(MarkdownEdit(text: "- one\n- ", start: 8, end: 8))

  #expect(emptyBullet == MarkdownEdit(text: "- one\n", start: 6, end: 6))

  let insideCode = MarkdownEditing.continueMarkupOnNewline(MarkdownEdit(text: "```\n- item", start: 10, end: 10))

  #expect(insideCode == nil)
}

@Test func deleteMarkupBackwardClearsEmptyListTaskAndQuotePrefixes() {
  #expect(
    MarkdownEditing.deleteMarkupBackward(MarkdownEdit(text: "- ", start: 2, end: 2))
      == MarkdownEdit(text: "", start: 0, end: 0))
  #expect(
    MarkdownEditing.deleteMarkupBackward(MarkdownEdit(text: "1. ", start: 3, end: 3))
      == MarkdownEdit(text: "", start: 0, end: 0))
  #expect(
    MarkdownEditing.deleteMarkupBackward(MarkdownEdit(text: "- [ ] ", start: 6, end: 6))
      == MarkdownEdit(text: "", start: 0, end: 0))
  #expect(
    MarkdownEditing.deleteMarkupBackward(MarkdownEdit(text: "> ", start: 2, end: 2))
      == MarkdownEdit(text: "", start: 0, end: 0))
  #expect(MarkdownEditing.deleteMarkupBackward(MarkdownEdit(text: "- item", start: 6, end: 6)) == nil)
}

@Test func backtickWrapAndLengthLimitMatchWebComposerRules() {
  #expect(
    MarkdownEditing.wrapBacktick(MarkdownEdit(text: "run bun test", start: 4, end: 12))
      == MarkdownEdit(text: "run `bun test`", start: 5, end: 13))
  #expect(MarkdownEditing.wrapBacktick(MarkdownEdit(text: "plain", start: 2, end: 2)) == nil)

  let limit = ServerLimits.server.message

  #expect(limit > 0)
  #expect(MarkdownEditing.acceptsLengthChange(oldLength: limit, newLength: limit + 1, limit: limit) == false)
  #expect(MarkdownEditing.acceptsLengthChange(oldLength: limit + 10, newLength: limit + 9, limit: limit) == true)
  #expect(MarkdownEditing.acceptsLengthChange(oldLength: limit + 10, newLength: limit + 11, limit: limit) == false)
}
