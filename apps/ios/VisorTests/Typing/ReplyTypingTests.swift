import Foundation
import Testing
import VisorKit

@testable import Visor

struct ReplyTypingTests {
  private let reply = """
    First part of the reply.

    ## A heading

    1. one
    2. two

    3. three

    ```swift
    let a = 1

    let b = 2
    ```

    The end is still typing
    """

  @Test @MainActor func aSettledPartStaysAsItWasWhileTheReplyGrows() {
    let typing = ReplyTyping(fresh: true)
    var before: [ReplyTyping.Settled.Part] = []

    for length in 0...reply.utf16.count {
      let parts = typing.typed(ReplyTyping.prefix(reply, length), of: reply).head.parts

      #expect(Array(parts.prefix(before.count)) == before)
      before = parts
    }

    #expect(before.count == 5)
  }

  @Test @MainActor func aReplyWrittenAnewSettlesAnew() {
    for replacement in ["New words.\n\nMore", "Anew.\n\nMore"] {
      let typing = ReplyTyping(fresh: false)
      let old = "Old words.\n\nMost"

      _ = typing.typed(typing.frame(old, ended: false, at: .now).shown, of: old)
      _ = typing.frame(replacement, ended: false, at: .now)

      let anew = typing.typed(replacement, of: replacement)

      #expect(anew.head.parts.map(\.text) == [String(replacement.dropLast(4))])
      #expect(anew.blocks.map(\.block) == [.paragraph("More")])
    }
  }
}
