#if os(macOS)
  import SwiftUI

  extension View {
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
          holding ? .easeIn(duration: 0.4) : .snappy(duration: 0.2), value: holding
        )
        .onRestingHover { hovered = $0 }
        .background {
          if hovered || holding || shown {
            ItemActionsOverlay(
              hovered: hovered, holding: $holding, shown: $shown, preview: preview, actions: actions
            )
          }
        }
        .contextMenu(menuItems: actions)
        .accessibilityAction(named: "Show actions") { shown = true }
    }
  }

  private struct ItemActionsOverlay<Actions: View, Preview: View>: View {
    let hovered: Bool
    @Binding var holding: Bool
    @Binding var shown: Bool
    let preview: () -> Preview
    let actions: () -> Actions

    var body: some View {
      Color.clear
        .allowsHitTesting(false)
        .background {
          if hovered || holding {
            PressArea(hovered: hovered, holding: $holding) { shown = true }
          }
        }
        .anchoredPopover(isPresented: $shown, arrowEdge: .bottom) {
          QuickActions(preview: preview, actions: actions)
        }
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

    static func dismantleNSView(_ view: PressTarget, coordinator: ()) {
      PressMonitor.shared.remove(view)
    }
  }

  private struct QuickActions<Actions: View, Preview: View>: View {
    let preview: () -> Preview
    let actions: () -> Actions
    @Environment(\.dismiss) private var dismiss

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

        ActionList(actions: actions) { dismiss() }
      }
      .frame(minWidth: 280, idealWidth: 340, maxWidth: 420)
      .fixedSize(horizontal: false, vertical: true)
    }
  }

  struct ActionList<Actions: View>: View {
    @ViewBuilder let actions: () -> Actions
    let close: () -> Void

    var body: some View {
      VStack(alignment: .leading, spacing: 2) { actions() }
        .buttonStyle(QuickActionStyle(close: close))
        .labelStyle(QuickActionLabel())
        .toggleStyle(QuickToggleStyle())
        .menuStyle(QuickMenuStyle())
        .padding(Space.xs)
    }
  }

  private struct QuickMenuStyle: MenuStyle {
    @State private var hovering = false

    func makeBody(configuration: Configuration) -> some View {
      HStack(spacing: Space.xs) {
        Menu(configuration)
          .menuStyle(.button)
          .buttonStyle(.plain)
          .menuIndicator(.hidden)

        Image(systemName: "chevron.right")
          .font(.system(size: 10, weight: .semibold))
          .foregroundStyle(.secondary)
          .accessibilityHidden(true)
      }
      .quickRow(hovering: hovering)
      .foregroundStyle(Palette.text)
      .onHover { hovering = $0 }
    }
  }

  extension View {
    fileprivate func quickRow(hovering: Bool) -> some View {
      font(.system(size: 13))
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.horizontal, Space.sm)
        .frame(minHeight: 32)
        .background(Palette.text.opacity(hovering ? 0.08 : 0), in: .rect(cornerRadius: 7))
        .contentShape(.rect)
    }
  }

  private struct QuickToggleStyle: ToggleStyle {
    @State private var hovering = false

    func makeBody(configuration: Configuration) -> some View {
      Button {
        configuration.isOn.toggle()
      } label: {
        HStack(spacing: Space.sm) {
          configuration.label
          Spacer(minLength: Space.md)
          Image(systemName: "checkmark").font(.system(size: 12, weight: .semibold)).foregroundStyle(Palette.accent)
            .frame(width: 18).opacity(configuration.isOn ? 1 : 0)
        }
        .foregroundStyle(Palette.text)
        .quickRow(hovering: hovering)
      }
      .buttonStyle(.plain)
      .onHover { hovering = $0 }
      .accessibilityRepresentation { Toggle(isOn: configuration.$isOn) { configuration.label } }
    }
  }

  private struct QuickActionStyle: PrimitiveButtonStyle {
    let close: () -> Void

    func makeBody(configuration: Configuration) -> some View {
      QuickActionRow(configuration: configuration, close: close)
    }
  }

  private struct QuickActionRow: View {
    let configuration: PrimitiveButtonStyleConfiguration
    let close: () -> Void
    @State private var hovering = false

    var body: some View {
      Button {
        close()
        configuration.trigger()
      } label: {
        configuration.label
          .foregroundStyle(configuration.role == .destructive ? Palette.red : Palette.text)
          .quickRow(hovering: hovering)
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
#endif
