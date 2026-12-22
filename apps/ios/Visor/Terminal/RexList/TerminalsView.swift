import SwiftUI
import VisorKit

struct TerminalsView: View {
  @Environment(AppModel.self) private var app
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  @AppStorage(TerminalSettings.collapsedRexSessions) private var collapsedIDs = ""
  @AppStorage(TerminalSettings.foldedRexHosts) private var foldedIDs = ""
  @AppStorage(TerminalSettings.rexHostFilters) private var filterIDs = ""
  @AppStorage(TerminalSettings.rexHostOrder) private var orderIDs = ""
  @State private var machines = RexMachines()
  @State private var held: HeldHeader?
  @State private var frames = HeaderFrames()

  var body: some View {
    CardList {
      sections
    }
    // oxlint-disable-next-line visor/comments -- SwiftUI LazyVStack keeps cached ForEach identity across Visor switches
    // Switching Visors swaps which machine is shown vs linked, so give the new Visor a fresh lazy list.
    .id(app.client?.server.origin)
    .overlay {
      if let held, let section = machines.hosts(app, order: orderIDs).first(where: { $0.id == held.id }) {
        HeldHeaderPreview(held: held) {
          HStack(spacing: 8) {
            InstanceBadge(name: section.name, icon: section.member?.icon, color: section.member?.color, size: 20)
            Text(section.name).font(.body.weight(.medium)).foregroundStyle(Palette.text)
          }
        }
      }
    }
    .pageTitle("Terminals")
    .barItems {
      if others {
        ToolbarItem(placement: .topBarTrailing) { RexHostFilterMenu(chosen: filters) }
      }
    }
    .task {
      guard let client = app.client else { return }

      app.terminals.rex.follow(client)
    }
    .task(id: app.client?.server.origin) {
      guard let client = app.client else { return }

      await app.terminals.agents.load(client)
    }
    .task(id: othersKey) { await followOthers() }
    .onDisappear { app.terminals.rex.stopFollowing() }
    .ringRefreshable { await load() }
  }

  private var others: Bool { !(app.group.link?.others.isEmpty ?? true) }

  private var othersKey: String {
    let origin = app.client?.server.origin.absoluteString ?? ""
    let viewing = app.viewing?.url ?? ""
    let selfURL = app.group.link?.selfURL ?? ""
    let members = app.group.link?.members.map(\.url).joined(separator: ",") ?? ""

    let away = app.group.now.filter { $0.error != nil }.map(\.instance.url).joined(separator: ",")

    return "\(origin)|\(viewing)|\(selfURL)|\(members)|\(away)"
  }

