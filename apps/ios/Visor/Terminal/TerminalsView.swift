import SwiftUI
import VisorKit

/// The terminals the phone can open: a shell in Visor's home folder, and the terminals in the Rex
/// sessions on Visor's machine. Its sections are cards in a scroll view rather than a List, because a
/// List row's drop destination never hears a dragged pane on iOS.
struct TerminalsView: View {
  @Environment(AppModel.self) private var app
  @State private var drag = RexListDrag()

  var body: some View {
    ScrollView {
      LazyVStack(alignment: .leading, spacing: 0) {
        TerminalCard("Visor") {
          TerminalRow(Route.terminal("home")) {
            HStack(spacing: 12) {
              Image(systemName: "house").foregroundStyle(Palette.accent).frame(width: 24)

              VStack(alignment: .leading, spacing: 2) {
                Text("Home").font(.body.weight(.medium)).foregroundStyle(Palette.text)
                Text("A shell in your home folder").font(.caption).foregroundStyle(Palette.muted)
              }
            }
          }
          .visorShellMenu("home")
        }

        rex
      }
      .padding(.horizontal, 16)
      .padding(.bottom, 24)
    }
    .screenBackground()
    .sensoryFeedback(.impact(weight: .medium), trigger: drag.dragging) { _, now in now != nil }
    .sensoryFeedback(.success, trigger: drag.drops)
    .navigationTitle("Terminals")
    .toolbar { ToolbarItem(placement: .topBarTrailing) { NewTerminalMenu() } }
    .task { await load() }
    .refreshable { await load() }
  }

