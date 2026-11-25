import SwiftUI
import TerminalCore
import VisorKit

enum KeyBarItem: String, CaseIterable, Identifiable {
  case pad, composer, panes, snippets, control, alt, escape, tab, shiftTab, clipboard, dictation, keyboard

  var id: String { rawValue }

  var title: String {
    switch self {
    case .pad: "Arrow pad"
    case .composer: "Composer"
    case .panes: "Panes"
    case .snippets: "Snippets"
    case .control: "Control"
    case .alt: "Alt"
    case .escape: "Escape"
    case .tab: "Tab"
    case .shiftTab: "Shift Tab"
    case .clipboard: "Paste"
    case .dictation: "Dictation"
    case .keyboard: "Keyboard"
    }
  }
}

/// The key bar's three parts: keys pinned at the left end, keys that scroll, and keys pinned at the
/// right end.
struct KeyBarLayout: Equatable {
  var left: [KeyBarItem]
  var middle: [KeyBarItem]
  var right: [KeyBarItem]

  static let standard = KeyBarLayout(
    left: [.composer, .panes, .snippets], middle: [.control, .alt, .escape, .tab, .shiftTab, .clipboard, .dictation],
    right: [.pad, .keyboard])

  init(left: [KeyBarItem], middle: [KeyBarItem], right: [KeyBarItem]) {
    self.left = left
    self.middle = middle
    self.right = right
  }

  /// Read from three comma lists split by `|`. Anything else gives the standard bar, and a key this
  /// build has that the saved bar lacks scrolls, so no key goes missing.
  init(saved: String) {
    let parts = saved.split(separator: "|", omittingEmptySubsequences: false)

    guard parts.count == 3 else {
      self = .standard

      return
    }

    var seen = Set<KeyBarItem>()
    let read = parts.map { part in
      part.split(separator: ",").compactMap { KeyBarItem(rawValue: String($0)) }.filter { seen.insert($0).inserted }
    }

    self.init(left: read[0], middle: read[1] + KeyBarItem.allCases.filter { !seen.contains($0) }, right: read[2])
  }

  var saved: String { [left, middle, right].map { $0.map(\.rawValue).joined(separator: ",") }.joined(separator: "|") }
}

struct TerminalBar: View {
  let host: TerminalHost
  @Binding var showsPad: Bool
  @Binding var showsPanes: Bool
  @AppStorage(TerminalSettings.keyBar) private var order = ""

