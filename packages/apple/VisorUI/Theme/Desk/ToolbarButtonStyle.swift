#if os(macOS)
  import SwiftUI

  // oxlint-disable-next-line visor/comments -- AppKit toolbar glass and item spacing behaviour
  /// Its `ToolbarItem` takes `.sharedBackgroundVisibility(.hidden)`, or AppKit wraps the capsule in a glass one of its own.
  /// AppKit sets items whose glass is hidden edge to edge, so each keeps `itemGap` either side of its own.
  struct ToolbarButtonStyle: ButtonStyle {
    var prominent = false
    var iconOnly = false
    var diameter = Self.height
    static let height: CGFloat = 40
    @Environment(\.isEnabled) private var enabled
    @Environment(\.toolbarItemSpaced) private var spaced

    func makeBody(configuration: Configuration) -> some View {
      label(configuration)
        .font(.system(size: 13.5, weight: prominent ? .semibold : .medium))
        .foregroundStyle(prominent ? Palette.onAccent : configuration.role == .destructive ? Palette.red : Palette.text)
        .padding(.horizontal, iconOnly ? 0 : 18)
        .frame(width: iconOnly ? diameter : nil, height: iconOnly ? diameter : Self.height)
        .boardCapsule(prominent: prominent, pressed: configuration.isPressed)
        .vimKeyboardRing(in: Capsule())
        .opacity(enabled ? 1 : 0.5)
        .padding(.horizontal, spaced ? 0 : Self.itemGap)
    }

    static let itemGap = Space.sm / 2

    @ViewBuilder
    private func label(_ configuration: Configuration) -> some View {
      if iconOnly {
        configuration.label.labelStyle(.iconOnly).font(.system(size: 16))
      } else {
        configuration.label.labelStyle(ToolbarLabelStyle())
      }
    }
  }

  extension EnvironmentValues {
    @Entry var toolbarItemSpaced = false
    @Entry var toolbarNarrow = false
  }

  private struct ToolbarLabelStyle: LabelStyle {
    func makeBody(configuration: Configuration) -> some View {
      HStack(spacing: 7) {
        configuration.icon.font(.system(size: 16, weight: .regular))
        configuration.title
      }
    }
  }
#endif
