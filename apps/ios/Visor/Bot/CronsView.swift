import SwiftUI
import VisorKit

/// The scheduled agents, from the dashboard: switch one on or off, or run it now.
struct CronsView: View {
  @Environment(AppModel.self) private var app
  /// Switches flipped here, shown until the dashboard reports the cron again.
  @State private var switched: [String: Bool] = [:]

  var body: some View {
    List {
      Section {
        ForEach(crons) { cron in
          CronRow(
            cron: cron,
            enabled: Binding(get: { switched[cron.id] ?? cron.isEnabled }, set: { setEnabled(cron, $0) })
          )
          .swipeActions(edge: .leading) { runNow(cron) }
          .contextMenu { runNow(cron) }
        }
      } footer: {
        if !crons.isEmpty { Text("Swipe right on a cron to run it now.") }
      }
      .listRowBackground(Palette.panel)
    }
    .scrollContentBackground(.hidden)
    .background(Palette.bg)
    .navigationTitle("Crons")
    .overlay {
      if crons.isEmpty {
        ContentUnavailableView(
          "No crons", systemImage: "clock", description: Text("Schedule one in Visor on the desktop."))
      }
    }
    // A switch shows as flipped until the dashboard agrees, so an unrelated update doesn't flip it back.
    .onChange(of: app.dashboard?.crons) {
      switched = switched.filter { id, on in crons.first { $0.id == id }?.isEnabled != on }
    }
  }

  private var crons: [Cron] { app.dashboard?.crons ?? [] }

  private func runNow(_ cron: Cron) -> some View {
    Button("Run now", systemImage: "play.fill") {
      app.perform { try await $0.send(Self.path(cron.id, "run")) }
    }
    .tint(Palette.accent)
  }

  // On at once, and back if Visor refuses, as the web's switch does.
  private func setEnabled(_ cron: Cron, _ on: Bool) {
    guard let client = app.client else { return }

    switched[cron.id] = on

    Task {
      do {
        try await client.send(Self.path(cron.id, "enabled"), ["enabled": on])
      } catch {
        switched[cron.id] = nil
        app.failure = "Couldn't turn \(cron.title) \(on ? "on" : "off"): \(error.localizedDescription)"
      }
    }
  }

  private static func path(_ id: String, _ action: String) -> String {
    "/api/crons/\(id.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) ?? id)/\(action)"
  }
}

/// A cron's name, when it runs, when it runs next, and its switch.
struct CronRow: View {
  let cron: Cron
  @Binding var enabled: Bool

  var body: some View {
    Toggle(isOn: $enabled) {
      VStack(alignment: .leading, spacing: 3) {
        Text(cron.title)
        Text(cron.schedule?.summary ?? "").font(.footnote).foregroundStyle(Palette.muted)
        Text(next).font(.footnote).foregroundStyle(Palette.dim)
      }
    }
  }

  // Turned off, it has no next run, whatever the dashboard said before.
  private var next: String {
    guard enabled else { return "Off" }

    return cron.nextRunAt.map { "Next \(BotTime.text($0))" } ?? "Nothing scheduled"
  }
}
