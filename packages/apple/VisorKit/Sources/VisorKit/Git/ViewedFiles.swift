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
