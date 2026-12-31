import SwiftUI
import VisorKit

nonisolated enum PaneBarFit: Equatable, Sendable {
  case narrow, regular, wide

  init(width: Double) { self = width >= 900 ? .wide : width >= 620 ? .regular : .narrow }
}

extension EnvironmentValues {
  @Entry var barControlHeight = ControlHeight.regular
}

struct PageOwnsBar: PaneValue {
  let depth: Int

  var stamp: Int { depth }
}

struct PaneBar<Content: View>: View {
  static var height: Double { 62 }
  static var closeWidth: Double { PaneHeaderButton.side + 16 }

  let model: PaneModel
  @ViewBuilder let content: (PaneBarFit) -> Content
  @Environment(AppModel.self) private var app
  @Environment(PaneStore.self) private var store
  @State private var fit = PaneBarFit.regular

  var body: some View {
    let docked = !store.floats(model.id)

    HStack(spacing: Space.xs) {
      if docked, app.poppable(model) {
        PaneHeaderButton(symbol: "chevron.left", label: "Back", key: nil) { app.pop(model) }
      }

      content(fit)

      if docked { PaneCloseButton(pane: model.id) }
    }
    .environment(\.barControlHeight, 32)
    .padding(.leading, 12)
    .padding(.trailing, 8)
    .frame(height: Self.height)
    .paneHandle(model, enabled: docked)
    .overlay(alignment: .bottom) { Palette.text.opacity(0.06).frame(height: 1) }
    .accessibilityElement(children: .contain)
    .onGeometryChange(for: PaneBarFit.self) {
      PaneBarFit(width: $0.size.width)
    } action: {
      fit = $0
    }
  }
}

struct PaneCloseButton: View {
  let pane: PaneID
  @Environment(PaneStore.self) private var store

  var body: some View {
    PaneHeaderButton(symbol: "xmark", label: "Close", key: "panes.close") { store.close(pane) }
      .asksBeforeEndingProgram(at: pane)
  }
}

extension AppModel {
  func ownsBar(_ pane: PaneModel) -> Bool {
    guard !pane.picking else { return false }

    switch pane.showing {
    case .browser: return pane.browserPane?.session.shown != nil
    case .page:
      let pages = pages(in: pane)

      guard let page = pages.last, let first = pages.firstIndex(of: page) else { return false }

      return pane.values.pageBar?.depth == first + 1 || pane.conversations.opens(page)
    default: return false
    }
  }

  func barHeight(of pane: PaneModel) -> Double { ownsBar(pane) ? PaneBar<EmptyView>.height : PaneHeader.height }
}

extension View {
  func paneBar(_ shown: Bool, @ViewBuilder _ bar: @escaping (PaneBarFit) -> some View) -> some View {
    modifier(PaneBarred(shown: shown, bar: bar))
  }

  func paneHandle(_ model: PaneModel, enabled: Bool = true) -> some View {
    modifier(PaneHandle(model: model, enabled: enabled))
  }

  func maximizes(_ pane: PaneID?) -> some View { modifier(DoubleClickMaximizes(pane: pane)) }
}

// oxlint-disable-next-line visor/comments -- SwiftUI holds back every click inside a view that waits for a double one, so no button may be in here
private struct DoubleClickMaximizes: ViewModifier {
  let pane: PaneID?
  @Environment(PaneStore.self) private var store

  @ViewBuilder
  func body(content: Content) -> some View {
    if let pane {
      content.contentShape(Rectangle()).onTapGesture(count: 2) { store.toggleMaximized(pane) }
    } else {
      content
    }
  }
}

private struct PaneBarred<Bar: View>: ViewModifier {
  let shown: Bool
  let bar: (PaneBarFit) -> Bar
  @Environment(\.paneModel) private var pane
  @Environment(\.paneDepth) private var depth
  @Environment(\.vimCovered) private var covered
  @Environment(Keyboard.self) private var keyboard
  @Environment(PaneStore.self) private var store

  @ViewBuilder
  func body(content: Content) -> some View {
    if let pane {
      VStack(spacing: 0) {
        if shown, !(keyboard.focusing && store.leads(pane.id)) { PaneBar(model: pane, content: bar) }

        content.frame(maxWidth: .infinity, maxHeight: .infinity)
      }
      .paneValue(\.pageBar, shown && !covered ? PageOwnsBar(depth: depth) : nil)
    } else {
      content
    }
  }
}

private struct PaneHandle: ViewModifier {
  let model: PaneModel
  let enabled: Bool
  @Environment(AppModel.self) private var app
  @GestureState private var dragging = false

  func body(content: Content) -> some View {
    content
      .background { Color.clear.maximizes(enabled ? model.id : nil) }
      .contentShape(Rectangle())
      .simultaneousGesture(
        DragGesture(minimumDistance: 6)
          .updating($dragging) { _, state, _ in state = true }
          .onChanged { drag in
            guard !editsText(from: drag.translation) else { return }

            let face = app.face(of: model)

            PaneDrag.shared.carry(PaneDragItem(pane: model.id, title: face.title, icon: face.icon))
          }
          .onEnded { _ in PaneDrag.shared.release() },
        isEnabled: enabled
      )
      .onChange(of: dragging) {
        let drag = PaneDrag.shared

        if !dragging, drag.item?.pane == model.id || drag.isCancelled { drag.abort() }
      }
      .contextMenu { if enabled { PaneMenu(pane: model.id) } }
  }

  private func editsText(from moved: CGSize) -> Bool {
    guard let event = NSApp.currentEvent, let editor = event.window?.firstResponder as? NSTextView else { return false }

    let pointer = event.locationInWindow
    let start = CGPoint(x: pointer.x - moved.width, y: pointer.y + moved.height)

    return editor.visibleRect.contains(editor.convert(start, from: nil))
  }
}
