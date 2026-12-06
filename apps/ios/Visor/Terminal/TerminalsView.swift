import SwiftUI
import VisorKit

/// Uses cards in a `ScrollView` rather than a `List` because a `List` row's drop destination never
/// receives a dragged pane on iOS.
struct TerminalsView: View {
  static let cardCorner: CGFloat = 22

  @Environment(AppModel.self) private var app
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  @AppStorage(TerminalSettings.collapsedRexSessions) private var collapsedIDs = ""
  @AppStorage(TerminalSettings.foldedRexHosts) private var foldedIDs = ""
  @AppStorage(TerminalSettings.rexHostFilters) private var filterIDs = ""
  @AppStorage(TerminalSettings.rexHostOrder) private var orderIDs = ""
  @State private var machines = RexMachines()
  @State private var held: HeldHeader?
  @State private var frames = HeaderFrames()
  @State private var agents = TerminalAgents.shared

  var body: some View {
    ScrollView {
      LazyVStack(alignment: .leading, spacing: 0) {
        TerminalCard("Visor") {
          TerminalRow(Route.terminal("home")) {
            HStack(spacing: 12) {
              Image(systemName: "house").foregroundStyle(Palette.accent).frame(width: 24)

              VStack(alignment: .leading, spacing: 2) {
                Text("Home").font(.body.weight(.medium)).foregroundStyle(Palette.text)
                Text("A shell in your home directory").font(.caption).foregroundStyle(Palette.muted)
              }
            }
          }
          .visorShellMenu("home")
        }

        sections
      }
      .padding(.horizontal, 16)
      .padding(.bottom, 24)
    }
    .overlay {
      if let held, let section = sectionList.first(where: { $0.id == held.id }) {
        HeldHeaderPreview(held: held) {
          HStack(spacing: 8) {
            InstanceBadge(name: section.name, icon: section.member?.icon, color: section.member?.color, size: 20)
            Text(section.name).font(.body.weight(.medium)).foregroundStyle(Palette.text)
          }
        }
      }
    }
    .screenBackground()
    .pageTitle("Terminals")
    .toolbar {
      if others {
        ToolbarItem(placement: .topBarTrailing) { RexHostFilterMenu(chosen: filters) }
      }
    }
    .task {
      guard let client = app.client else { return }

      app.rex.follow(client)
      await TerminalAgents.shared.load(client)
    }
    .task { await followOthers() }
    .onDisappear { app.rex.stopFollowing() }
    .refreshable { await load() }
  }

  private var others: Bool { !(app.group.link?.others.isEmpty ?? true) }

  private var shownMember: LinkMember? {
    guard let link = app.group.link else { return nil }

    return app.viewing ?? link.members.first { $0.url == link.selfURL }
  }

  private enum Section: Identifiable {
    case shown(LinkMember?)
    case linked(LinkedRex)

    var id: String { member?.url ?? "shown" }

    var member: LinkMember? {
      switch self {
      case .shown(let member): member
      case .linked(let linked): linked.member
      }
    }

    var name: String { member?.name ?? "This Visor" }
  }

  private var sectionList: [Section] {
    RexHostOrder(orderIDs).sorted([.shown(shownMember)] + machines.linked.map(Section.linked), id: \.id)
  }

  @ViewBuilder
  private var sections: some View {
    let all = sectionList
    let shown = all.filter { if case .linked(let linked) = $0 { keeps(linked.reach) } else { true } }
    let order = (all: all.map(\.id), shown: shown.map(\.id))

    ForEach(shown) { section in
      let moving = reorder(section.id, in: order)
      let landing = HeaderLanding(id: section.id, frames: frames, held: held)

      switch section {
      case .shown(let member):
        let name = section.name

        RexHostHeader(
          name: name, icon: member?.icon, color: member?.color,
          sessions: app.rex.sessions.map { $0.available ? $0.sessions.count : 0 } ?? 0, online: true,
          folded: folded.contains(section.id), fold: { fold(section.id) },
          new: MachineNewMenu(
            name: name, sessions: app.rex.sessions.flatMap { $0.available ? $0.sessions : nil },
            agents: agents.installed(at: app.client?.server.origin), projects: app.dashboard?.projects ?? []),
          moves: moving.moves, lift: moving.lift, landing: landing)

        if !folded.contains(section.id) { rex }
      case .linked(let linked):
        let target = RexTarget(member: linked.member) { await machines.loadOthers(app) }

        RexHostHeader(
          name: linked.member.name, icon: linked.member.icon, color: linked.member.color,
          sessions: linked.reach.sessions.count, online: linked.reach.online, folded: folded.contains(linked.id),
          fold: { fold(linked.id) },
          new: MachineNewMenu(
            name: linked.member.name, target: target, sessions: linked.reach.available,
            agents: agents.installed(at: linked.origin)),
          moves: moving.moves, lift: moving.lift, landing: landing)

        if !folded.contains(linked.id) {
          OtherRex(name: linked.member.name, reach: linked.reach, collapsed: collapsed, toggle: toggle, target: target)
        }
      }
    }
  }

