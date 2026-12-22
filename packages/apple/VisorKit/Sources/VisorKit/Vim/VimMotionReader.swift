import Foundation

public enum VimMotion: String, CaseIterable, Sendable {
  case down, up, left, right, first, last, center
  case halfDown = "half-down"
  case halfUp = "half-up"
  case pageDown = "page-down"
  case pageUp = "page-up"
}

public struct VimMotionKey: Sendable, Equatable {
  public let motion: VimMotion
  public let count: Int?

  public init(motion: VimMotion, count: Int?) {
    self.motion = motion
    self.count = count
  }
}

public enum VimMotionRead: Sendable, Equatable {
  case pending
  case motion(VimMotionKey)
}

public struct VimPress: Sendable {
  public let key: String
  public let control: Bool
  public let option: Bool
  public let command: Bool
  public let shift: Bool
  public let at: Duration

  public init(
    key: String, control: Bool = false, option: Bool = false, command: Bool = false, shift: Bool = false,
    at: Duration
  ) {
    self.key = key
    self.control = control
    self.option = option
    self.command = command
    self.shift = shift
    self.at = at
  }
}

public struct VimMotionReader: Sendable {
  private enum Found: Equatable {
    case pending
    case motion(VimMotion)
  }

  public private(set) var unusedCount: Int?
  private var count: [UInt16] = []
  private var earlier: [VimPress] = []
  private var earlierAt: Duration?

  public init() {}

  public mutating func read(_ press: VimPress, keys: KeyMap? = nil) -> VimMotionRead? {
    let plain = !press.control && !press.command && !press.option
    let digit = press.key.utf16.count == 1 && press.key.utf16.allSatisfy(PromptCommand.isDigit)

    if plain && digit && (press.key != "0" || !count.isEmpty) {
      count += press.key.utf16

      return .pending
    }

    let found = sequence(press, keys: keys)

    if found == .pending { return .pending }

    let typed = count.isEmpty ? nil : PromptCommand.value(count)

    count = []

    guard case .motion(let motion)? = found else {
      unusedCount = typed

      return nil
    }

    return .motion(VimMotionKey(motion: motion, count: typed))
  }

  public mutating func reset() {
    unusedCount = nil
    count = []
    earlier = []
    earlierAt = nil
  }

  private mutating func sequence(_ press: VimPress, keys: KeyMap?) -> Found? {
    let wait = Duration.milliseconds(VimRules.shared.sequenceMs)
    let held = earlierAt.map { press.at - $0 < wait } == true ? earlier : []

    earlier = []
    earlierAt = nil

    for presses in held.isEmpty ? [[press]] : [held + [press], [press]] {
      let found = Self.find(presses, keys: keys)

      if found == .pending {
        earlier = presses
        earlierAt = press.at
      }

      if let found { return found }
    }

    return nil
  }

  private static func find(_ presses: [VimPress], keys: KeyMap?) -> Found? {
    var started = false

    for entry in VimRules.shared.motions {
      let sequences: [[VimRules.Chord]] =
        keys.map { map in
          map.sequences(entry.action).map { chords in
            chords.map { VimRules.Chord(mod: $0.mod, ctrl: $0.ctrl, alt: $0.alt, shift: $0.shift, key: $0.key) }
          }
        } ?? entry.keys

      for chords in sequences where chords.count >= presses.count {
        let fits = zip(chords, presses).allSatisfy { $0.matches($1) }

        if fits && chords.count == presses.count, let motion = VimMotion(rawValue: entry.motion) {
          return .motion(motion)
        }

        started = started || fits
      }
    }

    return started ? .pending : nil
  }
}
