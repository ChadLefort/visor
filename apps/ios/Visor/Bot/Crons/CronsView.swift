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
    ListPage {
      RowGroup(inset: 52) {
        ForEach(crons) { cron in
          let enabled = switches.binding(cron, app: app)

          CronRow(cron: cron, enabled: enabled) { opened = cron.id }
            .listRowSurface()
            .iconSwipeActions(edge: .leading) { CronRunButton(cron: cron) }
            .iconSwipeActions(edge: .trailing, allowsFullSwipe: false) {
              Button("Delete", systemImage: "trash") { deleting = cron }.swipe(.destroy)
              Button("Edit", systemImage: "pencil") { editing = cron }.swipe(.other)
              Button(
                enabled.wrappedValue ? "Turn off" : "Turn on",
                systemImage: enabled.wrappedValue ? "poweroff" : "poweron"
              ) {
                enabled.wrappedValue.toggle()
              }
              .swipe(.run)
            }
            .contextMenu {
              CronRunButton(cron: cron)

              PointerItems {
                Button("Edit", systemImage: "pencil") { editing = cron }
                Button(enabled.wrappedValue ? "Turn off" : "Turn on", systemImage: "power") {
                  enabled.wrappedValue.toggle()
                }
                Divider()
                Button("Delete", systemImage: "trash", role: .destructive) { deleting = cron }
              }
            }
            .cronDeletion(cron, isPresented: $deleting.presents(cron))
        }
      }
    }
    .pageTitle("Crons")
    .toggleStyle(.switch)
    .barItems {
      ToolbarItem(placement: .barTrailing) {
        Button("New cron", systemImage: "plus") { creating = true }.tint(Palette.text)
      }
    }
    .overlay {
      if app.dashboard != nil, crons.isEmpty {
        MascotEmptyState(
          title: "No crons", message: "Chats you schedule run here on their own.",
          primary: .init(label: "New cron", symbol: "plus") { creating = true })
      }
    }
    .navigationDestination(item: $opened) { CronDetail(id: $0, switches: switches).pushedPage() }
    .sheet(isPresented: $creating) { CronEditor(cron: nil).failureAlert() }
    .sheet(item: $editing) { CronEditor(cron: $0).failureAlert() }
    .onChange(of: app.dashboard?.crons) { switches.settle(crons) }
  }

  private var crons: [Cron] { app.dashboard?.crons ?? [] }
}
