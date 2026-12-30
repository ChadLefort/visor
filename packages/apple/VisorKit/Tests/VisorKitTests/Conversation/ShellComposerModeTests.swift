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
