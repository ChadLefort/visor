import SwiftUI

#if os(macOS)
  // oxlint-disable-next-line visor/comments -- macOS text style point sizes
  /// The Mac's text styles run 10 to 13 points, so each style takes the board's size.
  enum ChatFont {
    static let title3 = Font.desk(.cardTitle)
    static let body = Font.desk(.reading)
    static let callout = Font.desk(.row)
    static let subheadline = Font.desk(.row)
    static let footnote = Font.desk(.body)
    static let caption = Font.desk(.caption)
    static let caption2 = Font.desk(.tag)
    static let chip = Font.desk(.body)
    static let chipName = Font.mono(.body)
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
