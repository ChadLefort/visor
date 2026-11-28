import SwiftUI
import TerminalCore
import VisorKit

struct RexQuickSelect: View {
  @Environment(AppModel.self) private var app
  let workspace: RexWorkspace
  @State private var page: String?
  @State private var drag = RexListDrag()
  /// Read once on opening: picking or closing a pane swaps in a terminal that hasn't measured yet.
  @State private var phoneColumns: Int?

  init(workspace: RexWorkspace) {
    self.workspace = workspace
    _phoneColumns = State(initialValue: workspace.host?.session.columns)
  }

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
                    RexCard(
                      workspace: workspace, session: session.id, pane: card.pane, title: card.title, drag: drag,
                      phoneColumns: phoneColumns
                    )
                    .frame(maxWidth: .infinity)
                    .contentShape(.contextMenuPreview, .rect(cornerRadius: 18))
                    .rexPaneDraggable(
                      RexPaneDrag(session: session.id, block: card.pane.id), title: card.title, window: card.window,
                      session: session, drag: drag, workspace: workspace
                    )
                    .rexWindowMenu(card.window, in: session, workspace: workspace)
                  }

                  if cards.count == 1 { Color.clear.frame(maxWidth: .infinity) }
                }
              case .tab(let window, let number):
                RexTabGroup(
                  workspace: workspace, session: session, window: window, number: number, drag: drag,
                  phoneColumns: phoneColumns)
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
      if let current = sessions.first(where: { $0.id == page }) {
        let breakingOut = drag.dragging?.breaksOut(of: current) == true

        Group {
          if breakingOut {
            Label("Drop here for its own tab", systemImage: "rectangle.portrait.and.arrow.right")
              .font(.subheadline.weight(.semibold))
              .foregroundStyle(Palette.accent)
          } else {
            Text(current.name)
              .font(.headline)
              .foregroundStyle(Palette.text)
          }
        }
        .padding(.horizontal, breakingOut ? 20 : 16)
        .padding(.vertical, breakingOut ? 12 : 8)
        .glassEffect(Palette.glass, in: .capsule)
        .contentShape(.contextMenuPreview, .capsule)
        .rexDropRow(.session(current), drag: drag, cornerRadius: 24, workspace: workspace)
        .rexSessionMenu(current, workspace: workspace)
        .padding(.bottom, 44)
        .animation(.snappy, value: breakingOut)
      }
    }
    .background { Palette.bg.ignoresSafeArea() }
    .sensoryFeedback(.impact(weight: .medium), trigger: drag.dragging) { _, now in now != nil }
    .sensoryFeedback(.success, trigger: drag.drops)
    .onAppear { page = workspace.session }
    .onChange(of: sessions.map(\.id)) { _, ids in
      if let page, !ids.contains(page) { self.page = ids.first }
    }
    .task {
      if let client = app.client { app.rex.follow(client) }
    }
    .onDisappear { app.rex.stopFollowing() }
  }
}

extension RexQuickSelect {
  enum Row: Identifiable {
    case cards([(window: RexSessions.Window, pane: RexSessions.Pane, title: String)])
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
    var waiting: [(window: RexSessions.Window, pane: RexSessions.Pane, title: String)] = []

    for (index, window) in session.windows.enumerated() {
      guard window.panes.count == 1, let pane = window.panes.first else {
        if !waiting.isEmpty { rows.append(.cards(waiting)) }

        waiting = []
        rows.append(.tab(window, number: index + 1))

        continue
      }

      waiting.append((window, pane, window.name(index + 1)))

      if waiting.count == 2 {
        rows.append(.cards(waiting))
        waiting = []
      }
    }

    if !waiting.isEmpty { rows.append(.cards(waiting)) }

    return rows
  }
}

private struct RexTabGroup: View {
  let workspace: RexWorkspace
  let session: RexSessions.Session
  let window: RexSessions.Window
  let number: Int
  let drag: RexListDrag
  let phoneColumns: Int?

