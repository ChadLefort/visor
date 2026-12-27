#if os(macOS)
  import SwiftUI
  import VisorKit

  enum FieldLook {
    static let size = DeskText.row.rawValue
    static let inset = Space.sm
    static let radius = Space.xs
    static let placeholder = Color(nsColor: .placeholderTextColor)
    // oxlint-disable-next-line visor/comments -- NSTextView's lineFragmentPadding insets every line by 5pt
    /// What a text view already insets its lines by, so an editor's text lines up with a field's.
    static let lineInset: CGFloat = 5

    static func font(mono: Bool = false) -> Font { mono ? .mono(size) : .system(size: size) }
  }

  extension View {
    func boardField(mono: Bool = false, multiline: Bool = false) -> some View {
      modifier(BoardField(mono: mono, multiline: multiline))
    }

    func boardEditor(_ prompt: String, empty: Bool, mono: Bool = false) -> some View {
      modifier(BoardEditor(prompt: prompt, empty: empty, mono: mono))
    }

    func fieldBox(open: Bool = false, invalid: Bool = false) -> some View {
      let shape = RoundedRectangle(cornerRadius: FieldLook.radius, style: .continuous)

      return padding(.horizontal, FieldLook.inset)
        .frame(height: ControlHeight.regular)
        .fieldChrome(focused: open, vimMode: nil)
        .overlay { if invalid { shape.strokeBorder(Palette.red).allowsHitTesting(false) } }
        .contentShape(shape)
    }

    func fieldText() -> some View {
      textFieldStyle(.plain).font(FieldLook.font())
    }

    func vimFieldChrome<S: InsettableShape>(
      focused: Bool, in shape: S, multiline: Bool = false, badge: Alignment? = nil, onLeave: (() -> Void)? = nil
    ) -> some View {
      modifier(VimFieldChrome(focused: focused, shape: shape, multiline: multiline, badge: badge, onLeave: onLeave))
    }

    func fieldChrome(focused: Bool, vimMode: PromptMode?) -> some View {
      let shape = RoundedRectangle(cornerRadius: FieldLook.radius, style: .continuous)

      return windowSurface(Palette.bg, in: shape)
        .overlay {
          if vimMode == nil { shape.strokeBorder(focused ? Palette.accent : Palette.border).allowsHitTesting(false) }
        }
        .animation(DeskMotion.hover, value: focused)
    }
  }

  struct VimFieldBadge: View {
    let focused: Bool
    @Environment(\.vimKeys) private var vim

    var body: some View {
      if let vim, let mode = vim.mode(typing: focused) { VimModeBadge(mode: mode, pending: vim.pending) }
    }
  }

  private struct VimFieldChrome<S: InsettableShape>: ViewModifier {
    let focused: Bool
    let shape: S
    let multiline: Bool
    let badge: Alignment?
    let onLeave: (() -> Void)?
    @Environment(\.vimKeys) private var vim

    func body(content: Content) -> some View {
      let vimMode = vim?.mode(typing: focused)

      content
        .overlay(alignment: badge ?? .trailing) {
          if let vimMode, badge != nil {
            VimModeBadge(mode: vimMode, pending: vim?.pending ?? "")
              .background(Palette.panel.opacity(0.95), in: RoundedRectangle(cornerRadius: Space.xs, style: .continuous))
              .padding(badgeInsets)
              .allowsHitTesting(false)
          }
        }
        .vimFieldRing(mode: vimMode, in: shape)
        .vimTextField(TextVimRegistration(kind: .field, multiline: multiline, styled: true, onLeave: onLeave))
        .onChange(of: focused) { _, isFocused in
          guard isFocused else { return }

          vim?.focusChanged()
          Task { vim?.focusChanged() }
        }
    }

    private var badgeInsets: EdgeInsets {
      switch badge {
      case .topTrailing: EdgeInsets(top: Space.sm, leading: 0, bottom: 0, trailing: Space.sm)
      case .bottomTrailing: EdgeInsets(top: 0, leading: 0, bottom: Space.xs, trailing: Space.sm)
      default: EdgeInsets(top: 0, leading: 0, bottom: 0, trailing: Space.sm)
      }
    }
  }

  struct BoardField: ViewModifier {
    let mono: Bool
    let multiline: Bool
    @Environment(\.vimKeys) private var vim
    @FocusState private var focused: Bool

    func body(content: Content) -> some View {
      let vimMode = vim?.mode(typing: focused)
      let shape = RoundedRectangle(cornerRadius: FieldLook.radius, style: .continuous)

      HStack(alignment: multiline ? .bottom : .center, spacing: Space.sm) {
        content
          .textFieldStyle(.plain)
          .font(FieldLook.font(mono: mono))
          .focused($focused)

        if multiline { VimFieldBadge(focused: focused) }
      }
      .padding(.horizontal, FieldLook.inset)
      .padding(.vertical, Space.xs)
      .frame(minHeight: ControlHeight.regular)
      .fieldChrome(focused: focused, vimMode: vimMode)
      .vimFieldChrome(focused: focused, in: shape, multiline: multiline, badge: nil)
    }
  }

  struct BoardEditor: ViewModifier {
    let prompt: String
    let empty: Bool
    let mono: Bool
    @Environment(\.vimKeys) private var vim
    @FocusState private var focused: Bool

    func body(content: Content) -> some View {
      let vimMode = vim?.mode(typing: focused)
      let shape = RoundedRectangle(cornerRadius: FieldLook.radius, style: .continuous)

      content
        .font(FieldLook.font(mono: mono))
        .scrollContentBackground(.hidden)
        .focused($focused)
        .padding(.horizontal, FieldLook.inset - FieldLook.lineInset)
        .padding(.vertical, Space.xs)
        .overlay(alignment: .topLeading) {
          if empty {
            Text(prompt)
              .font(FieldLook.font(mono: mono))
              .foregroundStyle(FieldLook.placeholder)
              .padding(.horizontal, FieldLook.inset)
              .padding(.vertical, Space.xs)
              .allowsHitTesting(false)
              .accessibilityHidden(true)
          }
        }
        .fieldChrome(focused: focused, vimMode: vimMode)
        .vimFieldChrome(focused: focused, in: shape, multiline: true, badge: .bottomTrailing)
        .accessibilityLabel(prompt)
    }
  }
#endif
