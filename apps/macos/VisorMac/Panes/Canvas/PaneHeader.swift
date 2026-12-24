import AppKit
import SwiftUI
import VisorKit

struct PaneHeader: View {
  static let height = 38.0
  static let buttonsWidth = 6 * PaneHeaderButton.side + 5 * 2 + 8
  @MainActor private static let titleFont = NSFont.systemFont(ofSize: 13, weight: .semibold)
  @MainActor private static let subtitleFont = NSFont.systemFont(ofSize: 12)

  let model: PaneModel
  let focused: Bool
  let pointed: Bool
  @Environment(AppModel.self) private var app
  @Environment(PaneStore.self) private var store
  @State private var fit = HeaderFit()
  @FocusState private var keyed: Bool
  @GestureState private var dragging = false

  var body: some View {
    #if DEBUG
      let _ = HitchMeter.body("PaneHeader")
    #endif
    let face = app.face(of: model)
    let shown = pointed || focused || keyed
    let layout = fit

    HStack(spacing: 8) {
      if app.poppable(model) {
        PaneHeaderButton(symbol: "chevron.left", label: "Back", key: nil) { app.pop(model) }
          .padding(.leading, -6)
      }

      mark(face)

      Text(face.title)
        .font(.system(size: 13, weight: .semibold))
        .foregroundStyle(focused ? Palette.text : Palette.muted)
        .layoutPriority(layout.preferSubtitle ? 0.5 : 1)

      if let crumb = face.crumb {
        Text("›").font(.system(size: 13)).foregroundStyle(Palette.dim)

        Text(crumb)
          .font(.system(size: 13, weight: .medium))
          .foregroundStyle(Palette.muted)
          .layoutPriority(layout.preferSubtitle ? 0.5 : 0.9)
      }

      if layout.showSubtitle, let subtitle = face.subtitle {
        Text(subtitle)
          .font(.system(size: 12))
          .foregroundStyle(Palette.dim)
          .truncationMode(face.subtitleKeeps)
          .layoutPriority(layout.preferSubtitle ? 1 : 0)
      }

      if let status = terminalStatus { RexStatusMark(status: status) }

      if let terminal = model.loneTerminal { TerminalChatSwitch(terminal: terminal) }

      if let conversation = model.linkedConversation {
        LinkedConversationChip(conversation: conversation, pane: model.id)
      }

      Spacer(minLength: 0)
    }
    .lineLimit(1)
    .padding(.leading, 14)
    .padding(.trailing, shown ? Self.buttonsWidth + 8 : 8)
    .frame(height: Self.height)
    .contentShape(Rectangle())
    .onTapGesture(count: 2) { store.toggleMaximized(model.id) }
    .gesture(
      DragGesture(minimumDistance: 6)
        .updating($dragging) { _, state, _ in state = true }
        .onChanged { _ in PaneDrag.shared.carry(PaneDragItem(pane: model.id, title: face.title, icon: face.icon)) }
        .onEnded { _ in PaneDrag.shared.release() }
    )
    .onChange(of: dragging) {
      let drag = PaneDrag.shared

      if !dragging, drag.item?.pane == model.id || drag.isCancelled { drag.abort() }
    }
    .overlay(alignment: .trailing) {
      PaneHeaderButtons(pane: model.id, shown: shown).opacity(shown ? 1 : 0).focused($keyed).padding(.trailing, 8)
        .animation(shown ? DeskMotion.hover : nil, value: shown)
    }
    .contextMenu { PaneMenu(pane: model.id) }
    .overlay(alignment: .bottom) { Palette.text.opacity(0.06).frame(height: 1) }
    .accessibilityElement(children: .contain)
    .accessibilityLabel(face.title)
    .onGeometryChange(for: HeaderFit.self) { [room = headerRoom(face: face, shown: shown)] in
      room?.fit(in: $0.size.width) ?? HeaderFit()
    } action: {
      fit = $0
    }
  }

  private var terminalStatus: RexStatus? {
    switch model.showing {
    case .terminal(let terminal): terminal.status
    case .rex(let rex): rex.status
    default: nil
    }
  }