  var body: some View {
    VStack(alignment: .leading, spacing: 10) {
      HStack(spacing: 8) {
        Text(window.name(number)).font(.subheadline.weight(.semibold)).foregroundStyle(Palette.text).lineLimit(1)
        Spacer(minLength: 8)
        Text(window.paneCount).font(.caption).foregroundStyle(Palette.dim)
        RexLayoutPreview(window: window, current: workspace.highlighted(in: window)) { pane in
          workspace.show(session: session.id, block: pane.id)
        }
        .frame(width: 28)
      }
      .padding(.horizontal, 4)
      .padding(.vertical, 2)
      .contentShape(.rect)
      .contentShape(.contextMenuPreview, .rect(cornerRadius: 10))
      .rexDropRow(.tab(window, session: session.id), drag: drag, cornerRadius: 12, workspace: workspace)
      .rexWindowMenu(window, in: session, workspace: workspace)
      .accessibilityElement(children: .contain)

      LazyVGrid(columns: [GridItem(spacing: 10), GridItem(spacing: 10)], spacing: 14) {
        ForEach(Array(window.panes.enumerated()), id: \.element.id) { index, pane in
          let title = pane.name(index + 1)

          RexCard(
            workspace: workspace, session: session.id, pane: pane, title: title, drag: drag, phoneColumns: phoneColumns
          )
          .contentShape(.contextMenuPreview, .rect(cornerRadius: 18))
          .rexPaneDraggable(
            RexPaneDrag(session: session.id, block: pane.id), title: title, window: window, session: session,
            drag: drag, workspace: workspace
          )
          .rexPaneMenu(pane, in: session, workspace: workspace)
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
  let drag: RexListDrag
  let phoneColumns: Int?

  var body: some View {
    let here = pane.id == workspace.block
    let status = app.rex.status(of: pane)

    Button {
      workspace.show(session: session, block: pane.id)
    } label: {
      VStack(alignment: .leading, spacing: 8) {
        RexCardScreen(workspace: workspace, session: session, block: pane.id, phoneColumns: phoneColumns)
          .aspectRatio(0.72, contentMode: .fit)
          .clipShape(.rect(cornerRadius: 18))
          .overlay {
            RoundedRectangle(cornerRadius: 18).stroke(here ? Palette.text : Palette.border, lineWidth: here ? 3 : 1)
          }
          .rexDropRow(.pane(pane, session: session), drag: drag, cornerRadius: 18, workspace: workspace)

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

/// Reads a static screen snapshot rather than streaming so we don't steal the active pane's phone size.
private struct RexCardScreen: View {
  @Environment(AppModel.self) private var app
  let workspace: RexWorkspace
  let session: String
  let block: String
  let phoneColumns: Int?
  @State private var terminal: Terminal?

  var body: some View {
    let palette = TerminalPalette.visor(ThemeStore.shared.theme)

    ZStack {
      Color(uiColor: palette.background.uiColor)

      if let terminal {
        TerminalThumbnail(terminal: terminal, phoneColumns: phoneColumns).padding(8)
      }
    }
    .task {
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

/// The pane as this phone's terminal shows it, at the phone's columns and text size.
private struct TerminalThumbnail: UIViewRepresentable {
  let terminal: Terminal
  let phoneColumns: Int?
  @AppStorage(TerminalSettings.fontSize) private var fontSize = TerminalSettings.defaultFontSize

  func makeUIView(context: Context) -> TerminalCanvas {
    let canvas = TerminalCanvas()

    canvas.preview = TerminalCanvas.Preview(phoneColumns: phoneColumns)
    canvas.fontSize = fontSize
    canvas.focusesOnAppear = false
    canvas.isUserInteractionEnabled = false
    canvas.isAccessibilityElement = false
    canvas.terminal = terminal

    return canvas
  }

  func updateUIView(_ canvas: TerminalCanvas, context: Context) {
    canvas.preview = TerminalCanvas.Preview(phoneColumns: phoneColumns)
    canvas.fontSize = fontSize

    if canvas.terminal !== terminal { canvas.terminal = terminal }

    canvas.setNeedsDisplay()
  }
}
