import Foundation

public struct BrowserSuggestionsResponse: Decodable, Sendable, Hashable {
  public let suggestions: [String]
}

public struct BrowserSearch: Decodable, Sendable {
  public let name: String
  let searchUrl: String

  public static var shared: BrowserSearch { Contract.shared.browserSearch }

  public func url(for query: String) -> URL? {
    let trimmed = query.trimmingCharacters(in: .whitespacesAndNewlines)

    guard !trimmed.isEmpty else { return nil }

    var allowed = CharacterSet.urlQueryAllowed
    allowed.remove(charactersIn: "+&=?#")

    guard let encoded = trimmed.addingPercentEncoding(withAllowedCharacters: allowed) else { return nil }

    return URL(string: searchUrl.replacingOccurrences(of: "{query}", with: encoded))
  }
}

extension VisorClient {
  public func browserSuggestions(for query: String) async throws -> BrowserSuggestionsResponse {
    var allowed = CharacterSet.urlQueryAllowed
    allowed.remove(charactersIn: "+&=?#")
    let encoded = query.addingPercentEncoding(withAllowedCharacters: allowed) ?? ""

    return try await get("/api/browser/suggestions?q=\(encoded)")
  }
}

public enum BrowserAddressFormatting {
  public static func compactHost(for url: URL) -> String {
    guard let host = url.host(percentEncoded: false), !host.isEmpty else { return url.absoluteString }

    let displayHost =
      host.lowercased().hasPrefix("www.") && host.count > 4 ? String(host.dropFirst(4)) : host

    if let port = url.port {
      let scheme = url.scheme?.lowercased()
      let isDefault = (scheme == "https" && port == 443) || (scheme == "http" && port == 80)

      if !isDefault { return "\(displayHost):\(port)" }
    }

    return displayHost
  }

  public static func isSecure(_ url: URL) -> Bool {
    url.scheme?.lowercased() == "https"
  }

  public static func directURL(_ raw: String) -> URL? {
    let value = raw.trimmingCharacters(in: .whitespacesAndNewlines)

    guard !value.isEmpty, value.rangeOfCharacter(from: .whitespacesAndNewlines) == nil else { return nil }

    let hostAndPort = value.prefixMatch(of: /[^\/:\s]+:[0-9]+(?:[\/?#]|$)/) != nil
    let schemed = !hostAndPort && value.prefixMatch(of: /[A-Za-z][A-Za-z0-9+.\-]*:/) != nil

    if schemed {
      guard let url = URL(string: value), ["http", "https"].contains(url.scheme?.lowercased() ?? ""),
        url.host() != nil
      else { return nil }

      return url
    }

    let isLocalHost = value.lowercased() == "localhost" || value.lowercased().hasPrefix("localhost/")
    let hasDot = value.contains(".")

    guard hostAndPort || isLocalHost || hasDot else { return nil }

    let scheme = (hostAndPort || isLocalHost) ? "http://" : "https://"

    guard let url = URL(string: scheme + value), let host = url.host(percentEncoded: false), !host.isEmpty else {
      return nil
    }

    if !hostAndPort, !isLocalHost {
      let parts = host.split(separator: ".")

      guard parts.count >= 2, parts.allSatisfy({ !$0.isEmpty }) else { return nil }
    }

    return url
  }

  public static func resolveInput(_ raw: String) -> URL? {
    let trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines)

    guard !trimmed.isEmpty else { return nil }

    if let direct = directURL(trimmed) { return direct }

    return BrowserSearch.shared.url(for: trimmed)
  }

  public static func splitPrefix(_ text: String, query: String) -> (prefix: String, rest: String) {
    let trimmed = query.trimmingCharacters(in: .whitespaces)

    guard !trimmed.isEmpty else { return ("", text) }

    if let range = text.range(of: trimmed, options: [.anchored, .caseInsensitive]) {
      return (String(text[range]), String(text[range.upperBound...]))
    }

    return ("", text)
  }
}

public enum BrowserSuggestionRanker {
  public struct LocalCandidate: Hashable, Sendable {
    public enum Source: Hashable, Sendable {
      case openTab(UUID)
      case history
      case runningSite
    }

    public let source: Source
    public let title: String
    public let url: String

    public init(source: Source, title: String, url: String) {
      self.source = source
      self.title = title
      self.url = url
    }
  }

  public struct RankedLocal: Hashable, Sendable {
    public let topHit: LocalCandidate?
    public let others: [LocalCandidate]

    public init(topHit: LocalCandidate?, others: [LocalCandidate]) {
      self.topHit = topHit
      self.others = others
    }
  }

  public static func rank(
    query: String, candidates: [LocalCandidate], currentURL: String?, limit: Int = 6
  ) -> RankedLocal {
    let trimmed = query.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
    let deduped = deduplicate(candidates)

    if trimmed.isEmpty {
      let withoutCurrent = deduped.filter { normalize($0.url) != currentURL.map(normalize) }

      return RankedLocal(topHit: nil, others: Array(withoutCurrent.prefix(limit)))
    }

    let scored = deduped.compactMap { candidate -> (LocalCandidate, Int)? in
      guard let score = matchScore(candidate, query: trimmed) else { return nil }

      return (candidate, score)
    }
    .sorted { lhs, rhs in
      if lhs.1 != rhs.1 { return lhs.1 > rhs.1 }

      return lhs.0.url.count < rhs.0.url.count
    }

    guard let first = scored.first else { return RankedLocal(topHit: nil, others: []) }

    let rest = Array(scored.dropFirst().prefix(max(0, limit - 1)).map(\.0))

    return RankedLocal(topHit: first.0, others: rest)
  }

  private static func deduplicate(_ candidates: [LocalCandidate]) -> [LocalCandidate] {
    var seen = Set<String>()
    var result: [LocalCandidate] = []

    for candidate in candidates {
      let key = normalize(candidate.url)

      if seen.insert(key).inserted { result.append(candidate) }
    }

    return result
  }

  private static func normalize(_ raw: String) -> String {
    var value = raw.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()

    while value.hasSuffix("/") && value.count > 1 { value.removeLast() }

    return value
  }

  private static func matchScore(_ candidate: LocalCandidate, query: String) -> Int? {
    let urlLower = candidate.url.lowercased()
    let titleLower = candidate.title.lowercased()
    let hostLower =
      URL(string: candidate.url).map { BrowserAddressFormatting.compactHost(for: $0).lowercased() } ?? ""

    var base: Int?

    if hostLower.hasPrefix(query) {
      base = 400
    } else if urlLower.hasPrefix(query) {
      base = 350
    } else if titleLower.hasPrefix(query) {
      base = 300
    } else if query.count >= 2, hostLower.contains(query) {
      base = 220
    } else if query.count >= 2, titleLower.contains(query) {
      base = 180
    } else if query.count >= 2, urlLower.contains(query) {
      base = 120
    }

    guard let score = base else { return nil }

    let sourceBonus: Int =
      switch candidate.source {
      case .openTab: 30
      case .history: 15
      case .runningSite: 10
      }

    return score + sourceBonus
  }
}
