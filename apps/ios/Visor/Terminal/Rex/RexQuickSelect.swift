import SwiftUI
import TerminalCore
import VisorKit

struct RexQuickSelect: View {
  @Environment(AppModel.self) private var app
  let workspace: RexWorkspace
  let member: LinkMember?
  @AppStorage(TerminalSettings.rexHostOrder) private var orderIDs = ""
  @State private var machines = RexMachines()
  @State private var page: RexPage?
  @State private var drag = RexListDrag()
  /// Read once on opening: picking or closing a pane swaps in a terminal that hasn't measured yet.
  @State private var phoneColumns: Int?

  init(workspace: RexWorkspace, member: LinkMember?) {
    self.workspace = workspace
    self.member = member
    _phoneColumns = State(initialValue: workspace.host?.session.columns)
  }

  var body: some View {
    let pages = decks.flatMap { deck in
      app.terminals.rexReorder.sorted(deck.list.sessions?.sessions ?? [], in: deck.key).map {
        RexPage(deck: deck, session: $0)
      }
    }

    TabView(selection: $page) {
      ForEach(pages) { page in
        RexDeckPage(
          deck: page.deck, session: page.session, workspace: workspace, drag: drag, phoneColumns: phoneColumns
        )
        .tag(Optional(page))
      }
    }
    .tabViewStyle(.page(indexDisplayMode: pages.count > 1 ? .always : .never))
    .overlay(alignment: .bottom) {
      if let page = pages.first(where: { $0 == page }) { capsule(page) }
    }
    .background { Palette.bg.ignoresSafeArea() }
    .sensoryFeedback(.impact(weight: .medium), trigger: drag.dragging) { _, now in now != nil }
    .sensoryFeedback(.success, trigger: drag.drops)
    .onAppear { page = pages.first { $0.deck.workspace != nil && $0.session.id == workspace.session } }
    .onChange(of: pages.map(\.id)) { _, ids in
      if let page, !ids.contains(page.id) { self.page = pages.first { $0.deck.workspace != nil } ?? pages.first }
    }
    .task { workspace.list.follow(workspace.client) }
    .task { await machines.loadOthers(app) }
    .onDisappear { workspace.list.stopFollowing() }
    // oxlint-disable-next-line visor/comments
    // Since iOS 27 a row's swipe actions work in any scroll view, and they take the sideways drag that turns the page.
    .rowSwipesDisabled()
  }

  private func capsule(_ page: RexPage) -> some View {
    let (deck, current) = (page.deck, page.session)
    let breakingOut = drag.dragging?.breaksOut(of: current) == true

    return Group {
      if breakingOut {
        Label("Drop here for its own tab", systemImage: "rectangle.portrait.and.arrow.right")
          .font(.subheadline.weight(.semibold))
          .foregroundStyle(Palette.accent)
      } else {
        HStack(spacing: 8) {
          if let badge = deck.badge { InstanceBadge(instance: badge, size: 20) }

          Text(current.name)
            .font(.headline)
            .foregroundStyle(Palette.text)
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(deck.badge.map { "\($0.name), \(current.name)" } ?? current.name)
      }
    }
    .padding(.horizontal, breakingOut ? 20 : 16)
    .padding(.vertical, breakingOut ? 12 : 8)
    .glassEffect(Palette.glass, in: .capsule)
    .contentShape(.contextMenuPreview, .capsule)
    .rexDropRow(.session(current), drag: drag, cornerRadius: 24, workspace: deck.workspace, on: deck.target)
    .rexSessionMenu(current, workspace: deck.workspace, on: deck.target)
    .padding(.bottom, 44)
    .animation(.snappy, value: breakingOut)
  }

  // oxlint-disable-next-line visor/comments
  // The terminal's own Visor always has its page, before the other Visors have loaded.
  private var decks: [RexDeck] {
    let own = RexDeck(
      key: member?.url ?? TerminalsView.shownList, badge: member, client: workspace.client, list: workspace.list,
      workspace: workspace)
    let decks = machines.hosts(app, order: orderIDs).compactMap { host -> RexDeck? in
      switch host {
      case .shown(let badge):
        guard member != nil, let client = app.client else {
          var shown = own
          shown.badge = badge

          return shown
        }

        return RexDeck(key: TerminalsView.shownList, badge: badge, client: client, list: app.terminals.rex)
      case .linked(let linked):
        guard linked.member.url != member?.url else { return own }
        guard let client = linked.client, let list = linked.list else { return nil }

        return RexDeck(
          key: linked.id, badge: linked.member, client: client, list: list,
          target: RexTarget(member: linked.member) { await list.load(client) })
      }
    }

    return decks.contains { $0.workspace != nil } ? decks : [own] + decks
  }
}

// oxlint-disable-next-line visor/comments
// One machine's sessions in the switcher, through that machine's Visor: its own workspace for the terminal's Visor,
// or a target for any other, so a drag or menu there acts on that Visor.
private struct RexDeck {
  let key: String
  var badge: LinkMember?
  let client: VisorClient
  let list: RexList
  var workspace: RexWorkspace?
  var target: RexTarget?

  func open(session: String, block: String, app: AppModel) {
    app.openRex(session: session, block: block, workspace: workspace, on: target)
  }
}

private struct RexPage: Identifiable, Hashable {
  let deck: RexDeck
  let session: RexSessions.Session

