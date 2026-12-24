import Foundation
import Testing

@testable import VisorKit

struct TypingTests {
  struct Fixtures: Decodable {
    struct Units: Decodable {
      let name: String
      let text: String
      let progress: TypingProgress
      let units: [[Int]]
    }

    struct Step: Decodable {
      let at: Double
      let text: String?
      let ended: Bool?
      let shown: Int
    }

    struct Sequence: Decodable {
      let name: String
      let text: String
      let shown: Int
      let ended: Bool
      let steps: [Step]
    }

    let growing: [String]
    let units: [Units]
    let reveals: [Sequence]
  }

  private let fixtures: Fixtures

  init() throws {
    fixtures = try sharedFixture("apps/app/src/web/conversation/messages/typing.fixtures.json")
  }

  @Test func splitsAsTheWebDoes() {
    for each in fixtures.units {
      let units = TypingUnits.units(each.text, each.progress).units.map { [$0.from, $0.end] }

      #expect(units == each.units, "\(each.name)")
    }
  }

  @Test func typesAsTheWebDoes() {
    for sequence in fixtures.reveals {
      var reveal = Reveal(sequence.text, shown: sequence.shown, ended: sequence.ended)
      var typed: [Int] = []

      for step in sequence.steps {
        let ended = step.ended ?? false

        if let text = step.text, text != reveal.text { reveal = reveal.following(text, ended: ended) }

        reveal = reveal.step(step.at, ended: ended)
        typed.append(reveal.shown)
      }

      #expect(typed == sequence.steps.map(\.shown), "\(sequence.name)")
    }
  }

  @Test(arguments: [1, 3, 7, 19]) func readsOnAsAReplyGrowsAsAScanFromItsStart(step: Int) {
    let text = (fixtures.growing + fixtures.growing.reversed()).joined(separator: "\n")
    let scalars = text.unicodeScalars
    var typed = TypingUnits.units("", .streaming)

    for length in Swift.stride(from: step, to: scalars.count, by: step) {
      let grown = String(scalars.prefix(length))

      typed = TypingUnits.units(grown, .streaming, after: typed)
      #expect(typed.units == TypingUnits.units(grown, .streaming).units, "\(grown.suffix(40))")

      for progress in [TypingProgress.rested, .ended] {
        let resting = TypingUnits.units(grown, progress, after: typed)

        #expect(resting.units == TypingUnits.units(grown, progress).units, "\(grown.suffix(40))")
        #expect(TypingUnits.units(text, .streaming, after: resting).units == TypingUnits.units(text, .streaming).units)
      }
    }
  }