  @ViewBuilder
  private var sections: some View {
    let all = machines.hosts(app, order: orderIDs)
    let shown = RexHostFilter.shown(all, chosen: filters.wrappedValue) { host in
      guard case .linked(let linked) = host else { return nil }

      return (linked.reach.online, linked.reach.sessions.count)
    }
    let order = (all: all.map(\.id), shown: shown.map(\.id))

    ForEach(shown) { section in
      let moving = reorder(section.id, in: order)
      let landing = HeaderLanding(id: section.id, frames: frames, held: held)

      switch section {
      case .shown(let member):
        let name = section.name

        RexHostHeader(
          name: name, icon: member?.icon, color: member?.color,
          sessions: app.terminals.rex.sessions.map { $0.available ? $0.sessions.count : 0 } ?? 0, online: true,
          folded: folded.contains(section.id), fold: { fold(section.id) },
          new: MachineNewMenu(
            name: name, sessions: app.terminals.rex.sessions.flatMap { $0.available ? $0.sessions : nil },
            agents: app.terminals.agents.installed(at: app.client?.server.origin),
            projects: app.dashboard?.projects ?? []),
          moves: moving.moves, lift: moving.lift, landing: landing)

        if !folded.contains(section.id) { rex(name) }
      case .linked(let linked):
        let target = RexTarget(member: linked.member) { await machines.loadOthers(app) }

        RexHostHeader(
          name: linked.member.name, icon: linked.member.icon, color: linked.member.color,
          sessions: linked.reach.sessions.count, online: linked.reach.online, folded: folded.contains(linked.id),
          fold: { fold(linked.id) },
          new: linked.reach.online
            ? MachineNewMenu(
              name: linked.member.name, target: target, sessions: linked.reach.available,
              agents: app.terminals.agents.installed(at: linked.origin)) : nil,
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
      RexOrder.step(order.all, id, by: by, among: order.shown).map { next in
        HeaderAction(label: label) { save(next) }
      }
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
  private func rex(_ name: String) -> some View {
    if let rex = app.terminals.rex.sessions, rex.available, rex.sessions.isEmpty {
      SwipeCard { TerminalNote("No Rex sessions on \(name).") }
    } else if let rex = app.terminals.rex.sessions, rex.available {
      RexSessionCards(sessions: rex.sessions, target: nil, collapsed: collapsed, toggle: toggle)
    } else if app.terminals.rex.sessions == nil && app.terminals.rex.failure == nil {
      SwipeCard {
        ForEach(0..<3, id: \.self) { index in
          HStack(spacing: 12) {
            RoundedRectangle(cornerRadius: 5).fill(Palette.border).frame(width: 24, height: 24)

            VStack(alignment: .leading, spacing: 2) {
              Text("Tab \(index + 1) · build").font(.body.weight(.medium))
              Text("2 panes").font(.caption)
            }
          }
          .ghostRow(index, label: "Loading Rex's terminals")
          .frame(maxWidth: .infinity, alignment: .leading)
          .padding(.horizontal, 16)
          .padding(.vertical, 11)
        }
      }
    } else {
      SwipeCard {
        TerminalNote(app.terminals.rex.failure ?? "Rex isn't running on Visor's machine.")
        VisorShellRow(on: nil)
      }
    }
  }

  private func load() async {
    guard let client = app.client else { return }

    async let agents: Void = app.terminals.agents.load(client, force: true)
    async let others: Void = machines.loadOthers(app)

    await app.terminals.rex.load(client)
    await agents
    await others
  }

  private func followOthers() async {
    while !Task.isCancelled {
      await machines.loadOthers(app)

      guard !Task.isCancelled else { return }

      let lists = linkedHosts.compactMap(\.followable)

      for (list, client) in lists { list.follow(client) }
      defer { for (list, _) in lists { list.stopFollowing() } }

      repeat {
        do { try await Task.sleep(for: .seconds(15)) } catch { return }
      } while !linkedHosts.contains(where: failedThoughUp)
    }
  }

  private var linkedHosts: [LinkedRex] { app.terminals.linkedRex.hosts(seenFrom: app.client?.server.origin) }

  private func failedThoughUp(_ host: LinkedRex) -> Bool {
    !host.reach.online && app.group.now(on: host.member)?.error == nil
  }

  private var filters: Binding<Set<RexHostFilter>> {
    Binding(get: { RexHostFilter.read(filterIDs) }, set: { filterIDs = RexHostFilter.stored($0) })
  }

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

  static let shownList = "shown"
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
        title: name, count: sessions, counting: "sessions", closed: folded, fold: fold, moves: moves, lift: lift
      ) {
        InstanceBadge(name: name, icon: icon, color: color, size: 20).opacity(online ? 1 : 0.4)
      }

      if let new { new }
    }
    .headerLanding(landing)
    .cardHeader()
  }
}

struct OtherRex: View {
  let name: String
  let reach: RexReach
  let collapsed: Set<String>
  let toggle: (String) -> Void
  let target: RexTarget

  var body: some View {
    switch reach {
    case .offline(let problem):
      SwipeCard { TerminalNote(problem) }
    case .noRex:
      SwipeCard {
        TerminalNote("Rex isn't running on \(name).")
        VisorShellRow(on: target.member)
      }
    case .sessions(let sessions) where sessions.isEmpty:
      SwipeCard { TerminalNote("No Rex sessions on \(name).") }
    case .sessions(let sessions):
      RexSessionCards(sessions: sessions, target: target, collapsed: collapsed, toggle: toggle)
    }
  }
}

private struct RexSessionCards: View {
  @Environment(AppModel.self) private var app
  let sessions: [RexSessions.Session]
  let target: RexTarget?
  let collapsed: Set<String>
  let toggle: (String) -> Void

  private var list: RexList { app.rexList(for: target?.member) }

  private var order: String { target?.member.url ?? TerminalsView.shownList }

