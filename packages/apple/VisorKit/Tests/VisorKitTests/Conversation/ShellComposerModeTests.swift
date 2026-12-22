import Foundation
import Testing

@testable import VisorKit

@Test func bangSwitchesEmptyComposerIntoSharedThenPrivateShellMode() {
  #expect(ShellComposerMode.onTextInput("!", isEmpty: true, current: nil) == .shared)
  #expect(ShellComposerMode.onTextInput("!", isEmpty: true, current: .shared) == .private)
  #expect(ShellComposerMode.onTextInput("!", isEmpty: true, current: .private) == nil)
  #expect(ShellComposerMode.onTextInput("!", isEmpty: false, current: nil) == nil)
  #expect(ShellComposerMode.onTextInput("a", isEmpty: true, current: nil) == nil)

  #expect(ShellComposerMode.shared.badgeLabel == "bash")
  #expect(ShellComposerMode.private.badgeLabel == "bash, not shared")
  #expect(ShellComposerMode.shared.toggled == .private)
  #expect(ShellComposerMode.private.toggled == .shared)
}

@Test func shellRetryReusesRequestIdOnlyForIdenticalCommandAndShareMode() {
  let first = ShellCommandRetry.requestId(for: "ls -la", shared: true, previous: nil) { "id-1" }
  let same = ShellCommandRetry.requestId(for: "ls -la", shared: true, previous: first) { "id-2" }
  let changedShare = ShellCommandRetry.requestId(for: "ls -la", shared: false, previous: first) { "id-3" }
  let changedCommand = ShellCommandRetry.requestId(for: "pwd", shared: true, previous: first) { "id-4" }

  #expect(same.requestId == "id-1")
  #expect(changedShare.requestId == "id-3")
  #expect(changedCommand.requestId == "id-4")
}

@Test func shellCommandWireDecodesSharedRequestIdTruncatedAndDuration() throws {
  let json = """
    {
      "requestId": "req-1",
      "shared": false,
      "command": "printf private",
      "output": "fixture-output",
      "truncated": true,
      "status": "done",
      "exitCode": 0,
      "durationMs": 250
    }
    """
  let decoded = try JSONDecoder().decode(Message.ShellCommand.self, from: Data(json.utf8))

  #expect(decoded.requestId == "req-1")
  #expect(decoded.shared == false)
  #expect(decoded.truncated == true)
  #expect(decoded.durationMs == 250)
  #expect(!decoded.running)
}
