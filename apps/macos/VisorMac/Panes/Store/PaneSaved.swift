import SwiftUI
import VisorKit

extension PaneStore {
  // oxlint-disable-next-line visor/comments -- -captureFrame and -openPanes are passed by the screenshot capture scripts, -keepPanes by the bench
  /// A screenshot launch shows what it was asked to, so it neither takes anything stored by an earlier run nor
  /// leaves anything, unless the bench measures a launch into panes.
  static var capturing: Bool {
    let defaults = UserDefaults.standard

    guard !defaults.bool(forKey: "keepPanes") else { return false }

    return defaults.object(forKey: "captureFrame") != nil || defaults.object(forKey: "openPanes") != nil
  }
}

extension View {
  func savesPanes() -> some View { modifier(PaneSaved()) }
}

enum SavedPanes {
  private struct File: Codable {
    var version = SavedPanes.version
    var layouts: [String: PaneLayout] = [:]
  }

  private static let version = 1
  private static let key = AccountDefaults.key("macPanes")

  private static var file: File {
    guard let data = UserDefaults.standard.data(forKey: key),
      let file = try? JSONDecoder().decode(File.self, from: data), file.version == version
    else { return File() }

    return file
  }

  static func restore(into store: PaneStore) {
    guard let origin = store.app.server?.origin.absoluteString, store.app.dashboard != nil,
      store.restoredOrigin != origin
    else { return }

    if let previous = store.restoredOrigin { save(store, for: previous) }

    let moved = store.restoredOrigin != nil

    store.restoredOrigin = origin

    guard !PaneStore.capturing else { return }

    let adopted = file.layouts[origin].map { store.adopt($0) } ?? false

    if !adopted, moved { store.reset() }

    Task { await store.endIdleOrphans() }
  }

  static func save(_ store: PaneStore, for target: String? = nil) {
    let origin = target ?? store.restoredOrigin

    guard let origin, target != nil || origin == store.app.server?.origin.absoluteString, !PaneStore.capturing else {
      return
    }

    var file = file

    file.layouts[origin] = store.chrome || !store.floating.isEmpty ? store.layout : nil

    if let data = try? JSONEncoder().encode(file) { UserDefaults.standard.set(data, forKey: key) }
  }
}

private struct PaneSaved: ViewModifier {
  private static let settle = Duration.milliseconds(500)

  @Environment(AppModel.self) private var app

  func body(content: Content) -> some View {
    let store = PaneStore.shared
    let origin = app.server?.origin.absoluteString

    content
      .task(id: Ready(origin: origin, loaded: app.dashboard != nil)) { SavedPanes.restore(into: store) }
      .task(id: store.layout) {
        try? await Task.sleep(for: Self.settle)

        if !Task.isCancelled { SavedPanes.save(store) }
      }
      .onReceive(NotificationCenter.default.publisher(for: NSApplication.didResignActiveNotification)) { _ in
        SavedPanes.save(store)
      }
      .onReceive(NotificationCenter.default.publisher(for: NSApplication.willTerminateNotification)) { _ in
        SavedPanes.save(store)
        store.forgetClosed()
      }
      .onChange(of: app.signedOut) { _, out in
        guard out else { return }

        store.leave()
      }
  }

  private struct Ready: Equatable {
    let origin: String?
    let loaded: Bool
  }
}
