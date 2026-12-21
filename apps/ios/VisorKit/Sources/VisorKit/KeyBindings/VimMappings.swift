import Foundation

public enum VimMappingMode: String, Codable, CaseIterable, Identifiable, Sendable, Hashable {
  case normal, insert, visual

  public var id: String { rawValue }

  public var label: String {
    switch self {
    case .normal: "Normal"
    case .insert: "Insert"
    case .visual: "Visual"
    }
  }
}

public struct VimMapping: Codable, Equatable, Hashable, Sendable, Identifiable {
  public var mode: VimMappingMode
  public var from: String
  public var to: String

  public var id: String { "\(mode.rawValue) \(from)" }

  public init(mode: VimMappingMode, from: String, to: String) {
    self.mode = mode
    self.from = from
    self.to = to
  }
}

public enum VimMappingCheck: Equatable, Sendable {
  case valid(VimMapping)
  case problem(String)
}

struct VimMappingRules: Decodable, Sendable {
  let modes: [String]
  let maxMappings: Int
  let maxKeysLength: Int
  let namedKeys: [String]
  let otherNames: [String: String]
  let modifiers: [String: String]
}

public enum VimMappingValidator {
  private static var rules: VimMappingRules { Contract.shared.vimMappings }

  public static var maxMappings: Int { rules.maxMappings }
  public static var maxKeysLength: Int { rules.maxKeysLength }

  public static func check(_ mapping: VimMapping) -> VimMappingCheck {
    let trimmedFrom = mapping.from.trimmingCharacters(in: .whitespacesAndNewlines)
    let trimmedTo = mapping.to.trimmingCharacters(in: .whitespacesAndNewlines)

    switch normalizeKeys(trimmedFrom) {
    case .unknown(let token):
      return .problem("\(token) isn’t a key Vim knows.")
    case .keys(let from):
      switch normalizeKeys(trimmedTo) {
      case .unknown(let token):
        return .problem("\(token) isn’t a key Vim knows.")
      case .keys(let to):
        if from.isEmpty { return .problem("Say which keys to press.") }
        if to.isEmpty { return .problem("Say what they should do.") }
        if from.count > rules.maxKeysLength || to.count > rules.maxKeysLength {
          return .problem("Keep mappings under \(rules.maxKeysLength) characters.")
        }
        if from.hasPrefix(":") { return .problem("Mapped keys can’t start with :.") }

        return .valid(VimMapping(mode: mapping.mode, from: from, to: to))
      }
    }
  }

  public static func mappingKeys(_ keys: String) -> [String] {
    keys.matches(of: /<(?:[CSMA]-)*\w+>|./).map { String($0.output) }
  }

  private enum Normalized {
    case keys(String)
    case unknown(String)
  }

  private static func normalizeKeys(_ keys: String) -> Normalized {
    var unknown: String?
    var output = ""
    var cursor = keys.startIndex

    for match in keys.matches(of: /<[^<>\s]+>/) {
      output += keys[cursor..<match.range.lowerBound]
      let token = String(match.output)
      let inside = String(token.dropFirst().dropLast())

      if let name = normalizedName(inside) {
        output += name
      } else {
        if unknown == nil { unknown = token }
        output += token
      }

      cursor = match.range.upperBound
    }

    output += keys[cursor...]

    if let unknown { return .unknown(unknown) }

    return .keys(output)
  }

  private static func normalizedName(_ inside: String) -> String? {
    let namedLookup = Dictionary(uniqueKeysWithValues: rules.namedKeys.map { ($0.lowercased(), $0) })
    var parts = inside.split(separator: "-", omittingEmptySubsequences: false).map(String.init)
    let name = parts.popLast() ?? ""
    var prefix: [String] = []

    for part in parts {
      guard let modifier = rules.modifiers[part.lowercased()] else { return nil }

      prefix.append(modifier)
    }

    let named = namedLookup[name.lowercased()] ?? rules.otherNames[name.lowercased()]

    if named == nil, !(name.count == 1 && !prefix.isEmpty) { return nil }

    return "<\(prefix.map { "\($0)-" }.joined())\(named ?? name)>"
  }
}

extension KeyBindings {
  public var vimMappings: [VimMapping] {
    guard let entries = saved["vimMappings"]?.array else { return [] }

    return entries.compactMap { entry in
      guard
        let object = entry.object,
        let modeName = object["mode"]?.string,
        let mode = VimMappingMode(rawValue: modeName),
        let from = object["from"]?.string,
        let to = object["to"]?.string
      else { return nil }

      return VimMapping(mode: mode, from: from, to: to)
    }
  }

  public func setting(vimMappings: [VimMapping]) -> KeyBindings {
    var next = saved

    if vimMappings.isEmpty {
      next.removeValue(forKey: "vimMappings")
    } else {
      next["vimMappings"] = .array(
        vimMappings.map { mapping in
          .object([
            "mode": .string(mapping.mode.rawValue),
            "from": .string(mapping.from),
            "to": .string(mapping.to),
          ])
        })
    }

    return KeyBindings(saved: next)
  }

  public func leaderKeysTaken(by mapping: VimMapping) -> [KeyAction] {
    let keys = VimMappingValidator.mappingKeys(mapping.from).map { $0 == "<Space>" ? "Space" : $0 }

    guard mapping.mode != .insert, keys.first == "Space" else { return [] }

    let leaders = KeyMap.actions.filter { $0.group == "leader" }

    return leaders.filter { action in
      self.keys(action).contains { key in
        let chords = key.split(separator: " ", omittingEmptySubsequences: false).map(String.init)
        let shared = min(chords.count, keys.count)

        return chords.prefix(shared).joined(separator: " ") == keys.prefix(shared).joined(separator: " ")
      }
    }
  }
}