  private func reorder(
    _ id: String, in order: (all: [String], shown: [String])
  ) -> (
    moves: [HeaderAction], lift: HeaderLift?
  ) {
    guard order.shown.count > 1 else { return ([], nil) }

    let moves = [("Move up", -1), ("Move down", 1)].compactMap { label, by in
      RexOrder.step(order.all, id, by: by, among: order.shown).map { next in HeaderAction(label: label) { save(next) } }
    }

    let lift = HeaderLift(
      id, frames: frames, held: $held, accepts: { RexOrder.drop(order.all, id, onto: $0) != nil },
      drop: { target in if let next = RexOrder.drop(order.all, id, onto: target) { save(next) } })

    return (moves, lift)
  }

  private func save(_ order: [String]) {
    withAnimation(reduceMotion ? nil : .snappy) { orderIDs = RexHostOrder.stored(order) }
  }

  @ViewBuilder
  private var rex: some View {
    if let rex = app.rex.sessions, rex.available, rex.sessions.isEmpty {
      TerminalCard(nil) { TerminalNote("No Rex sessions yet. Start one with +.") }
    } else if let rex = app.rex.sessions, rex.available {
      let sessions = app.rexReorder.sorted(rex.sessions, in: Self.shownList)

      ForEach(sessions) { session in
        let expanded = !collapsed.contains(session.id)
        let windows = app.rexReorder.sorted(session.windows, in: session.id)
        let place = RexReorderPlace.session(session, among: sessions, in: Self.shownList, app: app)

        TerminalCard(nil) {
          RexSessionRow(session: session, expanded: expanded) { toggle(session.id) }
            .rexSessionMenu(session, reorder: place)
            .rexReorderable(place)

          if expanded {
            ForEach(Array(windows.enumerated()), id: \.element.id) { index, window in
              if let block = app.rex.highlighted(in: window) {
                tabRow(
                  window, number: index + 1, session: session, shown: block,
                  place: .tab(window, number: index + 1, in: session, among: windows, app: app))

                if window.panes.count > 1 {
                  ForEach(Array(window.panes.enumerated()), id: \.element.id) { number, pane in
                    paneRow(pane, number: number + 1, in: window, session: session)
                  }
                }
              }
            }
          }
        }
      }
    } else if app.rex.sessions == nil && app.rex.failure == nil {
      TerminalCard(nil) {
        ForEach(0..<3, id: \.self) { index in
          HStack(spacing: 12) {
            RoundedRectangle(cornerRadius: 5).fill(Palette.border).frame(width: 24, height: 24)

            VStack(alignment: .leading, spacing: 2) {
              Text("Tab \(index + 1) · build").font(.body.weight(.medium))
              Text("2 panes").font(.caption)
            }
          }
          .ghostRow(index, label: "Loading Rex's terminals")
          .padding(.horizontal, 16)
          .padding(.vertical, 11)
        }
      }
    } else {
      TerminalCard(nil) { TerminalNote(app.rex.failure ?? "Rex isn't running on Visor's machine.") }
    }
  }

  private func load() async {
    guard let client = app.client else { return }

    async let agents: Void = TerminalAgents.shared.load(client, force: true)
    async let others: Void = machines.loadOthers(app)

    await app.rex.load(client)
    await agents
    await others
  }

  private func followOthers() async {
    while !Task.isCancelled {
      await machines.loadOthers(app)

      do { try await Task.sleep(for: .seconds(15)) } catch { return }
    }
  }

