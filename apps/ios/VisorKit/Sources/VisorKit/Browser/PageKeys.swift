import Foundation

public enum BrowserStop: Equatable, Sendable {
  case bar, page

  public func next(_ side: PaneSide, hasPage: Bool) -> BrowserStop? {
    switch (self, side) {
    case (.page, .up): .bar
    case (.bar, .down): hasPage ? .page : nil
    default: nil
    }
  }
}

public struct PageKeys: Equatable, Sendable {
  public enum Answer: Equatable, Sendable {
    case take, pass
  }

  public private(set) var handsOver = false
  private var typing: Bool?
  private var waiting = false
  private var leaving = false

  public init() {}

  public var scrolls: Bool { typing == false && !waiting && !handsOver }

  public var mode: PromptMode? { typing.map { $0 || handsOver ? .insert : .normal } }

  public mutating func answer(_ chord: KeyChord) -> Answer? {
    guard !chord.held else { return nil }

    if chord.key == "Escape" {
      let handedOver = handsOver

      handsOver = false

      if handedOver, typing == false { return .take }

      leaving = typing == true

      return .pass
    }

    guard chord.key == "i", scrolls else { return nil }

    handsOver = true

    return .take
  }

  // oxlint-disable-next-line visor/comments -- Chromium runs the page in another process, so a key's effect is only known once the page reports it
  /// A key the page got can move the focus into a field, so until the page has said where the focus is it gets the
  /// next one too.
  public mutating func passed() { waiting = true }

  public mutating func landed() { handsOver = false }

  public mutating func heard(_ report: PageReport) -> Bool {
    typing = report.typing

    guard report.settled else { return false }

    let lets = leaving && report.unusedEscape && report.typing

    waiting = false
    leaving = false

    return lets
  }
}

public struct PageReport: Decodable, Equatable, Sendable {
  public let typing: Bool
  public let main: Bool
  public let settled: Bool
  public let unusedEscape: Bool

  public init(typing: Bool, main: Bool = true, settled: Bool = false, unusedEscape: Bool = false) {
    self.typing = typing
    self.main = main
    self.settled = settled
    self.unusedEscape = unusedEscape
  }
}
