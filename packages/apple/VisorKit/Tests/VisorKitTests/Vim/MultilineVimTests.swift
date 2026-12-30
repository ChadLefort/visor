import Foundation
import Testing

@testable import VisorKit

private func runSequence(_ text: String, at cursor: Int, keys: [String]) -> (PromptState, MultilineVimMemory) {
  var state = PromptState(text: text, cursor: cursor, mode: .normal)
  var memory = MultilineVimMemory()

  for key in keys {
    if state.mode == .insert {
      if key == "Escape" {
        if let next = PromptVim.press(key, on: state, kind: .field) {
          state = next.state
        }
      } else {
        let source = state.text as NSString
        let next = source.substring(to: state.cursor) + key + source.substring(from: state.cursor)

        state.text = next
        state.cursor += (key as NSString).length
        memory.lastInsertedText += key
      }

      continue
    }

    if let result = MultilineVim.press(key, on: state, memory: &memory) {
      if result.state.mode == .insert { memory.lastInsertedText = "" }

      state = result.state
    } else if let result = PromptVim.press(key, on: state, kind: .field) {
      if result.state.mode == .insert { memory.lastInsertedText = "" }

      state = result.state
    }
  }

  return (state, memory)
}

@Test func multilineMotionsAndFindCharWorkAsWebComposerVim() {
  #expect(runSequence("  indented", at: 9, keys: ["^"]).0.cursor == 2)
  #expect(runSequence("abc\ndef\nghi", at: 1, keys: ["j"]).0.cursor == 5)
  #expect(runSequence("abc\ndef\nghi", at: 1, keys: ["G"]).0.cursor == 8)
  #expect(runSequence("abc\ndef\nghi", at: 9, keys: ["g", "g"]).0.cursor == 0)
  #expect(runSequence("abcdef\nx\nabcdef", at: 4, keys: ["j", "j"]).0.cursor == 13)
  #expect(runSequence("call(a, b)", at: 0, keys: ["f", "a"]).0.cursor == 1)
  #expect(runSequence("call(a, b)", at: 0, keys: ["f", "a", ";"]).0.cursor == 5)
  #expect(runSequence("call(a, b)", at: 0, keys: ["t", "("]).0.cursor == 3)
  #expect(runSequence("ab\ncd", at: 3, keys: ["Backspace"]).0.cursor == 1)
  #expect(runSequence("a\n\nb", at: 3, keys: ["Backspace"]).0.cursor == 2)
}

@Test func multilineOperatorsTextObjectsAndDotRepeatWork() {
  #expect(runSequence("a\nb\nc", at: 2, keys: ["d", "d"]).0.text == "a\nc")
  #expect(runSequence("a\nb\nc", at: 0, keys: ["2", "d", "d"]).0.text == "c")
  #expect(runSequence("a\nb\nc", at: 4, keys: ["d", "d"]).0.text == "a\nb")
  #expect(runSequence("say \"hello there\" now", at: 7, keys: ["d", "i", "\""]).0.text == "say \"\" now")
  #expect(runSequence("fn(a, b)", at: 4, keys: ["d", "a", "("]).0.text == "fn")
  #expect(runSequence("say 'hi' now", at: 5, keys: ["d", "i", "q"]).0.text == "say '' now")
  #expect(runSequence("f(a, [bc], d)", at: 6, keys: ["d", "i", "b"]).0.text == "f(a, [], d)")
  #expect(runSequence("port 15432 open", at: 7, keys: ["d", "i", "d"]).0.text == "port  open")
  #expect(runSequence("one\ntwo", at: 1, keys: ["d", "a", "g"]).0.text == "")

  #expect(runSequence("one\ntwo", at: 0, keys: ["y", "y", "p"]).0.text == "one\none\ntwo")
  #expect(runSequence("one\ntwo", at: 4, keys: ["d", "d", "P"]).0.text == "two\none")
  #expect(runSequence("a\nb", at: 0, keys: [">", ">"]).0.text == "  a\nb")
  #expect(runSequence("a\n  b", at: 0, keys: ["J"]).0.text == "a b")
  #expect(runSequence("abc", at: 1, keys: ["r", "x"]).0.text == "axc")
  #expect(runSequence("abc", at: 0, keys: ["~", "~"]).0.text == "ABc")
  #expect(runSequence("abc def\nnext", at: 2, keys: ["D"]).0 == PromptState(text: "ab\nnext", cursor: 1, mode: .normal))
  #expect(runSequence("abc def\nnext", at: 2, keys: ["C"]).0 == PromptState(text: "ab\nnext", cursor: 2, mode: .insert))
  #expect(runSequence("abc\nnext", at: 2, keys: ["x"]).0 == PromptState(text: "ab\nnext", cursor: 1, mode: .normal))
  #expect(runSequence("a\nb\nc", at: 2, keys: ["c", "c"]).0 == PromptState(text: "a\n\nc", cursor: 2, mode: .insert))

  #expect(runSequence("a b c d", at: 0, keys: ["d", "w", ".", "."]).0.text == "d")
  #expect(
    runSequence("one\ntwo", at: 0, keys: ["c", "w", "O", "N", "E", "Escape", "j", "0", "."]).0.text == "ONE\nONE")
}

