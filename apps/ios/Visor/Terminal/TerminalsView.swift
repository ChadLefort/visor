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
  @State private var machines = RexMachines()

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

        if sectioned {
          sections
        } else {
          rex
        }
      }
      .padding(.horizontal, 16)
      .padding(.bottom, 24)
    }
    .screenBackground()
    .pageTitle("Terminals")
    .toolbar {
      if sectioned {
        ToolbarItem(placement: .topBarTrailing) { RexHostFilterMenu(chosen: filters) }
      }

      ToolbarItem(placement: .topBarTrailing) { NewTerminalMenu() }
    }
    .task {
      guard let client = app.client else { return }

      app.rex.follow(client)
      await TerminalAgents.shared.load(app)
    }
    .task { await followOthers() }
    .onDisappear { app.rex.stopFollowing() }
    .refreshable { await load() }
  }

  private var hostEntries: [RexHostEntry] { machines.hosts(besides: app.rex.sessions?.hostId) }

  private var sectioned: Bool { !(app.group.link?.others.isEmpty ?? true) || !hostEntries.isEmpty }

  private var shownMember: LinkMember? {
    guard let link = app.group.link else { return nil }

    return app.viewing ?? link.members.first { $0.url == link.selfURL }
  }

  @ViewBuilder
  private var sections: some View {
    let sessions = app.rex.sessions.map { $0.available ? $0.sessions.count : 0 } ?? 0
    let shown = shownMember
    let shownID = shown?.url ?? "shown"

    if keeps(online: true, sessions: sessions) {
      RexHostHeader(
        name: shown?.name ?? "This Visor", icon: shown?.icon, color: shown?.color, sessions: sessions, online: true,
        folded: folded.contains(shownID)
      ) { fold(shownID) }

      if !folded.contains(shownID) { rex }
    }

    ForEach(machines.linked.filter { keeps($0.reach) }) { linked in
      RexHostHeader(
        name: linked.member.name, icon: linked.member.icon, color: linked.member.color,
        sessions: linked.reach.sessions.count, online: linked.reach.online, folded: folded.contains(linked.id)
      ) { fold(linked.id) }

      if !folded.contains(linked.id) {
        OtherRex(name: linked.member.name, reach: linked.reach, collapsed: collapsed, toggle: toggle) {
          session, block in
          app.openThere([.terminals, .rexTerminal(session: session, block: block)], on: linked.member)
        }
      }
    }

    ForEach(hostEntries.filter { keeps($0.reach) }) { entry in
      RexHostHeader(
        name: entry.host.name, icon: entry.host.icon, color: entry.host.color, rexHost: true,
        sessions: entry.reach.sessions.count, online: entry.reach.online, folded: folded.contains(entry.id)
      ) { fold(entry.id) }

      if !folded.contains(entry.id) {
        OtherRex(name: entry.host.name, reach: entry.reach, collapsed: collapsed, toggle: toggle) { session, block in
          let route = Route.rexTerminal(session: session, block: block, hostID: entry.host.id)

          if let through = entry.through {
            app.openThere([.terminals, route], on: through)
          } else {
            app.path.append(route)
          }
        }
      }
    }
  }

  @ViewBuilder
  private var rex: some View {
    if let rex = app.rex.sessions, rex.available, rex.sessions.isEmpty {
      TerminalCard(rexTitle) { TerminalNote("No Rex sessions yet. New starts one.") }
    } else if let rex = app.rex.sessions, rex.available {
      ForEach(rex.sessions) { session in
        let expanded = !collapsed.contains(session.id)

        TerminalCard(session.id == rex.sessions.first?.id ? rexTitle : nil) {
          RexSessionRow(session: session, expanded: expanded) { toggle(session.id) }
            .rexSessionMenu(session)

          if expanded {
            ForEach(Array(session.windows.enumerated()), id: \.element.id) { index, window in
              if let block = app.rex.highlighted(in: window) {
                tabRow(window, number: index + 1, session: session, shown: block)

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
      TerminalCard(rexTitle) {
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
      TerminalCard(rexTitle) { TerminalNote(app.rex.failure ?? "Rex isn't running on Visor's machine.") }
    }
  }

  private var rexTitle: String? { sectioned ? nil : "Rex" }

  private func load() async {
    guard let client = app.client else { return }

    async let agents: Void = TerminalAgents.shared.load(app, force: true)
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

  @ViewBuilder
  private func tabRow(
    _ window: RexSessions.Window, number: Int, session: RexSessions.Session, shown: String
  )
    -> some View
  {
    if window.panes.count > 1 {
      splitTabRow(window, number: number, session: session, shown: shown)
        .rexWindowMenu(window, in: session)
    } else {
      TerminalRow(Route.rexTerminal(session: session.id, block: shown)) {
        RexTabSummary(window: window, number: number, status: app.rex.status(of:))
      }
      .rexWindowMenu(window, in: session)
      .rexMoveActions(RexPaneDrag(session: session.id, block: shown), in: session)
      .rexPaneMovable(window.panes[0], name: window.name(number), in: session)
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

      RexPaneMap(window: window, current: shown, width: 44) { pane in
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
  var rexHost = false
  let sessions: Int
  let online: Bool
  let folded: Bool
  let fold: () -> Void

  var body: some View {
    GroupHeader(
      title: name, detail: rexHost ? "Rex host" : nil, count: sessions, counting: "sessions", closed: folded, fold: fold
    ) {
      InstanceBadge(name: name, icon: icon, color: color, size: 20).opacity(online ? 1 : 0.4)
    }
    .padding(.horizontal, 16)
    .padding(.top, 28)
  }
}

struct OtherRex: View {
  let name: String
  let reach: RexReach
  let collapsed: Set<String>
  let toggle: (String) -> Void
  let open: (String, String) -> Void

  var body: some View {
    switch reach {
    case .offline(let problem):
      TerminalCard(nil) { TerminalNote(problem) }
    case .noRex:
      TerminalCard(nil) { TerminalNote("Rex isn't running on \(name).") }
    case .sessions(let sessions) where sessions.isEmpty:
      TerminalCard(nil) { TerminalNote("No Rex sessions on \(name).") }
    case .sessions(let sessions):
      ForEach(sessions) { session in
        let expanded = !collapsed.contains(session.id)

        TerminalCard(nil) {
          RexSessionRow(session: session, expanded: expanded) { toggle(session.id) }

          if expanded {
            ForEach(Array(session.windows.enumerated()), id: \.element.id) { index, window in
              if let shown = window.shown { windowRows(window, number: index + 1, session: session.id, shown: shown) }
            }
          }
        }
      }
    }
  }

  @ViewBuilder
  private func windowRows(_ window: RexSessions.Window, number: Int, session: String, shown: String) -> some View {
    row(session, shown) { RexTabSummary(window: window, number: number, status: \.status) }

    if window.panes.count > 1 {
      ForEach(Array(window.panes.enumerated()), id: \.element.id) { index, pane in
        row(session, pane.id) { RexPaneLabel(pane: pane, number: index + 1, status: pane.status) }
          .accessibilityLabel(RexPaneLabel.spoken(pane, number: index + 1, status: pane.status))
      }
    }
  }

  private func row<Label: View>(_ session: String, _ block: String, @ViewBuilder label: () -> Label) -> some View {
    TerminalRow {
      open(session, block)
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
