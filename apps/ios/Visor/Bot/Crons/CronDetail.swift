import SwiftUI
import VisorKit

struct CronDetail: View {
  @Environment(AppModel.self) private var app
  @Environment(\.dismiss) private var dismiss
  let id: String
  let switches: CronSwitches
  @State private var editing = false
  @State private var deleting = false

  var body: some View {
    SettingsList {
      if let cron { content(cron) }
    }
    .pageTitle(cron?.title ?? "Cron")
    .toggleStyle(.switch)
    .overlay {
      if cron == nil {
        ContentUnavailableView("Cron deleted", systemImage: "clock", description: Text("Its chats stay in Chat."))
      }
    }
    .sheet(isPresented: $editing) {
      if let cron {
        #if os(macOS)
          MacCronEditor(cron: cron).failureAlert()
        #else
          CronEditor(cron: cron).failureAlert()
        #endif
      }
    }
  }

  private var cron: Cron? { app.dashboard?.crons?.first { $0.id == id } }

  @ViewBuilder
  private func content(_ cron: Cron) -> some View {
    let enabled = switches.binding(cron, app: app)

    Section {
      VStack(alignment: .leading, spacing: 4) {
        Text(cron.title).font(.title3.weight(.semibold)).foregroundStyle(Palette.text)
        Text(schedule(cron)).font(.subheadline).foregroundStyle(Palette.muted)
      }
      .padding(.vertical, 2)

      Toggle("On", isOn: enabled)
      LabeledContent("Next run", value: CronRow.next(cron, enabled: enabled.wrappedValue))
    }
    .listRowBackground(Palette.panel)

    Section {
      CronRunButton(cron: cron)
      Button("Edit", systemImage: "pencil") { editing = true }
    }
    .listRowBackground(Palette.panel)

    if let prompt = cron.prompt, !prompt.isEmpty {
      Section("Prompt") { Text(prompt).font(.callout).foregroundStyle(Palette.muted).lineLimit(8) }
        .listRowBackground(Palette.panel)
    }

    Section("Recent runs") {
      let runs = cron.runs ?? []

      if runs.isEmpty { Text("No runs yet.").foregroundStyle(Palette.muted) }

      ForEach(Array(runs.enumerated()), id: \.offset) { _, run in CronRunRow(run: run, open: open) }
    }
    .listRowBackground(Palette.panel)

    Section {
      Button("Delete cron", role: .destructive) { deleting = true }
        .cronDeletion(cron, isPresented: $deleting) { dismiss() }
    }
    .listRowBackground(Palette.panel)
  }

  private func schedule(_ cron: Cron) -> String {
    let summary = cron.summary ?? ""

    guard let zone = cron.timeZone, zone != TimeZone.current.identifier else { return summary }

    return "\(summary) (\(zone.replacingOccurrences(of: "_", with: " ")))"
  }

  private func open(_ chat: String) { app.path.append(.conversation(chat)) }
}

extension View {
  func cronDeletion(_ cron: Cron, isPresented: Binding<Bool>, deleted: @escaping () -> Void = {}) -> some View {
    modifier(CronDeletion(cron: cron, isPresented: isPresented, deleted: deleted))
  }
}

private struct CronDeletion: ViewModifier {
  @Environment(AppModel.self) private var app
  let cron: Cron
  @Binding var isPresented: Bool
  let deleted: () -> Void

  func body(content: Content) -> some View {
    content.confirmationDialog("Delete \(cron.title)?", isPresented: $isPresented, titleVisibility: .visible) {
      Button("Delete cron", role: .destructive, action: delete)
    } message: {
      Text("It stops running. Chats it already started stay in Chat.")
    }
  }

  private func delete() {
    Task {
      guard await app.attempt("Couldn't delete \(cron.title)", { try await $0.deleteCron(cron) }) != nil else { return }

      deleted()
    }
  }
}

private struct CronRunRow: View {
  let run: CronRun
  let open: (String) -> Void

  var body: some View {
    if let chat = run.chat {
      Button {
        open(chat)
      } label: {
        label.contentShape(.rect)
      }
      .buttonStyle(.plain)
      .accessibilityHint("Opens the run's chat")
    } else {
      label
    }
  }

  private var label: some View {
    HStack(alignment: .firstTextBaseline, spacing: 12) {
      VStack(alignment: .leading, spacing: 2) {
        Text(BotTime.text(run.at)).foregroundStyle(Palette.text)

        if let error = run.error { Text(error).font(.footnote).foregroundStyle(Palette.muted) }
      }

      Spacer(minLength: 8)

      Text(run.manual == true ? "\(run.label), by you" : run.label)
        .font(.footnote.weight(.medium))
        .foregroundStyle(run.failed ? Palette.red : Palette.dim)

      if run.chat != nil { Image(systemName: "chevron.right").font(.caption).foregroundStyle(Palette.dim) }
    }
  }
}
