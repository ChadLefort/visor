import Foundation

// oxlint-disable-next-line visor/comments -- single owner in packages/shared/src/git/viewed-files.ts via contract.json
/// Mirrors `packages/shared/src/git/viewed-files.ts`; `viewed-files.fixtures.json` holds both to the same results.
public enum ViewedFiles {
  public static var storageKey: String { Contract.shared.git.viewedFiles.storageKey }
  public static var maxViewed: Int { Contract.shared.git.viewedFiles.maxViewed }

  private static let testPattern = try? NSRegularExpression(pattern: Contract.shared.git.viewedFiles.testFilePattern)

  public static func isTestFile(_ path: String) -> Bool {
    guard let testPattern else { return false }

    let range = NSRange(path.startIndex..., in: path)

    return testPattern.firstMatch(in: path, range: range) != nil
  }

  public static func fnv1a(_ text: String, seed: UInt32 = 0x811c_9dc5) -> UInt32 {
    var hash = seed

    for scalar in text.unicodeScalars {
      hash = (hash ^ scalar.value) &* 0x0100_0193
    }

    return hash
  }

  public static func fingerprint(
    name: String, prevObjectId: String? = nil, newObjectId: String? = nil,
    deletionLines: [String] = [], additionLines: [String] = []
  ) -> String {
    if (newObjectId?.isEmpty == false) || (prevObjectId?.isEmpty == false) {
      return "\(name):\(prevObjectId ?? "")..\(newObjectId ?? "")"
    }

    let joined = (deletionLines + ["\0"] + additionLines).joined(separator: "\n")

    return "\(name):\(String(fnv1a(joined), radix: 36))"
  }

  public static func fingerprint(_ file: PatchFile) -> String {
    var deletions: [String] = []
    var additions: [String] = []

    for line in file.hunks.flatMap(\.lines) {
      switch line.kind {
      case .removed: deletions.append(line.text)
      case .added: additions.append(line.text)
      case .context, .note: break
      }
    }

    return fingerprint(
      name: file.path, prevObjectId: file.prevObjectId, newObjectId: file.newObjectId,
      deletionLines: deletions, additionLines: additions)
  }

  public static func read(from defaults: UserDefaults = .standard) -> [String] {
    defaults.stringArray(forKey: storageKey) ?? []
  }

  public static func mark(_ fingerprint: String, viewed: Bool, in defaults: UserDefaults = .standard) -> [String] {
    let others = read(from: defaults).filter { $0 != fingerprint }
    let kept = Array((viewed ? others + [fingerprint] : others).suffix(maxViewed))

    defaults.set(kept, forKey: storageKey)

    return kept
  }
}

public enum DiffScopes {
  public static var defaultScope: String { Contract.shared.git.diffScopes.defaultScope }
  public static var named: [String] { Contract.shared.git.diffScopes.named }

  public static func fullLabel(for scope: String) -> String {
    if let label = Contract.shared.git.diffScopes.labels[scope]?.full { return label }

    if scope.hasPrefix("commit:") {
      let id = String(scope.dropFirst("commit:".count))

      return "Against \(String(id.prefix(7)))"
    }

    return scope
  }

  public static func shortLabel(for scope: String) -> String {
    if let label = Contract.shared.git.diffScopes.labels[scope]?.short { return label }

    if scope.hasPrefix("commit:") {
      let id = String(scope.dropFirst("commit:".count))

      return String(id.prefix(7))
    }

    return scope
  }

  public static func options(including current: String) -> [String] {
    named.contains(current) ? named : named + [current]
  }
}
