import SwiftUI

// oxlint-disable-next-line visor/comments -- macOS text style point sizes
/// The Mac's text styles run 10 to 13 points, so each style takes the board's size.
enum ChatFont {
  static let title = Font.system(size: 22)
  static let title3 = Font.system(size: 17)
  static let headline = Font.system(size: 15, weight: .semibold)
  static let body = Font.system(size: 15)
  static let callout = Font.system(size: 14)
  static let subheadline = Font.system(size: 14)
  static let footnote = Font.system(size: 13)
  static let caption = Font.system(size: 12)
  static let caption2 = Font.system(size: 11)
  static let chip = Font.system(size: 13)
  static let chipName = Font.mono(13)
}
