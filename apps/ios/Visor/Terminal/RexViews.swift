import SwiftUI
import VisorKit

/// A tab's panes drawn small, where they sit in the window, with the one on screen filled in and the
/// one Rex has focused outlined. A pane can be tapped when there's somewhere to go.
struct RexLayoutPreview: View {
  let window: RexSessions.Window
  var current: String?
  var pick: ((RexSessions.Pane) -> Void)?

  var body: some View {
    GeometryReader { geometry in
      ZStack(alignment: .topLeading) {
        ForEach(window.panes.sorted { !$0.floating && $1.floating }) { pane in
          let frame = Self.frame(pane, in: geometry.size)

          RoundedRectangle(cornerRadius: min(4, frame.height / 4))
            .fill(pane.id == current ? Palette.accent.opacity(0.45) : Palette.panelLight)
            .overlay {
              RoundedRectangle(cornerRadius: min(4, frame.height / 4))
                .stroke(pane.id == window.focused ? Palette.accent : Palette.border, lineWidth: 1)
            }
            .shadow(color: .black.opacity(pane.floating ? 0.35 : 0), radius: 3)
            .frame(width: frame.width, height: frame.height)
            .offset(x: frame.minX, y: frame.minY)
            .contentShape(.rect)
            .onTapGesture { pick?(pane) }
            .accessibilityElement()
            .accessibilityLabel(pane.label.isEmpty ? "Pane" : pane.label)
            .accessibilityAddTraits(pick == nil ? [] : .isButton)
            .accessibilityAddTraits(pane.id == current ? .isSelected : [])
        }
      }
    }
    .aspectRatio(1.6, contentMode: .fit)
  }

  // Each pane a hair inside its share, so neighbours read as separate.
  private static func frame(_ pane: RexSessions.Pane, in size: CGSize) -> CGRect {
    let rect = pane.rect.count == 4 ? pane.rect : [0, 0, 1, 1]

    return CGRect(
      x: rect[0] * size.width, y: rect[1] * size.height, width: rect[2] * size.width, height: rect[3] * size.height
    )
    .insetBy(dx: 1, dy: 1)
  }

  /// The preview as a small picture, for a menu's item.
  static func image(_ window: RexSessions.Window, current: String?) -> Image {
    let renderer = ImageRenderer(
      content: RexLayoutPreview(window: window, current: current).frame(width: 30, height: 19))

    renderer.scale = 3

    return renderer.uiImage.map { Image(uiImage: $0).renderingMode(.original) }
      ?? Image(systemName: "rectangle.split.2x1")
  }
}

/// The terminal's title: where it is in Rex, opening a menu of the session's tabs and their panes,
/// the other sessions, and the switcher with every session drawn out.
struct RexTitle: View {
  @Bindable var workspace: RexWorkspace

  var body: some View {
    Menu {
      if let current = workspace.current {
        Section(current.session.name) { tabs(current.session) }
      }

      let others = (workspace.rex?.sessions ?? []).filter { $0.id != workspace.session }

      if !others.isEmpty {
        Section("Sessions") {
          ForEach(others) { session in
            Menu {
              tabs(session)
            } label: {
              Label("\(session.name)", systemImage: "rectangle.stack")
              Text(session.windows.count == 1 ? "1 tab" : "\(session.windows.count) tabs")
            }
          }
        }
      }

      Section {
        Button("All sessions", systemImage: "square.grid.2x2") { workspace.switching = true }
        Button("New session", systemImage: "plus.rectangle.on.rectangle") { workspace.run(RexAction(.newSession)) }
      }
    } label: {
      HStack(spacing: 5) {
        Text(workspace.title).font(.subheadline.weight(.semibold)).lineLimit(1)
        Image(systemName: "chevron.down").font(.caption2.weight(.bold)).foregroundStyle(Palette.muted)
      }
      .foregroundStyle(Palette.text)
      .padding(.horizontal, 12)
      .padding(.vertical, 6)
      .contentShape(.capsule)
    }
    .accessibilityLabel("Rex: \(workspace.title)")
    .accessibilityHint("Shows the sessions, tabs and panes to switch to")
    .sheet(isPresented: $workspace.switching) { RexSwitcherSheet(workspace: workspace) }
  }

