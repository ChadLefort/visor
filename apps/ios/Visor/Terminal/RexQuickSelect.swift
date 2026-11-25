import SwiftUI
import TerminalCore
import VisorKit

/// Every tab of every Rex session as a card showing its terminal, a page a session, to switch to.
struct RexQuickSelect: View {
  @Environment(AppModel.self) private var app
  let workspace: RexWorkspace
  @State private var page: String?

  var body: some View {
    let sessions = workspace.rex?.sessions ?? []

    TabView(selection: $page) {
      ForEach(sessions) { session in
        ScrollView {
          LazyVGrid(columns: [GridItem(spacing: 14), GridItem(spacing: 14)], spacing: 18) {
            ForEach(Array(session.windows.enumerated()), id: \.element.id) { index, window in
              // The tab the owner is in shows the pane they're on, which may not be its focused one.
              if let block = window.panes.contains(where: { $0.id == workspace.block }) ? workspace.block : window.shown
              {
                RexCard(
                  workspace: workspace, session: session, window: window, number: index + 1, block: block)
              }
            }
          }
          .padding(.horizontal, 16)
          .padding(.top, 12)
          .padding(.bottom, 100)
        }
        .tag(Optional(session.id))
      }
    }
    .tabViewStyle(.page(indexDisplayMode: sessions.count > 1 ? .always : .never))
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
    .onAppear { page = workspace.session }
    .task {
      if let client = app.client { app.rex.follow(client) }
    }
    .onDisappear { app.rex.stopFollowing() }
  }
}

private struct RexCard: View {
  @Environment(AppModel.self) private var app
  let workspace: RexWorkspace
  let session: RexSessions.Session
  let window: RexSessions.Window
  let number: Int
  let block: String

  var body: some View {
    let here = block == workspace.block
    let pane = window.panes.first { $0.id == block }
    let status = pane.map { app.rex.status(of: $0) }

    Button {
      workspace.show(session: session.id, block: block)
    } label: {
      VStack(alignment: .leading, spacing: 8) {
        RexCardScreen(session: session.id, block: block)
          .id(block)
          .aspectRatio(0.72, contentMode: .fit)
          .clipShape(.rect(cornerRadius: 18))
          .overlay {
            RoundedRectangle(cornerRadius: 18).stroke(here ? Palette.text : Palette.border, lineWidth: here ? 3 : 1)
          }

        HStack(spacing: 6) {
          RexProgramMark(program: pane?.program, size: 14)
          Text(window.name(number))
            .font(.subheadline.weight(.medium))
            .foregroundStyle(Palette.text)
            .lineLimit(1)
          if let status { RexStatusMark(status: status) }
        }
        .padding(.horizontal, 4)
      }
    }
    .buttonStyle(.plain)
    .accessibilityElement(children: .ignore)
    .accessibilityLabel([window.name(number), status?.label].compactMap { $0 }.joined(separator: ", "))
    .accessibilityAddTraits(here ? [.isButton, .isSelected] : .isButton)
  }
}

/// A tab's screen as it was when the grid opened, drawn small. It reads the end of the pane's output
/// rather than streaming it, since a stream starts with the whole scrollback and the one on screen
/// would lose the phone's size to a second stream.
private struct RexCardScreen: View {
  @Environment(AppModel.self) private var app
  let session: String
  let block: String
  @State private var terminal: Terminal?

  var body: some View {
    let palette = TerminalPalette.visor(ThemeStore.shared.theme)

    ZStack {
      Color(uiColor: palette.background.uiColor)

      if let terminal { TerminalThumbnail(terminal: terminal) }
    }
    .task {
      guard let client = app.client,
        let screen = try? await RexConnection.screen(client, session: session, block: block),
        let drawn = try? Terminal(columns: max(screen.columns, 1), rows: max(screen.rows, 1))
      else { return }

      drawn.setPalette(palette)
      drawn.write(Array(screen.vt.utf8))
      terminal = drawn
    }
  }
}

/// Draws the bottom of the screen at the pane's own size, and never asks for another.
private struct TerminalThumbnail: UIViewRepresentable {
  let terminal: Terminal

  func makeUIView(context: Context) -> TerminalCanvas {
    let canvas = TerminalCanvas()

    canvas.fixedGrid = true
    canvas.focusesOnAppear = false
    canvas.fontSize = 5
    canvas.isUserInteractionEnabled = false
    canvas.isAccessibilityElement = false
    canvas.terminal = terminal

    return canvas
  }

  func updateUIView(_ canvas: TerminalCanvas, context: Context) {}
}
