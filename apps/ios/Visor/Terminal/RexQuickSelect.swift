import SwiftUI
import TerminalCore
import VisorKit

/// Every tab of every Rex session as a card showing its terminal, a page a session, to switch to.
struct RexQuickSelect: View {
  @Environment(AppModel.self) private var app
  let workspace: RexWorkspace
  @State private var page: String?
  @State private var shown = false

  var body: some View {
    let sessions = workspace.rex?.sessions ?? []

    TabView(selection: $page) {
      ForEach(sessions) { session in
        ScrollView {
          LazyVStack(spacing: 18) {
            ForEach(Self.rows(session)) { row in
              switch row {
              case .cards(let cards):
                HStack(alignment: .top, spacing: 14) {
                  ForEach(cards, id: \.pane.id) { card in
                    RexCard(workspace: workspace, session: session.id, pane: card.pane, title: card.title)
                      .frame(maxWidth: .infinity)
                  }

                  if cards.count == 1 { Color.clear.frame(maxWidth: .infinity) }
                }
              case .tab(let window, let number):
                RexTabGroup(workspace: workspace, session: session.id, window: window, number: number)
              }
            }
          }
          .padding(.horizontal, 16)
          .padding(.top, 12)
          .padding(.bottom, 100)
        }
        // The bar's edge band would flash in as the grid comes up over the terminal.
        .scrollEdgeEffectHidden(true, for: .top)
        .tag(Optional(session.id))
      }
    }
    .tabViewStyle(.page(indexDisplayMode: sessions.count > 1 ? .always : .never))
    .scaleEffect(shown ? 1 : 1.06)
    .overlay(alignment: .bottom) {
      if let name = sessions.first(where: { $0.id == page })?.name {
        Text(name)
          .font(.headline)
          .foregroundStyle(Palette.text)
          .padding(.horizontal, 16)
          .padding(.vertical, 8)
          .glassEffect(Palette.glass, in: .capsule)
          .padding(.bottom, 44)
      }
    }
    .background { Palette.bg.ignoresSafeArea() }
    .onAppear {
      page = workspace.session
      withAnimation(.snappy(duration: 0.25)) { shown = true }
    }
    .task {
      if let client = app.client { app.rex.follow(client) }
    }
    .onDisappear { app.rex.stopFollowing() }
  }
}

extension RexQuickSelect {
  /// A row of the grid: one-pane tabs two to a row, and a tab of several panes on a row of its own.
  enum Row: Identifiable {
    case cards([(pane: RexSessions.Pane, title: String)])
    case tab(RexSessions.Window, number: Int)

    var id: String {
      switch self {
      case .cards(let cards): cards.map(\.pane.id).joined(separator: " ")
      case .tab(let window, _): window.id
      }
    }
  }

  static func rows(_ session: RexSessions.Session) -> [Row] {
    var rows: [Row] = []
    var waiting: [(pane: RexSessions.Pane, title: String)] = []

    for (index, window) in session.windows.enumerated() {
      guard window.panes.count == 1, let pane = window.panes.first else {
        if !waiting.isEmpty { rows.append(.cards(waiting)) }

        waiting = []
        rows.append(.tab(window, number: index + 1))

        continue
      }

      waiting.append((pane, window.name(index + 1)))

      if waiting.count == 2 {
        rows.append(.cards(waiting))
        waiting = []
      }
    }

    if !waiting.isEmpty { rows.append(.cards(waiting)) }

    return rows
  }
}

/// A tab's panes together under its name, each its own card.
private struct RexTabGroup: View {
  let workspace: RexWorkspace
  let session: String
  let window: RexSessions.Window
  let number: Int