  private var filters: Binding<Set<RexHostFilter>> {
    Binding(
      get: { Set(lines(filterIDs).compactMap(RexHostFilter.init(rawValue:))) },
      set: { filterIDs = $0.map(\.rawValue).sorted().joined(separator: "\n") })
  }

  private func keeps(online: Bool, sessions: Int) -> Bool {
    filters.wrappedValue.allSatisfy { $0.keeps(online: online, sessions: sessions) }
  }

  private func keeps(_ reach: RexReach) -> Bool { keeps(online: reach.online, sessions: reach.sessions.count) }

  private var folded: Set<String> { lines(foldedIDs) }

  private func fold(_ url: String) {
    withAnimation(reduceMotion ? nil : .snappy) { foldedIDs = flipping(url, in: folded) }
  }

  private var collapsed: Set<String> { lines(collapsedIDs) }

  private func toggle(_ id: String) {
    withAnimation(reduceMotion ? nil : .snappy) { collapsedIDs = flipping(id, in: collapsed) }
  }

  private func lines(_ stored: String) -> Set<String> { Set(stored.split(separator: "\n").map(String.init)) }

  private func flipping(_ id: String, in kept: Set<String>) -> String {
    kept.symmetricDifference([id]).sorted().joined(separator: "\n")
  }

  private static let shownList = "shown"

  @ViewBuilder
  private func tabRow(
    _ window: RexSessions.Window, number: Int, session: RexSessions.Session, shown: String, place: RexReorderPlace
  )
    -> some View
  {
    if window.panes.count > 1 {
      splitTabRow(window, number: number, session: session, shown: shown)
        .rexWindowMenu(window, in: session, reorder: place)
        .rexReorderable(place)
    } else {
      TerminalRow(Route.rexTerminal(session: session.id, block: shown)) {
        RexTabSummary(window: window, number: number, status: app.rex.status(of:))
      }
      .rexWindowMenu(window, in: session, reorder: place)
      .rexMoveActions(RexPaneDrag(session: session.id, block: shown), in: session)
      .rexPaneMovable(window.panes[0], name: window.name(number), in: session)
      .rexReorderable(place, lifts: false)
    }
  }

  private func splitTabRow(
    _ window: RexSessions.Window, number: Int, session: RexSessions.Session, shown: String
  ) -> some View {
    HStack(spacing: 12) {
      NavigationLink(value: Route.rexTerminal(session: session.id, block: shown)) {
        RexTabSummary(window: window, number: number, status: app.rex.status(of:))
          .frame(maxWidth: .infinity, minHeight: 30, alignment: .leading)
          .contentShape(.rect)
      }
      .buttonStyle(.plain)

      RexPaneMap(window: window, list: app.rex, current: shown, width: 44) { pane in
        app.path.append(.rexTerminal(session: session.id, block: pane.id))
      }

      RowChevron()
    }
    .terminalRowSurface()
  }

  private func paneRow(
    _ pane: RexSessions.Pane, number: Int, in window: RexSessions.Window, session: RexSessions.Session
  )
    -> some View
  {
    TerminalRow(Route.rexTerminal(session: session.id, block: pane.id)) {
      RexPaneLabel(pane: pane, number: number, status: app.rex.status(of: pane))
    }
    .rexPaneMovable(pane, name: pane.name(number), in: session)
    .rexMoveActions(RexPaneDrag(session: session.id, block: pane.id), in: session)
    .rexPaneMenu(pane, in: session)
    .accessibilityLabel(RexPaneLabel.spoken(pane, number: number, status: app.rex.status(of: pane)))
  }
}

struct RexHostHeader: View {
  let name: String
  let icon: String?
  let color: String?
  let sessions: Int
  let online: Bool
  let folded: Bool
  let fold: () -> Void
  var new: MachineNewMenu?
  var moves: [HeaderAction] = []
  var lift: HeaderLift?
  var landing: HeaderLanding?

  var body: some View {
    HStack(spacing: 8) {
      GroupHeader(
        title: name, count: sessions, counting: "sessions", closed: folded, fold: fold, moves: moves, lift: lift,
        landing: landing
      ) {
        InstanceBadge(name: name, icon: icon, color: color, size: 20).opacity(online ? 1 : 0.4)
      }

      if let new { new }
    }
    .padding(.horizontal, 16)
    .padding(.top, 28)
  }
}

