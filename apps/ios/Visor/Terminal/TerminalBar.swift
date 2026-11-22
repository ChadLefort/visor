import SwiftUI
import TerminalCore
import VisorKit

/// The terminal's bar, on the keyboard while it's up and at the foot of the screen while it's down:
/// the arrow pad and the composer, the snippets panel, the keys a phone keyboard hides with Control
/// and Alt held for the next key, paste, dictation, and the keyboard itself.
struct TerminalBar: View {
  let session: TerminalSession
  @Bindable var keyboard: TerminalKeyboard
  @AppStorage(TerminalSettings.pad) private var showsPad = false

  /// The bar's room at the foot of the screen, with the gap under it.
  static let height: CGFloat = 54
  /// How far the bar's glass reaches over the terminal's last rows.
  static let overlap: CGFloat = 14

  var body: some View {
    HStack(spacing: 6) {
      BarIcon(title: "Arrow pad", symbol: "dpad.fill", active: showsPad) {
        showsPad.toggle()
      }
      BarIcon(title: "Write a message", symbol: "text.bubble") {
        keyboard.panelOpen = false
        keyboard.composing = true
      }

      ScrollView(.horizontal, showsIndicators: false) {
        HStack(spacing: 5) {
          ActionKey(title: "Snippets", symbol: "curlybraces", active: keyboard.panelOpen) {
            keyboard.panelOpen.toggle()

            if keyboard.panelOpen { keyboard.hide() }
          }
          StickyKey(title: "ctrl", label: "Control", state: $keyboard.control)
          StickyKey(title: "alt", label: "Alt", state: $keyboard.alt)
          KeyCap(title: "esc", label: "Escape") { keyboard.press(.escape) }
          KeyCap(title: "tab", label: "Tab") { keyboard.press(.tab) }
          KeyCap(title: "shift tab", label: "Shift Tab") { keyboard.press(.tab, [.shift]) }

          if session.selecting {
            ActionKey(title: "Copy", symbol: "doc.on.doc", active: true) { session.copySelection() }
          } else {
            ActionKey(title: "Paste", symbol: "doc.on.clipboard") { session.paste() }
          }

          ActionKey(
            title: keyboard.listening ? "Stop dictating" : "Dictate", symbol: keyboard.listening ? "mic.fill" : "mic",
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
        title: keyboard.keyboardShown ? "Hide keyboard" : "Show keyboard",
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
    .padding(.vertical, 5)
    .glassEffect(Palette.glass, in: .capsule)
    .padding(.horizontal, 8)
    .padding(.bottom, 4)
    .frame(height: Self.height, alignment: .bottom)
  }
}

/// A round icon on the bar that opens the arrow pad, the composer or the keyboard.
private struct BarIcon: View {
  let title: String
  let symbol: String
  var active = false
  let action: () -> Void

  var body: some View {
    Button(title, systemImage: symbol, action: action)
      .labelStyle(.iconOnly)
      .font(.system(size: 15, weight: .medium))
      .foregroundStyle(active ? Palette.accent : Palette.text)
      .frame(width: 38, height: 34)
      .background(active ? Palette.accentSoft : Palette.panelLight, in: .capsule)
      .overlay(Capsule().stroke(active ? Palette.accent.opacity(0.5) : Palette.border, lineWidth: 1))
      .buttonStyle(.plain)
      .sensoryFeedback(.selection, trigger: active)
  }
}

/// A key that types: Esc, Tab or Shift Tab.
private struct KeyCap: View {
  let title: String
  let label: String
  let action: () -> Void

  var body: some View {
    Button(action: action) {
      Text(title)
        .font(.mono(12, weight: .medium))
        .foregroundStyle(Palette.text)
        .padding(.horizontal, 5)
        .frame(minWidth: 36, minHeight: 32)
        .background(Palette.panelLight, in: .rect(cornerRadius: 9))
        .overlay(RoundedRectangle(cornerRadius: 9).stroke(Palette.border, lineWidth: 1))
    }
    .buttonStyle(.plain)
    .accessibilityLabel(label)
  }
}

/// Ctrl or Alt: a tap holds it for the next key, a long press locks it until it's tapped again.
private struct StickyKey: View {
  let title: String
  let label: String
  @Binding var state: TerminalKeyboard.Sticky

  var body: some View {
    Text(title)
      .font(.mono(12, weight: .semibold))
      .foregroundStyle(state == .locked ? Palette.onAccent : state == .once ? Palette.accent : Palette.text)
      .frame(minWidth: 38, minHeight: 32)
      .background(
        state == .locked ? Palette.accent : state == .once ? Palette.accentSoft : Palette.panelLight,
        in: .rect(cornerRadius: 9)
      )
      .overlay {
        RoundedRectangle(cornerRadius: 9)
          .stroke(state == .once ? Palette.accent : state == .off ? Palette.border : .clear, lineWidth: 1)
      }
      .contentShape(.rect)
      .onTapGesture { state = state == .off ? .once : .off }
      .onLongPressGesture(minimumDuration: 0.35) { state = .locked }
      .sensoryFeedback(.selection, trigger: state)
      .accessibilityElement()
      .accessibilityLabel(label)
      .accessibilityValue(state == .locked ? "Locked" : state == .once ? "Held for the next key" : "Off")
      .accessibilityAddTraits(.isButton)
      .accessibilityAction { state = state == .off ? .once : .off }
      .accessibilityAction(named: "Lock") { state = .locked }
  }
}

/// Snippets, paste or copy, and dictation.
private struct ActionKey: View {
  let title: String
  let symbol: String
  var active = false
  let action: () -> Void

  var body: some View {
    Button(title, systemImage: symbol, action: action)
      .labelStyle(.iconOnly)
      .font(.system(size: 14, weight: .medium))
      .foregroundStyle(active ? Palette.accent : Palette.text)
      .frame(width: 34, height: 32)
      .background(active ? Palette.accentSoft : Palette.panelLight, in: .rect(cornerRadius: 9))
      .overlay(
        RoundedRectangle(cornerRadius: 9).stroke(active ? Palette.accent.opacity(0.5) : Palette.border, lineWidth: 1)
      )
      .buttonStyle(.plain)
  }
}
