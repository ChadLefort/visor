import SwiftUI

// oxlint-disable-next-line visor/comments -- macOS text styles run 10 to 11 pt
/// The Mac's text styles run 10 to 11 pt.
enum ServerType {
  #if os(macOS)
    static let label = Font.system(size: 14)
    static let value = Font.mono(14, weight: .medium)
    static let detail = Font.system(size: 13)
    static let small = Font.system(size: 13)
    static let note = Font.system(size: 14)
    static let medium = Font.system(size: 14, weight: .medium)
    static let chartTitle = Font.system(size: 16, weight: .semibold)
    static let legend = Font.mono(13)
    static let axis = Font.mono(12)
    static let code = Font.mono(13)

    static func reading(_ weight: Font.Weight = .medium) -> Font { .mono(14, weight: weight) }
  #else
    static let label = Font.subheadline
    static let value = Font.mono(13, weight: .medium)
    static let detail = Font.caption
    static let small = Font.caption2
    static let note = Font.footnote
    static let medium = Font.footnote.weight(.medium)
    static let chartTitle = Font.subheadline.weight(.semibold)
    static let legend = Font.mono(12)
    static let axis = Font.mono(10)
    static let code = Font.mono(11)

    static func reading(_ weight: Font.Weight = .medium) -> Font { .mono(12, weight: weight) }
  #endif
}
