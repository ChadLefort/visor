import SwiftUI
import VisorKit

struct CronsView: View {
  @Environment(AppModel.self) private var app
  @State private var switches = CronSwitches()
  @State private var opened: String?
  @State private var creating = false
  @State private var editing: Cron?
  @State private var deleting: Cron?

  var body: some View {
    List {
      Section {
        ForEach(crons) { cron in
          let enabled = switches.binding(cron, app: app)

          CronRow(cron: cron, enabled: enabled) { opened = cron.id }
            .iconSwipeActions(edge: .leading) { CronRunButton(cron: cron) }
            .iconSwipeActions(edge: .trailing, allowsFullSwipe: false) {
              Button("Delete", systemImage: "trash", role: .destructive) { deleting = cron }.swipe(.destroy)
              Button("Edit", systemImage: "pencil") { editing = cron }.swipe(.other)
              Button(
                enabled.wrappedValue ? "Turn off" : "Turn on",
                systemImage: enabled.wrappedValue ? "poweroff" : "poweron"
              ) {
                enabled.wrappedValue.toggle()
              }
              .swipe(.run)
            }
            .swipeRowBackground(row: cron.id, of: crons.map(\.id))
            .contextMenu { CronRunButton(cron: cron) }
            .cronDeletion(cron, isPresented: $deleting.presents(cron))
        }
      }
      .listRowBackground(Palette.panel)
    }
    .listScreen()
    .pageTitle("Crons")
    .toolbar {
      ToolbarItem(placement: .topBarTrailing) {
        Button("New cron", systemImage: "plus") { creating = true }.tint(Palette.text)
      }
    }
    .overlay {
      if crons.isEmpty {
        ContentUnavailableView("No crons", systemImage: "clock", description: Text("Tap + to schedule one."))
      }
    }
    .navigationDestination(item: $opened) { CronDetail(id: $0, switches: switches) }
    .sheet(isPresented: $creating) { CronEditor(cron: nil).failureAlert() }
    .sheet(item: $editing) { CronEditor(cron: $0).failureAlert() }
    .onChange(of: app.dashboard?.crons) { switches.settle(crons) }
  }

  private var crons: [Cron] { app.dashboard?.crons ?? [] }
}

@Observable
final class CronSwitches {
  private var switched: [String: Bool] = [:]

  func binding(_ cron: Cron, app: AppModel) -> Binding<Bool> {
    Binding(get: { self.switched[cron.id] ?? cron.isEnabled }, set: { self.set(cron, $0, app: app) })
  }

  func settle(_ crons: [Cron]) {
    switched = switched.filter { id, on in crons.first { $0.id == id }?.isEnabled != on }
  }

  private func set(_ cron: Cron, _ on: Bool, app: AppModel) {
    switched[cron.id] = on

    Task {
      let worked: Void? = await app.attempt("Couldn't turn \(cron.title) \(on ? "on" : "off")") {
        try await $0.setCron(cron.id, enabled: on)
      }

      if worked == nil { switched[cron.id] = nil }
    }
  }
}

struct CronRunButton: View {
  @Environment(AppModel.self) private var app
  let cron: Cron

  var body: some View {
    Button("Run now", systemImage: "play.fill") {
      app.perform("Couldn't run \(cron.title)") { try await $0.runCron(cron.id) }
    }
    .swipe(.run)
  }
}

struct CronRow: View {
  let cron: Cron
  @Binding var enabled: Bool
  let open: () -> Void

  var body: some View {
    HStack(spacing: 12) {
      Button(action: open) {
        VStack(alignment: .leading, spacing: 3) {
          Text(cron.title).foregroundStyle(Palette.text)
          Text(cron.summary ?? "").font(.footnote).foregroundStyle(Palette.muted)
          Text(CronRow.next(cron, enabled: enabled)).font(.footnote).foregroundStyle(Palette.dim)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .contentShape(.rect)
      }
      .buttonStyle(.plain)

      Toggle("Run \(cron.title) on schedule", isOn: $enabled).labelsHidden()
    }
  }

  static func next(_ cron: Cron, enabled: Bool) -> String {
    guard enabled else { return "Off" }

    return cron.nextRunAt.map { "Next \(BotTime.text($0))" } ?? "Nothing scheduled"
  }
}