  var body: some View {
    let layout = KeyBarLayout(saved: order)
    let shown = { (items: [KeyBarItem]) in items.filter { $0 != .panes || host.paneCount > 1 } }

    HStack(spacing: 6) {
      pinned(shown(layout.left))

      ComposerChips {
        ForEach(shown(layout.middle)) { item($0, round: false) }
      }
      .padding(5)
      .glassEffect(Palette.glass, in: .capsule)

      pinned(shown(layout.right))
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
      .glassEffect(Palette.glass, in: .capsule)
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
    case .panes:
      IconKey(title: "Panes", active: showsPanes, round: round) {
        showsPanes.toggle()
      } glyph: {
        PanesGlyph()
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

/// Every key is this tall, so the bar's capsules line up.
private let keySize: CGFloat = 36

extension View {
  /// A key in the bar is its glyph alone, with a tint behind it only while it's on.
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

/// The Panes key's mark, as the pager draws a tab: one tall pane on the left and two stacked on the
/// right. No SF Symbol draws that split, so it's stroked at the symbols' weight.
struct PanesGlyph: View {
  var body: some View {
    PanesShape().stroke(style: StrokeStyle(lineWidth: 1.6, lineJoin: .round)).frame(width: 17, height: 14)
  }
}

private nonisolated struct PanesShape: Shape {
  func path(in rect: CGRect) -> Path {
    var path = Path(roundedRect: rect.insetBy(dx: 0.8, dy: 0.8), cornerRadius: 3)

    path.move(to: CGPoint(x: rect.midX, y: rect.minY + 0.8))
    path.addLine(to: CGPoint(x: rect.midX, y: rect.maxY - 0.8))
    path.move(to: CGPoint(x: rect.midX, y: rect.midY))
    path.addLine(to: CGPoint(x: rect.maxX - 0.8, y: rect.midY))

    return path
  }
}

struct KeyBarGlyph: View {
  let item: KeyBarItem

  var body: some View {
    switch item {
    case .pad: Image(systemName: "dpad.fill")
    case .composer: Image(systemName: "text.bubble")
    case .panes: PanesGlyph()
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

/// A tap opens the floating pad. A hold, or a slide off the key, turns it into a stick that keeps
/// pressing the arrow it leans toward.
private struct ArrowKey: View {
  let host: TerminalHost
  @Binding var showsPad: Bool
  let round: Bool
  @State private var steering = false
  /// Whether this touch steered, so letting go doesn't also open the pad.
  @State private var steered = false
  @State private var leaning: TerminalKey?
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
      .opacity(steering ? 0 : 1)
      .anchorPreference(key: ArrowStickSpot.self, value: .bounds) {
        steering ? ArrowStickSpot.Spot(bounds: $0, leaning: leaning) : nil
      }
      .contentShape(keyShape(round))
      .gesture(
        DragGesture(minimumDistance: 0)
          .updating($touching) { _, touching, _ in touching = true }
          .onChanged { drag in
            if holding == nil {
              steered = false
              holding = Task {
                try? await Task.sleep(for: .milliseconds(250))

                if !Task.isCancelled { steer() }
              }
            }

            if hypot(drag.translation.width, drag.translation.height) > 12 { steer() }

            if steering { lean(Self.arrow(drag.translation)) }
          }
          .onEnded { _ in
            if !steered { showsPad.toggle() }
          }
      )
      .onChange(of: touching) { _, now in
        guard !now else { return }

        holding?.cancel()
        holding = nil
        lean(nil)
        steering = false
      }
      .animation(.snappy(duration: 0.2), value: steering)
      .sensoryFeedback(.impact(weight: .medium), trigger: steering) { _, now in now }
      .sensoryFeedback(.selection, trigger: leaning) { _, now in now != nil }
      .accessibilityElement()
      .accessibilityLabel("Arrow pad")
      .accessibilityHint("Hold and slide to press the arrows")
      .accessibilityAddTraits(.isButton)
      .accessibilityAction { showsPad.toggle() }
  }

  private func steer() {
    steering = true
    steered = true
  }

  private func lean(_ arrow: TerminalKey?) {
    guard arrow != leaning else { return }

    repeating?.cancel()
    leaning = arrow
    repeating = arrow.map { arrow in KeyRepeat.start { host.press(arrow) } }
  }

  private static func arrow(_ lean: CGSize) -> TerminalKey? {
    guard hypot(lean.width, lean.height) > 14 else { return nil }

    if abs(lean.width) > abs(lean.height) { return lean.width > 0 ? .right : .left }

    return lean.height > 0 ? .down : .up
  }
}

private struct ArrowStickSpot: PreferenceKey {
  struct Spot {
    let bounds: Anchor<CGRect>
    let leaning: TerminalKey?
  }

  static var defaultValue: Spot? { nil }

  static func reduce(value: inout Spot?, nextValue: () -> Spot?) { value = value ?? nextValue() }
}

private struct ArrowStick: View {
  let leaning: TerminalKey?

  var body: some View {
    ZStack {
      Circle().fill(Palette.panel)
      Circle().stroke(Palette.border, lineWidth: 1)

      if let turn = leaning.flatMap(Self.turn) {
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

  private static func turn(_ arrow: TerminalKey) -> Double? {
    switch arrow {
    case .up: 0
    case .right: 90
    case .down: 180
    case .left: 270
    default: nil
    }
  }
}

/// The top quarter of a circle, which the stick turns to the arrow it presses.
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
