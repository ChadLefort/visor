import SwiftUI
import VisorKit

struct SidebarRowItem: View {
  let row: SidebarRow
  let selected: Bool
  let places: RowPlaces?
  let project: Project?

  var body: some View {
    SidebarRowLabel(row: row, selected: selected, project: project)
      .modifier(SidebarRowActions(row: row, places: places))
  }
}

// oxlint-disable-next-line visor/comments -- SwiftUI runs a modifier's body again when the modifier's values change, not when its content does
/// What a row does: its menu, drag and landing. Only the label knows whether the row is chosen, so lighting a row
/// builds none of these again.
private struct SidebarRowActions: ViewModifier {
  @Environment(AppModel.self) private var app
  @Environment(\.openURL) private var openURL
  let row: SidebarRow
  let places: RowPlaces?

  func body(content: Content) -> some View {
    item(content).paneLiftable(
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

  @ViewBuilder
  private func item(_ content: Content) -> some View {
    let label = content.help(row.detail.isEmpty ? row.title : "\(row.title)\n\(row.detail)")

    switch row.target {
    case .need(_, let ticket?): label.conversationMenu(ticket)
    case .need(let need, nil):
      label.itemActions {
        NeedMenuActions(row: need)
      } preview: {
        SidebarRowPreview(row: row)
      }
    case .conversation(let ticket):
      label.conversationMenu(ticket, steps: places?.steps(ticket.key) ?? [])
        .modifier(RowLanding(ticket: ticket, places: places))
    case .linked(_, let instance):
      label.itemActions {
        Button("Open on \(instance.name)", systemImage: "arrow.up.forward.app") { row.open(app) }
      }
    case .run: label
    case .project(let project): PinnedProjectRow(row: row, project: project, places: places)
    case .note: SidebarNote(text: row.title)
    case .pull(let pull):
      label.itemActions {
        Button("Open pull request", systemImage: "arrow.triangle.pull") { row.open(app) }
        if let url = URL(string: pull.url) {
          Button("Open on GitHub", systemImage: "safari") { openURL(url) }
        }
        Button("Copy link", systemImage: "link") { Clipboard.copy(pull.url) }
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
        .padding(.leading, Space.xxs).frame(maxWidth: .infinity, minHeight: SidebarRowLabel.height, alignment: .leading)
        .contentShape(.rect)
        .accessibilityAddTraits(.isButton)
    }
  }

  @ViewBuilder
  private func ticketActions(_ key: String) -> some View {
    Button("Open ticket", systemImage: "ticket") { row.open(app) }
    Button("Copy \(key)", systemImage: "doc.on.doc") { Clipboard.copy(key) }
  }
}

struct SidebarNote: View {
  let text: String
  var color = Palette.muted

  var body: some View {
    Text(text).font(.system(size: 13)).foregroundStyle(color)
      .lineLimit(nil)
      .fixedSize(horizontal: false, vertical: true)
      .padding(.vertical, Space.xxs)
      .frame(maxWidth: .infinity, alignment: .leading)
  }
}

private struct PinnedProjectRow: View {
  let row: SidebarRow
  let project: Project
  let places: RowPlaces?

  var body: some View {
    let bar = ProjectBar(project: project, known: true, steps: places?.steps(row.id) ?? []) {
      HStack(spacing: Space.xs) {
        if project.hasIcon { ProjectIcon(project: project, size: 16) }

        Text(project.name).font(.system(size: 14, weight: .medium)).foregroundStyle(Palette.text).lineLimit(1)
      }
    }
    .frame(minHeight: SidebarRowLabel.height)

    if let places {
      bar.reorderable(row.id, name: row.title, dragging: Bindable(places.moves).dragging, lifts: false) { held, _ in
        places.landing(held, onto: row.id)
      }
    } else {
      bar
    }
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
  static let height: CGFloat = 36
  @Environment(AppModel.self) private var app
  let row: SidebarRow
  let selected: Bool
  let project: Project?

  var body: some View {
    if app.dashboard?.compactSidebar ?? true { compact } else { comfortable }
  }

  private var compact: some View {
    HStack(spacing: Space.xs) {
      marks

      if let key = row.key { keyLabel(key) }

      if let project { ProjectIcon(project: project, size: 14).help(project.name) }

      title.lineLimit(1).frame(maxWidth: .infinity, alignment: .leading)

      extras
    }
    .padding(.leading, row.nested ? Space.md : 0)
    .frame(minHeight: Self.height)
  }

  private var comfortable: some View {
    HStack(spacing: Space.xs) {
      VStack(alignment: .leading, spacing: Space.xxs) {
        HStack(spacing: Space.xs) {
          keyLabel(row.key ?? row.time ?? "")
          Spacer(minLength: 0)
          marks
        }

        HStack(alignment: .firstTextBaseline, spacing: Space.xs) {
          if let project { ProjectIcon(project: project, size: 14).help(project.name) }
          title.lineLimit(3)
        }

        if let about = row.about {
          Text(about).font(.system(size: 12)).foregroundStyle(Palette.muted).lineLimit(2)
        }
      }
      .frame(maxWidth: .infinity, alignment: .leading)

      extras
    }
    .padding(.leading, row.nested ? Space.md : 0)
    .padding(.vertical, Space.xs)
  }

  private func keyLabel(_ key: String) -> some View {
    Text(key).font(.mono(12)).foregroundStyle(selected ? Palette.accent : Palette.dim).fixedSize()
  }

  private var title: some View {
    Text("\(lead)\(row.title)").font(.system(size: 14)).foregroundStyle(Palette.text)
  }

  @ViewBuilder private var marks: some View {
    if !row.unmarked {
      Group {
        switch row.target {
        case .need(let need, _): NeedIcon(row: need)
        case .conversation(let ticket):
          if let mark = row.mark { RunStandingIcon(mark: mark) } else { StatusIcon(ticket: ticket) }
        case .linked(let item, _):
          StatusIcon(status: item.status, question: item.question != nil, chat: item.isChat)
        case .run(let run): RunStandingIcon(mark: run.mark)
        case .pull(let pull): BranchMark(pull: pull, size: 15)
        case .issue(_, let stage):
          BrandMark.jira.image.renderingMode(.template).resizable().scaledToFit().foregroundStyle(Palette.stage(stage))
        case .assigned: Image(systemName: "ticket").font(.system(size: 14)).foregroundStyle(Palette.dim)
        case .dismissed(let dismissal): NeedIcon(dismissal: dismissal).opacity(0.6)
        case .stack(_, let open):
          Image(systemName: "chevron.right").font(.system(size: 11, weight: .semibold)).foregroundStyle(Palette.muted)
            .rotationEffect(.degrees(open ? 90 : 0))
        case .fold, .project, .note: EmptyView()
        }
      }
      .frame(width: 17, height: 17)
    }

    if let provider = row.provider { ProviderMark(provider: provider, size: 12) }

    VmMark(vm: row.ticket?.vm)
  }

  @ViewBuilder private var extras: some View {
    if let instance = row.instance { InstanceBadge(instance: instance, size: 18).help(instance.name) }

    if case .assigned(let candidate) = row.target { AssignedStart(candidate: candidate) }

    if case .stack(let stack, _) = row.target {
      CheckGlyph(state: stack.pulls.contains { $0.checks == .failed } ? .failed : stack.checks, size: 14)
    }
  }

  private var lead: Text {
    let action = if case .dismissed(let dismissal) = row.target { dismissal.lead } else { row.need?.needAction }

    return action.map { Text("\($0) ").fontWeight(.semibold) } ?? Text(verbatim: "")
  }
}

private struct RunStandingIcon: View {
  let mark: RunStanding

  var body: some View { StatusIcon(status: mark.status, question: mark.asks, unseen: mark.done) }
}

extension SidebarRow {
  fileprivate var unmarked: Bool {
    guard case .conversation(let ticket) = target else { return false }

    return ticket.isChat && ticket.provider != nil && mark == nil
  }

  fileprivate var provider: String? {
    if case .run(let run) = target { return run.provider }

    return ticket?.provider
  }

  fileprivate var instance: LinkMember? {
    if case .linked(_, let instance) = target { return instance }

    return need?.instance
  }

  fileprivate var time: String? { ticket.map { ConversationRow.when($0.updated) } }

  fileprivate var about: String? {
    switch target {
    case .need(let need, _): need.needReason ?? detail
    case .conversation(let ticket) where !ticket.isChat:
      ticket.unseenCompletion == true ? "Finished" : ticket.stageName
    case .conversation(let ticket): ticket.origin == "cron" ? ticket.statusLine : ticket.question
    case .issue(let issue, _): issue.status
    case .run, .linked, .dismissed, .stack: detail.isEmpty ? nil : detail
    default: nil
    }
  }
}
