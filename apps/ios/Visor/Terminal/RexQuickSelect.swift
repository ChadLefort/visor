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
          LazyVGrid(columns: [GridItem(spacing: 14), GridItem(spacing: 14)], spacing: 18) {
            ForEach(Array(session.windows.enumerated()), id: \.element.id) { index, window in
              ForEach(Array(window.panes.enumerated()), id: \.element.id) { number, pane in
                RexCard(
                  workspace: workspace, session: session.id, pane: pane,
                  title: window.panes.count == 1 ? window.name(index + 1) : pane.name(number + 1))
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
