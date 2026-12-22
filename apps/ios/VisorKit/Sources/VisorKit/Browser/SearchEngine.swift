import Foundation

public struct SearchEngine: Decodable, Sendable, Hashable, Identifiable {
  struct Choices: Decodable, Sendable {
    let choices: [SearchEngine]
    let standard: String
  }

  public let id, name: String
  let searchUrl: String

  public static var all: [SearchEngine] { Contract.shared.searchEngines.choices }

  public var isStandard: Bool { id == Contract.shared.searchEngines.standard }

  public static func saved(_ id: String?) -> SearchEngine {
    all.first { $0.id == id } ?? all.first(where: \.isStandard) ?? all[0]
  }

  // oxlint-disable-next-line visor/comments -- the JavaScript function's own list
  // The characters JavaScript's encodeURIComponent leaves alone.
  private static let unescaped = CharacterSet(
    charactersIn: "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_.!~*'()")

  public func url(for words: String) -> URL? {
    let trimmed = words.trimmingCharacters(in: .whitespacesAndNewlines)

    guard !trimmed.isEmpty, let escaped = trimmed.addingPercentEncoding(withAllowedCharacters: Self.unescaped)
    else { return nil }

    return URL(string: searchUrl.replacingOccurrences(of: "{query}", with: escaped))
  }
}
