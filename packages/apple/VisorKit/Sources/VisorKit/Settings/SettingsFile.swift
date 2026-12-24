public struct SettingsFile: Decodable, Sendable, Hashable {
  struct Problem: Decodable, Sendable, Hashable {
    let message: String
    let line: Int?
    let column: Int?
  }

  let path: String
  let problem: Problem?

  // oxlint-disable-next-line visor/comments -- mirrors the shared TypeScript rule
  /// As `settingsFileProblem` in `settings-file.ts` says it.
  var trouble: String? {
    guard let problem else { return nil }

    let place = problem.line.map { " line \($0), column \(problem.column ?? 1)" } ?? ""

    return "\(path)\(place): \(problem.message)"
  }

  public var notice: String? { trouble.map { "\(Sentences.shared.settingsFile) \($0)" } }
}