  @ViewBuilder
  private func tabs(_ session: RexSessions.Session) -> some View {
    ForEach(Array(session.windows.enumerated()), id: \.element.id) { index, window in
      Menu {
        ForEach(Array(window.panes.enumerated()), id: \.element.id) { number, pane in
          Button {
            workspace.show(session: session.id, block: pane.id)
          } label: {
            Label(
              pane.label.isEmpty ? "Pane \(number + 1)" : pane.label,
              systemImage: pane.id == workspace.block ? "checkmark" : pane.floating ? "macwindow" : "rectangle")
          }
        }
      } label: {
        Label {
          Text(window.label.isEmpty ? "Tab \(index + 1)" : "\(index + 1) · \(window.label)")
          Text(window.panes.count == 1 ? "1 pane" : "\(window.panes.count) panes")
        } icon: {
          RexLayoutPreview.image(window, current: workspace.block)
        }
      }
    }
  }
}

/// Every session and its tabs drawn out; tapping a pane in a picture puts it on screen.
struct RexSwitcherSheet: View {
  @Environment(\.dismiss) private var dismiss
  let workspace: RexWorkspace

  var body: some View {
    NavigationStack {
      List {
        ForEach(workspace.rex?.sessions ?? []) { session in
          Section {
            ForEach(Array(session.windows.enumerated()), id: \.element.id) { index, window in
              row(session, window, number: index + 1)
            }
          } header: {
            HStack {
              Text(session.name)

              if session.id == workspace.session {
                Text("Here").font(.caption2.weight(.semibold)).foregroundStyle(Palette.accent)
              }
            }
          }
          .listRowBackground(Palette.panel)
        }
      }
      .scrollContentBackground(.hidden)
      .background(Palette.bg)
      .navigationTitle("Rex")
      .navigationBarTitleDisplayMode(.inline)
      .refreshable { await workspace.load() }
      .toolbar {
        ToolbarItem(placement: .topBarLeading) {
          Button("New session", systemImage: "plus") {
            workspace.run(RexAction(.newSession))
            dismiss()
          }
        }
        ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() } }
      }
    }
    .presentationDetents([.medium, .large])
  }

  private func row(_ session: RexSessions.Session, _ window: RexSessions.Window, number: Int) -> some View {
    let here = window.panes.contains { $0.id == workspace.block }

    return HStack(spacing: 14) {
      RexLayoutPreview(window: window, current: workspace.block) { pane in
        workspace.show(session: session.id, block: pane.id)
        dismiss()
      }
      .frame(width: 112)

      VStack(alignment: .leading, spacing: 3) {
        Text(window.label.isEmpty ? "Tab \(number)" : "\(number) · \(window.label)")
          .font(.body.weight(.medium))
          .foregroundStyle(Palette.text)
        Text(window.panes.count == 1 ? "1 pane" : "\(window.panes.count) panes")
          .font(.caption)
          .foregroundStyle(Palette.muted)
      }

      Spacer()

      if here { Image(systemName: "checkmark").foregroundStyle(Palette.accent).font(.body.weight(.semibold)) }
    }
    .padding(.vertical, 4)
    .contentShape(.rect)
    .onTapGesture {
      if let block = window.focused ?? window.panes.first?.id {
        workspace.show(session: session.id, block: block)
        dismiss()
      }
    }
  }
}

/// The tab's panes as a strip under the title: tap a pane, or swipe the strip, to move between them.
struct RexPaneStrip: View {
  let workspace: RexWorkspace

  /// The strip's height and the gap above it, which the terminal leaves clear.
  static let room: CGFloat = 48

  var body: some View {
    if let current = workspace.current, current.window.panes.count > 1 {
      HStack(spacing: 8) {
        Button("Previous pane", systemImage: "chevron.left") { workspace.step(-1) }

        RexLayoutPreview(window: current.window, current: workspace.block) { pane in
          workspace.show(session: current.session.id, block: pane.id)
        }
        .frame(width: 46)

        Text("\(current.index + 1)/\(current.window.panes.count)")
          .font(.mono(12, weight: .semibold))
          .foregroundStyle(Palette.muted)
          .contentTransition(.numericText())

        Button("Next pane", systemImage: "chevron.right") { workspace.step(1) }
      }
      .labelStyle(.iconOnly)
      .font(.footnote.weight(.bold))
      .foregroundStyle(Palette.text)
      .buttonStyle(.plain)
      .padding(.horizontal, 12)
      .padding(.vertical, 6)
      .glassEffect(Palette.glass.interactive(), in: .capsule)
      .gesture(
        DragGesture(minimumDistance: 20).onEnded { drag in
          if drag.translation.width < -30 { workspace.step(1) }
          if drag.translation.width > 30 { workspace.step(-1) }
        }
      )
      .sensoryFeedback(.selection, trigger: workspace.block)
      .animation(.snappy, value: workspace.block)
      .accessibilityElement(children: .contain)
      .accessibilityLabel("Pane \(current.index + 1) of \(current.window.panes.count)")
    }
  }
}

