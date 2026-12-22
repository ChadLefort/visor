import SwiftUI
import VisorKit

struct SidebarRowItem: View {
  @Environment(AppModel.self) private var app
  @Environment(\.openURL) private var openURL
  let row: SidebarRow
  let selected: Bool
  let places: RowPlaces?
  let project: Project?

  var body: some View {
    item.paneLiftable(
      row.id, name: row.title,
      lift: { lift in
        guard let moves = places?.moves else { return }

        let held = lift == .held ? row.id : nil

        if moves.dragging != held { moves.dragging = held }
      },
      pages: row.target.page == nil ? nil : { dragged })
  }

  private var dragged: [Route]? {
    let place = PaneStore.shared.sidebar.place

    return row.pages(app, from: place == .home ? nil : place)
  }

  @ViewBuilder private var item: some View {
    let label = SidebarRowLabel(row: row, selected: selected, project: project).help(
      row.detail.isEmpty ? row.title : "\(row.title)\n\(row.detail)")

    switch row.target {
    case .need(let need, _):
      label.itemActions {
        ForEach(need.actions.filter { $0.id != NeedRow.Action.done }, id: \.id) { action in
          Button(action.label) { app.act(action, on: need) }
        }
      } preview: {
        SidebarRowPreview(row: row)
      }
    case .conversation(let ticket):
      label.conversationMenu(ticket, steps: places?.steps(ticket.key) ?? [])
        .modifier(RowLanding(ticket: ticket, places: places))
    case .pull(let pull):
      label.itemActions {
        Button("Open Pull Request", systemImage: "arrow.triangle.pull") { row.open(app) }
        if let url = URL(string: pull.url) {
          Button("Open on GitHub", systemImage: "safari") { openURL(url) }
        }
        Button("Copy Link", systemImage: "link") { Clipboard.copy(pull.url) }
      } preview: {
        SidebarRowPreview(row: row)
      }
    case .issue(let issue, _):
      label.itemActions {
        ticketActions(issue.key)
      } preview: {
        SidebarRowPreview(row: row)
      }
    case .assigned(let candidate):
      label.itemActions {
        ticketActions(candidate.key)
      } preview: {
        SidebarRowPreview(row: row)
      }
    case .dismissed(let dismissal):
      label.itemActions {
        Button("Restore", systemImage: "arrow.uturn.backward") { app.restoreNeed(dismissal.key) }
      }
    case .stack(_, let open):
      label.accessibilityValue(open ? "Expanded" : "Collapsed")
    case .fold:
      Text(row.title).font(.system(size: 14, weight: .medium)).foregroundStyle(Palette.muted)
        .padding(.leading, Space.xxs).frame(maxWidth: .infinity, minHeight: 40, alignment: .leading)
        .contentShape(.rect)
        .accessibilityAddTraits(.isButton)
    }
  }

  @ViewBuilder
  private func ticketActions(_ key: String) -> some View {
    Button("Open Ticket", systemImage: "ticket") { row.open(app) }
    Button("Copy \(key)", systemImage: "doc.on.doc") { Clipboard.copy(key) }
  }
}

private struct RowLanding: ViewModifier {
  let ticket: Ticket
  let places: RowPlaces?

  func body(content: Content) -> some View { content.rowReorderable(ticket, places, lifts: false) }
}

private struct SidebarRowPreview: View {
  let row: SidebarRow

  var body: some View {
    VStack(alignment: .leading, spacing: Space.xs) {
      Text(row.title).font(.system(size: 15, weight: .semibold)).foregroundStyle(Palette.text).lineLimit(4)
      Text(row.detail).font(.system(size: 13)).foregroundStyle(Palette.muted).lineLimit(6)
    }
  }
}

struct SidebarRowLabel: View {
  static let height: CGFloat = 37
  let row: SidebarRow
  let selected: Bool
  let project: Project?

  var body: some View {
    HStack(spacing: Space.xs) {
      Group {
        switch row.target {
        case .need(let need, _): NeedIcon(row: need)
        case .conversation(let ticket) where ticket.isChat && ticket.provider != nil: EmptyView()
        case .conversation(let ticket): StatusIcon(ticket: ticket)
        case .pull(let pull): BranchMark(pull: pull, size: 15)
        case .issue(_, let stage):
          BrandMark.jira.image.renderingMode(.template).resizable().scaledToFit().foregroundStyle(Palette.stage(stage))
        case .assigned: Image(systemName: "ticket").font(.system(size: 14)).foregroundStyle(Palette.dim)
        case .dismissed(let dismissal): NeedIcon(dismissal: dismissal).opacity(0.6)
        case .stack(_, let open):
          Image(systemName: "chevron.right").font(.system(size: 11, weight: .semibold)).foregroundStyle(Palette.muted)
            .rotationEffect(.degrees(open ? 90 : 0))
        case .fold: EmptyView()
        }
      }
      .frame(width: 17, height: 17)
      .padding(.leading, row.nested ? Space.md : 0)

      if let provider = row.ticket?.provider { ProviderMark(provider: provider, size: 12) }

      if let key = row.key {
        Text(key).font(.mono(12)).foregroundStyle(selected ? Palette.accent : Palette.dim).fixedSize()
      }

      if let project { ProjectIcon(project: project, size: 14).help(project.name) }

      Text("\(lead)\(row.title)").font(.system(size: 14)).foregroundStyle(Palette.text).lineLimit(1)
        .frame(maxWidth: .infinity, alignment: .leading)

      if let instance = row.need?.instance { InstanceBadge(instance: instance, size: 18) }

      if case .assigned(let candidate) = row.target { AssignedStart(candidate: candidate) }

      if case .stack(let stack, _) = row.target {
        CheckGlyph(state: stack.pulls.contains { $0.checks == .failed } ? .failed : stack.checks, size: 14)
      }
    }
    .frame(minHeight: Self.height - 2 * Space.xxs)
  }

  private var lead: Text {
    let action = if case .dismissed(let dismissal) = row.target { dismissal.lead } else { row.need?.needAction }

    return action.map { Text("\($0) ").fontWeight(.semibold) } ?? Text(verbatim: "")
  }
}
