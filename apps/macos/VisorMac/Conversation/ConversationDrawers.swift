import AppKit
import SwiftUI

@Observable
final class ConversationDrawers {
  fileprivate private(set) var stack: [DrawerSlot] = []

  fileprivate func feed(_ id: String, content: AnyView, environment: EnvironmentValues, close: @escaping () -> Void) {
    guard let slot = stack.first(where: { $0.id == id }) else {
      return stack.append(DrawerSlot(id: id, content: content, environment: environment, close: close))
    }

    slot.content = content
    slot.environment = environment
    slot.close = close
  }

  fileprivate func dismiss(_ id: String) -> Bool {
    guard let index = stack.firstIndex(where: { $0.id == id }) else { return false }

    stack.remove(at: index)

    return true
  }
}

@Observable
final class DrawerFill {
  private(set) var on = false

  func toggle() {
    withAnimation(DeskMotion.still ? nil : DeskMotion.easeOut(DeskMotion.slow)) { on.toggle() }
  }
}

extension EnvironmentValues {
  @Entry var drawerFill: DrawerFill?
}

@Observable
private final class DrawerSlot: Identifiable {
  let id: String
  let fill = DrawerFill()
  var content: AnyView
  var environment: EnvironmentValues
  var close: () -> Void

  init(id: String, content: AnyView, environment: EnvironmentValues, close: @escaping () -> Void) {
    self.id = id
    self.content = content
    self.environment = environment
    self.close = close
  }
}

extension View {
  func hostsDrawers() -> some View { modifier(DrawerHost()) }
}

private struct DrawerHost: ViewModifier {
  @State private var drawers = ConversationDrawers()

  func body(content: Content) -> some View {
    content
      .overlay {
        GeometryReader { proxy in
          ZStack(alignment: .trailing) {
            if let top = drawers.stack.last {
              Color.clear
                .contentShape(.rect)
                .onTapGesture { top.close() }
                .accessibilityHidden(true)
            }

            ForEach(drawers.stack) { slot in
              DrawerSlotView(slot: slot, top: slot.id == drawers.stack.last?.id)
                .drawerPlacement(slot.fill, in: proxy.size.width)
            }
          }
          .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .trailing)
          .animation(DeskMotion.fade, value: drawers.stack.map(\.id))
        }
      }
      .environment(drawers)
  }
}

private struct DrawerSlotView: View {
  let slot: DrawerSlot
  let top: Bool

  var body: some View {
    slot.content
      .environment(\.closeDrawer, CloseDrawer(id: slot.id, close: slot.close))
      .environment(\.drawerFill, slot.fill)
      .environment(\.isEnabled, top)
      .environment(\.self, slot.environment)
      .accessibilityHidden(!top)
  }
}

struct DrawerPresenter<Item: Identifiable, Drawer: View>: ViewModifier {
  @Environment(ConversationDrawers.self) private var drawers
  @State private var id = UUID().uuidString
  @Binding var item: Item?
  let onDismiss: (() -> Void)?
  let drawer: (Item) -> Drawer

  func body(content: Content) -> some View {
    content.background {
      if let item {
        DrawerFeed(
          drawers: drawers, id: id, drawer: drawer(item), onDismiss: onDismiss, close: { $item.wrappedValue = nil })
      }
    }
  }
}

// oxlint-disable-next-line visor/comments -- SwiftUI has no portal; updateNSView runs on every presenter update
/// SwiftUI has no portal, but a representable's update runs whenever its presenter updates, with the presenter's
/// environment, so the drawer stays live like a sheet and closes when its presenter goes.
private struct DrawerFeed<Drawer: View>: NSViewRepresentable {
  let drawers: ConversationDrawers
  let id: String
  let drawer: Drawer
  let onDismiss: (() -> Void)?
  let close: () -> Void

  func makeNSView(context: Context) -> NSView { NSView() }

  func updateNSView(_ view: NSView, context: Context) {
    context.coordinator.onDismiss = onDismiss
    drawers.feed(id, content: AnyView(drawer), environment: context.environment, close: close)
  }

  func makeCoordinator() -> Coordinator { Coordinator(drawers: drawers, id: id) }

  static func dismantleNSView(_ view: NSView, coordinator: Coordinator) {
    if coordinator.drawers.dismiss(coordinator.id) { coordinator.onDismiss?() }
  }

  final class Coordinator {
    let drawers: ConversationDrawers
    let id: String
    var onDismiss: (() -> Void)?

    init(drawers: ConversationDrawers, id: String) {
      self.drawers = drawers
      self.id = id
    }
  }
}
