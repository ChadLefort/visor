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

    let units: [Units]
    let reveals: [Sequence]
  }

  private let fixtures: Fixtures

  init() throws {
    fixtures = try sharedFixture("apps/app/src/web/conversation/messages/typing.fixtures.json")
  }

  @Test func splitsAsTheWebDoes() {
    for each in fixtures.units {
      let units = TypingUnits.units(each.text, each.progress).map { [$0.from, $0.end] }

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

  @Test func aStreamSplitsAsTheWholeTextDoes() {
    let reply = [
      "Step 1", "", "The **cake** is a lie.", "", "- one", "  still one", "- two", "", "```swift", "let a = 1", "",
      "let b = 2", "```", "", "## Step 2", "", "| a | b |", "| --- | --- |", "| 1 | 2 |", "", "Done [here](x).",
    ].joined(separator: "\n")
    var end = reply.startIndex
    let chunks = [3, 17, 1, 40, 9, 64, 2, 25, 120, 5, 33].map { size in
      end = reply.index(end, offsetBy: size, limitedBy: reply.endIndex) ?? reply.endIndex

      return String(reply[..<end])
    }
    // A word whose syntax is still open types with the next block's first word, past the blank line.
    let open = [
      "The **cake", "The **cake\n\nNext is", "The **cake\n\nNext is here.\n\nMore",
      "The **cake\n\nNext is here.\n\nMore**",
    ]

    for stream in [chunks, open] {
      var reveal = Reveal("", shown: 0)

      for text in stream {
        reveal = reveal.following(text)

        #expect(reveal.units == TypingUnits.units(text, .streaming), "\(text)")
      }
    }
  }

  @Test func theCursorGoesAfterTheLastWord() {
    #expect(TypingUnits.withCursor("The cake ") == "The cake\u{E000} ")
    #expect(TypingUnits.withCursor("Steps:\n\n- ") == "Steps:\n\n- \u{E000}")
    #expect(TypingUnits.withCursor("One\n\n") == "One\u{E000}\n\n")
    #expect(TypingUnits.withCursor("```ts\n") == nil)
    #expect(TypingUnits.withCursor("| a |\n| --- |") == nil)
    #expect(TypingUnits.withCursor("Above\n\n---") == nil)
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
    #expect(TypingUnits.settled("Other\n\nText", resuming: &scan) == TypingUnits.settled("Other\n\nText"))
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
