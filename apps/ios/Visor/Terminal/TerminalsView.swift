import SwiftUI
import VisorKit

/// The terminals the phone can open: a shell in Visor's home folder, and the terminals in the Rex
/// sessions on Visor's machine.
struct TerminalsView: View {
  @Environment(AppModel.self) private var app
  @State private var drag = RexListDrag()

  var body: some View {
    List {
      Section("Visor") {
        NavigationLink(value: Route.terminal("home")) {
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
      .listRowBackground(Palette.panel)

      if let rex = app.rex.sessions, rex.available, rex.sessions.isEmpty {
        Section("Rex") {
          Text("No Rex sessions yet. New starts one.").font(.subheadline).foregroundStyle(Palette.muted)
        }
        .listRowBackground(Palette.panel)
      } else if let rex = app.rex.sessions, rex.available {
        ForEach(rex.sessions) { session in
          Section {
            sessionRow(session).rexSessionMenu(session).rexBreakOutDrop(session, drag: drag)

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
          } header: {
            if session.id == rex.sessions.first?.id { Text("Rex") }
          }
          .listRowBackground(Palette.panel)
        }
      } else if app.rex.sessions == nil && app.rex.failure == nil {
        Section("Rex") {
          ForEach(0..<3, id: \.self) { index in
            HStack(spacing: 12) {
              RoundedRectangle(cornerRadius: 5).fill(Palette.border).frame(width: 44, height: 30)

              VStack(alignment: .leading, spacing: 2) {
                Text("Tab \(index + 1) · build").font(.body.weight(.medium))
                Text("2 panes").font(.caption)
              }
            }
            .ghostRow(index, label: "Loading Rex's terminals")
          }
        }
        .listRowBackground(Palette.panel)
      } else {
        Section("Rex") {
          Text(app.rex.failure ?? "Rex isn't running on Visor's machine.").font(.subheadline).foregroundStyle(
            Palette.muted)
        }
        .listRowBackground(Palette.panel)
      }
    }
    .listScreen()
    .sensoryFeedback(.impact(weight: .medium), trigger: drag.dragging) { _, now in now != nil }
    .sensoryFeedback(.success, trigger: drag.drops)
    .navigationTitle("Terminals")
    .toolbar { ToolbarItem(placement: .topBarTrailing) { NewTerminalMenu() } }
    .task { await load() }
    .refreshable { await load() }
  }

  private func load() async {
    guard let client = app.client else { return }

    await app.rex.load(client)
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
      NavigationLink(value: Route.rexTerminal(session: session.id, block: block)) { label }
    } else {
      label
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
    let row = NavigationLink(value: Route.rexTerminal(session: session.id, block: shown)) {
      tab(window, number: number)
    }
    .rexWindowMenu(window, in: session)
    .rexTabDrop(window, in: session.id, drag: drag)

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
    NavigationLink(value: Route.rexTerminal(session: session.id, block: pane.id)) {
      HStack(spacing: 10) {
        Image(systemName: pane.floating ? "macwindow" : "rectangle")
          .font(.footnote)
          .foregroundStyle(Palette.muted)
          .frame(width: 20)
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
        Text(window.name(number))
          .font(.body.weight(.medium))
          .foregroundStyle(Palette.text)
        Text(window.paneCount)
          .font(.caption)
          .foregroundStyle(Palette.muted)
      }
    }
  }
}