  var body: some View {
    VStack(alignment: .leading, spacing: 10) {
      HStack(spacing: 8) {
        RexLayoutPreview(window: window, current: workspace.block).frame(width: 24)
        Text(window.name(number)).font(.subheadline.weight(.semibold)).foregroundStyle(Palette.text).lineLimit(1)
        Spacer(minLength: 8)
        Text(window.paneCount).font(.caption).foregroundStyle(Palette.dim)
      }
      .accessibilityElement(children: .combine)

      LazyVGrid(columns: [GridItem(spacing: 10), GridItem(spacing: 10)], spacing: 14) {
        ForEach(Array(window.panes.enumerated()), id: \.element.id) { index, pane in
          RexCard(workspace: workspace, session: session, pane: pane, title: pane.name(index + 1))
        }
      }
    }
    .padding(10)
    .background(Palette.panel, in: .rect(cornerRadius: 22))
  }
}

private struct RexCard: View {
  @Environment(AppModel.self) private var app
  let workspace: RexWorkspace
  let session: String
  let pane: RexSessions.Pane
  let title: String

  var body: some View {
    let here = pane.id == workspace.block
    let status = app.rex.status(of: pane)

    Button {
      workspace.show(session: session, block: pane.id)
    } label: {
      VStack(alignment: .leading, spacing: 8) {
        RexCardScreen(workspace: workspace, session: session, block: pane.id)
          .aspectRatio(0.72, contentMode: .fit)
          .clipShape(.rect(cornerRadius: 18))
          .overlay {
            RoundedRectangle(cornerRadius: 18).stroke(here ? Palette.text : Palette.border, lineWidth: here ? 3 : 1)
          }

        HStack(spacing: 6) {
          RexProgramMark(program: pane.program, size: 14)
          Text(title)
            .font(.subheadline.weight(.medium))
            .foregroundStyle(Palette.text)
            .lineLimit(1)
          RexStatusMark(status: status)
        }
        .padding(.horizontal, 4)
      }
    }
    .buttonStyle(.plain)
    .accessibilityElement(children: .ignore)
    .accessibilityLabel([title, status.label].compactMap { $0 }.joined(separator: ", "))
    .accessibilityAddTraits(here ? [.isButton, .isSelected] : .isButton)
  }
}

/// A pane's screen as it was when the grid opened, drawn small. It reads the end of the pane's output
/// rather than streaming it, since a stream starts with the whole scrollback and the one on screen
/// would lose the phone's size to a second stream.
private struct RexCardScreen: View {
  @Environment(AppModel.self) private var app
  let workspace: RexWorkspace
  let session: String
  let block: String
  @State private var terminal: Terminal?

  var body: some View {
    let palette = TerminalPalette.visor(ThemeStore.shared.theme)

    ZStack {
      Color(uiColor: palette.background.uiColor)

      if let terminal { TerminalThumbnail(terminal: terminal).padding(8) }
    }
    .task {
      // The pane on screen already has its terminal here, so its card needn't wait for Visor.
      if block == workspace.block, let live = workspace.host?.session.terminal {
        terminal = live

        return
      }

      terminal = terminal ?? workspace.screens[block]

      guard let client = app.client,
        let screen = try? await RexConnection.screen(client, session: session, block: block),
        let drawn = try? Terminal(columns: max(screen.columns, 1), rows: max(screen.rows, 1))
      else { return }

      drawn.setPalette(palette)
      drawn.write(Array(screen.vt.utf8))
      workspace.screens[block] = drawn
      terminal = drawn
    }
  }
}

/// Draws the whole screen at the pane's own size, and never asks for another.
private struct TerminalThumbnail: UIViewRepresentable {
  let terminal: Terminal

  func makeUIView(context: Context) -> TerminalCanvas {
    let canvas = TerminalCanvas()

    canvas.fixedGrid = true
    canvas.fitsScreen = true
    canvas.focusesOnAppear = false
    canvas.isUserInteractionEnabled = false
    canvas.isAccessibilityElement = false
    canvas.terminal = terminal

    return canvas
  }

  func updateUIView(_ canvas: TerminalCanvas, context: Context) {
    guard canvas.terminal !== terminal else { return }

    canvas.terminal = terminal
    canvas.setNeedsLayout()
  }
}
