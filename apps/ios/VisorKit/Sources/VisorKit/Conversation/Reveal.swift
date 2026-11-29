import Foundation

/// A reply's text as it types, the web's `useRevealedText.ts` without React. Text arrives in bursts,
/// from a few times a second to all at once, and this types it out a letter at a time at an even
/// pace from where the reader is. Times are milliseconds and lengths UTF-16, as on the web, so
/// `typing.fixtures.json` holds both to the same steps.
public struct Reveal: Sendable {
  /// How fast a reply types when the stream keeps ahead of it, in words a second.
  public static let basePace = 16.0
  /// The fastest a reply types to catch up with a stream ahead of it, while it still reads as typing.
  public static let maxPace = 40.0
  /// How far behind the stream typing aims to stay, so a burst types out over about this long.
  static let lagMs = 1000.0
  /// The longest any word waits once it has arrived, so a reply finishes this long after its last
  /// word arrives at most.
  public static let deadlineMs = 1500.0
  /// How quickly the pace eases toward what the words waiting ask for.
  static let easeMs = 300.0
  /// How long a last word that may still be arriving waits for the rest before it types anyway.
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
  var units: [TypingUnit]
  /// How much of `text` shows, in UTF-16.
  public private(set) var shown: Int
  /// Words a second.
  public private(set) var pace = Reveal.basePace
  /// When the next letter is due.
  var due = 0.0
  /// When the last step ran.
  var at: Double?
  /// How many units there were when more arrived, and when, while any of them waits to type.
  var arrivals: [Arrival] = []
  /// How many units have arrived.
  var counted = 0
  /// The text's length when it last changed, and when.
  var changed: (length: Int, at: Double)?

  /// A reveal of `text` with `shown` of it already showing: none for a fresh reply, all of one that
  /// was there before the screen opened.
  public init(_ text: String, shown: Int, ended: Bool = false) {
    self.text = text
    self.shown = shown
    progress = ended ? .ended : .streaming
    units = TypingUnits.units(text, progress)
  }

  /// Whether all of `text` shows.
  public var caughtUp: Bool { shown >= length(text) }

  /// `text`'s units, keeping these up to the reply's last settled block when the texts agree that
  /// far, so a long reply scans only its newest block again.
  private func units(for next: String, _ progress: TypingProgress) -> [TypingUnit] {
    let split = TypingUnits.settled(next)

    if length(text) >= split, next.utf16.starts(with: text.utf16.prefix(split)) {
      return units.filter { $0.end <= split } + TypingUnits.units(next, progress, from: split)
    }

    // More than a block arrived at once. What `text` settled still holds, unless a word before it
    // waits for syntax that closes past it.
    let head = TypingUnits.settled(text)
    let kept = units.filter { $0.end <= head }
    let typed = kept.last?.end ?? 0
    let waiting = text.utf16.dropFirst(typed).prefix(head - typed)

    guard head > 0, next.utf16.starts(with: text.utf16), waiting.allSatisfy({ [9, 10, 13, 32].contains($0) }) else {
      return TypingUnits.units(next, progress)
    }

    return kept + TypingUnits.units(next, progress, from: head)
  }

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
    let waiting = Double(units.count - next)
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
      next.units = units(for: text, progress)
    }

    let arrived = next.units.count > counted

    guard lengthChanged || progress != self.progress || arrived else { return self }

    if arrived { next.arrivals.append(Arrival(count: next.units.count, at: now)) }

    next.counted = next.units.count

    return next
  }

  /// What shows at `now`. A burst of text types out as an even run rather than landing at once.
  public func step(_ now: Double, ended: Bool = false) -> Reveal {
    var current = following(now, ended: ended)
    let units = current.units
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

  /// The same reveal with `text` in place of what it had: what's shown stays, as far as they agree.
  public func following(_ text: String, ended: Bool = false) -> Reveal {
    var next = self
    let progress: TypingProgress = ended ? .ended : .streaming
    let units = units(for: text, progress)

    next.shown = zip(text.utf16, self.text.utf16.prefix(shown)).prefix { $0 == $1 }.count
    next.text = text
    next.progress = progress
    next.units = units
    next.counted = min(counted, units.count)
    next.arrivals = arrivals.map { Arrival(count: min($0.count, units.count), at: $0.at) }

    return next
  }

  /// Whether the cursor is lit `ms` after the whole reply shows, or nil once it has gone: lit, dark,
  /// lit for 0.4 s each, as the web's `typed-caret` steps.
  public static func cursorLit(after ms: Double) -> Bool? {
    guard ms < cursorEndMs else { return nil }

    return Int(max(0, ms) / 400) != 1
  }
}

private func length(_ text: String) -> Int { text.utf16.count }
