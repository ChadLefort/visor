import SwiftUI
import VisorKit

nonisolated enum PaneBarFit: Equatable, Sendable {
  case narrow, regular, wide

  init(width: Double) { self = width >= 900 ? .wide : width >= 620 ? .regular : .narrow }
}

struct PageOwnsBar: PaneValue {
  let depth: Int

  var stamp: Int { depth }
}

enum PaneBarLook {
  static let heading = 28.0
  static let gap = 6.0
  static let height = heading + gap + bare
  static let bare = ControlHeight.regular + Space.md
}

struct PaneBar<Heading: View, Content: View>: View {
  let model: PaneModel
  @ViewBuilder let heading: (PaneBarFit, Bool) -> Heading
  @ViewBuilder let content: (PaneBarFit) -> Content
  @Environment(AppModel.self) private var app
  @Environment(PaneStore.self) private var store
  @State private var fit = PaneBarFit.regular
  @State private var pointed = false
  @FocusState private var keyed: Bool

  var body: some View {
    let docked = !store.floats(model.id)
    let shown = pointed || keyed

    VStack(alignment: .leading, spacing: PaneBarLook.gap) {
      if docked {
        HStack(spacing: Space.xs) {
          if app.poppable(model) {
            PaneHeaderButton(symbol: "chevron.left", label: "Back", key: nil) { app.pop(model) }.padding(.leading, -7)
          }

          heading(fit, shown).frame(maxWidth: .infinity, alignment: .leading)
            .overlay(alignment: .trailing) {
              PaneArrangeButtons(pane: model.id, shown: shown).focused($keyed).padding(.trailing, 2 - Space.xs)
            }

          PaneCloseButton(pane: model.id).padding(.trailing, -7)
        }
        .frame(height: PaneBarLook.heading)
      }

      HStack(spacing: Space.xs) { content(fit) }.frame(height: ControlHeight.regular)
    }
    .padding(.horizontal, Space.sm)
    .frame(height: docked ? PaneBarLook.height : PaneBarLook.bare)
    .onPointer { pointed = $0 }
    .paneHandle(model, enabled: docked)
    .overlay(alignment: .bottom) { Palette.text.opacity(0.06).frame(height: 1) }
    .accessibilityElement(children: .contain)
    .barFit($fit)
  }
}

private struct PaneBarTitle: View {
  let title: String
  let pane: PaneID
  let covered: Bool

  var body: some View {
    let end: Double = covered ? 0 : 1

    Text(title)
      .font(.desk(.heading, weight: .semibold))
      .foregroundStyle(Palette.text)
      .lineLimit(1)
      .accessibilityAddTraits(.isHeader)
      .help(title)
      .maximizes(pane)
      .frame(maxWidth: .infinity, alignment: .leading)
      .mask {
        HStack(spacing: 0) {
          Color.black
          LinearGradient(colors: [.black, .black.opacity(end)], startPoint: .leading, endPoint: .trailing)
            .frame(width: 24)
          Color.black.opacity(end).frame(width: PaneArrangeButtons.width)
        }
      }
      .animation(DeskMotion.hover, value: covered)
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

  func barHeight(of pane: PaneModel) -> Double { ownsBar(pane) ? PaneBarLook.height : PaneHeader.height }
}

extension View {
  func paneBar(_ shown: Bool, title: String, @ViewBuilder _ bar: @escaping (PaneBarFit) -> some View) -> some View {
    modifier(PaneBarred(shown: shown, title: title, bar: bar))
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
  let title: String
  let bar: (PaneBarFit) -> Bar
  @Environment(\.paneModel) private var pane
  @Environment(\.paneDepth) private var depth
  @Environment(\.vimCovered) private var covered
  @Environment(Keyboard.self) private var keyboard
  @Environment(PaneStore.self) private var store

  func body(content: Content) -> some View {
    let bars = shown && store.showsBar(of: pane, focusing: keyboard.focusing)

    VStack(spacing: 0) {
      if bars {
        if let pane {
          PaneBar(
            model: pane, heading: { _, covered in PaneBarTitle(title: title, pane: pane.id, covered: covered) },
            content: bar)
        } else {
          WindowBar(content: bar)
        }
      }

      content.frame(maxWidth: .infinity, maxHeight: .infinity)
    }
    .paneValue(\.pageBar, pane != nil && shown && !covered ? PageOwnsBar(depth: depth) : nil)
  }
}

private struct WindowBar<Content: View>: View {
  @ViewBuilder let content: (PaneBarFit) -> Content
  @State private var fit = PaneBarFit.regular

  var body: some View {
    HStack(spacing: Space.xs) { content(fit) }
      .frame(height: ControlHeight.regular)
      .padding(.horizontal, Space.lg)
      .padding(.top, Space.xs)
      .padding(.bottom, Space.sm)
      .overlay(alignment: .bottom) { Palette.text.opacity(0.06).frame(height: 1) }
      .accessibilityElement(children: .contain)
      .barFit($fit)
  }
}

extension View {
  fileprivate func barFit(_ fit: Binding<PaneBarFit>) -> some View {
    onGeometryChange(for: PaneBarFit.self) {
      PaneBarFit(width: $0.size.width)
    } action: {
      fit.wrappedValue = $0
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
