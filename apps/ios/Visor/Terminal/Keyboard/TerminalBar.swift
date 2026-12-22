import SwiftUI
import TerminalCore
import VisorKit

struct TerminalBar: View {
  let host: TerminalHost
  @Binding var showsPad: Bool
  @AppStorage(TerminalSettings.keyBar) private var order = ""

  var body: some View {
    let layout = KeyBarLayout(saved: order)

    Group {
      if host.keyboard.dictation.active {
        DictationBar(dictation: host.keyboard.dictation)
          .padding(.horizontal, 10)
          .padding(.vertical, 4)
          .controlGlass(in: .capsule, interactive: false)
      } else {
        HStack(spacing: 6) {
          pinned(layout.left)

          ComposerChips {
            ForEach(layout.middle) { item($0, round: false) }
          }
          .padding(5)
          .controlGlass(in: .capsule, interactive: false)

          pinned(layout.right)
        }
        // Over the bar rather than in it, where the glass would draw through the stick.
        .overlayPreferenceValue(ArrowStickSpot.self) { spot in
          if let spot {
            GeometryReader { proxy in
              let key = proxy[spot.bounds]

              ArrowStick(leaning: spot.leaning).frame(width: 84, height: 84).position(x: key.midX, y: key.midY)
            }
            .allowsHitTesting(false)
          }
        }
      }
    }
    .animation(.snappy, value: host.keyboard.dictation.phase)
    .padding(.horizontal, 8)
    .padding(.bottom, 4)
  }

  @ViewBuilder
  private func pinned(_ items: [KeyBarItem]) -> some View {
    if !items.isEmpty {
      HStack(spacing: 6) {
        ForEach(items) { item($0, round: true) }
      }
      .padding(5)
      .controlGlass(in: .capsule, interactive: false)
    }
  }

  @ViewBuilder
  private func item(_ item: KeyBarItem, round: Bool) -> some View {
    @Bindable var keyboard = host.keyboard
    let session = host.session

    switch item {
    case .pad: ArrowKey(host: host, showsPad: $showsPad, round: round)
    case .composer:
      IconKey(title: "Write a message", symbol: "text.bubble", round: round) {
        keyboard.panelOpen = false
        keyboard.composing = true
      }
    case .snippets:
      IconKey(title: "Snippets", symbol: "curlybraces", active: keyboard.panelOpen, round: round) {
        keyboard.panelOpen.toggle()

        if keyboard.panelOpen { host.hideKeyboard() }
      }
    case .control: StickyKey(title: "ctrl", label: "Control", state: $keyboard.control, round: round)
    case .alt: StickyKey(title: "alt", label: "Alt", state: $keyboard.alt, round: round)
    case .escape: TextKey(title: "esc", label: "Escape", round: round) { host.press(.escape) }
    case .tab: TextKey(title: "tab", label: "Tab", round: round) { host.press(.tab) }
    case .shiftTab: TextKey(title: "shift tab", label: "Shift Tab", round: round) { host.press(.tab, [.shift]) }
    case .clipboard: IconKey(title: "Paste", symbol: "doc.on.clipboard", round: round) { session.paste() }
    case .dictation:
      IconKey(
        title: keyboard.listening ? "Stop dictating" : "Dictate", symbol: keyboard.listening ? "mic.fill" : "mic",
        active: keyboard.listening, round: round
      ) { host.dictate() }
    case .keyboard:
      IconKey(
        title: keyboard.keyboardShown ? "Hide keyboard" : "Show keyboard",
        symbol: keyboard.keyboardShown ? "keyboard.chevron.compact.down" : "keyboard", round: round
      ) {
        if keyboard.keyboardShown {
          host.hideKeyboard()
        } else {
          keyboard.panelOpen = false
          host.showKeyboard()
        }
      }
    }
  }
}

private func keyShape(_ round: Bool) -> AnyShape {
  round ? AnyShape(Circle()) : AnyShape(RoundedRectangle(cornerRadius: 9))
}

