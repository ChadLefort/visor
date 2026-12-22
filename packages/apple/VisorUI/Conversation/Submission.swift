import Foundation
import Observation

@Observable
final class Submission {
  private(set) var sending = false
  var problem: String?

  func run(_ action: @escaping @MainActor () async throws -> Void) {
    sending = true
    problem = nil
    Task {
      do {
        try await action()
      } catch {
        problem = error.localizedDescription
      }

      sending = false
    }
  }
}
