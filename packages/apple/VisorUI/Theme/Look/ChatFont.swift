import SwiftUI

#if os(macOS)
  // oxlint-disable-next-line visor/comments -- macOS text style point sizes
  /// The Mac's text styles run 10 to 13 points, so each style takes the board's size.
  enum ChatFont {
    static let title3 = Font.system(size: 17)
    static let body = Font.system(size: 15)
    static let callout = Font.system(size: 14)
    static let subheadline = Font.system(size: 14)
    static let footnote = Font.system(size: 13)
    static let caption = Font.system(size: 12)
    static let caption2 = Font.system(size: 11)
    static let chip = Font.system(size: 13)
    static let chipName = Font.mono(13)
  }
#else
  enum ChatFont {
    static let title3 = Font.title3
    static let body = Font.body
    static let callout = Font.callout
    static let subheadline = Font.subheadline
    static let footnote = Font.footnote
    static let caption = Font.caption
    static let caption2 = Font.caption2
    static let chip = Font.caption.weight(.medium)
    static let chipName = Font.mono(12)
  }
#endif
