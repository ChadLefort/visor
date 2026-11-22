import SwiftUI
import TerminalCore

/// The floating arrow pad: a d-pad for the arrows, and Backspace, Return and clear beside it, each
/// repeating while held. Its grip
/// drags it anywhere on the screen, and the lock pins it there.
struct TerminalNavPad: View {
  let keyboard: TerminalKeyboard
  @AppStorage(TerminalSettings.padX) private var x = 0.0
  @AppStorage(TerminalSettings.padY) private var y = 0.0
  @AppStorage(TerminalSettings.padLocked) private var locked = false
  @AppStorage(TerminalSettings.pad) private var showsPad = false
  @GestureState private var drag = CGSize.zero

  /// One arm of the d-pad, and a third of its width.
  fileprivate static let arm: CGFloat = 40
  fileprivate static let gap: CGFloat = 6
  /// The round keys beside it, three of which span the d-pad's height.
  fileprivate static let key: CGFloat = (arm * 3 - gap * 2) / 3

  var body: some View {
    VStack(spacing: 6) {
      HStack(spacing: 10) {
        if !locked {
          Capsule().fill(Palette.muted.opacity(0.6)).frame(width: 36, height: 5)
            .frame(width: 80, height: 22)
            .contentShape(.rect)
            .gesture(
              // Measured on the screen, not the pad, which moves under the finger as it drags.
              DragGesture(coordinateSpace: .global)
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

      HStack(spacing: 10) {
        DPad(keyboard: keyboard)

        VStack(spacing: Self.gap) {
          PadKey(title: "Backspace", symbol: "delete.left") { keyboard.press(.backspace) }
          PadKey(title: "Return", symbol: "return", repeats: false) { keyboard.press(.enter) }
          PadKey(title: "Clear the screen", symbol: "eraser", repeats: false) {
            keyboard.press(.character("l"), [.control])
          }
        }
      }
      .padding(.horizontal, 4)
      .padding(.bottom, 4)
    }
    .padding(8)
    .glassEffect(Palette.glass, in: .rect(cornerRadius: 22))
    .offset(x: x + drag.width, y: y + drag.height)
    .transaction { $0.animation = nil }
  }
}

/// The arrows as one cross, like a gamepad's: each arm its own key, lit while it's held.
private struct DPad: View {
  let keyboard: TerminalKeyboard

  var body: some View {
    let arm = TerminalNavPad.arm

    ZStack {
      // Solid, so the arrows read over whatever the terminal shows behind the pad's glass.
      Cross(arm: arm).fill(Palette.panelLight)
      Cross(arm: arm).stroke(Palette.border, lineWidth: 1)
      Circle().fill(Palette.bg.opacity(0.35)).frame(width: arm * 0.5, height: arm * 0.5)

      VStack(spacing: 0) {
        Arm(title: "Up", degrees: 0) { keyboard.press(.up) }

        HStack(spacing: 0) {
          Arm(title: "Left", degrees: -90) { keyboard.press(.left) }
          Color.clear.frame(width: arm, height: arm)
          Arm(title: "Right", degrees: 90) { keyboard.press(.right) }
        }

        Arm(title: "Down", degrees: 180) { keyboard.press(.down) }
      }
    }
    .frame(width: arm * 3, height: arm * 3)
  }
}

/// One arm of the d-pad, drawn pointing up and turned to its direction.
private struct Arm: View {
  let title: String
  let degrees: Double
  let action: () -> Void

  var body: some View {
    PadButton(title: title, repeats: true, action: action) { held in
      ZStack {
        UnevenRoundedRectangle(topLeadingRadius: Cross.radius, topTrailingRadius: Cross.radius)
          .fill(held ? Palette.accentSoft : .clear)
          .padding(1)
        Triangle()
          .fill(held ? Palette.accent : Palette.text)
          .frame(width: 11, height: 9)
          .offset(y: -2)
      }
      .frame(width: TerminalNavPad.arm, height: TerminalNavPad.arm)
      .rotationEffect(.degrees(degrees))
    }
  }
}

/// A plus of four arms round a centre, each `arm` wide, with rounded ends.
private nonisolated struct Cross: Shape {
  static let radius: CGFloat = 11
  let arm: CGFloat

  func path(in rect: CGRect) -> Path {
    let across = Path(
      roundedRect: CGRect(x: rect.minX, y: rect.midY - arm / 2, width: rect.width, height: arm),
      cornerRadius: Self.radius)
    let down = Path(
      roundedRect: CGRect(x: rect.midX - arm / 2, y: rect.minY, width: arm, height: rect.height),
      cornerRadius: Self.radius)

    return across.union(down)
  }
}

/// A filled triangle pointing up.
private nonisolated struct Triangle: Shape {
  func path(in rect: CGRect) -> Path {
    var path = Path()

    path.move(to: CGPoint(x: rect.midX, y: rect.minY))
    path.addLine(to: CGPoint(x: rect.maxX, y: rect.maxY))
    path.addLine(to: CGPoint(x: rect.minX, y: rect.maxY))
    path.closeSubpath()

    return path
  }
}

/// A round key beside the d-pad.
private struct PadKey: View {
  let title: String
  let symbol: String
  var repeats = true
  let action: () -> Void

  var body: some View {
    PadButton(title: title, repeats: repeats, action: action) { held in
      Image(systemName: symbol)
        .font(.system(size: 15, weight: .semibold))
        .foregroundStyle(held ? Palette.accent : Palette.text)
        .frame(width: TerminalNavPad.key, height: TerminalNavPad.key)
        .background(held ? Palette.accentSoft : Palette.panelLight, in: .circle)
        .overlay(Circle().stroke(held ? Palette.accent.opacity(0.5) : Palette.border, lineWidth: 1))
    }
  }
}

/// A key on the pad, sent again and again while it's held, faster the longer.
private struct PadButton<Label: View>: View {
  let title: String
  let repeats: Bool
  let action: () -> Void
  @ViewBuilder let label: (_ held: Bool) -> Label
  @State private var held: Task<Void, Never>?

  var body: some View {
    label(held != nil)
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
