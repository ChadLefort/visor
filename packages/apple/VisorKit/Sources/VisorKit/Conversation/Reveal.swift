import Foundation

// oxlint-disable-next-line visor/comments -- mirrors web reveal.ts and shared fixtures
/// A reply's text as it types, the web's `reveal.ts`. Text arrives in bursts,
/// from a few times a second to all at once, and this types it out a letter at a time at an even
/// pace from where the reader is. Times are milliseconds and lengths UTF-16, as on the web, so
/// `typing.fixtures.json` holds both to the same steps.
public struct Reveal: Sendable {
  public static let basePace = 16.0
  public static let maxPace = 40.0
  static let lagMs = 1000.0
  public static let deadlineMs = 1500.0
  static let easeMs = 300.0
  public static let restMs = 300.0
  // About a frame: the least time left to keep a deadline, and how long ago a letter can be due
  // before typing takes it as having waited for the stream and starts again from now.
  static let frameMs = 16.0
  /// How long the cursor takes to go once the whole reply shows: lit, dark and lit for 0.4 s each,
  /// as the web's `typed-caret` blinks, before the stored message takes its place.
  public static let cursorEndMs = 1200.0

  struct Arrival: Sendable {
    var count: Int
    let at: Double
  }

  public private(set) var text: String
  var progress: TypingProgress
  var typed: TypingUnits.Typed
  public private(set) var shown: Int
  public private(set) var pace = Reveal.basePace
  var due = 0.0
  var at: Double?
  var arrivals: [Arrival] = []
  var counted = 0
  var changed: (length: Int, at: Double)?
  /// How often the text was replaced rather than continued.
  public private(set) var restarts = 0

  public init(_ text: String, shown: Int, ended: Bool = false) {
    self.text = text
    self.shown = shown
    progress = ended ? .ended : .streaming
    typed = TypingUnits.units(text, progress)
  }

  public var caughtUp: Bool { shown >= length(text) }

  private static func typing(_ units: [TypingUnit], _ shown: Int) -> Int {
    var low = 0
    var high = units.count

    while low < high {
      let middle = (low + high) >> 1

      if units[middle].end > shown { high = middle } else { low = middle + 1 }
    }

    return low
  }

  private func pace(_ next: Int, _ now: Double) -> Double {
    let waiting = Double(typed.units.count - next)
    let wanted = min(Self.maxPace, max(Self.basePace, waiting * 1000 / Self.lagMs))
    let elapsed = now - (at ?? now)
    let eased = pace + (wanted - pace) * (1 - exp(-elapsed / Self.easeMs))

    return arrivals.reduce(eased) { pace, arrival in
      max(pace, Double(arrival.count - next) * 1000 / max(Self.frameMs, arrival.at + Self.deadlineMs - now))
    }
  }

  private func following(_ now: Double, ended: Bool) -> Reveal {
    var next = self
    let textLength = length(text)
    let lengthChanged = changed?.length != textLength

    if lengthChanged { next.changed = (textLength, now) }

    let since = next.changed?.at ?? now
    let progress: TypingProgress = ended ? .ended : now - since >= Self.restMs ? .rested : .streaming

    if progress != self.progress {
      next.progress = progress
      next.typed = TypingUnits.units(text, progress, after: typed)
    }

    let count = next.typed.units.count
    let arrived = count > counted

    guard lengthChanged || progress != self.progress || arrived else { return self }

    if arrived { next.arrivals.append(Arrival(count: count, at: now)) }

    next.counted = count

    return next
  }

  public func step(_ now: Double, ended: Bool = false) -> Reveal {
    var current = following(now, ended: ended)
    let units = current.typed.units
    var next = Self.typing(units, current.shown)

    guard next < units.count else { return current }

    let pace = current.pace(next, now)
    var shown = current.shown
    var due = max(current.due, now - Self.frameMs)

    while next < units.count && due <= now {
      let unit = units[next]

      shown = min(unit.end, max(shown + 1, unit.from))
      due += 1000 / pace / Double(unit.end - unit.from + 1)

      if shown >= unit.end { next += 1 }
    }

    current.shown = shown
    current.pace = pace
    current.due = due
    current.at = now
    current.arrivals.removeAll { $0.count <= next }

    return current
  }

  public func following(_ text: String, ended: Bool = false) -> Reveal {
    var next = self
    let progress: TypingProgress = ended ? .ended : .streaming
    let grew = text.utf8.starts(with: self.text.utf8)
    let typed = TypingUnits.units(text, progress, after: grew ? self.typed : nil)
    let count = typed.units.count

    if !grew {
      next.shown = zip(text.utf16, self.text.utf16.prefix(shown)).prefix { $0 == $1 }.count
      next.restarts += 1
    }

    next.text = text
    next.progress = progress
    next.typed = typed
    next.counted = min(counted, count)
    next.arrivals = arrivals.map { Arrival(count: min($0.count, count), at: $0.at) }

    return next
  }

  public static func cursorLit(after ms: Double) -> Bool? {
    guard ms < cursorEndMs else { return nil }

    return Int(max(0, ms) / 400) != 1
  }
}

private func length(_ text: String) -> Int { text.utf16.count }
