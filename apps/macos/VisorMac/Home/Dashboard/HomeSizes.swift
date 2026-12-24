import SwiftUI
import VisorKit

struct HomeSizes {
  nonisolated static let page = "home"
  nonisolated static let lastEye = "home.eye"
  static let firstEye = rule.small
  static let top = Space.xs
  static let foot = Space.md
  static let bottom = Space.xl
  static let gap: CGFloat = 28
  static let restingComposer: CGFloat = 161
  static let summary = Font.system(size: 15.5)

  private static let words: CGFloat = 83
  private static let line: CGFloat = 33
  private static let rows: ClosedRange<CGFloat> = 27...HomeGridLayout.row
  private static let lowRow: CGFloat = 38
  private static let rule = DesktopLayout.shared.home.eye
  private static let eyes: ClosedRange<CGFloat> = rule.least...rule.most
  private static let usualEye: CGFloat = 200
  private static let titles: ClosedRange<CGFloat> = 14...50
  private static let raised = 56 / rule.most

  let eye: CGFloat
  let lift: CGFloat
  let title: CGFloat
  let row: CGFloat
  let words: ClosedRange<CGFloat>

  // oxlint-disable-next-line visor/comments -- JetBrains Mono line box is taller than the web's
  /// JetBrains Mono's line box runs taller than the desktop's, so its gaps are the desktop's less the difference.
  var greeting: HomeGreetingGaps {
    HomeGreetingGaps(title: title, lines: 14, size: 38, tracking: 0.02, weight: .ultraLight)
  }

  init(_ boxes: [HomeBox], in pane: CGSize, width: CGFloat, composer: CGFloat, summary: Int) {
    let lines = Self.words + CGFloat(summary - 1) * Self.line
    let wide = width >= HomeGridLayout.wide
    let growth = (Self.titles.upperBound - Self.titles.lowerBound) / (Self.eyes.upperBound - Self.eyes.lowerBound)
    let grid = { HomeGridLayout(boxes: boxes, row: $0).height(width) }
    let page =
      pane.height - Self.foot - Self.top - Self.bottom - lines - Self.gap
    let resting = page - Self.restingComposer
    let usual = Self.usualEye + Self.titles.lowerBound + (Self.usualEye - Self.eyes.lowerBound) * growth
    let tall = grid(Self.rows.upperBound)
    let lowest = boxes.contains { $0.h == 1 } ? Self.lowRow : Self.rows.lowerBound
    let low = grid(lowest)
    let squeeze = wide && tall > low ? min(1, max(0, (tall - resting + usual) / (tall - low))) : 0

    row = (Self.rows.upperBound - squeeze * (Self.rows.upperBound - lowest)).rounded(.down)

    let used = grid(row)
    let left = (resting - used - Self.titles.lowerBound + Self.eyes.lowerBound * growth) / (1 + growth)
    let least = min(Self.rule.small, pane.width * Self.rule.across, pane.height * Self.rule.down)
    let fit = min(Self.eyes.upperBound, pane.width * Self.rule.across, max(Self.eyes.lowerBound, least, left))

    eye = (fit / 4).rounded(.down) * 4
    title = (Self.titles.lowerBound + max(0, eye - Self.eyes.lowerBound) * growth).rounded()
    words = eye / 2 + title...eye / 2 + title + lines
    lift = max(0, min(eye * Self.raised, (page - composer - used - eye - title) / 2)).rounded()
  }
}
