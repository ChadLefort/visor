import SwiftUI

extension View {
  // oxlint-disable-next-line visor/comments -- what each gesture opens
  /// The actions of a row or card, the same ones its long press offers on iPhone: right-click and Control-click
  /// open them as a menu, and a press and hold or a Force Click opens them under a preview of the item.
  func itemActions<Actions: View, Preview: View>(
    @ViewBuilder _ actions: @escaping () -> Actions, @ViewBuilder preview: @escaping () -> Preview
  ) -> some View {
    modifier(ItemActions(actions: actions, preview: preview))
  }

  func itemActions<Actions: View>(@ViewBuilder _ actions: @escaping () -> Actions) -> some View {
    modifier(ItemActions(actions: actions, preview: { EmptyView() }))
  }
}

private struct ItemActions<Actions: View, Preview: View>: ViewModifier {
  let actions: () -> Actions
  let preview: () -> Preview
  @State private var holding = false
  @State private var shown = false
  @State private var hovered = false
  @Environment(\.accessibilityReduceMotion) private var reduceMotion

  func body(content: Content) -> some View {
    content
      .scaleEffect(holding && !reduceMotion ? 0.96 : 1)
      .opacity(holding && reduceMotion ? 0.7 : 1)
      .animation(
        holding ? .easeIn(duration: 0.4).delay(0.1) : .snappy(duration: 0.2), value: holding
      )
      .onHover { hovered = $0 }
      .background(PressArea(hovered: hovered, holding: $holding) { shown = true })
      .contextMenu(menuItems: actions)
      .popover(isPresented: $shown, arrowEdge: .bottom) {
        QuickActions(preview: preview, actions: actions)
      }
      .accessibilityAction(named: "Show actions") { shown = true }
  }
}

private struct PressArea: NSViewRepresentable {
  let hovered: Bool
  @Binding var holding: Bool
  let open: () -> Void

  func makeNSView(context: Context) -> PressTarget { PressTarget() }

  func updateNSView(_ view: PressTarget, context: Context) {
    view.hovered = hovered
    view.holding = { if holding != $0 { holding = $0 } }
    view.open = open
  }
}

private struct QuickActions<Actions: View, Preview: View>: View {
  let preview: () -> Preview
  let actions: () -> Actions

  var body: some View {
    VStack(alignment: .leading, spacing: 0) {
      Group(subviews: preview()) { shown in
        if !shown.isEmpty {
          VStack(alignment: .leading, spacing: 0) { shown }
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(Space.lg)

          Divider()
        }
      }

      VStack(alignment: .leading, spacing: 2) { actions() }
        .buttonStyle(QuickActionStyle())
        .labelStyle(QuickActionLabel())
        .toggleStyle(.checkbox)
        .menuStyle(.button)
        .padding(Space.xs)
    }
    .frame(minWidth: 280, idealWidth: 340, maxWidth: 420)
    .fixedSize(horizontal: false, vertical: true)
  }
}

private struct QuickActionStyle: PrimitiveButtonStyle {
  func makeBody(configuration: Configuration) -> some View {
    QuickActionRow(configuration: configuration)
  }
}

private struct QuickActionRow: View {
  let configuration: PrimitiveButtonStyleConfiguration
  @Environment(\.dismiss) private var dismiss
  @State private var hovering = false

  var body: some View {
    Button {
      dismiss()
      configuration.trigger()
    } label: {
      configuration.label
        .font(.system(size: 13))
        .foregroundStyle(configuration.role == .destructive ? Palette.red : Palette.text)
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.horizontal, Space.sm)
        .frame(minHeight: 32)
        .background(Palette.text.opacity(hovering ? 0.08 : 0), in: .rect(cornerRadius: 7))
        .contentShape(.rect)
    }
    .buttonStyle(.plain)
    .onHover { hovering = $0 }
  }
}

private struct QuickActionLabel: LabelStyle {
  func makeBody(configuration: Configuration) -> some View {
    HStack(spacing: Space.sm) {
      configuration.title
      Spacer(minLength: Space.md)
      configuration.icon.foregroundStyle(.secondary).frame(width: 18)
    }
  }
}
