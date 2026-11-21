import SwiftUI
import TerminalCore

/// The floating arrow pad: Backspace, the arrows, Return and clear, each repeating while held. Its grip
/// drags it anywhere on the screen, and the lock pins it there.
struct TerminalNavPad: View {
  let keyboard: TerminalKeyboard
  @AppStorage("terminalPadX") private var x = 0.0
  @AppStorage("terminalPadY") private var y = 0.0
  @AppStorage("terminalPadLocked") private var locked = false
  @AppStorage("terminalPad") private var showsPad = false
  @GestureState private var drag = CGSize.zero

  private static let key: CGFloat = 58

  var body: some View {
    VStack(spacing: 6) {
      HStack(spacing: 10) {
        if !locked {
          Capsule().fill(Palette.muted.opacity(0.6)).frame(width: 36, height: 5)
            .frame(width: 80, height: 22)
            .contentShape(.rect)
            .gesture(
              DragGesture()
                .updating($drag) { value, state, _ in state = value.translation }
                .onEnded { value in
                  x += value.translation.width
                  y += value.translation.height
                }
            )
            .accessibilityLabel("Move the arrow pad")
        }

        Button(locked ? "Unlock the pad" : "Lock the pad", systemImage: locked ? "lock.fill" : "lock.open") {
          locked.toggle()
        }
        .labelStyle(.iconOnly)
        .font(.footnote.weight(.semibold))
        .foregroundStyle(locked ? Palette.accent : Palette.muted)
        .frame(width: 30, height: 22)

        Button("Close the pad", systemImage: "xmark") { showsPad = false }
          .labelStyle(.iconOnly)
          .font(.footnote.weight(.semibold))
          .foregroundStyle(Palette.muted)
          .frame(width: 30, height: 22)
      }

      Grid(horizontalSpacing: 6, verticalSpacing: 6) {
        GridRow {
          PadKey("Backspace", symbol: "delete.left") { keyboard.press(.backspace) }
          PadKey("Up", symbol: "chevron.up") { keyboard.press(.up) }
          PadKey("Clear the screen", symbol: "eraser", repeats: false) { keyboard.press(.character("l"), [.control]) }
        }
        GridRow {
          PadKey("Left", symbol: "chevron.left") { keyboard.press(.left) }
          PadKey("Return", symbol: "return", repeats: false) { keyboard.press(.enter) }
          PadKey("Right", symbol: "chevron.right") { keyboard.press(.right) }
        }
        GridRow {
          Color.clear.frame(width: Self.key, height: Self.key)
          PadKey("Down", symbol: "chevron.down") { keyboard.press(.down) }
          Color.clear.frame(width: Self.key, height: Self.key)
        }
      }
    }
    .padding(8)
    .glassEffect(Palette.glass, in: .rect(cornerRadius: 26))
    .offset(x: x + drag.width, y: y + drag.height)
  }

  fileprivate static var size: CGFloat { key }
}

/// A key on the pad, sent again and again while it's held, faster the longer.
private struct PadKey: View {
  let title: String
  let symbol: String
  var repeats = true
  let action: () -> Void
  @State private var held: Task<Void, Never>?

  init(_ title: String, symbol: String, repeats: Bool = true, action: @escaping () -> Void) {
    self.title = title
    self.symbol = symbol
    self.repeats = repeats
    self.action = action
  }

  var body: some View {
    Image(systemName: symbol)
      .font(.system(size: 19, weight: .semibold))
      .foregroundStyle(held == nil ? Palette.text : Palette.accent)
      .frame(width: TerminalNavPad.size, height: TerminalNavPad.size)
      .background(held == nil ? Palette.panelLight.opacity(0.7) : Palette.accentSoft, in: .circle)
      .contentShape(.rect)
      .gesture(
        DragGesture(minimumDistance: 0)
          .onChanged { _ in
            guard held == nil else { return }

            action()
            held = Task {
              guard repeats else { return }

              try? await Task.sleep(for: .milliseconds(380))

              var delay = 110

              while !Task.isCancelled {
                action()
                try? await Task.sleep(for: .milliseconds(delay))
                delay = max(35, delay - 8)
              }
            }
          }
          .onEnded { _ in
            held?.cancel()
            held = nil
          }
      )
      .sensoryFeedback(.impact(weight: .light), trigger: held == nil)
      .accessibilityElement()
      .accessibilityLabel(title)
      .accessibilityAddTraits(.isButton)
      .accessibilityAction { action() }
  }
}
