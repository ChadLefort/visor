import Foundation

// oxlint-disable-next-line visor/comments -- Chromium's download callbacks don't say whether a click led to them
/// One click allows one file. Without a click the person is asked, one file at a time, and after a no the site has to
/// wait for another click.
public struct DownloadGate: Sendable {
  public enum Answer: Equatable, Sendable {
    case save, ask, refuse
  }

  // oxlint-disable-next-line visor/comments -- the time Chromium itself lets a page act on a click
  static let clickLasts: TimeInterval = 5

  private var click: TimeInterval?
  private var declined: String?

  public init() {}

  public mutating func clicked(at time: TimeInterval) {
    click = time
    declined = nil
  }

  public mutating func decline(_ site: String) { declined = site }

  public mutating func answer(_ site: String, at time: TimeInterval, asking: Bool) -> Answer {
    if let click, time - click <= Self.clickLasts {
      self.click = nil

      return .save
    }

    return asking || declined == site ? .refuse : .ask
  }

  public mutating func handClick(to opened: inout DownloadGate) {
    opened.click = click
    click = nil
  }
}
