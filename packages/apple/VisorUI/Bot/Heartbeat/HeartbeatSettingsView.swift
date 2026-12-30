import SwiftUI
import VisorKit

struct HeartbeatSettingsView<Sections: View>: View {
  @ViewBuilder let sections: (HeartbeatStore) -> Sections
  @Environment(AppModel.self) private var app
  @Environment(\.windowVisibility) private var window
  @State private var store = HeartbeatStore()

  var body: some View {
    SettingsList {
      if store.saved != nil {
        sections(store)
      } else if store.read.loading {
        GhostSections(
          label: "Loading the heartbeat",
          sections: [
            GhostSection([.toggle("Message me on Discord"), .button("Last check")]),
            GhostSection("When", [.value("Days"), .value("Hours")]),
            GhostSection("Watch", [.toggle("Calendar"), .toggle("Todos"), .toggle("GitHub")]),
            GhostSection("HEARTBEAT.md", [.area(180)]),
          ])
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
    .task { await store.poll(app.client, seen: window.seen) }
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

  func clock(_ key: WritableKeyPath<Self, String>, change: @escaping (Self) -> Void) -> Binding<Date> {
    Binding(
      get: { WallClock.date(self[keyPath: key]) },
      set: { date in
        var next = self

        next[keyPath: key] = WallClock.text(date)
        change(next)
      })
  }
}

extension HeartbeatStore {
  var enabled: Bool { savedValue(.enabled)?.bool ?? false }

  var status: String { checking ? "Checking now…" : saved?.status ?? "" }

  func turn(_ on: Bool, _ app: AppModel) {
    Task {
      await app.attempt("Couldn't turn \(on ? "on" : "off") heartbeat messages") {
        try await save($0, now: [.enabled: .bool(on)])
      }
    }
  }

  var windows: [HeartbeatWindow] {
    (value(.windows)?.array ?? []).compactMap { window in
      guard let start = window["start"]?.string, let end = window["end"]?.string else { return nil }

      return HeartbeatWindow(start: start, end: end)
    }
  }

  func setWindows(_ windows: [HeartbeatWindow]) {
    stage(.windows, .array(windows.map { .object(["start": .string($0.start), "end": .string($0.end)]) }))
  }

  func addWindow() {
    let window = HeartbeatLimits.server.defaults.window

    setWindows(windows + [HeartbeatWindow(start: window.start, end: window.end)])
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

  var neverChecks: String? {
    if windows.isEmpty { return "With no hours, it never checks." }

    if value(.days)?.array?.isEmpty == true { return "With no days, it never checks." }

    return windows.allSatisfy(\.ordered) ? nil : "Each stretch has to end after it starts."
  }

  var days: Set<Int> { value(.days)?.array.map { Set($0.compactMap(\.integer)) } ?? Set(0...6) }

  func setDays(_ days: Set<Int>) { stage(.days, .array(days.sorted().map { .number(Double($0)) })) }

  var sources: [String] { value(.sources)?.array?.compactMap(\.string) ?? [] }

  func watches(_ source: String) -> Binding<Bool> {
    Binding(
      get: { self.sources.contains(source) },
      set: { on in
        let chosen = HeartbeatLimits.server.sources.map(\.id).filter {
          $0 == source ? on : self.sources.contains($0)
        }

        self.stage(.sources, .array(chosen.map(JSONValue.string)))
      })
  }

  func minutes(_ key: HeartbeatSetting, fallback: Int) -> Int { value(key)?.integer ?? fallback }
}

enum HeartbeatOutcome {
  static func text(_ outcome: String) -> String { HeartbeatLimits.server.outcomes[outcome] ?? outcome.capitalized }
}
