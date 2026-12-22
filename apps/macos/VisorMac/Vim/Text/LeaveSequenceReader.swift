import Foundation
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
