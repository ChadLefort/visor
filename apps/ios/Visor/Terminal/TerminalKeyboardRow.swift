import SwiftUI
import TerminalCore

/// The row on the keyboard: snippets above, and below them the keys a phone keyboard hides, held
/// modifiers, the arrow pad, and paste, select, dictate and hide.
struct TerminalKeyboardRow: View {
  let session: TerminalSession
  @State private var snippets = TerminalSnippets.shared

  static let height: CGFloat = 96

  private static let symbols = ["|", "~", "/", "-", "_", "$", "`"]

  var body: some View {
    VStack(spacing: 6) {
      ScrollView(.horizontal, showsIndicators: false) {
        HStack(spacing: 6) {
          ForEach(snippets.all) { snippet in
            Button {
              session.run(snippet)
            } label: {
              Label(snippet.name, systemImage: snippet.enter ? "return" : "text.cursor")
                .font(.mono(12, weight: .medium))
                .labelStyle(SnippetLabel())
            }
            .buttonStyle(.plain)
            .accessibilityHint(snippet.text)
          }

          Button("Edit snippets", systemImage: "slider.horizontal.3") { session.editingSnippets = true }
            .labelStyle(.iconOnly)
            .font(.footnote)
            .foregroundStyle(Palette.muted)
            .frame(width: 34, height: 30)
        }
        .padding(.horizontal, 2)
      }

      ScrollView(.horizontal, showsIndicators: false) {
        HStack(spacing: 5) {
          KeyCap("esc") { session.press(.escape) }
          KeyCap("tab") { session.press(.tab) }
          StickyKey(title: "ctrl", state: Binding(get: { session.control }, set: { session.control = $0 }))
          StickyKey(title: "alt", state: Binding(get: { session.alt }, set: { session.alt = $0 }))
          ArrowPad { session.press($0) }

          ForEach(Self.symbols, id: \.self) { symbol in
            KeyCap(symbol, wide: false) { session.press(.character(Character(symbol))) }
          }

          Divider().frame(height: 24).padding(.horizontal, 2)

          if session.selecting {
            ActionKey("Copy", symbol: "doc.on.doc", active: true) { session.copySelection() }
          } else {
            ActionKey("Paste", symbol: "doc.on.clipboard") { session.paste() }
          }

          ActionKey("Select", symbol: "selection.pin.in.out", active: session.selecting) {
            session.selecting.toggle()

            if !session.selecting { session.terminal.clearSelection() }

            session.redraw()
          }
          ActionKey(
            session.listening ? "Stop dictating" : "Dictate", symbol: session.listening ? "mic.fill" : "mic",
            active: session.listening
          ) { session.dictate() }
          ActionKey("Hide keyboard", symbol: "keyboard.chevron.compact.down") { session.hideKeyboard() }
        }
        .padding(.horizontal, 2)
      }
    }
    .padding(.horizontal, 8)
    .padding(.vertical, 7)
    .glassEffect(Palette.glass, in: .rect(cornerRadius: 24))
    .padding(.horizontal, 6)
    .padding(.bottom, 4)
    .frame(height: Self.height, alignment: .bottom)
  }
}

private struct SnippetLabel: LabelStyle {
  func makeBody(configuration: Configuration) -> some View {
    HStack(spacing: 4) {
      configuration.title
      configuration.icon.font(.system(size: 9, weight: .semibold)).foregroundStyle(Palette.dim)
    }
    .foregroundStyle(Palette.text)
    .padding(.horizontal, 10)
    .frame(height: 30)
    .background(Palette.panel, in: .capsule)
    .overlay(Capsule().stroke(Palette.borderSubtle))
  }
}

/// A key that types: Esc, Tab or a symbol.
private struct KeyCap: View {
  let title: String
  var wide = true
  let action: () -> Void

  init(_ title: String, wide: Bool = true, action: @escaping () -> Void) {
    self.title = title
    self.wide = wide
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
    .accessibilityLabel(Self.spoken[title] ?? title)
  }

  private static let spoken = [
    "esc": "Escape", "tab": "Tab", "|": "Pipe", "~": "Tilde", "/": "Slash", "-": "Dash", "_": "Underscore",
    "$": "Dollar", "`": "Backtick",
  ]
}

/// Ctrl or Alt: a tap holds it for the next key, a long press locks it until it's tapped again.
private struct StickyKey: View {
  let title: String
  @Binding var state: TerminalSession.Sticky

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

/// Arrows by dragging: drag from the pad and the arrow repeats while it's held, faster the farther
/// out. A tap alone does nothing, so a stray touch never moves the cursor.
private struct ArrowPad: View {
  let press: (TerminalKey) -> Void
  @State private var direction: TerminalKey?
  @State private var distance: CGFloat = 0
  @State private var repeating: Task<Void, Never>?

  var body: some View {
    Image(systemName: direction.map(Self.symbol) ?? "dpad")
      .font(.system(size: 17, weight: .medium))
      .foregroundStyle(direction == nil ? Palette.text : Palette.accent)
      .frame(width: 52, height: 38)
      .background(direction == nil ? Palette.panelLight : Palette.accentSoft, in: .rect(cornerRadius: 9))
      .contentShape(.rect)
      .gesture(
        DragGesture(minimumDistance: 6)
          .onChanged { drag in
            let next = Self.direction(of: drag.translation)

            distance = hypot(drag.translation.width, drag.translation.height)

            if next != direction {
              direction = next
              repeatKey()
            }
          }
          .onEnded { _ in
            direction = nil
            repeating?.cancel()
          }
      )
      .accessibilityElement()
      .accessibilityLabel("Arrow keys")
      .accessibilityHint("Drag in a direction to move the cursor")
      .accessibilityAction(named: "Up") { press(.up) }
      .accessibilityAction(named: "Down") { press(.down) }
      .accessibilityAction(named: "Left") { press(.left) }
      .accessibilityAction(named: "Right") { press(.right) }
  }

  private func repeatKey() {
    repeating?.cancel()

    guard let direction else { return }

    press(direction)
    repeating = Task {
      try? await Task.sleep(for: .milliseconds(350))

      while !Task.isCancelled, self.direction == direction {
        press(direction)
        try? await Task.sleep(for: .milliseconds(Int(max(30, 140 - distance * 1.5))))
      }
    }
  }

  private static func direction(of drag: CGSize) -> TerminalKey {
    abs(drag.width) > abs(drag.height) ? (drag.width > 0 ? .right : .left) : (drag.height > 0 ? .down : .up)
  }

  private static func symbol(_ key: TerminalKey) -> String {
    switch key {
    case .up: "arrowtriangle.up.fill"
    case .down: "arrowtriangle.down.fill"
    case .left: "arrowtriangle.left.fill"
    default: "arrowtriangle.right.fill"
    }
  }
}
