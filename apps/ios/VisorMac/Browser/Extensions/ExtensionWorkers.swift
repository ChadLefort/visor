import Foundation
import VisorKit
import os

// oxlint-disable-next-line visor/comments -- Chromium stops an extension's worker after 30 seconds and starts it anew for the next event
/// Gives every extension's worker Visor's answers before its own first line runs, each time Chromium starts it.
final class ExtensionWorkers {
  private let pipe: ExtensionPipe
  private let script: String
  private let helper: String

  init(on pipe: ExtensionPipe, helper: String) {
    self.pipe = pipe
    self.helper = helper
    script = ExtensionScript.tabs(helper: helper)
  }

  func follow() {
    pipe.heard = { [weak self] in self?.heard($0) }
    pipe.post(
      "Target.setAutoAttach",
      [
        "autoAttach": true, "waitForDebuggerOnStart": true, "flatten": true,
        "filter": [["type": "service_worker", "exclude": false]],
      ])
  }

  private func heard(_ message: ExtensionPipe.Message) {
    switch message.method {
    case "Target.attachedToTarget":
      guard let session = message.params["sessionId"] as? String,
        let target = message.params["targetInfo"] as? [String: Any], let address = target["url"] as? String
      else { return }

      attached(session, to: address, waits: message.params["waitingForDebugger"] as? Bool ?? false)
    case "Inspector.workerScriptLoaded":
      if let session = message.session { answer(in: session) }
    case "Debugger.paused":
      guard let session = message.session else { return }

      if message.params["reason"] as? String == "instrumentation" {
        answer(in: session)
      } else {
        pipe.post("Debugger.resume", session: session)
      }
    default: break
    }
  }

  private func attached(_ session: String, to address: String, waits: Bool) {
    let isOurs = address.hasPrefix("chrome-extension://") && !address.hasPrefix("chrome-extension://\(helper)/")

    guard isOurs else {
      pipe.post("Runtime.runIfWaitingForDebugger", session: session)

      return detach(session)
    }

    // oxlint-disable-next-line visor/comments -- Chromium 156 can crash when its debugger is turned on in a worker that is already starting
    // Only happens to those that start with Chromium itself. They are answered once their script has loaded.
    guard waits else { return }

    pipe.post("Debugger.enable", session: session)
    pipe.post("Debugger.setInstrumentationBreakpoint", ["instrumentation": "beforeScriptExecution"], session: session)
    pipe.post("Runtime.runIfWaitingForDebugger", session: session)
  }

  private func answer(in session: String) {
    pipe.post("Runtime.evaluate", ["expression": script], session: session)
    pipe.post("Debugger.disable", session: session)
    detach(session)
  }

  // oxlint-disable-next-line visor/comments -- Chromium never stops a worker with a debugger attached
  private func detach(_ session: String) { pipe.post("Target.detachFromTarget", ["sessionId": session]) }
}
