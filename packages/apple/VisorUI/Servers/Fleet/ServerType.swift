import SwiftUI

enum ServerType {
  #if os(macOS)
    static let label = Font.desk(.heading)
    static let value = Font.desk(.heading, weight: .medium)
    static let detail = Font.desk(.note)
    static let small = Font.desk(.note)
    static let note = Font.desk(.body)
    static let medium = Font.desk(.body, weight: .medium)
    static let chartTitle = Font.desk(.heading, weight: .semibold)
    static let legend = Font.mono(.note)
    static let axis = Font.desk(.tag)
    static let code = Font.mono(.note)

    static func reading(_ weight: Font.Weight = .medium) -> Font { .mono(.body, weight: weight) }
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