@Test func aLineBreakEndsACommandInsteadOfWaiting() {
  for keys in [["r", "\n"], ["d", "\n"], ["2", "\r"]] {
    let (state, _) = runSequence("abc", at: 1, keys: keys)

    #expect(state == PromptState(text: "abc", cursor: 1, mode: .normal), "\(keys)")
  }
}

@Test func visualModeAndTextObjectsOperateOnSelection() {
  let (yanked, memory) = runSequence("one two three", at: 4, keys: ["v", "e", "y"])

  #expect(memory.register == "two")
  #expect(yanked.mode == .normal)

  #expect(runSequence("a\nb\nc", at: 0, keys: ["V", "j", "d"]).0.text == "c")
  #expect(runSequence("say \"hi\" now", at: 5, keys: ["v", "i", "\"", "d"]).0.text == "say \"\" now")
  #expect(runSequence("abc", at: 0, keys: ["v", "l", "U"]).0.text == "ABc")

  let lineSelection = MultilineVim.selection(
    of: PromptState(text: "first\nsecond\nthird", cursor: 7, mode: .visualLine, anchor: 7))

  #expect(lineSelection == PromptSelection(from: 6, to: 12, backward: false))

  let lastLineSelection = MultilineVim.selection(
    of: PromptState(text: "first\nsecond", cursor: 8, mode: .visualLine, anchor: 8))

  #expect(lastLineSelection == PromptSelection(from: 6, to: 12, backward: false))
  #expect(MultilineVim.insertedText(from: " two", at: 0, to: "ONE two") == "ONE")
  #expect(MultilineVim.insertedText(from: "hello world", at: 5, to: "hello big world") == " big")
}

@Test func multilineToggleCaseKeepsLettersThatGrowWhenRaised() {
  #expect(runSequence("Straße", at: 4, keys: ["~"]).0.text == "StraSSe")
  #expect(runSequence("ﬁn", at: 0, keys: ["v", "~"]).0.text == "FIn")
}

@Test(arguments: [
  ["9999999999", "d", "9999999999", "d"],
  ["9223372036854775807", "j"],
  ["9223372036854775807", "x"],
  ["9223372036854775807", ">", ">"],
  ["9223372036854775807", "J"],
  ["99999999999999999999", "d", "d"],
])
func multilineHugeCountsStopAtTheText(_ presses: [String]) {
  let keys = presses.flatMap { press in press.allSatisfy(\.isNumber) ? press.map(String.init) : [press] }
  let (state, _) = runSequence("one\ntwo\nthree", at: 5, keys: keys)

  #expect(state.pending.isEmpty)
  #expect(state.cursor <= state.text.utf16.count)
}

@Test(.timeLimit(.minutes(1)))
func multilineHugeCountsEndOnceTheCursorCantMove() {
  let digits = "99999999999".map(String.init)

  #expect(runSequence("one two", at: 5, keys: digits + ["Backspace"]).0.cursor == 0)
  #expect(runSequence("one two", at: 0, keys: digits + ["t", "w"]).0.cursor == 4)
}