struct OtherRex: View {
  @Environment(AppModel.self) private var app
  let name: String
  let reach: RexReach
  let collapsed: Set<String>
  let toggle: (String) -> Void
  let target: RexTarget

  var body: some View {
    switch reach {
    case .offline(let problem):
      TerminalCard(nil) { TerminalNote(problem) }
    case .noRex:
      TerminalCard(nil) { TerminalNote("Rex isn't running on \(name).") }
    case .sessions(let sessions) where sessions.isEmpty:
      TerminalCard(nil) { TerminalNote("No Rex sessions on \(name).") }
    case .sessions(let listed):
      let sessions = app.rexReorder.sorted(listed, in: target.member.url)

      ForEach(sessions) { session in
        let expanded = !collapsed.contains(session.id)
        let windows = app.rexReorder.sorted(session.windows, in: session.id)
        let place = RexReorderPlace.session(session, among: sessions, in: target.member.url, app: app, on: target)

        TerminalCard(nil) {
          RexSessionRow(session: session, expanded: expanded) { toggle(session.id) }
            .rexSessionMenu(session, on: target, reorder: place)
            .rexReorderable(place)

          if expanded {
            ForEach(Array(windows.enumerated()), id: \.element.id) { index, window in
              if let shown = window.shown {
                windowRows(
                  window, number: index + 1, session: session, shown: shown,
                  place: .tab(window, number: index + 1, in: session, among: windows, app: app, on: target))
              }
            }
          }
        }
      }
    }
  }

  @ViewBuilder
  private func windowRows(
    _ window: RexSessions.Window, number: Int, session: RexSessions.Session, shown: String, place: RexReorderPlace
  ) -> some View {
    if window.panes.count > 1 {
      row(session.id, shown) { RexTabSummary(window: window, number: number, status: \.status) }
        .rexWindowMenu(window, in: session, on: target, reorder: place)
        .rexReorderable(place)

      ForEach(Array(window.panes.enumerated()), id: \.element.id) { index, pane in
        row(session.id, pane.id) { RexPaneLabel(pane: pane, number: index + 1, status: pane.status) }
          .rexMoveActions(RexPaneDrag(session: session.id, block: pane.id), in: session, on: target)
          .rexPaneMenu(pane, in: session, on: target)
          .accessibilityLabel(RexPaneLabel.spoken(pane, number: index + 1, status: pane.status))
      }
    } else {
      row(session.id, shown) { RexTabSummary(window: window, number: number, status: \.status) }
        .rexWindowMenu(window, in: session, on: target, reorder: place)
        .rexMoveActions(RexPaneDrag(session: session.id, block: shown), in: session, on: target)
        .rexReorderable(place)
    }
  }

  private func row<Label: View>(_ session: String, _ block: String, @ViewBuilder label: () -> Label) -> some View {
    TerminalRow {
      app.openRex(session: session, block: block, on: target)
    } label: {
      label()
    }
  }
}

private struct RexSessionRow: View {
  let session: RexSessions.Session
  let expanded: Bool
  let toggle: () -> Void

  var body: some View {
    Button(action: toggle) {
      HStack(spacing: 8) {
        HStack(spacing: 12) {
          Image(systemName: "rectangle.stack").foregroundStyle(Palette.accent).frame(width: 24)

          VStack(alignment: .leading, spacing: 2) {
            Text(session.name).font(.body.weight(.semibold)).foregroundStyle(Palette.text)
            Text(session.windows.count == 1 ? "1 tab" : "\(session.windows.count) tabs")
              .font(.caption)
              .foregroundStyle(Palette.muted)
          }
        }
        .frame(maxWidth: .infinity, alignment: .leading)

        RowChevron().rotationEffect(.degrees(expanded ? 90 : 0))
      }
    }
    .buttonStyle(TerminalRowStyle())
    .accessibilityLabel(session.name)
    .accessibilityValue(expanded ? "Expanded" : "Collapsed")
  }
}

private struct RexTabSummary: View {
  let window: RexSessions.Window
  let number: Int
  let status: (RexSessions.Pane) -> RexStatus

