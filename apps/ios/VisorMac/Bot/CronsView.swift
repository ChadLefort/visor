import SwiftUI
import VisorKit

struct CronsView: View {
  @Environment(AppModel.self) private var app
  @State private var switches = CronSwitches()
  @State private var chosen: String?
  @State private var opened: String?
  @State private var creating = false
  @State private var editing: Cron?
  @State private var deleting: Cron?

  var body: some View {
    List(selection: $chosen) {
      if !crons.isEmpty { header }

      ForEach(crons) { cron in
        let enabled = switches.binding(cron, app: app)

        CronListRow(cron: cron, enabled: enabled, edit: { editing = cron }, delete: { deleting = cron })
          .tag(cron.id)
          .itemActions {
            Button("Open", systemImage: "arrow.up.forward") { opened = cron.id }
            CronRunButton(cron: cron)
            Button("Edit", systemImage: "pencil") { editing = cron }
            Button(enabled.wrappedValue ? "Turn off" : "Turn on", systemImage: "power") {
              enabled.wrappedValue.toggle()
            }
            Divider()
            Button("Delete", systemImage: "trash", role: .destructive) { deleting = cron }
          }
          .settingsCardRow(last: cron.id == crons.last?.id, chosen: chosen == cron.id)
          .cronDeletion(cron, isPresented: $deleting.presents(cron))
      }
    }
    .settingsPane()
    .contextMenu(forSelectionType: String.self) { _ in
    } primaryAction: { ids in
      opened = ids.first
    }
    .overlay {
      if app.dashboard != nil, crons.isEmpty {
        MascotEmptyState(
          title: "No crons", message: "Chats you schedule run here on their own.",
          primary: .init(label: "New cron", symbol: "plus") { creating = true })
      }
    }
    .navigationDestination(item: $opened) { CronDetail(id: $0, switches: switches) }
    .sheet(isPresented: $creating) { CronEditor(cron: nil).failureAlert() }
    .sheet(item: $editing) { CronEditor(cron: $0).failureAlert() }
    .onChange(of: app.dashboard?.crons) { switches.settle(crons) }
  }

  private var crons: [Cron] { app.dashboard?.crons ?? [] }

  private var header: some View {
    HStack(spacing: Space.md) {
      SettingsCardTitle(
        title: "Crons",
        detail: "\(crons.filter { switches.binding($0, app: app).wrappedValue }.count) of \(crons.count) on schedule")

      Spacer(minLength: Space.md)

      Button("New cron") { creating = true }.buttonStyle(BoardButtonStyle())
    }
    .settingsCardHeader(first: true)
  }
}

private struct RowIconButtonStyle: ButtonStyle {
  @State private var hovering = false

  func makeBody(configuration: Configuration) -> some View {
    configuration.label
      .font(.system(size: 15))
      .foregroundStyle(Palette.muted)
      .frame(width: 30, height: 30)
      .background(Palette.text.opacity(configuration.isPressed ? 0.12 : hovering ? 0.07 : 0), in: .circle)
      .contentShape(.circle)
      .onHover { hovering = $0 }
  }
}

private struct CronListRow: View {
  @Environment(AppModel.self) private var app
  let cron: Cron
  @Binding var enabled: Bool
  let edit: () -> Void
  let delete: () -> Void

  var body: some View {
    HStack(spacing: Space.md) {
      VStack(alignment: .leading, spacing: 3) {
        Text(cron.title).font(.system(size: 14.5)).foregroundStyle(Palette.text)

        Text([cron.summary, CronRow.next(cron, enabled: enabled)].compactMap { $0 }.joined(separator: " · "))
          .foregroundStyle(Palette.dim)
          .monospacedDigit()

        lastRun
      }
      .font(.system(size: 12.5))
      .lineLimit(1)

      Spacer(minLength: Space.md)

      CronRunButton(cron: cron).labelStyle(.titleOnly).buttonStyle(BoardButtonStyle())

      HStack(spacing: Space.xxs) {
        Button("Edit \(cron.title)", systemImage: "pencil", action: edit).help("Edit")
        Button("Delete \(cron.title)", systemImage: "trash", action: delete).help("Delete")
      }
      .labelStyle(.iconOnly)
      .buttonStyle(RowIconButtonStyle())

      Toggle("Run \(cron.title) on schedule", isOn: $enabled).labelsHidden().toggleStyle(BoardSwitch())
    }
    .padding(.vertical, Space.sm)
    .contentShape(.rect)
    .help(cron.prompt ?? cron.summary ?? cron.title)
  }

  @ViewBuilder private var lastRun: some View {
    if let run = cron.runs?.first {
      HStack(spacing: Space.xs) {
        Text(run.label).foregroundStyle(run.failed ? Palette.red : Palette.green)
        Text(BotTime.text(run.at)).foregroundStyle(Palette.dim).monospacedDigit()

        if let chat = run.chat {
          Button("Open chat") { app.showConversation(chat) }.buttonStyle(.borderless).foregroundStyle(Palette.accent)
        }
      }
    } else {
      Text("No runs yet").foregroundStyle(Palette.dim)
    }
  }
}
