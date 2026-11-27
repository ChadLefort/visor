import SwiftUI
import TerminalCore

struct TerminalNavPad: View {
  let host: TerminalHost
  @Binding var showsPad: Bool
  @AppStorage(TerminalSettings.padX) private var x = 0.0
  @AppStorage(TerminalSettings.padY) private var y = 0.0
  @AppStorage(TerminalSettings.padLocked) private var locked = false
  @GestureState private var drag = CGSize.zero

  fileprivate static let arm: CGFloat = 40
  fileprivate static let gap: CGFloat = 6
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
        DPad(host: host)

        VStack(spacing: Self.gap) {
          PadKey(title: "Backspace", symbol: "delete.left") { host.press(.backspace) }
          PadKey(title: "Return", symbol: "return", repeats: false) { host.press(.enter) }
          PadKey(title: "New line", repeats: false, action: host.newline) {
            HStack(spacing: 1) {
              Image(systemName: "shift")
              Image(systemName: "return")
            }
            .font(.system(size: 11, weight: .semibold))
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

private struct DPad: View {
  let host: TerminalHost

  var body: some View {
    let arm = TerminalNavPad.arm

    ZStack {
      // Solid, so the arrows read over whatever the terminal shows behind the pad's glass.
      Cross(arm: arm).fill(Palette.panelLight)
      Cross(arm: arm).stroke(Palette.border, lineWidth: 1)
      Circle().fill(Palette.bg.opacity(0.35)).frame(width: arm * 0.5, height: arm * 0.5)

      VStack(spacing: 0) {
        Arm(title: "Up", degrees: 0) { host.press(.up) }

        HStack(spacing: 0) {
          Arm(title: "Left", degrees: -90) { host.press(.left) }
          Color.clear.frame(width: arm, height: arm)
          Arm(title: "Right", degrees: 90) { host.press(.right) }
        }

        Arm(title: "Down", degrees: 180) { host.press(.down) }
      }
    }
    .frame(width: arm * 3, height: arm * 3)
  }
}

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

private struct PadKey<Glyph: View>: View {
  let title: String
  var repeats = true
  let action: () -> Void
  @ViewBuilder let glyph: () -> Glyph

  var body: some View {
    PadButton(title: title, repeats: repeats, action: action) { held in
      glyph()
        .font(.system(size: 15, weight: .semibold))
        .foregroundStyle(held ? Palette.accent : Palette.text)
        .frame(width: TerminalNavPad.key, height: TerminalNavPad.key)
        .keyCap(.circle, on: held)
    }
  }
}

extension PadKey where Glyph == Image {
  init(title: String, symbol: String, repeats: Bool = true, action: @escaping () -> Void) {
    self.init(title: title, repeats: repeats, action: action) { Image(systemName: symbol) }
  }
}

/// Presses a held key again and again, slowly at first and then faster, as a hardware key repeats.
@MainActor
enum KeyRepeat {
  static func start(
    initialDelay: Int = 380, startInterval: Int = 110, minInterval: Int = 35, step: Int = 8,
    settleDelay: Int = 0, _ press: @escaping () -> Void
  ) -> Task<Void, Never> {
    if settleDelay == 0 { press() }

    return Task {
      if settleDelay > 0 {
        try? await Task.sleep(for: .milliseconds(settleDelay))

        guard !Task.isCancelled else { return }

        press()
      }

      try? await Task.sleep(for: .milliseconds(initialDelay))

      var delay = startInterval

      while !Task.isCancelled {
        press()
        try? await Task.sleep(for: .milliseconds(delay))
        delay = max(minInterval, delay - step)
      }
    }
  }
}

private struct PadButton<Label: View>: View {
  let title: String
  let repeats: Bool
  let action: () -> Void
  @ViewBuilder let label: (_ held: Bool) -> Label
  @State private var isHolding = false
  @State private var repeating: Task<Void, Never>?

  var body: some View {
    label(isHolding)
      .contentShape(.rect)
      .gesture(
        DragGesture(minimumDistance: 0)
          .onChanged { _ in
            guard !isHolding else { return }

            isHolding = true

            if repeats {
              repeating = KeyRepeat.start(action)
            } else {
              action()
            }
          }
          .onEnded { _ in
            repeating?.cancel()
            repeating = nil
            isHolding = false
          }
      )
      .sensoryFeedback(.impact(weight: .light), trigger: isHolding)
      .accessibilityElement()
      .accessibilityLabel(title)
      .accessibilityAddTraits(.isButton)
      .accessibilityAction { action() }
  }
}