private let keySize: CGFloat = 36

extension View {
  fileprivate func barKey(_ shape: AnyShape, on: Bool = false) -> some View {
    background(on ? Palette.accentSoft : .clear, in: shape).contentShape(shape)
  }
}

private struct IconKey<Glyph: View>: View {
  let title: String
  var active = false
  let round: Bool
  let action: () -> Void
  @ViewBuilder let glyph: () -> Glyph

  var body: some View {
    Button(action: action) {
      glyph()
        .font(.system(size: round ? 15 : 14, weight: .medium))
        .foregroundStyle(active ? Palette.accent : Palette.text)
        .frame(width: round ? keySize : 34, height: keySize)
        .barKey(keyShape(round), on: active)
    }
    .buttonStyle(.plain)
    .accessibilityLabel(title)
    .sensoryFeedback(.selection, trigger: active)
  }
}

extension IconKey where Glyph == Image {
  init(title: String, symbol: String, active: Bool = false, round: Bool, action: @escaping () -> Void) {
    self.init(title: title, active: active, round: round, action: action) { Image(systemName: symbol) }
  }
}

struct KeyBarGlyph: View {
  let item: KeyBarItem

  var body: some View {
    switch item {
    case .pad: Image(systemName: "dpad.fill")
    case .composer: Image(systemName: "text.bubble")
    case .snippets: Image(systemName: "curlybraces")
    case .clipboard: Image(systemName: "doc.on.clipboard")
    case .dictation: Image(systemName: "mic")
    case .control: Text("ctrl").font(.mono(10, weight: .semibold))
    case .alt: Text("alt").font(.mono(10, weight: .semibold))
    case .escape: Text("esc").font(.mono(10, weight: .medium))
    case .tab: Text("tab").font(.mono(10, weight: .medium))
    case .shiftTab: Text("⇧tab").font(.mono(9, weight: .medium))
    case .keyboard: Image(systemName: "keyboard")
    }
  }
}

private struct ArrowKey: View {
  let host: TerminalHost
  @Binding var showsPad: Bool
  let round: Bool
  @State private var steer = ArrowSteer()
  // Resets when the touch ends or the system cancels it, which onEnded doesn't hear.
  @GestureState private var touching = false
  @State private var holding: Task<Void, Never>?
  @State private var repeating: Task<Void, Never>?

  var body: some View {
    Image(systemName: "dpad.fill")
      .font(.system(size: round ? 15 : 14, weight: .medium))
      .foregroundStyle(showsPad ? Palette.accent : Palette.text)
      .frame(width: round ? keySize : 34, height: keySize)
      .barKey(keyShape(round), on: showsPad)
      .opacity(steer.steering ? 0 : 1)
      .anchorPreference(key: ArrowStickSpot.self, value: .bounds) {
        steer.steering ? ArrowStickSpot.Spot(bounds: $0, leaning: steer.leaning) : nil
      }
      .contentShape(keyShape(round))
      .gesture(
        DragGesture(minimumDistance: 0)
          .updating($touching) { _, touching, _ in touching = true }
          .onChanged { drag in
            if holding == nil {
              steer.touched()
              holding = Task {
                try? await Task.sleep(for: ArrowSteer.hold)

                if !Task.isCancelled { steer.held() }
              }
            }

            steer.dragged(drag.translation)
          }
          .onEnded { _ in
            if steer.lifted() { showsPad.toggle() }
          }
      )
      .onChange(of: touching) { _, now in
        guard !now else { return }

        holding?.cancel()
        holding = nil
        steer.ended()
      }
      .onChange(of: steer.leaning) { _, arrow in lean(arrow) }
      .animation(.snappy(duration: 0.2), value: steer.steering)
      .sensoryFeedback(.impact(weight: .medium), trigger: steer.steering) { _, now in now }
      .sensoryFeedback(.selection, trigger: steer.leaning) { _, now in now != nil }
      .accessibilityElement()
      .accessibilityLabel("Arrow pad")
      .accessibilityHint("Hold and slide to press the arrows")
      .accessibilityAddTraits(.isButton)
      .accessibilityAction { showsPad.toggle() }
  }

