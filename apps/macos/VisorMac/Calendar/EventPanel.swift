import SwiftUI
import VisorKit

extension View {
  func eventPanel<Item: Identifiable, Panel: View>(
    item: Binding<Item?>, @ViewBuilder panel: @escaping (Item) -> Panel
  ) -> some View {
    modifier(EventPanel(item: item, panel: panel))
  }

  func openField(focused: Bool, multiline: Bool = false) -> some View {
    modifier(OpenField(focused: focused, multiline: multiline))
  }
}

private struct OpenField: ViewModifier {
  let focused: Bool
  let multiline: Bool
  @State private var hovering = false

  func body(content: Content) -> some View {
    let shape = RoundedRectangle(cornerRadius: Space.xs, style: .continuous)

    content
      .padding(.horizontal, Space.xs)
      .padding(.vertical, Space.xxs)
      .background(Palette.text.opacity(hovering && !focused ? 0.06 : 0), in: shape)
      .animation(DeskMotion.hover, value: hovering)
      .vimFieldChrome(
        focused: focused, in: shape, multiline: multiline, badge: multiline ? .bottomTrailing : nil
      )
      .contentShape(shape)
      .onHover { hovering = $0 }
      .pointerStyle(.horizontalText)
      .padding(.horizontal, -Space.xs)
  }
}

private struct EventPanel<Item: Identifiable, Panel: View>: ViewModifier {
  @Environment(\.accessibilityReduceMotion) private var still
  @Binding var item: Item?
  let panel: (Item) -> Panel

  func body(content: Content) -> some View {
    content.overlay {
      GeometryReader { area in
        Group {
          if let item {
            panel(item)
              .id(item.id)
              .environment(\.closeDrawer, CloseDrawer(id: "\(item.id)") { self.item = nil })
              .frame(width: min(440, area.size.width - Space.floatInset * 2))
              .frame(maxHeight: area.size.height - Space.floatInset * 2)
              .fixedSize(horizontal: false, vertical: true)
              .glassPanel(radius: 22)
              .focusSection()
              .padding(Space.floatInset)
              .onExitCommand { self.item = nil }
              .transition(DeskMotion.palette(still: still))
          }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topTrailing)
      }
      .animation(DeskMotion.fade, value: item?.id)
    }
  }
}

struct EventPanelHeader<Lead: View, Title: View>: View {
  private let close = DetailDismiss()
  @ViewBuilder let lead: Lead
  @ViewBuilder let title: Title

  var body: some View {
    HStack(alignment: .top, spacing: Space.sm) {
      HStack(alignment: .top, spacing: Space.md) {
        lead

        title
          .font(.system(size: 20, weight: .semibold))
          .foregroundStyle(Palette.text)
          .frame(maxWidth: .infinity, alignment: .leading)
      }
      .fixedSize(horizontal: false, vertical: true)

      Button("Close", systemImage: "xmark") { close() }
        .labelStyle(.iconOnly)
        .buttonStyle(DrawerToolStyle(size: 30))
        .keyboardShortcut(.cancelAction)
        .hint("Close", keys: KeyChord.plain("Escape").macLabel)
    }
    .padding(.leading, Space.lg)
    .padding(.trailing, Space.sm)
    .padding(.top, Space.md)
    .padding(.bottom, Space.sm)
  }
}

extension EventPanelHeader where Lead == EventPanelTint {
  init(tint: Color, @ViewBuilder title: () -> Title) {
    self.init {
      EventPanelTint(tint: tint)
    } title: {
      title()
    }
  }
}

struct EventPanelTint: View {
  let tint: Color

  var body: some View { Capsule().fill(tint).frame(width: 4).accessibilityHidden(true) }
}

struct EventPanelRows<Content: View>: View {
  @ViewBuilder let content: Content

  var body: some View {
    ScrollView {
      VStack(alignment: .leading, spacing: 0) {
        Group(subviews: content) { rows in
          ForEach(rows) { row in
            if row.id != rows.first?.id { PopoverSeparator().padding(.leading, EventPanelRow<EmptyView>.inset) }

            row
          }
        }
      }
      .font(.system(size: 14))
      .padding(.horizontal, Space.lg)
      .padding(.bottom, Space.sm)
    }
    .scrollBounceBehavior(.basedOnSize)
    .scrollEdgeFades()
  }
}

struct EventPanelRow<Content: View>: View {
  let symbol: String
  @ViewBuilder let content: Content

  static var inset: CGFloat { 20 + Space.sm }

  init(_ symbol: String, @ViewBuilder content: () -> Content) {
    self.symbol = symbol
    self.content = content()
  }

  var body: some View {
    HStack(alignment: .firstTextBaseline, spacing: Space.sm) {
      Image(systemName: symbol)
        .foregroundStyle(Palette.muted)
        .frame(width: 20)
        .accessibilityHidden(true)

      content.frame(maxWidth: .infinity, alignment: .leading)
    }
    .foregroundStyle(Palette.text)
    .padding(.vertical, Space.xs)
    .frame(minHeight: 48)
  }
}

struct EventPanelField<Control: View>: View {
  let label: String
  @ViewBuilder let control: Control

  init(_ label: String, @ViewBuilder control: () -> Control) {
    self.label = label
    self.control = control()
  }

  var body: some View {
    HStack(spacing: Space.sm) {
      Text(label)
      Spacer(minLength: 0)
      control
    }
  }
}

struct EventPanelLinks<Picker: View>: View {
  let items: [LinkChoice]
  let remove: (LinkChoice) -> Void
  @Binding var linking: Bool
  @ViewBuilder let picker: () -> Picker

  var body: some View {
    VStack(alignment: .leading, spacing: Space.xs) {
      ForEach(items) { item in
        HStack {
          LinkRow(choice: item, linked: false)

          Button("Remove \(item.name)", systemImage: "xmark.circle.fill") { remove(item) }
            .labelStyle(.iconOnly)
            .buttonStyle(.plain)
            .foregroundStyle(Palette.dim)
            .hint("Remove \(item.name)")
        }
      }

      Button("Add link", systemImage: "plus") { linking.toggle() }
        .buttonStyle(BoardButtonStyle())
        .anchoredPopover(isPresented: $linking, arrowEdge: .leading, content: picker)
    }
  }
}
