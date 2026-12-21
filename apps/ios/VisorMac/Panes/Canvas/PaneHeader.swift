import SwiftUI
import VisorKit

struct PaneHeader: View {
  static let height = 38.0
  static let buttonsWidth = 5 * PaneHeaderButton.side + 4 * 2 + 8
  private static let subtitleRoom = 240.0
  private static let titleRoom = 48.0

  let model: PaneModel
  let focused: Bool
  let pointed: Bool
  @Environment(AppModel.self) private var app
  @FocusState private var keyed: Bool

  var body: some View {
    let store = PaneStore.shared
    let face = app.face(of: model)
    let shown = pointed || focused || keyed

    HStack(spacing: 8) {
      if app.poppable(model) {
        PaneHeaderButton(symbol: "chevron.left", label: "Back", key: nil) {
          model.navigation.paths[app.place(in: model)]?.removeLast()
        }
        .padding(.leading, -6)
      }

      mark(face)

      Text(face.title)
        .font(.system(size: 13, weight: .semibold))
        .foregroundStyle(focused ? Palette.text : Palette.muted)
        .frame(minWidth: Self.titleRoom, alignment: .leading)

      if let subtitle = face.subtitle, !subtitle.isEmpty {
        Text(subtitle)
          .font(.system(size: 12))
          .foregroundStyle(Palette.dim)
          .truncationMode(face.subtitleKeeps)
          .frame(maxWidth: Self.subtitleRoom, alignment: .leading)
          .layoutPriority(1)
      }

      if case .terminal(let terminal) = model.showing { RexStatusMark(status: terminal.status) }

      Spacer(minLength: 0)
    }
    .lineLimit(1)
    .padding(.leading, 14)
    .padding(.trailing, shown ? Self.buttonsWidth : 8)
    .frame(height: Self.height)
    .contentShape(Rectangle())
    .onTapGesture(count: 2) { store.toggleMaximized(model.id) }
    .gesture(
      DragGesture(minimumDistance: 8)
        .onChanged { _ in PaneDrag.shared.carry(PaneDragItem(pane: model.id, title: face.title, icon: face.icon)) }
        .onEnded { _ in PaneDrag.shared.release() }
    )
    .overlay(alignment: .trailing) {
      buttons(store).opacity(shown ? 1 : 0).focused($keyed).padding(.trailing, 8)
    }
    .contextMenu { PaneMenu(pane: model.id) }
    .overlay(alignment: .bottom) { Palette.text.opacity(0.06).frame(height: 1) }
    .animation(DeskMotion.hover, value: shown)
    .accessibilityElement(children: .contain)
    .accessibilityLabel(face.title)
  }

  @ViewBuilder
  private func mark(_ face: PaneFace) -> some View {
    if let ticket = face.ticket, ticket.status == .running || ticket.question != nil {
      StatusIcon(ticket: ticket).font(.system(size: 13)).frame(width: 16, height: 16)
    } else {
      face.icon
        .resizable()
        .scaledToFit()
        .fontWeight(.medium)
        .foregroundStyle(focused ? Palette.accent : Palette.dim)
        .frame(width: 15, height: 14)
        .accessibilityHidden(true)
    }
  }

  private func buttons(_ store: PaneStore) -> some View {
    let maximized = store.shown.maximized == model.id

    return HStack(spacing: 2) {
      PaneHeaderButton(symbol: "rectangle.split.2x1", label: "Split right", key: "panes.split-right") {
        store.split(.right, from: model.id)
      }
      .disabled(!store.canSplit(.right, from: model.id))

      PaneHeaderButton(symbol: "rectangle.split.1x2", label: "Split down", key: "panes.split-down") {
        store.split(.down, from: model.id)
      }
      .disabled(!store.canSplit(.down, from: model.id))

      PaneHeaderButton(
        symbol: maximized ? "arrow.down.right.and.arrow.up.left" : "arrow.up.left.and.arrow.down.right",
        label: maximized ? "Restore" : "Maximize", key: "panes.maximize"
      ) {
        store.toggleMaximized(model.id)
      }
      .disabled(store.shown.panes.count == 1)

      PaneHeaderButton(symbol: "macwindow.on.rectangle", label: "Move to its own window", key: "panes.float") {
        PaneWindows.shared.float(model.id)
      }
      .disabled(!PaneWindows.shared.room)

      PaneHeaderButton(symbol: "xmark", label: "Close", key: "panes.close") { store.close(model.id) }
        .asksBeforeEndingProgram(at: model.id)
    }
  }
}

extension AppModel {
  func place(in pane: PaneModel) -> Place { pane.navigation.shown(among: tabs) }

  func pages(in pane: PaneModel) -> [Route] { pane.navigation.paths[place(in: pane)] ?? [] }

  // oxlint-disable-next-line visor/comments -- the sidebar opens a conversation as the only page over its place
  /// A conversation opened from the sidebar sits alone over its place, with no way back, as in the one-page window.
  func poppable(_ pane: PaneModel) -> Bool {
    let pages = pages(in: pane)

    if pages.count == 1, case .conversation = pages[0] { return false }

    return pane.isPage && !pages.isEmpty
  }
}

struct PaneHeaderButton: View {
  static let side = 26.0

  let symbol: String
  let label: String
  let key: String?
  let run: () -> Void
  @State private var hovered = false
  @Environment(\.isEnabled) private var enabled

  var body: some View {
    let shape = RoundedRectangle(cornerRadius: 7, style: .continuous)
    let tip = [label, key.flatMap { Keyboard.shared.preferences.keys.labels($0).first }].compactMap(\.self)
      .joined(separator: " ")

    Button(action: run) {
      Image(systemName: symbol)
        .font(.system(size: 13, weight: .medium))
        .foregroundStyle(hovered && enabled ? Palette.text : Palette.dim)
        .opacity(enabled ? 1 : 0.4)
        .frame(width: Self.side, height: Self.side)
        .background(Palette.text.opacity(hovered && enabled ? 0.06 : 0), in: shape)
        .contentShape(shape)
    }
    .buttonStyle(.plain)
    .onHover { hovered = $0 }
    .animation(DeskMotion.hover, value: hovered)
    .help(tip)
    .accessibilityLabel(tip)
  }
}

struct PaneMenu: View {
  let pane: PaneID

  var body: some View {
    let store = PaneStore.shared
    let alone = store.shown.panes.count == 1
    let others = store.workspaces.filter { $0.id != store.shownID }

    Button("Split Right") { store.split(.right, from: pane) }.disabled(!store.canSplit(.right, from: pane))

    Button("Split Down") { store.split(.down, from: pane) }.disabled(!store.canSplit(.down, from: pane))

    Button(store.shown.maximized == pane ? "Restore" : "Maximize") { store.toggleMaximized(pane) }.disabled(alone)

    Button("Move to Own Window") { PaneWindows.shared.float(pane) }.disabled(!PaneWindows.shared.room)

    Menu("Move to Workspace") {
      ForEach(others) { workspace in
        Button(workspace.name) { store.move(pane, toWorkspace: workspace.id) }
      }
    }
    .disabled(alone || others.isEmpty)

    Divider()

    Button("Close Pane") { store.close(pane) }

    Button("Close Other Panes") { store.closeOthers(pane) }.disabled(alone)
  }
}