  private func headerRoom(face: PaneFace, shown: Bool) -> HeaderRoom? {
    guard let subtitle = face.subtitle, !subtitle.isEmpty else { return nil }

    let buttons = shown ? Self.buttonsWidth + 8 : 8
    let back = app.poppable(model) ? 28.0 : 0
    let mark: Double = terminalStatus != nil ? 18 : 0
    let chat: Double = model.loneTerminal?.harness != nil ? PaneHeaderButton.side + 8 : 0
    let chip: Double = model.linkedConversation != nil ? 116 : 0
    let crumbWidth: Double =
      face.crumb.map { ($0 as NSString).size(withAttributes: [.font: Self.titleFont]).width + 20 } ?? 0

    return HeaderRoom(
      taken: buttons + back + mark + chat + chip + crumbWidth + 36,
      title: (face.title as NSString).size(withAttributes: [.font: Self.titleFont]).width,
      subtitle: (subtitle as NSString).size(withAttributes: [.font: Self.subtitleFont]).width)
  }

  @ViewBuilder
  private func mark(_ face: PaneFace) -> some View {
    if let ticket = face.ticket, ActivityStatus(ticket) == .running || ActivityStatus(ticket).needsOwner {
      StatusIcon(ticket: ticket).font(.system(size: 13)).frame(width: 14, height: 14)
    } else {
      face.icon
        .resizable()
        .scaledToFit()
        .fontWeight(.medium)
        .foregroundStyle(focused ? Palette.accent : Palette.dim)
        .frame(width: 14, height: 14)
        .accessibilityHidden(true)
    }
  }
}

struct MaximizeLook {
  let on: Bool

  var symbol: String { on ? "arrow.down.right.and.arrow.up.left" : "arrow.up.left.and.arrow.down.right" }
  var label: String { on ? "Restore" : "Maximize" }
}

private struct PaneHeaderButtons: View {
  let pane: PaneID
  let shown: Bool
  @Environment(PaneStore.self) private var store

  var body: some View {
    let maximize = MaximizeLook(on: store.outline.shown.maximized == pane)
    let canRight = shown && store.canSplit(.right, from: pane)
    let canDown = shown && store.canSplit(.down, from: pane)

    HStack(spacing: 2) {
      PaneHeaderButton(symbol: "arrow.left.arrow.right", label: "Change content", key: "panes.change-content") {
        store.changeContent(pane)
      }
      .disabled(!store.canChangeContent(pane))

      PaneHeaderButton(symbol: "rectangle.split.2x1", label: "Split right", key: "panes.split-right") {
        store.split(.right, from: pane)
      }
      .disabled(!canRight)

      PaneHeaderButton(symbol: "rectangle.split.1x2", label: "Split down", key: "panes.split-down") {
        store.split(.down, from: pane)
      }
      .disabled(!canDown)

      PaneHeaderButton(symbol: maximize.symbol, label: maximize.label, key: "panes.maximize") {
        store.toggleMaximized(pane)
      }
      .disabled(store.outline.shown.panes.count == 1)

      PaneHeaderButton(symbol: "macwindow.on.rectangle", label: "Move to its own window", key: "panes.float") {
        PaneWindows.shared.float(pane)
      }
      .disabled(!PaneWindows.shared.room)

      PaneHeaderButton(symbol: "xmark", label: "Close", key: "panes.close") { store.close(pane) }
        .asksBeforeEndingProgram(at: pane)
    }
  }
}

extension AppModel {
  func place(in pane: PaneModel) -> Place { pane.navigation.shown(among: tabs) }

  func pages(in pane: PaneModel) -> [Route] { pane.navigation.paths[place(in: pane)] ?? [] }

  func poppable(_ pane: PaneModel) -> Bool {
    let pages = pages(in: pane)

    if pages.count == 1, case .conversation = pages[0] { return false }

    return pane.isPage && !pages.isEmpty
  }

  func pop(_ pane: PaneModel) {
    guard poppable(pane) else { return }

    pane.navigation.paths[place(in: pane)]?.removeLast()
  }
}

private struct LinkedConversationChip: View {
  @Environment(AppModel.self) private var app
  @Environment(PaneStore.self) private var store
  let conversation: String
  let pane: PaneID
  @State private var hovered = false