  @ViewBuilder
  private var rex: some View {
    if let rex = app.rex.sessions, rex.available, rex.sessions.isEmpty {
      TerminalCard("Rex") { TerminalNote("No Rex sessions yet. New starts one.") }
    } else if let rex = app.rex.sessions, rex.available {
      ForEach(rex.sessions) { session in
        TerminalCard(session.id == rex.sessions.first?.id ? "Rex" : nil) {
          sessionRow(session).rexSessionMenu(session).rexDropRow(.session(session), drag: drag)

          ForEach(Array(session.windows.enumerated()), id: \.element.id) { index, window in
            if let block = window.shown {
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
    } else if app.rex.sessions == nil && app.rex.failure == nil {
      TerminalCard("Rex") {
        ForEach(0..<3, id: \.self) { index in
          HStack(spacing: 12) {
            RoundedRectangle(cornerRadius: 5).fill(Palette.border).frame(width: 44, height: 30)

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
      TerminalCard("Rex") { TerminalNote(app.rex.failure ?? "Rex isn't running on Visor's machine.") }
    }
  }

  private func load() async {
    guard let client = app.client else { return }

    async let agents: Void = TerminalAgents.shared.load(app)

    await app.rex.load(client)
    await agents
  }

  /// A Rex session's own row, over its tabs: its name and how many tabs it has, opening the pane Rex
  /// shows in it. A session with no tab has nothing to open.
  @ViewBuilder
  private func sessionRow(_ session: RexSessions.Session) -> some View {
    let label = HStack(spacing: 12) {
      Image(systemName: "rectangle.stack").foregroundStyle(Palette.accent).frame(width: 24)

      VStack(alignment: .leading, spacing: 2) {
        Text(session.name).font(.body.weight(.semibold)).foregroundStyle(Palette.text)
        Text(
          drag.dragging?.session == session.id
            ? "Drop a pane here for a tab of its own"
            : session.windows.count == 1 ? "1 tab" : "\(session.windows.count) tabs"
        )
        .font(.caption)
        .foregroundStyle(Palette.muted)
      }
    }

    if let block = app.rex.sessions?.focused(in: session.id) {
      TerminalRow(Route.rexTerminal(session: session.id, block: block)) { label }
    } else {
      label.frame(maxWidth: .infinity, alignment: .leading).terminalRowSurface()
    }
  }

  /// A Rex tab's row, which a pane of its session can be dropped on. A tab with one pane can be
  /// dragged as that pane; one with more drags by its panes' rows.
  @ViewBuilder
  private func tabRow(
    _ window: RexSessions.Window, number: Int, session: RexSessions.Session, shown: String
  )
    -> some View
  {
    let row = TerminalRow(Route.rexTerminal(session: session.id, block: shown)) {
      tab(window, number: number)
    }
    .rexWindowMenu(window, in: session)
    .rexDropRow(.tab(window, session: session.id), drag: drag)

    if window.panes.count == 1 {
      row.rexPaneDraggable(
        RexPaneDrag(session: session.id, block: shown), title: window.name(number), window: window, session: session,
        drag: drag)
    } else {
      row
    }
  }

  /// One pane of a tab with several, under it, which opens that pane and drags onto another tab.
  private func paneRow(
    _ pane: RexSessions.Pane, number: Int, in window: RexSessions.Window, session: RexSessions.Session
  )
    -> some View
  {
    TerminalRow(Route.rexTerminal(session: session.id, block: pane.id)) {
      HStack(spacing: 10) {
        if pane.floating {
          Image(systemName: "macwindow").font(.footnote).foregroundStyle(Palette.muted).frame(width: 20)
        } else {
          RexProgramMark(program: pane.program).frame(width: 20)
        }
        Text(pane.name(number)).font(.subheadline).foregroundStyle(Palette.text)
      }
      .padding(.leading, 56)
    }
    .rexPaneDraggable(
      RexPaneDrag(session: session.id, block: pane.id), title: pane.name(number), window: window, session: session,
      drag: drag
    )
    .contextMenu { RexMoveItems(pane: RexPaneDrag(session: session.id, block: pane.id), session: session) }
    .accessibilityLabel("Pane \(pane.name(number))")
  }

  /// A Rex tab: its panes drawn small, its number and label, and how many panes it has.
  private func tab(_ window: RexSessions.Window, number: Int) -> some View {
    HStack(spacing: 12) {
      RexLayoutPreview(window: window).frame(width: 44)

      VStack(alignment: .leading, spacing: 2) {
        HStack(spacing: 6) {
          RexProgramMark(program: window.panes.first { $0.id == window.shown }?.program, size: 14)
          Text(window.name(number))
            .font(.body.weight(.medium))
            .foregroundStyle(Palette.text)
            .lineLimit(1)
        }
        Text(window.paneCount)
          .font(.caption)
          .foregroundStyle(Palette.muted)
      }
    }
  }
}

/// The corner radius of the list's cards, which a lifted row keeps.
let cardCorner: CGFloat = 22

/// A section of the terminal list: a heading over a rounded card of rows, with a line between rows.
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
            if row.id != rows.first?.id { Divider().overlay(Palette.border).padding(.leading, 56) }

            row
          }
        }
      }
      .background(Palette.panel)
      .clipShape(.rect(cornerRadius: cardCorner))
    }
    .padding(.top, title == nil ? 20 : 16)
  }
}

/// A row of the terminal list that opens a terminal, with the list's chevron.
private struct TerminalRow<Label: View>: View {
  let route: Route
  @ViewBuilder let label: Label

  init(_ route: Route, @ViewBuilder label: () -> Label) {
    self.route = route
    self.label = label()
  }

  var body: some View {
    NavigationLink(value: route) {
      HStack(spacing: 8) {
        label.frame(maxWidth: .infinity, alignment: .leading)
        Image(systemName: "chevron.right")
          .font(.footnote.weight(.semibold))
          .foregroundStyle(Palette.dim)
          .accessibilityHidden(true)
      }
    }
    .buttonStyle(TerminalRowStyle())
  }
}

private struct TerminalRowStyle: ButtonStyle {
  func makeBody(configuration: Configuration) -> some View {
    configuration.label.terminalRowSurface(pressed: configuration.isPressed)
  }
}

/// A line of text in a card, where its rows would be.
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
      .contentShape(.contextMenuPreview, .rect(cornerRadius: cardCorner))
      .contentShape(.dragPreview, .rect(cornerRadius: cardCorner))
  }
}
