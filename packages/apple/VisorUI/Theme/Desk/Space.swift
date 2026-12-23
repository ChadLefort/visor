#if os(macOS)
  import SwiftUI

  nonisolated enum Space {
    static let xxs: CGFloat = 4
    static let xs: CGFloat = 8
    static let sm: CGFloat = 12
    static let md: CGFloat = 16
    static let lg: CGFloat = 20
    static let xl: CGFloat = 24
    static let xxl: CGFloat = 32
    static let xxxl: CGFloat = 40

    static let pageMargin: CGFloat = 56
    static let pageTop = lg
    static let pageBottom = xxxl
    static let belowToolbar: CGFloat = 6
    static let groupGap = xxxl
    static let headingGap = xs
    static let sectionGap = xxl
    static let rowX = md
    static let rowY: CGFloat = 12
    static let rowHeight: CGFloat = 52
    static let rowGap = sm
    static let rowRadius: CGFloat = 10
    static let cardRadius: CGFloat = 18
    static let floatInset: CGFloat = 10
    static let panelPadding = lg
    static let groupInset = xxs
    static let groupRadius = rowRadius + groupInset
  }
#endif