  var body: some View {
    let ticket = app.conversation(conversation)
    let state = store.conversationState(for: conversation)
    let label = Self.label(for: ticket, fallback: conversation)
    let stale = state != .open

    Button {
      store.focusConversation(conversation, from: pane)
    } label: {
      HStack(spacing: 4) {
        Image(systemName: "bubble.left")
          .font(.system(size: 10, weight: .semibold))
        Text(label)
          .font(.system(size: 11.5, weight: .medium))
          .lineLimit(1)
          .truncationMode(.tail)
      }
      .foregroundStyle(stale ? Palette.yellow : (hovered ? Palette.text : Palette.muted))
      .padding(.horizontal, 8)
      .frame(height: 22)
      .frame(maxWidth: 140)
      .background(
        stale
          ? Palette.yellow.opacity(hovered ? 0.2 : 0.12)
          : Palette.text.opacity(hovered ? 0.1 : 0.06),
        in: .capsule
      )
      .contentShape(.capsule)
    }
    .buttonStyle(.plain)
    .onPointer { hovered = $0 }
    .animation(DeskMotion.hover, value: hovered)
    .help(state.notice.map { "\($0) - click to reopen \(label)" } ?? "Focus conversation \(label)")
    .accessibilityLabel("Linked conversation \(label)")
  }

  private static func label(for ticket: Ticket?, fallback: String) -> String {
    guard let ticket else { return fallback }

    if let key = ticket.shownKey, !key.isEmpty, !ticket.isChat { return key }

    let summary = String(ticket.summary.prefix { !$0.isNewline }).trimmingCharacters(in: .whitespaces)

    return summary.isEmpty ? (ticket.shownKey ?? fallback) : summary
  }
}

struct PaneHeaderButton: View {
  static let side = 26.0

  let symbol: String
  let label: String
  let key: String?
  let run: () -> Void
  @Environment(Keyboard.self) private var keyboard
  @State private var hovered = false
  @Environment(\.isEnabled) private var enabled

  var body: some View {
    let shape = RoundedRectangle(cornerRadius: 7, style: .continuous)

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
    .onPointer { hovered = $0 }
    .animation(DeskMotion.hover, value: hovered)
    .hint(label, keys: key.flatMap { keyboard.preferences.keys.labels($0).first })
  }
}

struct PaneMenu: View {
  let pane: PaneID
  @Environment(PaneStore.self) private var store

  var body: some View {
    let alone = store.shown.panes.count == 1
    let others = store.workspaces.filter { $0.id != store.shownID }

    Button("Split right") { store.split(.right, from: pane) }.disabled(!store.canSplit(.right, from: pane))

    Button("Split down") { store.split(.down, from: pane) }.disabled(!store.canSplit(.down, from: pane))

    Button(store.shown.maximized == pane ? "Restore" : "Maximize") { store.toggleMaximized(pane) }.disabled(alone)

    Button("Move to own window") { PaneWindows.shared.float(pane) }.disabled(!PaneWindows.shared.room)

    Button("Change content…") { store.changeContent(pane) }.disabled(!store.canChangeContent(pane))

    Menu("Move pane") {
      Button("Left") { store.move(pane, .left) }.disabled(!store.canMove(pane, .left))
      Button("Right") { store.move(pane, .right) }.disabled(!store.canMove(pane, .right))
      Button("Up") { store.move(pane, .up) }.disabled(!store.canMove(pane, .up))
      Button("Down") { store.move(pane, .down) }.disabled(!store.canMove(pane, .down))
    }
    .disabled(alone)

    Menu("Move to tab") {
      ForEach(others) { tab in
        Button(store.tabLabel(tab)) { store.move(pane, toWorkspace: tab.id) }
      }
    }
    .disabled(alone || others.isEmpty)

    Divider()

    Button("Close pane") { store.close(pane) }

    Button("Close other panes") { store.closeOthers(pane) }.disabled(alone)
  }
}

// oxlint-disable-next-line visor/comments -- SwiftUI redraws every reader of an environment value each time it changes
/// What the header's room allows, read from its own width, so dragging a divider redraws the header only when this
/// changes instead of on every frame the pane's width does.
nonisolated private struct HeaderFit: Equatable, Sendable {
  var showSubtitle = false
  var preferSubtitle = false
}

nonisolated private struct HeaderRoom: Sendable {
  let taken: Double
  let title: Double
  let subtitle: Double

  func fit(in width: Double) -> HeaderFit {
    let available = width - taken

    if available - title >= min(subtitle, 64) + 8 { return HeaderFit(showSubtitle: true) }

    if available >= 320, subtitle <= 160 { return HeaderFit(showSubtitle: true, preferSubtitle: true) }

    return HeaderFit()
  }
}
