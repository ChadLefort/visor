import SwiftUI
import TerminalCore
import VisorKit

/// What the terminal's bar holds, besides the keyboard key at its right end, in the order the owner
/// sorts it in Settings. The first sits at the left end; the rest scroll between the two ends.
enum KeyBarItem: String, CaseIterable, Identifiable {
  case pad, composer, panes, snippets, control, alt, escape, tab, shiftTab, clipboard, dictation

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
    case .clipboard: "Paste and copy"
    case .dictation: "Dictation"
    }
  }

  /// The order saved as ids, keeping what this build knows once each, and adding what it has that
  /// the saved order lacks at the end, so no item goes missing.
  static func arranged(_ saved: String) -> [KeyBarItem] {
    var seen = Set<KeyBarItem>()
    let kept = saved.split(separator: ",").compactMap { KeyBarItem(rawValue: String($0)) }.filter {
      seen.insert($0).inserted
    }

    return kept + allCases.filter { !seen.contains($0) }
  }

  static func saved(_ items: [KeyBarItem]) -> String { items.map(\.rawValue).joined(separator: ",") }
}

/// The terminal's bar, on the keyboard while it's up and at the foot of the screen while it's down:
/// the owner's items in their order, the first as a circle at the left end and the rest scrolling,
/// and the keyboard itself as a circle at the right end.
struct TerminalBar: View {
  let host: TerminalHost
  @Binding var showsPad: Bool
  @Binding var showsPanes: Bool
  @AppStorage(TerminalSettings.keyBar) private var order = ""

  /// The bar's room at the foot of the screen, with the gap under it.
  static let height: CGFloat = 54
  /// How far the bar's glass reaches over the terminal's last rows.
  static let overlap: CGFloat = 14

  var body: some View {
    let items = KeyBarItem.arranged(order).filter { $0 != .panes || host.paneCount > 1 }
    let keyboard = host.keyboard

    HStack(spacing: 6) {
      if let first = items.first { item(first, round: true) }

      ComposerChips {
        ForEach(items.dropFirst()) { item($0, round: false) }
      }

      IconKey(
        title: keyboard.keyboardShown ? "Hide keyboard" : "Show keyboard",
        symbol: keyboard.keyboardShown ? "keyboard.chevron.compact.down" : "keyboard", round: true
      ) {
        if keyboard.keyboardShown {
          host.hideKeyboard()
        } else {
          keyboard.panelOpen = false
          host.showKeyboard()
        }
      }
    }
    .padding(5)
    .glassEffect(Palette.glass, in: .capsule)
    .padding(.horizontal, 8)
    .padding(.bottom, 4)
    .frame(height: Self.height, alignment: .bottom)
  }

  @ViewBuilder
  private func item(_ item: KeyBarItem, round: Bool) -> some View {
    @Bindable var keyboard = host.keyboard
    let session = host.session

    switch item {
    case .pad:
      IconKey(title: "Arrow pad", symbol: "dpad.fill", active: showsPad, round: round) { showsPad.toggle() }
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
    case .clipboard:
      if session.selecting {
        IconKey(title: "Copy", symbol: "doc.on.doc", active: true, round: round) { session.copySelection() }
      } else {
        IconKey(title: "Paste", symbol: "doc.on.clipboard", round: round) { session.paste() }
      }
    case .dictation:
      IconKey(
        title: keyboard.listening ? "Stop dictating" : "Dictate", symbol: keyboard.listening ? "mic.fill" : "mic",
        active: keyboard.listening, round: round
      ) { host.dictate() }
    }
  }
}

/// A circle at an end of the bar, or a rounded key between them.
private func keyShape(_ round: Bool) -> AnyShape {
  round ? AnyShape(Circle()) : AnyShape(RoundedRectangle(cornerRadius: 9))
}

/// The side of a circle at an end of the bar, and the height of a key between them.
private let endSize: CGFloat = 38
private let keyHeight: CGFloat = 32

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
        .frame(width: round ? endSize : 34, height: round ? endSize : keyHeight)
        .keyCap(keyShape(round), on: active)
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

/// An item's mark in the Settings sort list: its symbol, the Panes mark, or the key's own text.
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
    }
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
        .frame(minWidth: round ? endSize : 36, maxWidth: round ? endSize : nil, minHeight: round ? endSize : keyHeight)
        .keyCap(keyShape(round))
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
  let round: Bool

  var body: some View {
    let shape = keyShape(round)

    Text(title)
      .font(.mono(12, weight: .semibold))
      .foregroundStyle(state == .locked ? Palette.onAccent : state == .once ? Palette.accent : Palette.text)
      .frame(minWidth: endSize, minHeight: round ? endSize : keyHeight)
      .background(
        state == .locked ? Palette.accent : state == .once ? Palette.accentSoft : Palette.panelLight, in: shape
      )
      .overlay {
        shape.stroke(state == .once ? Palette.accent : state == .off ? Palette.border : .clear, lineWidth: 1)
      }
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
