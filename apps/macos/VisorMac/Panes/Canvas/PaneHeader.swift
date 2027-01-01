import AppKit
import SwiftUI
import VisorKit

struct PaneHeader: View {
  static let height = 38.0
  static let closeWidth = PaneHeaderButton.side + 8
  static let buttonsWidth = PaneArrangeButtons.width + 2 + closeWidth
  @MainActor private static let titleFont = NSFont.systemFont(ofSize: DeskText.note.rawValue, weight: .semibold)
  @MainActor private static let subtitleFont = NSFont.systemFont(ofSize: DeskText.note.rawValue)

  let model: PaneModel
  let focused: Bool
  @Environment(AppModel.self) private var app
  @State private var fit = HeaderFit()
  @State private var pointed = false
  @FocusState private var keyed: Bool

  var body: some View {
    #if DEBUG
      let _ = HitchMeter.body("PaneHeader")
    #endif
    let face = app.face(of: model)
    let shown = pointed || keyed
    let layout = fit

    HStack(spacing: 8) {
      if app.poppable(model) {
        PaneHeaderButton(symbol: "chevron.left", label: "Back", key: nil) { app.pop(model) }
          .padding(.leading, -6)
      }

      mark(face).allowsHitTesting(false)

      Text(face.title)
        .font(.desk(.note, weight: .semibold))
        .foregroundStyle(focused ? Palette.text : Palette.muted)
        .layoutPriority(layout.preferSubtitle ? 0.5 : 1)
        .allowsHitTesting(false)

      if let crumb = face.crumb {
        Text("›").font(.desk(.note)).foregroundStyle(Palette.dim)

        Text(crumb)
          .font(.desk(.note, weight: .medium))
          .foregroundStyle(Palette.muted)
          .layoutPriority(layout.preferSubtitle ? 0.5 : 0.9)
          .allowsHitTesting(false)
      }

      if layout.showSubtitle, let subtitle = face.subtitle {
        Text(subtitle)
          .font(.desk(.note))
          .foregroundStyle(Palette.dim)
          .truncationMode(face.subtitleKeeps)
          .layoutPriority(layout.preferSubtitle ? 1 : 0)
          .allowsHitTesting(false)
      }

      if let status = model.terminalStatus { RexStatusMark(status: status) }

      if let terminal = model.loneTerminal { TerminalChatSwitch(terminal: terminal) }

      if let conversation = model.linkedConversation {
        LinkedConversationChip(conversation: conversation, pane: model.id)
      }

      Spacer(minLength: 0)
    }
    .lineLimit(1)
    .padding(.leading, Space.lg)
    .padding(.trailing, (shown ? Self.buttonsWidth : Self.closeWidth) + 8)
    .frame(height: Self.height)
    .onPointer { pointed = $0 }
    .paneHandle(model)
    .overlay(alignment: .trailing) {
      HStack(spacing: 2) {
        PaneArrangeButtons(pane: model.id, shown: shown).focused($keyed)
        PaneCloseButton(pane: model.id)
      }
      .padding(.trailing, 8)
    }
    .overlay(alignment: .bottom) { Palette.text.opacity(0.06).frame(height: 1) }
    .accessibilityElement(children: .contain)
    .accessibilityLabel(face.title)
    .onGeometryChange(for: HeaderFit.self) { [room = headerRoom(face: face, shown: shown)] in
      room?.fit(in: $0.size.width) ?? HeaderFit()
    } action: {
      fit = $0
    }
  }

  private func headerRoom(face: PaneFace, shown: Bool) -> HeaderRoom? {
    guard let subtitle = face.subtitle, !subtitle.isEmpty else { return nil }

    let buttons = (shown ? Self.buttonsWidth : Self.closeWidth) + 8
    let back = app.poppable(model) ? 28.0 : 0
    let mark: Double = model.terminalStatus != nil ? 18 : 0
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

struct PaneArrangeButtons: View {
  static let width = 5 * PaneHeaderButton.side + 4 * 2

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
    }
    .opacity(shown ? 1 : 0)
    .animation(DeskMotion.hover, value: shown)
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
          .font(.desk(.note, weight: .medium))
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

  var body: some View {
    Button(label, systemImage: symbol, action: run)
      .labelStyle(.iconOnly)
      .buttonStyle(PaneHeaderButtonStyle())
      .hint(label, keys: key.flatMap { keyboard.preferences.keys.labels($0).first })
  }
}

private struct PaneHeaderButtonStyle: ButtonStyle {
  @State private var hovered = false
  @Environment(\.isEnabled) private var enabled

  func makeBody(configuration: Configuration) -> some View {
    let shape = RoundedRectangle(cornerRadius: 7, style: .continuous)

    configuration.label
      .font(.system(size: 13, weight: .medium))
      .foregroundStyle(hovered && enabled ? Palette.text : Palette.dim)
      .opacity(enabled ? 1 : 0.4)
      .frame(width: PaneHeaderButton.side, height: PaneHeaderButton.side)
      .background(Palette.text.opacity(hovered && enabled ? 0.06 : 0), in: shape)
      .contentShape(shape)
      .onPointer { hovered = $0 }
      .animation(DeskMotion.hover, value: hovered)
  }
}

struct PaneMenu: View {
  let pane: PaneID
  @Environment(PaneStore.self) private var store
  @Environment(Keyboard.self) private var keyboard

  var body: some View {
    let alone = store.shown.panes.count == 1
    let others = store.workspaces.filter { $0.id != store.shownID }

    Button(title("Split right", "panes.split-right")) { store.split(.right, from: pane) }.disabled(
      !store.canSplit(.right, from: pane))

    Button(title("Split down", "panes.split-down")) { store.split(.down, from: pane) }.disabled(
      !store.canSplit(.down, from: pane))

    Button(title(store.shown.maximized == pane ? "Restore" : "Maximize", "panes.maximize")) {
      store.toggleMaximized(pane)
    }
    .disabled(alone)

    Button(title("Move to own window", "panes.float")) { PaneWindows.shared.float(pane) }.disabled(
      !PaneWindows.shared.room)

    Button(title("Change content…", "panes.change-content")) { store.changeContent(pane) }.disabled(
      !store.canChangeContent(pane))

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

    Button(title("Close pane", "panes.close")) { store.close(pane) }

    Button("Close other panes") { store.closeOthers(pane) }.disabled(alone)
  }

  private func title(_ label: String, _ action: String) -> String {
    keyboard.preferences.keys.titled(label, action)
  }
}

// oxlint-disable-next-line visor/comments -- SwiftUI redraws every reader of an environment value when it changes, so a divider drag redraws the header only when what fits changes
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
