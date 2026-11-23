import SwiftUI
import VisorKit

/// The heartbeat: Visor looks over tickets, pull requests and the calendar, and messages the owner
/// on Discord when something needs them. The switch saves at once; the rest waits for the save bar.
struct HeartbeatSettingsView: View {
  @Environment(AppModel.self) private var app
  @State private var store = HeartbeatStore()

  var body: some View {
    List {
      if store.saved != nil {
        HeartbeatStatusSection(store: store)
        HeartbeatWhenSection(store: store)
        HeartbeatWatchSection(store: store)
        HeartbeatInstructionsSection(store: store)
        HeartbeatChecksSection(beats: store.saved?.beats ?? [])
      } else if store.read.loading {
        GhostSections(label: "Loading the heartbeat", rows: [2, 3, 2])
      }
    }
    .listScreen()
    .navigationTitle("Heartbeat")
    .overlay { ResourceStatus(resource: store.read, failure: "Couldn't load", ghosted: true) }
    .disabled(store.busy)
    .pinnedBar(.bottom, capsule: false) {
      if store.dirty {
        SaveBar(count: store.pending.count, canSave: valid && !store.busy, discard: store.discard) {
          await app.attempt("Couldn't save the heartbeat") { try await store.save($0) }
        }
      }
    }
    .refreshable { await store.load(app.client) }
    .task { await store.poll(app.client) }
  }

  private var valid: Bool {
    store.windows.allSatisfy(\.ordered)
      && (store.value(.instructions)?.string ?? "").utf16.count <= HeartbeatLimits.server.instructions
  }
}

struct HeartbeatWindow: Hashable {
  var start: String
  var end: String

  /// Whether it ends after it starts, which the server requires.
  var ordered: Bool { start < end }
}

extension HeartbeatStore {
  var windows: [HeartbeatWindow] {
    (value(.windows)?.array ?? []).compactMap { window in
      guard let start = window["start"]?.string, let end = window["end"]?.string else { return nil }

      return HeartbeatWindow(start: start, end: end)
    }
  }

  func setWindows(_ windows: [HeartbeatWindow]) {
    stage(.windows, .array(windows.map { .object(["start": .string($0.start), "end": .string($0.end)]) }))
  }

  var sources: [String] { value(.sources)?.array?.compactMap(\.string) ?? [] }

  func minutes(_ key: HeartbeatSetting, fallback: Int) -> Int { value(key)?.number.map(Int.init) ?? fallback }
}
