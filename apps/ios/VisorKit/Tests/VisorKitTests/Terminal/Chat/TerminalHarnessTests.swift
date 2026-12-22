import Foundation
import Testing

@testable import VisorKit

@Test func readsWhichAgentAShellRuns() {
  let running = TerminalHarnessNotice(
    ServerSentEvent(
      event: "terminal-harness",
      data:
        #"{"terminalId":"home","status":{"harness":"codex","mark":"openai","name":"Codex","interrupt":"ctrl-c"}}"#))
  let idle = TerminalHarnessNotice(
    ServerSentEvent(event: "terminal-harness", data: #"{"terminalId":"home","status":{"harness":null}}"#))

  #expect(running?.terminalId == "home")
  #expect(running?.harness == TerminalHarness(id: "codex", mark: "openai", name: "Codex"))
  #expect(idle?.terminalId == "home")
  #expect(idle != nil && idle?.harness == nil)
}

@Test func leavesOtherEventsAndNoticesItCannotReadAlone() {
  let payload = #"{"terminalId":"home","status":{"harness":null}}"#

  #expect(TerminalHarnessNotice(ServerSentEvent(event: "dashboard", data: payload)) == nil)
  #expect(TerminalHarnessNotice(ServerSentEvent(event: "terminal-harness", data: "{}")) == nil)
}
