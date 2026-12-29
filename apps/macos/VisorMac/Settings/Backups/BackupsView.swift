import SwiftUI
import VisorKit

struct BackupsView: View {
  private enum Choice: Identifiable {
    case backUp
    case restore(Backup)
    case remove(Backup)

    var id: String {
      switch self {
      case .backUp: "backup"
      case .restore(let backup): "restore \(backup.name)"
      case .remove(let backup): "remove \(backup.name)"
      }
    }
  }

  @Environment(AppModel.self) private var app
  @State private var view = Resource<BackupsSnapshot>()
  @State private var choice: Choice?
  @State private var waiting: String?

  var body: some View {
    SettingsList {
      if let shown = view.value {
        if let waiting {
          Section {
            HStack(spacing: Space.xs) {
              LoadingRing(size: .small)
              Text(waiting).foregroundStyle(Palette.muted)
            }
          }
          .listRowBackground(Palette.panel)
        }

        settings(shown)
        list(shown)
      } else if let problem = view.problem {
        Section { Text(problem).foregroundStyle(Palette.muted) }.listRowBackground(Palette.panel)
      } else {
        GhostSections(
          label: "Loading the backups",
          sections: [
            GhostSection([.toggle("Back up before updates"), .button("Keep"), .button("Back up now")]),
            GhostSection("Saved", [.item, .item, .item]),
          ])
      }
    }
    .disabled(waiting != nil)
    .confirmationDialog(title, isPresented: $choice.shown(), titleVisibility: .visible, presenting: choice) { choice in
      switch choice {
      case .backUp: Button("Back up and restart") { restart(restoring: nil) }
      case .restore(let backup): Button("Restore and restart", role: .destructive) { restart(restoring: backup) }
      case .remove(let backup): Button("Delete", role: .destructive) { remove(backup) }
      }
    } message: { choice in
      switch choice {
      case .backUp, .restore: Text(BackendRestart.words.confirmBody)
      case .remove: Text("This backup is gone for good.")
      }
    }
    .task { await view.load(app.homeClient) { try await $0.backups() } }
  }

  private var title: String {
    switch choice {
    case .backUp, nil: "Back up now?"
    case .restore(let backup): "Restore the backup from \(Self.when(backup.at))?"
    case .remove(let backup): "Delete the backup from \(Self.when(backup.at))?"
    }
  }

  private func settings(_ shown: BackupsSnapshot) -> some View {
    Section {
      Toggle(
        "Back up before updates",
        isOn: Binding(get: { shown.beforeUpdates }, set: { save(beforeUpdates: $0, keep: shown.keep) })
      )
      LabeledContent("Keep") {
        NumberStepper(
          "Backups to keep",
          value: Binding(get: { shown.keep }, set: { save(beforeUpdates: shown.beforeUpdates, keep: $0) }),
          in: BackupsSnapshot.keepRange, unit: shown.keep == 1 ? "backup" : "backups")
      }

      SettingsAction(title: "Back up now") {
        Button("Back up now…") { choice = .backUp }.disabled(!shown.available)
      }
    } footer: {
      Text(footer(shown)).foregroundStyle(shown.last?.outcome == "failed" ? Palette.red : Palette.muted)
    }
    .listRowBackground(Palette.panel)
  }

  private func footer(_ shown: BackupsSnapshot) -> String {
    if !shown.available { return "This Visor can't restart itself, so it can't back up or restore." }

    if let last = shown.last, last.outcome != "done" {
      return
        "The \(last.action) at \(Self.when(last.at)) \(last.outcome == "skipped" ? "was skipped" : "failed"). \(last.message)"
    }

    if let missed = shown.missedUpgradeBackup {
      return "There's no backup from before the data upgrade at \(Self.when(missed.at)). \(missed.message)"
    }

    return
      "Your profile, model sign-ins and Pi settings, kept in ~/.visor-backups. Backing up restarts Visor, and older automatic backups go first."
  }

  private func list(_ shown: BackupsSnapshot) -> some View {
    Section {
      if shown.backups.isEmpty {
        Text("No backups yet.").foregroundStyle(Palette.muted)
      } else {
        ForEach(shown.backups) { backup in row(backup, available: shown.available) }
      }
    } header: {
      Text("Saved")
    }
    .listRowBackground(Palette.panel)
  }

  private func row(_ backup: Backup, available: Bool) -> some View {
    HStack(spacing: Space.sm) {
      Image(systemName: "archivebox").foregroundStyle(Palette.muted).frame(width: 22)

      VStack(alignment: .leading, spacing: 2) {
        Text(Self.when(backup.at))
        Text(Self.detail(backup)).font(.desk(.caption)).foregroundStyle(Palette.muted)
      }

      Spacer(minLength: Space.md)

      Button("Restore…") { choice = .restore(backup) }.disabled(!available)
      Button("Delete…", role: .destructive) { choice = .remove(backup) }
    }
    .buttonStyle(BoardButtonStyle())
    .padding(.vertical, Space.xxs)
    .contextMenu {
      Button("Restore…") { choice = .restore(backup) }.disabled(!available)
      Button("Delete…", role: .destructive) { choice = .remove(backup) }
    }
  }

  private func save(beforeUpdates: Bool, keep: Int) {
    guard let client = app.homeClient else { return }

    Task {
      if let saved = await app.attempt(
        "Couldn't save the backup settings", on: client,
        {
          try await $0.saveBackups(beforeUpdates: beforeUpdates, keep: keep)
        })
      {
        view.set(saved)
      }
    }
  }

  private func remove(_ backup: Backup) {
    guard let client = app.homeClient else { return }

    Task {
      if let left = await app.attempt(
        "Couldn't delete the backup", on: client, { try await $0.removeBackup(backup.name) })
      {
        view.set(left)
      }
    }
  }

  private func restart(restoring backup: Backup?) {
    guard let client = app.homeClient, let before = view.value?.bootId else { return }

    waiting = backup == nil ? "Backing up. Visor restarts…" : "Restoring. Visor restarts…"

    Task {
      defer { waiting = nil }

      do {
        try await client.restartForBackup(bootId: before, restoring: backup?.name)
      } catch let error as VisorError where error.status > 0 {
        app.failure = error.message

        return
      } catch {
      }

      if let read = await app.attempt(
        "Visor didn't come back", on: client, { try await $0.backupsAfterRestart(before: before) }),
        let back = read
      {
        view.set(back)
      }
    }
  }

  private static func when(_ at: String) -> String {
    ISO8601.date(at)?.formatted(date: .abbreviated, time: .shortened) ?? at
  }

  private static func detail(_ backup: Backup) -> String {
    let made =
      switch backup.made {
      case "update": "Before update"
      case "upgrade": "Before data upgrade · Kept until deleted"
      default: "Manual"
      }

    return ["Made by \(backup.build ?? "an unknown build")", made, backup.size.formatted(.byteCount(style: .file))]
      .joined(separator: " · ")
  }
}
