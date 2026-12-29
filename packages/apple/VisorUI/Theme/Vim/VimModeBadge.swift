#if os(macOS)
  import SwiftUI
  import VisorKit

  extension PromptMode {
    var ringColor: Color {
      switch self {
      case .insert: Palette.accent
      case .normal: Palette.blue
      case .visual, .visualLine: Palette.yellow
      }
    }

    var badgeBorderColor: Color {
      switch self {
      case .insert: Palette.accent.opacity(0.35)
      case .normal: Palette.blue.opacity(0.35)
      case .visual, .visualLine: Palette.yellow
      }
    }
  }

  struct VimModeBadge: View {
    let mode: PromptMode
    var pending = ""
    var toggle: (() -> Void)?

    var body: some View {
      if let toggle {
        Button(action: toggle) { pill }
          .buttonStyle(.plain)
          .help("Vim mode on. Esc for normal mode")
          .accessibilityLabel("Vim mode: \(mode.label)")
      } else {
        pill
          .accessibilityLabel("Vim mode: \(mode.label)")
      }
    }

    private var pill: some View {
      HStack(spacing: Space.xxs) {
        Text(mode.label).foregroundStyle(mode.ringColor)

        if !pending.isEmpty { Text(pending).foregroundStyle(Palette.text) }
      }
      .font(.mono(.caption, weight: .semibold))
      .lineLimit(1)
      .fixedSize()
      .padding(.horizontal, Space.xs)
      .frame(minHeight: 22)
      .overlay { RoundedRectangle(cornerRadius: Space.xs, style: .continuous).strokeBorder(mode.badgeBorderColor) }
    }
  }

  // oxlint-disable-next-line visor/comments -- macOS rings a focusable view however it got focus, also from a click
  private struct KeyboardFocusable: ViewModifier {
    @Environment(\.vimKeys) private var vim

    func body(content: Content) -> some View {
      content.focusable().focusEffectDisabled(vim?.keyboardFocused == false)
    }
  }

  extension View {
    func keyboardFocusable() -> some View { modifier(KeyboardFocusable()) }

    func vimFocusRing<S: InsettableShape>(_ active: Bool, in shape: S) -> some View {
      modifier(VimFocusRingModifier(active: active, shape: shape))
    }

    func vimFocusRing(_ active: Bool, radius: CGFloat = VimFocusRing.shared.defaultRadius) -> some View {
      vimFocusRing(active, in: RoundedRectangle(cornerRadius: radius, style: .continuous))
    }

    func vimFieldRing<S: InsettableShape>(mode: PromptMode?, shell: Bool = false, in shape: S) -> some View {
      overlay {
        if shell || mode != nil {
          shape
            .strokeBorder(
              shell ? Palette.purple : (mode?.ringColor ?? Palette.blue), lineWidth: VimFocusRing.shared.width
            )
            .allowsHitTesting(false)
        }
      }
    }

    func vimKeyboardRing<S: InsettableShape>(in shape: S) -> some View {
      modifier(VimKeyboardRingModifier(shape: shape))
    }

    func vimKeyboardRing(radius: CGFloat = VimFocusRing.shared.defaultRadius) -> some View {
      vimKeyboardRing(in: RoundedRectangle(cornerRadius: radius, style: .continuous))
    }
  }

  private struct VimFocusRingModifier<S: InsettableShape>: ViewModifier {
    let active: Bool
    let shape: S
    @Environment(\.vimKeys) private var vim

    func body(content: Content) -> some View {
      content.overlay {
        if active, vim?.showsRing == true {
          shape
            .strokeBorder(Palette.blue, lineWidth: VimFocusRing.shared.width)
            .allowsHitTesting(false)
        }
      }
    }
  }

  private struct VimKeyboardRingModifier<S: InsettableShape>: ViewModifier {
    let shape: S
    @FocusState private var focused: Bool

    func body(content: Content) -> some View {
      content
        .focused($focused)
        .vimFocusRing(focused, in: shape)
    }
  }
#endif
