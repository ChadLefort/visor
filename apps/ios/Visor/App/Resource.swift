import SwiftUI
import VisorKit

/// Something a screen reads from Visor: what it read, why it couldn't, and reading it again. A read
/// that fails keeps what was shown, and one that's cancelled, like a screen that closed, changes
/// nothing. Its problem shows on the screen, never as an alert, so a poll stays quiet.
@Observable
final class Resource<Value> {
  private(set) var value: Value?
  private(set) var problem: String?

  /// Whether the first read is still on its way.
  var loading: Bool { value == nil && problem == nil }

  func load(_ client: VisorClient?, _ read: (VisorClient) async throws -> Value) async {
    guard let client else { return }

    do {
      value = try await read(client)
      problem = nil
    } catch is CancellationError {
    } catch let error as URLError where error.code == .cancelled {
    } catch {
      problem = error.localizedDescription
    }
  }

  /// What the screen changed itself, like a file it saved.
  func set(_ value: Value) {
    self.value = value
    problem = nil
  }
}

/// A resource's state over its screen until there's something to show: Sentinel while it first
/// reads, or why it couldn't.
struct ResourceStatus<Value>: View {
  let resource: Resource<Value>
  /// The title of what couldn't be read, like "Can't read this run".
  let failure: String
  var symbol = "exclamationmark.triangle"
  /// The screen draws its own ghost while it first reads, so this shows only a failure.
  var ghosted = false

  var body: some View {
    if let problem = resource.problem, resource.value == nil {
      ContentUnavailableView(failure, systemImage: symbol, description: Text(problem))
    } else if resource.value == nil, !ghosted {
      SentinelLoading(size: 56)
    }
  }
}
