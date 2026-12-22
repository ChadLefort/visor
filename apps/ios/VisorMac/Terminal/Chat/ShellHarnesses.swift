import Observation
import VisorKit

@Observable
final class ShellHarnesses {
  private var running: [String: TerminalHarness] = [:]

  subscript(shell: String) -> TerminalHarness? { running[shell] }

  func take(_ event: ServerSentEvent) {
    guard let notice = TerminalHarnessNotice(event), running[notice.terminalId] != notice.harness else { return }

    running[notice.terminalId] = notice.harness
  }

  func clear() { running = [:] }
}