  var body: some View {
    let shown = window.panes.first { $0.id == window.shown }

    HStack(spacing: 12) {
      RexProgramMark(program: shown?.program, size: 18).frame(width: 24)

      VStack(alignment: .leading, spacing: 2) {
        HStack(spacing: 6) {
          Text(window.name(number))
            .font(.body.weight(.medium))
            .foregroundStyle(Palette.text)
            .lineLimit(1)
          if let shown { RexStatusMark(status: status(shown)) }
        }
        Text(window.paneCount)
          .font(.caption)
          .foregroundStyle(Palette.muted)
      }
    }
  }
}

private struct RexPaneLabel: View {
  let pane: RexSessions.Pane
  let number: Int
  let status: RexStatus

  static func spoken(_ pane: RexSessions.Pane, number: Int, status: RexStatus) -> String {
    ["Pane \(pane.name(number))", status.label].compactMap { $0 }.joined(separator: ", ")
  }

  var body: some View {
    HStack(spacing: 10) {
      if pane.floating {
        Image(systemName: "macwindow").font(.footnote).foregroundStyle(Palette.muted).frame(width: 20)
      } else {
        RexProgramMark(program: pane.program).frame(width: 20)
      }
      Text(pane.name(number)).font(.subheadline).foregroundStyle(Palette.text)
      RexStatusMark(status: status)
    }
    .padding(.leading, 36)
  }
}

private struct TerminalCard<Content: View>: View {
  let title: String?
  @ViewBuilder let content: Content

  init(_ title: String?, @ViewBuilder content: () -> Content) {
    self.title = title
    self.content = content()
  }

  var body: some View {
    VStack(alignment: .leading, spacing: 8) {
      if let title {
        Text(title)
          .font(.subheadline.weight(.semibold))
          .foregroundStyle(Palette.muted)
          .padding(.horizontal, 16)
          .accessibilityAddTraits(.isHeader)
      }

      VStack(spacing: 0) {
        Group(subviews: content) { rows in
          ForEach(rows) { row in
            if row.id != rows.first?.id { Divider().overlay(Palette.border).padding(.leading, 52) }

            row
          }
        }
      }
      .background(Palette.panel)
      .clipShape(.rect(cornerRadius: TerminalsView.cardCorner))
    }
    .padding(.top, title == nil ? 20 : 16)
  }
}

private struct TerminalRow<Label: View>: View {
  private enum Opens {
    case route(Route)
    case action(() -> Void)
  }

  private let opens: Opens
  private let label: Label

  init(_ route: Route, @ViewBuilder label: () -> Label) {
    opens = .route(route)
    self.label = label()
  }

  init(action: @escaping () -> Void, @ViewBuilder label: () -> Label) {
    opens = .action(action)
    self.label = label()
  }

  var body: some View {
    switch opens {
    case .route(let route): NavigationLink(value: route) { row }.buttonStyle(TerminalRowStyle())
    case .action(let action): Button(action: action) { row }.buttonStyle(TerminalRowStyle())
    }
  }

  private var row: some View {
    HStack(spacing: 8) {
      label.frame(maxWidth: .infinity, alignment: .leading)
      RowChevron()
    }
  }
}

private struct RowChevron: View {
  var body: some View {
    Image(systemName: "chevron.right")
      .font(.footnote.weight(.semibold))
      .foregroundStyle(Palette.dim)
      .accessibilityHidden(true)
  }
}

private struct TerminalRowStyle: ButtonStyle {
  func makeBody(configuration: Configuration) -> some View {
    configuration.label.terminalRowSurface(pressed: configuration.isPressed)
  }
}

private struct TerminalNote: View {
  let text: String

  init(_ text: String) { self.text = text }

  var body: some View {
    Text(text)
      .font(.subheadline)
      .foregroundStyle(Palette.muted)
      .frame(maxWidth: .infinity, alignment: .leading)
      .padding(.horizontal, 16)
      .padding(.vertical, 14)
  }
}

extension View {
  /// A row's own panel, which its long-press menu and its drag lift as a card with the list's rounded
  /// corners, so none of the screen behind shows at the corners.
  fileprivate func terminalRowSurface(pressed: Bool = false) -> some View {
    padding(.horizontal, 16)
      .padding(.vertical, 11)
      .frame(minHeight: 52)
      .background(pressed ? Palette.active : Palette.panel)
      .contentShape(.rect)
      .contentShape(.contextMenuPreview, .rect(cornerRadius: TerminalsView.cardCorner))
      .contentShape(.dragPreview, .rect(cornerRadius: TerminalsView.cardCorner))
  }
}
