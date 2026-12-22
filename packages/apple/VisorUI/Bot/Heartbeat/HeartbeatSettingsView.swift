import SwiftUI
import VisorKit

struct HeartbeatSettingsView: View {
  @Environment(AppModel.self) private var app
  @State private var store = HeartbeatStore()

  var body: some View {
    SettingsList {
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
    .paneTitle("Heartbeat")
    .toggleStyle(.switch)
    .overlay { ResourceStatus(resource: store.read, failure: "Couldn't load", ghosted: true) }
    .disabled(store.busy)
    .pinnedBar(.bottom, inset: false) {
      if store.dirty {
        SaveBar(count: store.pending.count, canSave: valid && !store.busy, discard: store.discard) {
          await app.attempt("Couldn't save the heartbeat") { try await store.save($0) }
        }
      }
    }
    .ringRefreshable { await store.load(app.client) }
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

  func changeWindow(at index: Int, to window: HeartbeatWindow) {
    var next = windows

    guard next.indices.contains(index) else { return }

    next[index] = window
    setWindows(next)
  }

  func removeWindow(at index: Int) {
    var next = windows

    guard next.indices.contains(index) else { return }

    next.remove(at: index)
    setWindows(next)
  }

  var days: Set<Int> { value(.days)?.array.map { Set($0.compactMap(\.number).map(Int.init)) } ?? Set(0...6) }

  func setDays(_ days: Set<Int>) { stage(.days, .array(days.sorted().map { .number(Double($0)) })) }

  var sources: [String] { value(.sources)?.array?.compactMap(\.string) ?? [] }

  func minutes(_ key: HeartbeatSetting, fallback: Int) -> Int { value(key)?.number.map(Int.init) ?? fallback }
}

enum HeartbeatOutcome {
  static func text(_ outcome: String) -> String { HeartbeatLimits.server.outcomes[outcome] ?? outcome.capitalized }
}