/// The snippets panel's Rex group: tiles that do what the owner's Rex keys do, with those keys.
struct RexTiles: View {
  let workspace: RexWorkspace

  private struct Tile: Identifiable {
    let action: RexAction
    let title: String
    let symbol: String
    var destructive = false

    var id: String { action.keyName }
  }

  private var tiles: [Tile] {
    [
      Tile(action: RexAction(.splitRight), title: "split right", symbol: "rectangle.split.2x1"),
      Tile(action: RexAction(.splitDown), title: "split down", symbol: "rectangle.split.1x2"),
      Tile(action: RexAction(.zoom), title: "zoom", symbol: "arrow.up.left.and.arrow.down.right"),
      Tile(action: RexAction(.balance), title: "balance", symbol: "equal.square"),
      Tile(action: RexAction(.previousPane), title: "prev pane", symbol: "arrow.left.square"),
      Tile(action: RexAction(.nextPane), title: "next pane", symbol: "arrow.right.square"),
      Tile(action: RexAction(.close), title: "close pane", symbol: "xmark.square", destructive: true),
      Tile(action: RexAction(.newTab), title: "new tab", symbol: "plus.square.on.square"),
      Tile(action: RexAction(.previousTab), title: "prev tab", symbol: "chevron.left.square"),
      Tile(action: RexAction(.nextTab), title: "next tab", symbol: "chevron.right.square"),
      Tile(action: RexAction(.newSession), title: "new session", symbol: "rectangle.stack.badge.plus"),
    ]
      + (workspace.rex?.popups ?? []).map { name in
        Tile(action: RexAction(.popup, name: name), title: name, symbol: Self.popupSymbol(name))
      }
  }

  var body: some View {
    PanelGrid(items: tiles) { tile($0) }
    // The numbers go to a tab, as the owner's prefix and a number do.
    NumberRow(label: { "Tab \($0)" }, press: { workspace.run(RexAction(.goToTab, index: $0)) })
  }

  private func tile(_ tile: Tile) -> some View {
    let keys = workspace.keys(tile.action)
    let acting = workspace.acting == tile.action.action && tile.action.action != .popup

    return Button {
      workspace.run(tile.action)
    } label: {
      PanelTile(
        title: tile.title,
        keys: keys,
        tint: tile.destructive ? Palette.red : Palette.text,
        leading: AnyView(
          Group {
            if acting {
              ProgressView().controlSize(.small)
            } else {
              Image(systemName: tile.symbol).font(.system(size: 14, weight: .semibold))
                .foregroundStyle(tile.destructive ? Palette.red : Palette.accent)
            }
          })
      )
    }
    .buttonStyle(.plain)
    .disabled(workspace.acting != nil)
    .accessibilityLabel(tile.title)
    .accessibilityHint(keys.map { "Rex key \($0)" } ?? "")
  }

  private static func popupSymbol(_ name: String) -> String {
    switch name {
    case "lazygit": "arrow.triangle.branch"
    case "yazi": "folder"
    case "usage": "chart.bar"
    default: "macwindow"
    }
  }
}

extension RexWorkspace: TerminalChrome {
  var heading: some View { RexTitle(workspace: self) }

  @ViewBuilder var actions: some View {
    Button("All sessions", systemImage: "square.grid.2x2") { self.switching = true }
    Button("Reconnect", systemImage: "arrow.clockwise") { self.terminal.reconnect() }
  }

  var above: some View { RexPaneStrip(workspace: self) }
  var aboveRoom: CGFloat { (current?.window.panes.count ?? 0) > 1 ? RexPaneStrip.room : 0 }
  var tiles: RexTiles? { RexTiles(workspace: self) }
  var ended: String { "The pane closed" }
  var note: String? { failure }

  var agentHere: String? {
    current.map { "Beside \($0.window.panes[$0.index].label.isEmpty ? "this pane" : $0.window.panes[$0.index].label)" }
  }

  var pausesInBackground: Bool { true }

  func startAgent(_ agent: AgentCLI, in place: AgentPlace) {
    run(RexAction(.newAgent, agent: agent.id, place: place))
  }

  func terminalEnded() { paneEnded() }
}
