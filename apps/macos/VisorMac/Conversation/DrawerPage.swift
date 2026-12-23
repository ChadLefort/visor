import SwiftUI
import VisorKit

struct DrawerPage<Actions: View, Content: View, Footer: View>: View {
  let title: String
  var subtitle: String?
  @ViewBuilder let actions: Actions
  @ViewBuilder let content: Content
  @ViewBuilder let footer: Footer

  init(
    _ title: String, subtitle: String? = nil, @ViewBuilder actions: () -> Actions,
    @ViewBuilder content: () -> Content, @ViewBuilder footer: () -> Footer
  ) {
    self.title = title
    self.subtitle = subtitle
    self.actions = actions()
    self.content = content()
    self.footer = footer()
  }

  var body: some View {
    VStack(spacing: 0) {
      DrawerHeader {
        EmptyView()
      } title: {
        VStack(alignment: .leading, spacing: 2) {
          Text(title).font(.system(size: 16, weight: .semibold)).foregroundStyle(Palette.text).lineLimit(1)

          if let subtitle, !subtitle.isEmpty {
            Text(subtitle).font(.system(size: 14)).foregroundStyle(Palette.muted).lineLimit(1)
          }
        }
      } actions: {
        actions
      }

      content.frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)

      DrawerFooter { footer }
    }
    .drawerSurface()
    .vimArea(.drawer, dims: false)
    .accessibilityElement(children: .contain)
    .accessibilityLabel(title)
    .accessibilityAddTraits(.isModal)
  }
}

extension DrawerPage where Actions == EmptyView, Footer == EmptyView {
  init(_ title: String, subtitle: String? = nil, @ViewBuilder content: () -> Content) {
    self.init(title, subtitle: subtitle, actions: { EmptyView() }, content: content, footer: { EmptyView() })
  }
}

extension DrawerPage where Footer == EmptyView {
  init(
    _ title: String, subtitle: String? = nil, @ViewBuilder actions: () -> Actions,
    @ViewBuilder content: () -> Content
  ) {
    self.init(title, subtitle: subtitle, actions: actions, content: content, footer: { EmptyView() })
  }
}

extension DrawerPage where Actions == EmptyView {
  init(
    _ title: String, subtitle: String? = nil, @ViewBuilder content: () -> Content,
    @ViewBuilder footer: () -> Footer
  ) {
    self.init(title, subtitle: subtitle, actions: { EmptyView() }, content: content, footer: footer)
  }
}

enum DrawerLook {
  static let inset: CGFloat = 10
  static let side: CGFloat = 16
  static let control: CGFloat = 36
}

struct DrawerHeader<Lead: View, Title: View, Actions: View>: View {
  private let close = DetailDismiss()
  @Environment(\.drawerFill) private var fill
  @ViewBuilder let lead: Lead
  @ViewBuilder let title: Title
  @ViewBuilder let actions: Actions

  var body: some View {
    HStack(spacing: Space.md) {
      lead

      title.frame(maxWidth: .infinity, alignment: .leading)

      actions

      if let fill { DrawerFillButton(fill: fill) }

      Button("Close", systemImage: "xmark") { close() }
        .labelStyle(.iconOnly)
        .buttonStyle(DrawerToolStyle())
        .hint("Close", keys: fill?.on == true ? nil : KeyChord.plain("Escape").macLabel)
        .background { Button("Close", action: stepBack).keyboardShortcut(.cancelAction).hidden() }
    }
    .padding(.horizontal, DrawerLook.side)
    .padding(.vertical, Space.md)
    .frame(minHeight: DrawerLook.control + Space.md * 2)
    .glassBand(Palette.named("sidebar"))
    .overlay(alignment: .bottom) { Rectangle().fill(Palette.border).frame(height: 1) }
  }

  private func stepBack() {
    if let fill, fill.on { fill.toggle() } else { close() }
  }
}

private struct DrawerFillButton: View {
  let fill: DrawerFill
  @Environment(Keyboard.self) private var keyboard
  @Environment(PaneStore.self) private var paneStore
  @Environment(\.paneModel) private var pane

  var body: some View {
    let look = MaximizeLook(on: fill.on)
    let focused = pane == nil || pane === paneStore.active

    Button(look.label, systemImage: look.symbol) { fill.toggle() }
      .labelStyle(.iconOnly)
      .buttonStyle(DrawerToolStyle())
      .shortcut(focused ? "panes.maximize" : nil, in: keyboard.preferences.keys)
      .hint(look.label, action: "panes.maximize")
  }
}

struct DrawerFooter<Content: View>: View {
  @ViewBuilder let content: Content

  var body: some View {
    Group(subviews: content.buttonStyle(BoardButtonStyle())) { buttons in
      if !buttons.isEmpty {
        HStack(spacing: Space.sm) { buttons }
          .frame(maxWidth: .infinity, alignment: .trailing)
          .padding(.horizontal, DrawerLook.side)
          .padding(.vertical, Space.md)
          .overlay(alignment: .top) { Rectangle().fill(Palette.borderSubtle).frame(height: 1) }
      }
    }
  }
}

struct DrawerToolStyle: ButtonStyle {
  var size = DrawerLook.control
  @Environment(\.isEnabled) private var enabled
  @State private var hovering = false

  func makeBody(configuration: Configuration) -> some View {
    configuration.label
      .font(.system(size: 13.5, weight: .medium))
      .foregroundStyle(
        configuration.role == .destructive
          ? Palette.red : hovering || configuration.isPressed ? Palette.text : Palette.muted
      )
      .padding(.horizontal, Space.sm + 2)
      .frame(minWidth: size, minHeight: size)
      .background(Palette.text.opacity(configuration.isPressed ? 0.1 : hovering ? 0.06 : 0), in: .rect(cornerRadius: 8))
      .vimKeyboardRing(radius: 8)
      .contentShape(.rect(cornerRadius: 8))
      .onHover { hovering = $0 }
      .opacity(enabled ? 1 : 0.5)
  }
}

extension View {
  func drawerSurface() -> some View { floatingPanel(radius: 22, fill: Palette.bg, over: .page) }

  func drawerPlacement(_ fill: DrawerFill, in room: CGFloat) -> some View {
    modifier(DrawerPlacement(fill: fill, room: room))
  }
}

private struct DrawerPlacement: ViewModifier {
  let fill: DrawerFill
  let room: CGFloat
  @Environment(DrawerWidths.self) private var drawers
  @Environment(\.accessibilityReduceMotion) private var still

  func body(content: Content) -> some View {
    content
      .frame(maxWidth: fill.on ? max(0, room - DrawerLook.inset * 2) : drawers.page.opening, maxHeight: .infinity)
      .overlay(alignment: .leading) {
        if !fill.on {
          GeometryReader { proxy in
            DrawerHandle(drawer: drawers.page, shown: proxy.size.width, edge: .leading)
              .offset(x: -DrawerHandle.width / 2)
          }
        }
      }
      .padding(DrawerLook.inset)
      .transition(DeskMotion.sheet(from: .trailing, still: still))
  }
}
