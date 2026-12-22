import AppKit
import SwiftUI

// oxlint-disable-next-line visor/comments -- SwiftUI turns a toolbar Menu's items into an NSMenu each time the toolbar updates, for the overflow menu
/// A toolbar button whose menu is made as it opens. SwiftUI's own `Menu` makes every item again, pictures included,
/// each time the toolbar changes. `items` are hosted on their own, so they bring the environment they read.
struct DeferredMenu<Items: View>: View {
  let title: String
  let symbol: String
  @ViewBuilder let items: () -> Items
  @State private var press = MenuPress()

  var body: some View {
    Button(title, systemImage: symbol) { press.view?.open() }
      .overlay { PressedMenu(press: press, items: items).accessibilityHidden(true) }
  }
}

private final class MenuPress {
  weak var view: PressedMenuView?
}

private struct PressedMenu<Items: View>: NSViewRepresentable {
  let press: MenuPress
  let items: () -> Items

  func makeNSView(context: Context) -> PressedMenuView { PressedMenuView() }

  func updateNSView(_ view: PressedMenuView, context: Context) {
    press.view = view
    view.menuMade = { NSHostingMenu(rootView: items()) }
  }
}

private final class PressedMenuView: NSView {
  var menuMade: () -> NSMenu = { NSMenu() }

  override var isFlipped: Bool { true }
  override var mouseDownCanMoveWindow: Bool { false }

  override func mouseDown(with event: NSEvent) { open() }

  func open() {
    menuMade().popUp(positioning: nil, at: CGPoint(x: 0, y: bounds.maxY + Space.xs), in: self)
  }
}
