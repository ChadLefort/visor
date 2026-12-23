#if DEBUG
  import AppKit
  import VisorKit

  /// What the app got of a step's clicks: each press as it arrived, the sidebar row under it, and each page the
  /// sidebar opened after it. It tells a click the app lost from one the bench put in the wrong place.
  final class BenchPresses {
    private let script: BenchScript
    private let began = Date.now
    private let started = CACurrentMediaTime()
    private var notes: [String] = []
    private var page = PaneStore.shared.sidebar.path.last
    private var monitor: Any?

    init(_ script: BenchScript) {
      self.script = script
      monitor = NSEvent.addLocalMonitorForEvents(matching: [.leftMouseDown, .leftMouseUp]) { [weak self] event in
        self?.note(
          "\(event.type == .leftMouseDown ? "press" : "release") on \(script.sidebarRow(at: event.locationInWindow))")

        return event
      }
    }

    func watch() {
      let now = PaneStore.shared.sidebar.path.last

      guard now != page else { return }

      page = now
      note("opened \(now.map { "\($0)" } ?? "the first page")")
    }

    func stop() {
      if let monitor { NSEvent.removeMonitor(monitor) }

      monitor = nil
    }

    var account: String {
      let clock = began.formatted(.iso8601.time(includingFractionalSeconds: true))

      return "Clicked at \(clock) UTC: \(notes.isEmpty ? "the app got no press" : notes.joined(separator: ", "))."
    }

    private func note(_ what: String) {
      notes.append("\(Int((CACurrentMediaTime() - started) * 1000)) ms \(what)")
    }
  }
#endif
