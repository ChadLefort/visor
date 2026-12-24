import AppKit
import VisorKit

@Observable
final class BrowserPicker {
  enum Mode { case element, view }

  let conversation: String
  private(set) var mode: Mode?
  private(set) var problem: String?
  private(set) var outline: CGRect?
  @ObservationIgnored private var pointed: Int?
  @ObservationIgnored private var running: Task<Void, Never>?
  @ObservationIgnored private weak var targetTab: BrowserTab?
  @ObservationIgnored private var watch: Any?

  init(conversation: String) { self.conversation = conversation }

  static var full: String { "The draft already holds \(BrowserPick.most) picks. Send or remove one first." }

  static let hint = "Click an element in the page to send it to Visor. Escape cancels."

  private var room: Bool { PendingPicks.shared.items(conversation).count < BrowserPick.most }

  func toggleElements(in tab: BrowserTab) {
    if mode != nil { return stop() }

    begin(.element, in: tab) { [weak self] tab in
      while let self, !Task.isCancelled, try await self.takeOne(from: tab) {}
    }
  }

  func capturePage(in tab: BrowserTab) {
    guard mode == nil else { return }

    begin(.view, in: tab) { [weak self] tab in
      guard let self else { return }

      self.add(try await ElementPicker.capture(tab, backendNodeID: nil))
    }
  }

  func stop() {
    guard mode != nil else { return }

    running?.cancel()

    if let targetTab { ElementPicker.cancel(in: targetTab) }

    finish()
  }

  private func begin(_ next: Mode, in tab: BrowserTab, work: @escaping (BrowserTab) async throws -> Void) {
    guard room else {
      problem = Self.full

      return
    }

    mode = next
    problem = nil
    targetTab = tab
    startWatching()
    running = Task { [weak self] in
      do {
        try await work(tab)
      } catch {
        if !Task.isCancelled { self?.problem = "Couldn't pick from this page. \(error.localizedDescription)" }
      }

      if !Task.isCancelled { self?.finish() }
    }
  }

  private func takeOne(from tab: BrowserTab) async throws -> Bool {
    guard room else {
      problem = Self.full

      return false
    }

    guard let chosen = try await ElementPicker.choose(in: tab, over: { [weak self] in self?.point(at: $0) }),
      !Task.isCancelled
    else { return false }

    return add(try await ElementPicker.capture(tab, backendNodeID: chosen))
  }

  private func point(at node: Int) {
    pointed = node
    drawOutline()
  }

  private func drawOutline() {
    guard let pointed, let targetTab else { return }

    Task {
      let frame = try? await ElementPicker.frame(of: pointed, in: targetTab)

      if self.pointed == pointed { outline = frame }
    }
  }

  @discardableResult
  private func add(_ pick: BrowserPick) -> Bool {
    switch PendingPicks.shared.add(pick, to: conversation) {
    case nil: return true
    case .full: problem = Self.full
    default: problem = "Couldn't read the screenshot of that pick."
    }

    return false
  }

  private func finish() {
    running = nil
    targetTab = nil
    mode = nil
    pointed = nil
    outline = nil

    if let watch { NSEvent.removeMonitor(watch) }

    watch = nil
  }

  private func startWatching() {
    watch = NSEvent.addLocalMonitorForEvents(matching: [.keyDown, .scrollWheel]) { [weak self] event in
      if event.type == .scrollWheel {
        MainActor.assumeIsolated { self?.drawOutline() }

        return event
      }

      guard event.keyCode == 53 else { return event }

      MainActor.assumeIsolated { self?.stop() }

      return nil
    }
  }
}
