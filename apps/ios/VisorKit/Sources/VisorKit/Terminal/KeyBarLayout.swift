public enum KeyBarItem: String, CaseIterable, Identifiable, Sendable {
  case pad, composer, snippets, control, alt, escape, tab, shiftTab, clipboard, dictation, keyboard

  public var id: String { rawValue }

  public var title: String {
    switch self {
    case .pad: "Arrow pad"
    case .composer: "Composer"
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

public struct KeyBarLayout: Equatable, Sendable {
  public enum Part: Int, CaseIterable, Identifiable, Sendable {
    case left, middle, right

    public var id: Self { self }

    public var title: String {
      switch self {
      case .left: "Pinned left"
      case .middle: "Scrolls"
      case .right: "Pinned right"
      }
    }

    public var move: String {
      switch self {
      case .left: "Pin left"
      case .middle: "Scroll"
      case .right: "Pin right"
      }
    }
  }

  public var left: [KeyBarItem]
  public var middle: [KeyBarItem]
  public var right: [KeyBarItem]

  public static let standard = KeyBarLayout(
    left: [.composer, .snippets], middle: [.control, .alt, .escape, .tab, .shiftTab, .clipboard, .dictation],
    right: [.pad, .keyboard])

  public init(left: [KeyBarItem], middle: [KeyBarItem], right: [KeyBarItem]) {
    self.left = left
    self.middle = middle
    self.right = right
  }

  public init(saved: String) {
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

  public var saved: String {
    [left, middle, right].map { $0.map(\.rawValue).joined(separator: ",") }.joined(separator: "|")
  }

  public func keys(_ part: Part) -> [KeyBarItem] {
    switch part {
    case .left: left
    case .middle: middle
    case .right: right
    }
  }

  public func with(_ keys: [KeyBarItem], in part: Part) -> KeyBarLayout {
    var changed = self

    switch part {
    case .left: changed.left = keys
    case .middle: changed.middle = keys
    case .right: changed.right = keys
    }

    return changed
  }

  public func moving(_ item: KeyBarItem, to part: Part) -> KeyBarLayout {
    let without = KeyBarLayout(
      left: left.filter { $0 != item }, middle: middle.filter { $0 != item }, right: right.filter { $0 != item })

    return without.with(without.keys(part) + [item], in: part)
  }
}
