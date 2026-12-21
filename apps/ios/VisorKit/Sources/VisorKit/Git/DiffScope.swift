import Foundation

public enum DiffScope {
  public static var defaultScope: String { Contract.shared.git.diffScopes.defaultScope }
  public static var named: [String] { Contract.shared.git.diffScopes.named }

  public static func commit(_ id: String) -> String { "commit:\(id)" }

  public static func commitID(of scope: String) -> String? {
    scope.hasPrefix("commit:") ? String(scope.dropFirst("commit:".count)) : nil
  }

  public static func isNamed(_ scope: String) -> Bool { named.contains(scope) }

  public static func options(including scope: String) -> [String] {
    isNamed(scope) ? named : named + [scope]
  }

  public static func labels(for scope: String) -> (full: String, short: String) {
    if let label = Contract.shared.git.diffScopes.labels[scope] {
      return (label.full, label.short)
    }

    let short = String((commitID(of: scope) ?? "").prefix(7))

    return ("Against \(short)", short)
  }
}
