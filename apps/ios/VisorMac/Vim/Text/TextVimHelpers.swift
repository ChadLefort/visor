import AppKit
import SwiftUI
import VisorKit

struct LeaveSequenceReader {
  private struct Held {
    let chord: KeyChord
    let typed: Int
  }

  private var held: [Held] = []
  private var heldAt: TimeInterval = 0

  mutating func reset() {
    held = []
    heldAt = 0
  }

  mutating func read(_ chord: KeyChord, at timestamp: TimeInterval, keys: KeyMap) -> Int? {
    let sequences = keys.sequences("insert.leave")

    guard !sequences.isEmpty else {
      reset()
      return nil
    }

    let wait =
      Double(KeyBindings.sequenceWait.components.seconds)
      + Double(KeyBindings.sequenceWait.components.attoseconds) / 1e18
    let earlier = !held.isEmpty && (timestamp - heldAt) < wait ? held : []

    held = []
    heldAt = 0

    let typed = !chord.held && chord.key.utf16.count == 1 ? chord.key.utf16.count : 0
    let entry = Held(chord: chord, typed: typed)
    let candidates = earlier.isEmpty ? [[entry]] : [earlier + [entry], [entry]]

    for candidate in candidates {
      let chords = candidate.map(\.chord)
      var prefix = false

      for sequence in sequences where sequence.count >= chords.count && sequence.starts(with: chords) {
        if sequence.count == chords.count {
          return candidate.dropLast().reduce(0) { $0 + $1.typed }
        }

        prefix = true
      }

      if prefix {
        held = candidate
        heldAt = timestamp
        return nil
      }
    }

    return nil
  }
}

enum TextVimMultiline {
  static func openLine(in state: PromptState, above: Bool) -> PromptState {
    let units = Array(state.text.utf16)
    let clamped = min(max(state.cursor, 0), units.count)
    let (lineStart, lineEnd) = lineBounds(in: units, at: clamped)
    var updated = units
    let nextCursor: Int

    if above {
      updated.insert(0x0A, at: lineStart)
      nextCursor = lineStart
    } else {
      updated.insert(0x0A, at: lineEnd)
      nextCursor = lineEnd + 1
    }

    return PromptState(
      text: String(decoding: updated, as: UTF16.self), cursor: nextCursor, mode: .insert, pending: "", anchor: nil)
  }

  static func moveVertical(in state: PromptState, down: Bool, steps: Int) -> PromptState? {
    let units = Array(state.text.utf16)

    guard units.contains(0x0A) else { return nil }

    let lines = lineRanges(in: units)
    let clamped = min(max(state.cursor, 0), max(0, units.count - 1))

    guard let row = lines.firstIndex(where: { clamped >= $0.start && clamped <= $0.end }) else { return nil }

    let column = clamped - lines[row].start
    let targetRow = min(max(row + (down ? steps : -steps), 0), lines.count - 1)

    guard targetRow != row else { return nil }

    let target = lines[targetRow]
    let length = target.end - target.start
    let offset = length == 0 ? 0 : min(column, length - 1)

    return PromptState(
      text: state.text, cursor: target.start + offset, mode: state.mode, pending: "", anchor: state.anchor)
  }

  private static func lineBounds(in units: [UInt16], at index: Int) -> (start: Int, end: Int) {
    var start = index

    while start > 0, units[start - 1] != 0x0A { start -= 1 }

    var end = index

    while end < units.count, units[end] != 0x0A { end += 1 }

    return (start, end)
  }

  private static func lineRanges(in units: [UInt16]) -> [(start: Int, end: Int)] {
    var result: [(start: Int, end: Int)] = []
    var start = 0

    for index in units.indices where units[index] == 0x0A {
      result.append((start, index))
      start = index + 1
    }

    result.append((start, units.count))

    return result
  }
}

struct TextVimRegistration {
  var kind: PromptKind = .field
  var multiline = false
  var styled = true
  var leader = false
  var canSend: (() -> Bool)?
  var onSend: (() -> Void)?
  var onLeave: (() -> Void)?
  var onScroll: ((VimMotion) -> Void)?
  var onPickerMove: ((PromptAction.Move, Int?) -> Void)?
  var onPickerClose: (() -> Void)?
}

extension View {
  func vimTextField(_ registration: TextVimRegistration = TextVimRegistration()) -> some View {
    background { TextVimAnchor(registration: registration) }
  }

  func vimDrawsOwnRowRing() -> some View {
    background { VimOwnRowRingMarker() }
  }
}

private struct TextVimAnchor: NSViewRepresentable {
  let registration: TextVimRegistration

  func makeNSView(context: Context) -> TextVimAnchorView { TextVimAnchorView(registration: registration) }

  func updateNSView(_ view: TextVimAnchorView, context: Context) { view.registration = registration }
}

final class TextVimAnchorView: NSView {
  var registration: TextVimRegistration

  init(registration: TextVimRegistration) {
    self.registration = registration
    super.init(frame: .zero)
  }

  @available(*, unavailable)
  required init?(coder: NSCoder) { nil }

  override func hitTest(_ point: NSPoint) -> NSView? { nil }

  override func viewDidMoveToWindow() {
    super.viewDidMoveToWindow()

    if window != nil { TextVim.shared.registerAnchor(self) } else { TextVim.shared.unregisterAnchor(self) }
  }
}

private struct VimOwnRowRingMarker: NSViewRepresentable {
  func makeNSView(context: Context) -> VimOwnRowRingView { VimOwnRowRingView() }

  func updateNSView(_ view: VimOwnRowRingView, context: Context) {}
}

final class VimOwnRowRingView: NSView {
  private static var markers: [WeakMarker] = []

  private struct WeakMarker {
    weak var view: VimOwnRowRingView?
  }

  override func hitTest(_ point: NSPoint) -> NSView? { nil }

  override func viewDidMoveToWindow() {
    super.viewDidMoveToWindow()
    Self.markers.removeAll { $0.view == nil || $0.view === self }

    if window != nil { Self.markers.append(WeakMarker(view: self)) }
  }

  static func contains(_ view: NSView) -> Bool {
    guard let window = view.window else { return false }

    markers.removeAll { $0.view == nil }

    let target = (view as? NSTableView)?.enclosingScrollView ?? view
    let frame = target.convert(target.bounds, to: nil)

    guard !frame.isEmpty else { return false }

    let center = CGPoint(x: frame.midX, y: frame.midY)

    return markers.contains { entry in
      guard let marker = entry.view, marker.window === window, !marker.isHiddenOrHasHiddenAncestor else { return false }

      return marker.convert(marker.bounds, to: nil).insetBy(dx: -4, dy: -4).contains(center)
    }
  }
}
