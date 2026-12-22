import SwiftUI

enum WindowModal: Equatable {
  case paneMap
  case picture(fullScreen: Bool)
  case sheet

  static func active(in app: AppModel, keyboard: Keyboard) -> Self? {
    if PaneMap.shared.open { return .paneMap }

    if PictureLightbox.shared.isOpen { return .picture(fullScreen: PictureLightbox.shared.isFullScreen) }

    let finder = CodeFinderState.shared

    if app.paletteOpen || keyboard.guideOpen || finder.isOpen && !finder.lifting { return .sheet }

    return nil
  }

  var blursContent: Bool {
    switch self {
    case .paneMap: false
    case .picture, .sheet: true
    }
  }

  var toolbarOpacity: Double {
    switch self {
    case .paneMap: 0.35
    case .picture: 0
    case .sheet: 0.45
    }
  }

  var blocksToolbar: Bool {
    switch self {
    case .paneMap: false
    case .picture, .sheet: true
    }
  }
}

struct ModalScrim: View {
  let label: String
  let close: () -> Void

  var body: some View {
    Palette.bg.opacity(0.12)
      .ignoresSafeArea()
      .contentShape(.rect)
      .onTapGesture(perform: close)
      .accessibilityLabel(label)
      .accessibilityAddTraits(.isButton)
      .coversPages()
  }
}

extension View {
  func blursUnderModal() -> some View { modifier(UnderModal()) }

  func sidebarModalScrim() -> some View { modifier(SidebarModalScrim()) }

  func underWindowModal() -> some View { modifier(ToolbarUnderModal()) }
}

private struct UnderModal: ViewModifier {
  @Environment(AppModel.self) private var app
  @Environment(Keyboard.self) private var keyboard

  func body(content: Content) -> some View {
    let blurred = WindowModal.active(in: app, keyboard: keyboard)?.blursContent == true

    content
      .blur(radius: blurred ? 6 : 0)
      .animation(DeskMotion.fade, value: blurred)
  }
}

private struct SidebarModalScrim: ViewModifier {
  @Environment(AppModel.self) private var app
  @Environment(Keyboard.self) private var keyboard

  func body(content: Content) -> some View {
    let active = WindowModal.active(in: app, keyboard: keyboard)

    content
      .overlay {
        switch active {
        case .paneMap:
          PaneMapScrim(map: .shared).transition(DeskMotion.scrim)
        case .picture(true):
          Color.black.ignoresSafeArea().transition(DeskMotion.scrim)
        case .picture(false):
          ModalScrim(label: "Close picture") { PictureLightbox.shared.close() }.transition(DeskMotion.scrim)
        case .sheet:
          ModalScrim(label: "Close") {
            app.paletteOpen = false
            keyboard.guideOpen = false
            CodeFinderState.shared.close()
          }
          .transition(DeskMotion.scrim)
        case nil:
          EmptyView()
        }
      }
      .animation(DeskMotion.fade, value: active)
  }
}

private struct ToolbarUnderModal: ViewModifier {
  @Environment(AppModel.self) private var app
  @Environment(Keyboard.self) private var keyboard

  func body(content: Content) -> some View {
    let active = WindowModal.active(in: app, keyboard: keyboard)

    content
      .opacity(active?.toolbarOpacity ?? 1)
      .allowsHitTesting(!(active?.blocksToolbar ?? false))
      .animation(DeskMotion.fade, value: active)
  }
}
