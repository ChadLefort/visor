import Foundation

extension AppModel {
  /// Runs a write the owner asked for, and on failure shows why, after `what` when it's given. A
  /// write cancelled because its screen went away isn't a failure. Says whether it worked.
  @discardableResult
  func attempt(_ what: String? = nil, _ write: () async throws -> Void) async -> Bool {
    do {
      try await write()

      return true
    } catch is CancellationError {
      return false
    } catch let error as URLError where error.code == .cancelled {
      return false
    } catch {
      failure = what.map { "\($0): \(error.localizedDescription)" } ?? error.localizedDescription

      return false
    }
  }
}
