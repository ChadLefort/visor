import SwiftUI
import VisorKit

struct LinkedMenu: View {
  @Environment(AppModel.self) private var app
  @Environment(ConversationModel.self) private var model
  @Environment(PaneStore.self) private var paneStore
  let items: LinkedItems
  @Binding var sheet: LinkedSheet?

  private var vms: Cached<[Vm]> { app.queries[VmsService.list] }

  var body: some View {
    let browser = paneStore.linkedPane(for: model.key, kind: .browser)
    let runs = items.vmFolder != nil || browser != nil

    PopoverPanel(width: 360) {
      if !items.jiraKeys.isEmpty { group(items.jiraKeys.count == 1 ? "Ticket" : "Tickets") { rows(.tickets) } }
      if !items.ticket.pulls.isEmpty {
        group(items.ticket.pulls.count == 1 ? "Pull request" : "Pull requests") { rows(.pulls) }
      }
      if runs { group("Running") { running(browser) } }
      if !items.todos.isEmpty || !items.events.isEmpty { group("Planning") { rows(.planning) } }
      if !items.links.isEmpty { group("Links") { rows(.links) } }

      if items.ticket.isChat {
        DeskDivider()

        PopoverRow("Link something…") {
          sheet = .picker
        } lead: {
          RowSymbol("plus")
        }
        .disabled(model.opener != nil)
      }
    }
    .task(id: items.vmFolder) { if items.vmFolder != nil { await vms.load() } }
  }

  private func rows(_ kind: LinkedRows.Kind) -> some View { LinkedRows(kind: kind, items: items, sheet: $sheet) }

  private func group(_ title: String, @ViewBuilder rows: () -> some View) -> some View {
    VStack(alignment: .leading, spacing: 0) {
      PopoverHeading(title)
      rows()
    }
  }

  @ViewBuilder
  private func running(_ browser: PaneID?) -> some View {
    if let folder = items.vmFolder {
      let on = vms.value?.first { $0.folder == folder }?.running

      PopoverRow(RunsIn.label(folder)) {
        sheet = .vm
      } lead: {
        RowSymbol("server.rack")
      } trailing: {
        if let on {
          StatusWords(LinkedStatus(label: on ? "Running" : "Stopped", color: on ? Palette.green : Palette.dim))
        }
      }
    }

    if let browser, let page = paneStore.models[browser]?.browserPane {
      PopoverRow(page.subtitle ?? page.title, detail: "Browser pane") {
        leave { paneStore.focusPane(browser) }
      } lead: {
        RowSymbol("globe")
      }
    }
  }

  private func leave(_ open: () -> Void) {
    sheet = nil
    open()
  }
}