  var id: String { "\(deck.key) \(session.id)" }

  static func == (lhs: Self, rhs: Self) -> Bool { lhs.id == rhs.id }

  func hash(into hasher: inout Hasher) { hasher.combine(id) }
}

private struct RexDeckPage: View {
  let deck: RexDeck
  let session: RexSessions.Session
  let workspace: RexWorkspace
  let drag: RexListDrag
  let phoneColumns: Int?

  var body: some View {
    ScrollView {
      LazyVStack(spacing: 18) {
        ForEach(RexQuickSelect.rows(session)) { row in
          switch row {
          case .cards(let cards):
            HStack(alignment: .top, spacing: 14) {
              ForEach(cards, id: \.pane.id) { card in
                RexCard(
                  deck: deck, workspace: workspace, session: session.id, pane: card.pane, title: card.title,
                  drag: drag, phoneColumns: phoneColumns
                )
                .frame(maxWidth: .infinity)
                .contentShape(.contextMenuPreview, .rect(cornerRadius: 18))
                .rexPaneDraggable(
                  RexPaneDrag(session: session.id, block: card.pane.id), title: card.title, window: card.window,
                  session: session, drag: drag, workspace: deck.workspace, on: deck.target
                )
                .rexWindowMenu(card.window, in: session, workspace: deck.workspace, on: deck.target)
              }

              if cards.count == 1 { Color.clear.frame(maxWidth: .infinity) }
            }
          case .tab(let window, let number):
            RexTabGroup(
              deck: deck, workspace: workspace, session: session, window: window, number: number, drag: drag,
              phoneColumns: phoneColumns)
          }
        }
      }
      .padding(.horizontal, 16)
      .padding(.top, 12)
      .padding(.bottom, 100)
    }
    .task { if deck.workspace == nil { deck.list.follow(deck.client) } }
    .onDisappear { if deck.workspace == nil { deck.list.stopFollowing() } }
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
  @Environment(AppModel.self) private var app
  let deck: RexDeck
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
        RexPaneMap(
          window: window, list: deck.list,
          current: deck.workspace?.highlighted(in: window) ?? deck.list.highlighted(in: window), width: 28
        ) { pane in
          deck.open(session: session.id, block: pane.id, app: app)
        }
      }
      .padding(.horizontal, 4)
      .padding(.vertical, 2)
      .contentShape(.rect)
      .contentShape(.contextMenuPreview, .rect(cornerRadius: 10))
      .rexDropRow(
        .tab(window, session: session.id), drag: drag, cornerRadius: 12, workspace: deck.workspace, on: deck.target
      )
      .rexWindowMenu(window, in: session, workspace: deck.workspace, on: deck.target)
      .accessibilityElement(children: .contain)

      LazyVGrid(columns: [GridItem(spacing: 10), GridItem(spacing: 10)], spacing: 14) {
        ForEach(Array(window.panes.enumerated()), id: \.element.id) { index, pane in
          let title = pane.name(index + 1)

          RexCard(
            deck: deck, workspace: workspace, session: session.id, pane: pane, title: title, drag: drag,
            phoneColumns: phoneColumns
          )
          .contentShape(.contextMenuPreview, .rect(cornerRadius: 18))
          .rexPaneDraggable(
            RexPaneDrag(session: session.id, block: pane.id), title: title, window: window, session: session,
            drag: drag, workspace: deck.workspace, on: deck.target
          )
          .rexPaneMenu(pane, in: session, workspace: deck.workspace, on: deck.target)
        }
      }
    }
    .padding(10)
    .background(Palette.panel, in: .rect(cornerRadius: 22))
  }
}

private struct RexCard: View {
  @Environment(AppModel.self) private var app
  let deck: RexDeck
  let workspace: RexWorkspace
  let session: String
  let pane: RexSessions.Pane
  let title: String
  let drag: RexListDrag
  let phoneColumns: Int?

  var body: some View {
    let here = pane.id == deck.workspace?.block
    let status = deck.list.status(of: pane)

    Button {
      deck.open(session: session, block: pane.id, app: app)
    } label: {
      VStack(alignment: .leading, spacing: 8) {
        RexCardScreen(
          workspace: workspace, client: deck.client, session: session, block: pane.id, phoneColumns: phoneColumns
        )
        .aspectRatio(0.72, contentMode: .fit)
        .clipShape(.rect(cornerRadius: 18))
        .overlay {
          RoundedRectangle(cornerRadius: 18).stroke(here ? Palette.text : Palette.border, lineWidth: here ? 3 : 1)
        }
        .rexDropRow(
          .pane(pane, session: session), drag: drag, cornerRadius: 18, workspace: deck.workspace, on: deck.target)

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
  let workspace: RexWorkspace
  let client: VisorClient
  let session: String
  let block: String
  let phoneColumns: Int?
  @State private var terminal: Terminal?

  var body: some View {
    let palette = TerminalPalette.visor(ThemeStore.shared.theme)

    ZStack {
      Color(uiColor: palette.background.platformColor)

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

      guard let screen = try? await RexConnection.screen(client, session: session, block: block),
        let drawn = try? Terminal(columns: max(screen.columns, 1), rows: max(screen.rows, 1))
      else { return }

      drawn.setPalette(palette)
      drawn.write(Array(screen.vt.utf8))
      workspace.screens[block] = drawn
      terminal = drawn
    }
  }
}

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
