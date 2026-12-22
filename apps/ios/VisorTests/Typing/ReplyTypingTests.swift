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
    let typing = ReplyTyping(fresh: true)

    _ = typing.typed("Old words.\n\nMore", of: "Old words.\n\nMore")

    let anew = typing.typed("New words.\n\nMore", of: "New words.\n\nMore").head

    #expect(anew.parts.map(\.text) == ["New words.\n\n"])
  }
}
