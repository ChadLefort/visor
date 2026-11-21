import SwiftUI
import TerminalCore
import VisorKit

/// The terminal's bar, on the keyboard while it's up and at the foot of the screen while it's down:
/// the arrow pad and the snippets panel, the keys a phone keyboard hides with Control and Alt held
/// for the next key, paste, dictation, and the keyboard itself.
struct TerminalBar: View {
  let session: TerminalSession
  @Bindable var keyboard: TerminalKeyboard
  @AppStorage("terminalPad") private var showsPad = false

  static let height: CGFloat = 62

  var body: some View {
    HStack(spacing: 6) {
      BarIcon("Arrow pad", symbol: "arrow.up.and.down.and.arrow.left.and.right", active: showsPad) { showsPad.toggle() }
      BarIcon("Snippets", symbol: "curlybraces", active: keyboard.panelOpen) {
        keyboard.panelOpen.toggle()

        if keyboard.panelOpen { keyboard.hide() }
      }

      ScrollView(.horizontal, showsIndicators: false) {
        HStack(spacing: 5) {
          StickyKey(title: "ctrl", state: $keyboard.control)
          StickyKey(title: "alt", state: $keyboard.alt)
          KeyCap("esc") { keyboard.press(.escape) }
          KeyCap("tab") { keyboard.press(.tab) }
          KeyCap("⇤", label: "Shift Tab") { keyboard.press(.tab, [.shift]) }

          if session.selecting {
            ActionKey("Copy", symbol: "doc.on.doc", active: true) { session.copySelection() }
          } else {
            ActionKey("Paste", symbol: "doc.on.clipboard") { session.paste() }
          }

          ActionKey(
            keyboard.listening ? "Stop dictating" : "Dictate", symbol: keyboard.listening ? "mic.fill" : "mic",
            active: keyboard.listening
          ) { keyboard.dictate(into: session) }
        }
        .padding(.horizontal, 2)
      }
      // The keys that don't fit fade at the edge, so it reads as something to scroll.
      .mask(
        LinearGradient(
          stops: [.init(color: .black, location: 0.9), .init(color: .clear, location: 1)], startPoint: .leading,
          endPoint: .trailing)
      )

      BarIcon(
        keyboard.keyboardShown ? "Hide keyboard" : "Show keyboard",
        symbol: keyboard.keyboardShown ? "keyboard.chevron.compact.down" : "keyboard"
      ) {
        if keyboard.keyboardShown {
          keyboard.hide()
        } else {
          keyboard.panelOpen = false
          keyboard.show()
        }
      }
    }
    .padding(.horizontal, 8)
    .padding(.vertical, 6)
    .glassEffect(Palette.glass, in: .capsule)
    .padding(.horizontal, 8)
    .padding(.bottom, 4)
    .frame(height: Self.height, alignment: .bottom)
  }
}

/// A round icon on the bar that turns a pane or the keyboard on and off.
private struct BarIcon: View {
  let title: String
  let symbol: String
  var active = false
  let action: () -> Void

  init(_ title: String, symbol: String, active: Bool = false, action: @escaping () -> Void) {
    self.title = title
    self.symbol = symbol
    self.active = active
    self.action = action
  }

  var body: some View {
    Button(title, systemImage: symbol, action: action)
      .labelStyle(.iconOnly)
      .font(.system(size: 17, weight: .medium))
      .foregroundStyle(active ? Palette.accent : Palette.text)
      .frame(width: 44, height: 40)
      .background(active ? Palette.accentSoft : Palette.panelLight.opacity(0.6), in: .capsule)
      .buttonStyle(.plain)
      .sensoryFeedback(.selection, trigger: active)
  }
}

/// A key that types: Esc, Tab or a symbol.
private struct KeyCap: View {
  let title: String
  var wide = true
  let action: () -> Void

  var label: String?

  init(_ title: String, wide: Bool = true, label: String? = nil, action: @escaping () -> Void) {
    self.title = title
    self.wide = wide
    self.label = label
    self.action = action
  }

  var body: some View {
    Button(action: action) {
      Text(title)
        .font(.mono(wide ? 13 : 16, weight: .medium))
        .foregroundStyle(Palette.text)
        .frame(minWidth: wide ? 42 : 32, minHeight: 38)
        .background(Palette.panelLight, in: .rect(cornerRadius: 9))
    }
    .buttonStyle(.plain)
    .accessibilityLabel(label ?? Self.spoken[title] ?? title)
  }

  private static let spoken = [
    "esc": "Escape", "tab": "Tab", "|": "Pipe", "~": "Tilde", "/": "Slash", "-": "Dash", "_": "Underscore",
    "$": "Dollar", "`": "Backtick",
  ]
}

/// Ctrl or Alt: a tap holds it for the next key, a long press locks it until it's tapped again.
private struct StickyKey: View {
  let title: String
  @Binding var state: TerminalKeyboard.Sticky

  var body: some View {
    Text(title)
      .font(.mono(13, weight: .semibold))
      .foregroundStyle(state == .locked ? Palette.onAccent : state == .once ? Palette.accent : Palette.text)
      .frame(minWidth: 44, minHeight: 38)
      .background(
        state == .locked ? Palette.accent : state == .once ? Palette.accentSoft : Palette.panelLight,
        in: .rect(cornerRadius: 9)
      )
      .overlay {
        if state == .once { RoundedRectangle(cornerRadius: 9).stroke(Palette.accent, lineWidth: 1) }
      }
      .contentShape(.rect)
      .onTapGesture { state = state == .off ? .once : .off }
      .onLongPressGesture(minimumDuration: 0.35) { state = .locked }
      .sensoryFeedback(.selection, trigger: state)
      .accessibilityElement()
      .accessibilityLabel(title == "ctrl" ? "Control" : "Alt")
      .accessibilityValue(state == .locked ? "Locked" : state == .once ? "Held for the next key" : "Off")
      .accessibilityAddTraits(.isButton)
      .accessibilityAction { state = state == .off ? .once : .off }
      .accessibilityAction(named: "Lock") { state = .locked }
  }
}

/// Paste, select, dictate and hide the keyboard.
private struct ActionKey: View {
  let title: String
  let symbol: String
  var active = false
  let action: () -> Void

  init(_ title: String, symbol: String, active: Bool = false, action: @escaping () -> Void) {
    self.title = title
    self.symbol = symbol
    self.active = active
    self.action = action
  }

  var body: some View {
    Button(title, systemImage: symbol, action: action)
      .labelStyle(.iconOnly)
      .font(.system(size: 16, weight: .medium))
      .foregroundStyle(active ? Palette.accent : Palette.text)
      .frame(width: 40, height: 38)
      .background(active ? Palette.accentSoft : .clear, in: .rect(cornerRadius: 9))
      .buttonStyle(.plain)
  }
}
