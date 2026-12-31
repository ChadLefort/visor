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
      if !items.jiraKeys.isEmpty { group(items.jiraKeys.count == 1 ? "Ticket" : "Tickets") { tickets } }
      if !items.ticket.pulls.isEmpty {
        group(items.ticket.pulls.count == 1 ? "Pull request" : "Pull requests") { pulls }
      }
      if runs { group("Running") { running(browser) } }
      if !items.todos.isEmpty || !items.events.isEmpty { group("Planning") { planning } }

      if items.ticket.isChat {
        DeskDivider()

        PopoverRow("Link something…") {
          sheet = .picker
        } lead: {
          symbol("plus")
        }
        .disabled(model.opener != nil)
      }
    }
    .task(id: items.vmFolder) { if items.vmFolder != nil { await vms.load() } }
  }

  private func group(_ title: String, @ViewBuilder rows: () -> some View) -> some View {
    VStack(alignment: .leading, spacing: 0) {
      PopoverHeading(title)
      rows()
    }
  }

  private var tickets: some View {
    ForEach(items.jiraKeys, id: \.self) { key in
      let issue = items.issue(key)

      PopoverRow(key, detail: issue?.summary) {
        leave { items.openTicket(key) }
      } lead: {
        HeaderMark(.jira)
      } trailing: {
        if let issue { state(items.status(issue)) }
      }
    }
  }

  @ViewBuilder private var pulls: some View {
    ForEach(items.ticket.pulls, id: \.url) { pull in
      let detail = items.detail(pull)?.pull

      PopoverRow(
        PullRequestURL.parts(pull.url).map { "\($0.name)#\(pull.number)" } ?? "#\(pull.number)", detail: detail?.title
      ) {
        leave { items.open(pull) }
      } lead: {
        HeaderMark(.github)
      } trailing: {
        if let detail { state(items.status(detail)) }
      }
    }

    if let shown = items.shownPull, let detail = items.detail(shown) {
      PopoverRow("Checks") {
        sheet = .checks
      } lead: {
        CheckGlyph(state: detail.pull.checks, size: 13)
      } trailing: {
        state(LinkedStatus(label: detail.pull.checks.label, color: Palette.check(detail.pull.checks)))
      }
    }
  }

  @ViewBuilder
  private func running(_ browser: PaneID?) -> some View {
    if let folder = items.vmFolder {
      let on = vms.value?.first { $0.folder == folder }?.running

      PopoverRow("\(RunsIn.label(folder)) VM") {
        sheet = .vm
      } lead: {
        symbol("server.rack")
      } trailing: {
        if let on { state(LinkedStatus(label: on ? "Running" : "Stopped", color: on ? Palette.green : Palette.dim)) }
      }
    }

    if let browser, let page = paneStore.models[browser]?.browserPane {
      PopoverRow(page.subtitle ?? page.title, detail: "Browser pane") {
        leave { paneStore.focusPane(browser) }
      } lead: {
        symbol("globe")
      }
    }
  }

  @ViewBuilder private var planning: some View {
    ForEach(items.todos, id: \.id) { todo in
      PopoverRow(todo.title) {
        leave { app.path.append(.todos) }
      } lead: {
        symbol("checklist")
      }
    }

    ForEach(items.events, id: \.id) { event in
      PopoverRow(event.title) {
        leave { app.path.append(.calendar) }
      } lead: {
        symbol("calendar")
      }
    }
  }

  private func leave(_ open: () -> Void) {
    sheet = nil
    open()
  }

  private func symbol(_ name: String) -> some View {
    Image(systemName: name).font(.system(size: 13)).foregroundStyle(Palette.muted)
  }

  private func state(_ status: LinkedStatus) -> some View {
    HStack(spacing: 6) {
      StatusDot(status)
      Text(status.label).font(.desk(.caption)).foregroundStyle(status.color.mix(with: Palette.text, by: 0.3))
    }
    .lineLimit(1)
    .fixedSize()
  }
}
