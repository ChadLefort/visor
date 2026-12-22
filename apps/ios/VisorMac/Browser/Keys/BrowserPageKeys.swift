import AppKit
import VisorKit
import os

@Observable
final class BrowserPageKeys {
  private(set) var state = PageKeys()

  @ObservationIgnored private weak var devTools: CEFDevToolsClient?
  @ObservationIgnored private var session: String?
  @ObservationIgnored private var context: Int?
  @ObservationIgnored private var starting = false
  @ObservationIgnored private var unread = 0

  func start(_ devTools: CEFDevToolsClient) async {
    guard session == nil, !starting else { return }

    starting = true
    defer { starting = false }

    guard let opened = try? await devTools.openSession({ [weak self] in self?.receive($0) }) else {
      return Log.browser.error("Vim keys couldn't attach to the page")
    }

    guard Keyboard.shared.preferences.vim else { return devTools.closeSession(opened) }

    self.devTools = devTools
    session = opened
    post("Page.enable")
    post("Runtime.enable")
    post("Runtime.addBinding", ["name": PageScript.binding, "executionContextName": PageScript.world])
    post(
      "Page.addScriptToEvaluateOnNewDocument",
      ["source": PageScript.source, "worldName": PageScript.world, "runImmediately": true])
  }

  func stop() {
    if let session { devTools?.closeSession(session) }

    session = nil
    context = nil
    state = PageKeys()
  }

  func answer(_ chord: KeyChord) -> PageKeys.Answer? { session == nil ? nil : state.answer(chord) }

  func passed() {
    if session != nil { state.passed() }
  }

  func landed() {
    state.landed()
    run(PageScript.leave)
  }

  func scroll(_ motion: VimMotion, count: Int) {
    guard let reach = motion.reach(count) else { return }

    let still = NSWorkspace.shared.accessibilityDisplayShouldReduceMotion

    run(PageScript.move(reach, seconds: still ? 0 : VimScroller.duration))
  }

  func glide(_ perSecond: VimReach) {
    run(PageScript.glide(perSecond, rampUp: VimGlide.rampUp, easeOut: VimGlide.easeOut))
  }

  func release() { run(PageScript.release) }

  // oxlint-disable-next-line visor/comments -- the DevTools protocol keeps what a page logs alive for each session that hears of it
  /// Lets go of what the page logged, which only comes along because the binding needs the runtime turned on.
  private func release(after message: String) {
    guard message.contains("Runtime.") else { return }

    unread += 1

    if unread.isMultiple(of: 50) { post("Runtime.releaseObjectGroup", ["objectGroup": "console"]) }
  }

  private func run(_ script: String) {
    if let context { post("Runtime.evaluate", ["expression": script, "contextId": context]) }
  }

  private func post(_ method: String, _ params: [String: Any] = [:]) {
    if let session { devTools?.post(method, params, session: session) }
  }

  private func receive(_ message: String) {
    struct Event: Decodable {
      struct Call: Decodable {
        let name: String?
        let payload: String?
        let executionContextId: Int?
      }

      let method: String?
      let params: Call?
    }

    guard message.contains("Runtime.bindingCalled"),
      let event = try? JSONDecoder().decode(Event.self, from: Data(message.utf8)),
      event.method == "Runtime.bindingCalled", event.params?.name == PageScript.binding,
      let payload = event.params?.payload,
      let report = try? JSONDecoder().decode(PageReport.self, from: Data(payload.utf8))
    else { return release(after: message) }

    if report.main { context = event.params?.executionContextId }

    if state.heard(report) { run(PageScript.leave) }
  }
}
