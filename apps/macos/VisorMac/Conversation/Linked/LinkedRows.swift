import SwiftUI
import VisorKit

struct LinkedRows: View {
  enum Kind { case tickets, pulls, planning, links }

  @Environment(AppModel.self) private var app
  let kind: Kind
  let items: LinkedItems
  @Binding var sheet: LinkedSheet?

  var body: some View {
    switch kind {
    case .tickets: tickets
    case .pulls: pulls
    case .planning: planning
    case .links: links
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
        if let issue { StatusWords(items.status(issue)) }
      }
      .itemActions { LinkedTicketActions(items: items, key: key) }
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
        if let detail { StatusWords(items.status(detail)) }
      }
      .itemActions { LinkedPullActions(items: items, pull: pull) }
    }

    if let shown = items.shownPull, let detail = items.detail(shown) {
      PopoverRow("Checks") {
        sheet = .checks
      } lead: {
        CheckGlyph(state: detail.pull.checks, size: 13)
      } trailing: {
        StatusWords(LinkedStatus(label: detail.pull.checks.label, color: Palette.check(detail.pull.checks)))
      }
    }
  }

  @ViewBuilder private var planning: some View {
    ForEach(items.todos, id: \.id) { todo in
      PopoverRow(todo.title, detail: todo.due.map { "Due \($0.formatted(Self.time))" }) {
        leave { app.path.append(.todos) }
      } lead: {
        RowSymbol("checklist")
      }
    }

    ForEach(items.events, id: \.id) { event in
      PopoverRow(event.title, detail: Self.when(event)) {
        leave { app.path.append(.calendar) }
      } lead: {
        RowSymbol("calendar")
      }
    }
  }

  private var links: some View {
    ForEach(items.links) { link in
      PopoverRow(link.title, detail: link.detail) {
        leave { if let url = link.url { items.openURL(url) } }
      } lead: {
        RowSymbol(link.symbol)
      }
      .disabled(link.url == nil)
      .itemActions {
        if let url = link.url {
          Button("Open in browser", systemImage: "safari") { items.openURL(url) }
          Button("Copy link", systemImage: "link") { Clipboard.copy(url) }
        }
      }
    }
  }

  private func leave(_ open: () -> Void) {
    sheet = nil
    open()
  }

  private static let time = Date.FormatStyle().month(.abbreviated).day().hour().minute()

  private static func when(_ event: PlanningEvent) -> String? {
    guard let starts = event.starts else { return nil }

    return event.allDay
      ? "\(starts.formatted(.dateTime.month(.abbreviated).day())) · All day" : starts.formatted(time)
  }
}

struct LinkedTicketActions: View {
  let items: LinkedItems
  let key: String

  var body: some View {
    if let url = items.jiraURL(key) {
      Button("Open in Jira", systemImage: "safari") { items.openURL(url) }
      Button("Copy link", systemImage: "link") { Clipboard.copy(url) }
    }

    Button("Copy key", systemImage: "doc.on.doc") { Clipboard.copy(key) }
  }
}

struct LinkedPullActions: View {
  let items: LinkedItems
  let pull: PullRequest

  var body: some View {
    if let page = items.page(pull) {
      Button("Open", systemImage: "arrow.right") { items.app.path.append(page) }
    }

    if let url = URL(string: pull.url) {
      Button("Open in browser", systemImage: "safari") { items.openURL(url) }
      Button("Copy link", systemImage: "link") { Clipboard.copy(url) }
    }
  }
}

struct RowSymbol: View {
  let name: String

  init(_ name: String) { self.name = name }

  var body: some View { Image(systemName: name).font(.system(size: 13)).foregroundStyle(Palette.muted) }
}

struct StatusWords: View {
  let status: LinkedStatus

  init(_ status: LinkedStatus) { self.status = status }

  var body: some View {
    HStack(spacing: 6) {
      Circle().fill(status.color).frame(width: 7, height: 7)
      Text(status.label).font(.desk(.caption)).foregroundStyle(status.color.mix(with: Palette.text, by: 0.3))
    }
    .lineLimit(1)
    .fixedSize()
  }
}
