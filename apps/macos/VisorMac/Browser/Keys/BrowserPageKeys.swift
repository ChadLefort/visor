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
    post(
      "Page.addScriptToEvaluateOnNewDocument",
      ["source": PageScript.source, "worldName": PageScript.world, "runImmediately": true])
    post("Page.getFrameTree")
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

  private func run(_ script: String) {
    if let context { post("Runtime.evaluate", ["expression": script, "contextId": context]) }
  }

  private func post(_ method: String, _ params: [String: Any] = [:]) {
    if let session { devTools?.post(method, params, session: session) }
  }

  private func receive(_ message: String) {
    switch PageMessage(message) {
    case .arrived(let frame):
      post("Page.createIsolatedWorld", ["frameId": frame, "worldName": PageScript.world])
    case .prepared(let context):
      self.context = context
      post("Runtime.addBinding", ["name": PageScript.binding, "executionContextId": context])
      run(PageScript.report)
    case .report(let report):
      if state.heard(report) { run(PageScript.leave) }
    case nil: break
    }
  }
}