  @Test func readsNoWordOfAGrowingParagraphTwice() {
    let read = String(repeating: "the cube says so ", count: 200)
    let typed = TypingUnits.units(read + "and", .streaming)
    let hidden = String(repeating: ".", count: read.utf16.count - 1) + " "

    #expect(
      TypingUnits.units(hidden + "and more words", .streaming, after: typed).units
        == TypingUnits.units(read + "and more words", .streaming).units)
  }

  @Test func aReplacedReplyTypesOnFromWhatItSharesAndCountsARestart() {
    var reveal = Reveal("The cake is a lie", shown: 17)

    reveal = reveal.following("The cake is a lie, still")
    #expect(reveal.restarts == 0)
    #expect(reveal.shown == 17)

    for text in ["The cube", "The cage"] {
      reveal = reveal.following(text)
      #expect(reveal.typed.units == TypingUnits.units(text, .streaming).units)
    }

    #expect(reveal.restarts == 2)
    #expect(reveal.shown == 5)
  }

  @Test func theCursorGoesAfterTheLastWord() {
    #expect(TypingUnits.withCursor("The cake ") == "The cake\u{E000} ")
    #expect(TypingUnits.withCursor("Steps:\n\n- ") == "Steps:\n\n- \u{E000}")
    #expect(TypingUnits.withCursor("One\n\n") == "One\u{E000}\n\n")
    #expect(TypingUnits.withCursor("One\r\n\r\n- ") == "One\r\n\r\n- \u{E000}")
    #expect(TypingUnits.withCursor(" \n") == "\u{E000} \n")
    #expect(TypingUnits.withCursor("```ts\n") == nil)
    #expect(TypingUnits.withCursor("| a |\n| --- |") == nil)
    #expect(TypingUnits.withCursor("Above\n\n---") == nil)
  }

  @Test func readsAMostlyBlankTableRowAsFastAsAnyOther() {
    let row = "| - |" + String(repeating: "  |", count: 13) + " lie |"
    let before = clock_gettime_nsec_np(CLOCK_THREAD_CPUTIME_ID)

    #expect(TypingUnits.withCursor(row) == row + "\u{E000}")
    #expect(clock_gettime_nsec_np(CLOCK_THREAD_CPUTIME_ID) - before < 100_000_000)
  }

  @Test func theHeadSettlesAtTheLastBlankLineOutsideCode() {
    #expect(TypingUnits.settled("One\n\nTwo") == 5)
    #expect(TypingUnits.settled("One\n\n  indented") == 0)
    #expect(TypingUnits.settled("```\na\n\nb") == 0)
    #expect(TypingUnits.settled("```\na\n```\n\nNext") == 11)
    #expect(TypingUnits.settled("One\n\n") == 0)
  }

  @Test func aGrowingReplySettlesAsItsWholeTextDoes() {
    let reply = "Intro\n\n- one\n- two\n\n```swift\nlet a = 1\n\nlet b = 2\n```\n\n  indented\n\nLast words\n\n"
    var scan = TypingUnits.SettledScan()
    let grown = (0...reply.count).map { String(reply.prefix($0)) }

    #expect(grown.map { TypingUnits.settled($0, resuming: &scan) } == grown.map { TypingUnits.settled($0) })
  }

  @Test func theCursorBlinksTwiceAndGoes() {
    #expect(
      [0, 399, 400, 799, 800, 1199, 1200].map { Reveal.cursorLit(after: $0) } == [
        true, true, false, false, true, true, nil,
      ])
  }

  @Test func aReplyThatFinishesKeepsItsKey() {
    let user = Message(id: "u1", role: .user, text: "Hi")
    let opened = LiveReplies(opening: [user], partial: "")
    let streaming = opened.following([user], partial: "Hel")
    let reply = Message(id: "a1", role: .assistant, text: "Hello")
    let stored = streaming.following([user, reply], partial: "")

    #expect(streaming.partial == LiveReply(key: "reply-1", fresh: true))
    #expect(stored.partial == nil)
    #expect(stored.stored["a1"] == streaming.partial)

    let whole = stored.following([user, reply, Message(id: "a2", role: .assistant, text: "More")], partial: "")

    #expect(whole.stored["a2"] == LiveReply(key: "reply-2", fresh: true))
    #expect(LiveReplies(opening: [user], partial: "Already").partial == LiveReply(key: "reply-0", fresh: false))
    #expect(LiveReplies(opening: [user, reply], partial: "").following([user, reply], partial: "").stored.isEmpty)
  }

  @Test func onlyTheNewestReplyTypes() {
    let user = Message(id: "u1", role: .user, text: "Hi")
    let first = Message(id: "a1", role: .assistant, text: "Creating the worktree.")
    let second = Message(id: "a2", role: .assistant, text: "Opening the board.")
    let landed = LiveReplies(opening: [user], partial: "").following([user, first], partial: "")

    #expect(landed.newest == landed.stored["a1"]?.key)

    let streaming = landed.following([user, first], partial: "Open")

    #expect(streaming.newest == streaming.partial?.key)
    #expect(streaming.newest != landed.newest)
    #expect(streaming.following([user, first, second], partial: "").newest == streaming.newest)
  }

  @Test func theWorkingRowCountsUpAndShimmers() {
    #expect([0, 12, 59, 60, 65, 3600].map(ThinkingLabel.elapsed) == ["0s", "12s", "59s", "1m 0s", "1m 5s", "60m 0s"])

    let (period, rise, fall) = (ThinkingLabel.period, ThinkingLabel.rise, ThinkingLabel.fall)
    let shimmer = { (letter: Int, at: Double) in ThinkingLabel.shimmer(letter: letter, at: at) }

    #expect(shimmer(0, 0) == 0)
    #expect(abs(shimmer(0, rise * period) - ThinkingLabel.peak) < 0.001)
    #expect(abs(shimmer(2, 2 * ThinkingLabel.stagger + rise * period) - ThinkingLabel.peak) < 0.001)
    #expect(abs(shimmer(0, period + (rise + fall) / 2 * period) - ThinkingLabel.peak / 2) < 0.001)
    #expect(shimmer(0, fall * period + 0.01) == 0)
  }
}
