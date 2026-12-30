import AppKit
import VisorKit

@Observable
final class BrowserDownloads {
  private(set) var shown: [PageDownload] = []
  @ObservationIgnored private var gate = DownloadGate()
  @ObservationIgnored private var folders: [UInt32: DownloadFolder] = [:]
  @ObservationIgnored private var whole: Set<UInt32> = []
  @ObservationIgnored var page: UnsafeMutableRawPointer?

  func clicked(at time: TimeInterval) { gate.clicked(at: time) }

  func handClick(to opened: BrowserDownloads) { gate.handClick(to: &opened.gate) }

  func start(_ id: UInt32, suggested: String, site: String, byAgent: Bool) {
    let name = DownloadName(suggested: suggested)

    if byAgent {
      CEFRuntime.shared.cancelDownload(page, id: id)

      return show(PageDownload(id: id, name: name, state: .failed(DownloadFailure.agentTab)))
    }

    let asking = shown.contains { if case .asking = $0.state { true } else { false } }

    switch gate.answer(site, at: ProcessInfo.processInfo.systemUptime, asking: asking) {
    case .save:
      show(PageDownload(id: id, name: name, state: .running(nil)))
      begin(id, held: false)
    case .ask:
      show(PageDownload(id: id, name: name, state: .asking(site: site)))
      begin(id, held: true)
    case .refuse: CEFRuntime.shared.cancelDownload(page, id: id)
    }
  }

  func save(_ id: UInt32) {
    set(id, .running(nil))

    if whole.remove(id) != nil { finish(id) } else { CEFRuntime.shared.releaseDownload(page, id: id) }
  }

  private func begin(_ id: UInt32, held: Bool) {
    do {
      let folder = try DownloadFolder(for: .downloadsDirectory)

      folders[id] = folder
      CEFRuntime.shared.saveDownload(page, id: id, to: folder.file, held: held)
    } catch {
      CEFRuntime.shared.cancelDownload(page, id: id)
      set(id, .failed(DownloadFailure.line(error)))
    }
  }

  func decline(_ id: UInt32) {
    if case .asking(let site) = shown.first(where: { $0.id == id })?.state { gate.decline(site) }

    cancel(id)
  }

  func cancel(_ id: UInt32) {
    CEFRuntime.shared.cancelDownload(page, id: id)
    end(id)
  }

  func dismiss(_ id: UInt32) { shown.removeAll { $0.id == id } }

  func changed(_ id: UInt32, _ state: visor_cef_download_state_t, received: Int64, total: Int64, reason: Int32) {
    guard let download = shown.first(where: { $0.id == id }) else { return }

    switch state {
    case VISOR_CEF_DOWNLOAD_RUNNING:
      guard case .running = download.state, total > 0 else { return }

      set(id, .running((Double(received) / Double(total) * 100).rounded() / 100))
    case VISOR_CEF_DOWNLOAD_COMPLETE:
      if case .asking = download.state { whole.insert(id) } else { finish(id) }
    case VISOR_CEF_DOWNLOAD_CANCELED: end(id)
    default:
      folders.removeValue(forKey: id)?.discard()
      set(id, .failed(DownloadFailure.line(reason: reason)))
    }
  }

  func close() {
    for folder in folders.values { folder.discard() }
    folders = [:]
    whole = []
    shown = []
    page = nil
  }

  private func finish(_ id: UInt32) {
    guard let folder = folders.removeValue(forKey: id), let download = shown.first(where: { $0.id == id }) else {
      return
    }

    do {
      set(id, .saved(try folder.keep(as: download.name)))
    } catch {
      set(id, .failed(DownloadFailure.line(error)))
    }
  }

  private func show(_ download: PageDownload) {
    shown.removeAll(where: \.isOver)
    shown.append(download)
  }

  private func set(_ id: UInt32, _ state: PageDownload.State) {
    guard let index = shown.firstIndex(where: { $0.id == id }), shown[index].state != state else { return }

    shown[index].state = state
  }

  private func end(_ id: UInt32) {
    whole.remove(id)
    folders.removeValue(forKey: id)?.discard()
    dismiss(id)
  }
}

// oxlint-disable-next-line visor/comments -- an agent's clicks reach the page through DevTools and never become an AppKit event
/// Tells a tab when the person clicks in its page or presses Return or Space there. An agent's clicks don't come by here.
enum DownloadClicks {
  private static let keys: Set<UInt16> = [36, 49, 76]
  private static var watch: Any?

  static func start() {
    guard watch == nil else { return }

    watch = NSEvent.addLocalMonitorForEvents(matching: [.leftMouseUp, .keyDown]) { event in
      MainActor.assumeIsolated { note(event) }

      return event
    }
  }

  private static func note(_ event: NSEvent) {
    guard let window = event.window else { return }

    let target =
      event.type == .keyDown
      ? (keys.contains(event.keyCode) ? window.firstResponder as? NSView : nil)
      : window.contentView?.superview?.hitTest(event.locationInWindow)

    if let target { BrowserTabRegistry.shared.tab(holding: target)?.downloads.clicked(at: event.timestamp) }
  }
}