  var body: some View {
    let sessions = app.terminals.rexReorder.sorted(sessions, in: order)

    ForEach(sessions) { session in
      let expanded = !collapsed.contains(session.id)
      let windows = app.terminals.rexReorder.sorted(session.windows, in: session.id)
      let place = RexReorderPlace.session(session, among: sessions, in: order, app: app, on: target)

      SwipeCard {
        RexSessionRow(session: session, expanded: expanded) { toggle(session.id) }
          .rexSessionMenu(session, on: target, reorder: place)
          .rexReorderable(place)

        if expanded {
          ForEach(Array(windows.enumerated()), id: \.element.id) { index, window in
            if let shown = list.highlighted(in: window) {
              tabRow(
                window, number: index + 1, session: session, shown: shown,
                place: .tab(window, number: index + 1, in: session, among: windows, app: app, on: target))

              if window.panes.count > 1 {
                ForEach(Array(window.panes.enumerated()), id: \.element.id) { number, pane in
                  paneRow(pane, number: number + 1, in: session)
                }
              }
            }
          }
        }
      }
    }
  }

  private func route(_ session: RexSessions.Session, _ block: String) -> Route {
    .rexTerminal(session: session.id, block: block, on: target?.member)
  }

  @ViewBuilder
  private func tabRow(
    _ window: RexSessions.Window, number: Int, session: RexSessions.Session, shown: String, place: RexReorderPlace
  ) -> some View {
    if window.panes.count > 1 {
      splitTabRow(window, number: number, session: session, shown: shown)
        .rexWindowMenu(window, in: session, on: target, reorder: place)
        .rexReorderable(place)
    } else {
      TerminalRow(route(session, shown)) {
        RexTabSummary(window: window, number: number, status: list.status(of:))
      }
      .rexWindowMenu(window, in: session, on: target, reorder: place)
      .rexMoveActions(RexPaneDrag(session: session.id, block: shown), in: session, on: target)
      .rexPaneMovable(window.panes[0], name: window.name(number), in: session, on: target)
      .rexReorderable(place, lifts: false)
    }
  }

  private func splitTabRow(
    _ window: RexSessions.Window, number: Int, session: RexSessions.Session, shown: String
  ) -> some View {
    HStack(spacing: 12) {
      NavigationLink(value: route(session, shown)) {
        RexTabSummary(window: window, number: number, status: list.status(of:))
          .frame(maxWidth: .infinity, minHeight: 30, alignment: .leading)
          .contentShape(.rect)
      }
      .buttonStyle(.plain)

      RexPaneMap(window: window, list: list, current: shown, width: 44) { pane in
        app.path.append(route(session, pane.id))
      }

      RowChevron()
    }
    .cardRowSurface()
  }

  private func paneRow(_ pane: RexSessions.Pane, number: Int, in session: RexSessions.Session) -> some View {
    TerminalRow(route(session, pane.id)) {
      RexPaneLabel(pane: pane, number: number, status: list.status(of: pane))
    }
    .rexPaneMovable(pane, name: pane.name(number), in: session, on: target)
    .rexMoveActions(RexPaneDrag(session: session.id, block: pane.id), in: session, on: target)
    .rexPaneMenu(pane, in: session, on: target)
    .accessibilityLabel(RexPaneLabel.spoken(pane, number: number, status: list.status(of: pane)))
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
    .buttonStyle(CardRowStyle())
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

// oxlint-disable-next-line visor/comments -- SwiftUI's clip would cut a swiped row at the card's edge
/// Each row draws its own share of the card, without clipping, so a swiped row can slide out of it as a pill
/// and the rows beside it round the corners that face it.
private struct TerminalRow<Label: View>: View {
  private let route: Route
  private let label: Label

  init(_ route: Route, @ViewBuilder label: () -> Label) {
    self.route = route
    self.label = label()
  }

  var body: some View { NavigationLink(value: route) { row }.buttonStyle(CardRowStyle()) }

  private var row: some View {
    HStack(spacing: 8) {
      label.frame(maxWidth: .infinity, alignment: .leading)
      RowChevron()
    }
  }
}

private struct VisorShellRow: View {
  let member: LinkMember?

  init(on member: LinkMember?) { self.member = member }

  var body: some View {
    TerminalRow(Route.terminal("home", on: member)) {
      HStack(spacing: 12) {
        Image(systemName: "apple.terminal").foregroundStyle(Palette.accent).frame(width: 24)
        Text("New Visor shell").font(.body.weight(.medium)).foregroundStyle(Palette.text)
      }
    }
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
