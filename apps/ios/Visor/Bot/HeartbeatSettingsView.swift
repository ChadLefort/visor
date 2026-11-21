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
      }
    }
    .scrollContentBackground(.hidden)
    .background(Palette.bg)
    .navigationTitle("Heartbeat")
    .overlay { if store.saved == nil { BotLoading(failure: store.loadFailure) } }
    .disabled(store.busy)
    .safeAreaInset(edge: .bottom) {
      if store.dirty {
        SaveBar(count: store.pending.count, canSave: valid && !store.busy, discard: store.discard) {
          await app.attempt("Couldn't save the heartbeat") { try await store.save($0) }
        }
      }
    }
    .refreshable { await store.load(app.client) }
    // Checks run in the background, so the screen looks again now and then for the latest, as the web does.
    .task {
      while !Task.isCancelled {
        await store.load(app.client)
        try? await Task.sleep(for: .seconds(15))
      }
    }
  }

  private var valid: Bool {
    store.windows.allSatisfy { $0.start < $0.end }
      && (store.value("instructions")?.string ?? "").utf16.count <= HeartbeatLimits.server.instructions
  }
}

/// A heartbeat window: wall-clock `HH:MM` times it may message between.
struct HeartbeatWindow: Hashable {
  var start: String
  var end: String
}

extension HeartbeatStore {
  var windows: [HeartbeatWindow] {
    (value("windows")?.array ?? []).compactMap { window in
      guard let start = window["start"]?.string, let end = window["end"]?.string else { return nil }

      return HeartbeatWindow(start: start, end: end)
    }
  }

  func setWindows(_ windows: [HeartbeatWindow]) {
    stage("windows", .array(windows.map { .object(["start": .string($0.start), "end": .string($0.end)]) }))
  }

  var sources: [String] { value("sources")?.array?.compactMap(\.string) ?? [] }

  func minutes(_ key: String, fallback: Int) -> Int { value(key)?.number.map(Int.init) ?? fallback }
}

extension AppModel {
  /// Runs a write and says what went wrong, for a screen that waits on it.
  func attempt(_ what: String, _ action: (VisorClient?) async throws -> Void) async {
    do {
      try await action(client)
    } catch {
      failure = "\(what): \(error.localizedDescription)"
    }
  }
}