  private func lean(_ arrow: ArrowSteer.Arrow?) {
    repeating?.cancel()
    // Settle briefly before the first press and wait longer before repeating so holding on the
    // thumbstick steps cleanly without spraying extra arrow presses.
    repeating = arrow.map { arrow in
      KeyRepeat.start(initialDelay: 550, startInterval: 220, minInterval: 120, step: 15, settleDelay: 65) {
        host.press(arrow.key)
      }
    }
  }
}

extension ArrowSteer.Arrow {
  fileprivate var key: TerminalKey {
    switch self {
    case .up: .up
    case .down: .down
    case .left: .left
    case .right: .right
    }
  }

  fileprivate var turn: Double {
    switch self {
    case .up: 0
    case .right: 90
    case .down: 180
    case .left: 270
    }
  }
}

private struct ArrowStickSpot: PreferenceKey {
  struct Spot {
    let bounds: Anchor<CGRect>
    let leaning: ArrowSteer.Arrow?
  }

  static var defaultValue: Spot? { nil }

  static func reduce(value: inout Spot?, nextValue: () -> Spot?) { value = value ?? nextValue() }
}

private struct ArrowStick: View {
  let leaning: ArrowSteer.Arrow?

  var body: some View {
    ZStack {
      Circle().fill(Palette.panel)
      Circle().stroke(Palette.border, lineWidth: 1)

      if let turn = leaning?.turn {
        ZStack(alignment: .top) {
          QuarterWedge().fill(Palette.accent)
          Image(systemName: "arrowtriangle.up.fill")
            .font(.system(size: 10, weight: .bold))
            .foregroundStyle(Palette.onAccent)
            .padding(.top, 9)
        }
        .rotationEffect(.degrees(turn))
      }

      Circle().fill(Palette.bg.opacity(0.5)).frame(width: 20, height: 20)
    }
    .shadow(color: .black.opacity(0.35), radius: 8, y: 2)
  }
}

private nonisolated struct QuarterWedge: Shape {
  func path(in rect: CGRect) -> Path {
    let center = CGPoint(x: rect.midX, y: rect.midY)
    var path = Path()

    path.move(to: center)
    path.addArc(
      center: center, radius: min(rect.width, rect.height) / 2, startAngle: .degrees(-135), endAngle: .degrees(-45),
      clockwise: false)
    path.closeSubpath()

    return path
  }
}

private struct TextKey: View {
  let title: String
  let label: String
  let round: Bool
  let action: () -> Void

  var body: some View {
    Button(action: action) {
      Text(title)
        .font(.mono(12, weight: .medium))
        .foregroundStyle(Palette.text)
        .lineLimit(1)
        .minimumScaleFactor(0.6)
        .padding(.horizontal, round ? 2 : 5)
        .frame(minWidth: round ? keySize : 36, maxWidth: round ? keySize : nil, minHeight: keySize)
        .barKey(keyShape(round))
    }
    .buttonStyle(.plain)
    .accessibilityLabel(label)
  }
}

private struct StickyKey: View {
  let title: String
  let label: String
  @Binding var state: TerminalKeyboard.Sticky
  let round: Bool

  var body: some View {
    let shape = keyShape(round)

    Text(title)
      .font(.mono(12, weight: .semibold))
      .foregroundStyle(state == .locked ? Palette.onAccent : state == .once ? Palette.accent : Palette.text)
      .frame(minWidth: keySize, minHeight: keySize)
      .background(state == .locked ? Palette.accent : state == .once ? Palette.accentSoft : .clear, in: shape)
      .contentShape(shape)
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
