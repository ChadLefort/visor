import Foundation

public struct DownloadName: Equatable, Sendable {
  // oxlint-disable-next-line visor/comments -- APFS and HFS+ take names of up to 255 bytes
  private static let longest = 255
  private static let longestEnding = 32

  public let text: String
  private let stem: String
  private let ending: String

  public init(suggested: String) {
    // oxlint-disable-next-line visor/comments -- Finder shows a colon as a slash, and format characters can turn "exe.pdf" around
    let last = suggested.split(whereSeparator: { "/\\:".contains($0) }).last.map(String.init) ?? ""
    let shown = last.unicodeScalars.filter {
      ![.control, .format, .lineSeparator, .paragraphSeparator].contains($0.properties.generalCategory)
    }
    let visible = String(String.UnicodeScalarView(shown))
      .trimmingCharacters(in: .whitespaces)
      .drop { $0 == "." || $0.isWhitespace }
    let name = visible.isEmpty ? "download" : String(visible)
    let dot = name.lastIndex(of: ".").flatMap { name[$0...].utf8.count > Self.longestEnding ? nil : $0 }

    ending = dot.map { String(name[$0...]) } ?? ""
    stem = Self.shorten(dot.map { String(name[..<$0]) } ?? name, to: Self.longest - ending.utf8.count)
    text = stem + ending
  }

  func copy(_ number: Int) -> String {
    guard number > 0 else { return text }

    let mark = " (\(number))"

    return Self.shorten(stem, to: Self.longest - ending.utf8.count - mark.utf8.count) + mark + ending
  }

  private static func shorten(_ text: String, to bytes: Int) -> String {
    var short = text

    while short.utf8.count > bytes { short.removeLast() }

    return short
  }
}
