import Foundation
import Observation

/// Something a screen reads from Visor: what it read, why it couldn't, and reading it again, now, after
/// a pause in typing or on an interval. A read that fails keeps what was shown, and one that's
/// cancelled, like a screen that closed, changes nothing. Its problem shows on the screen, never as an
/// alert, so a poll stays quiet.
@MainActor
@Observable
public final class Resource<Value> {
  public private(set) var value: Value?
  public private(set) var problem: String?

  public init() {}

  public var loading: Bool { value == nil && problem == nil }

  public func load(_ client: VisorClient?, _ read: (VisorClient) async throws -> Value) async {
    guard let client else { return }

    do {
      value = try await read(client)
      problem = nil
    } catch {
      guard let failure = VisorError.reaching(client.host, failed: error) else { return }

      problem = failure.message
    }
  }

  /// Reads once typing pauses; a read asked for again before then, as `.task(id:)` does, replaces it.
  public func load(after pause: Duration, _ client: VisorClient?, _ read: (VisorClient) async throws -> Value) async {
    do { try await Task.sleep(for: pause) } catch { return }

    await load(client, read)
  }

  /// Reads unless there's something to show already, then again every `interval` while `keepGoing`
  /// says so, until the task is cancelled.
  public func poll(
    _ client: VisorClient?, every interval: Duration, while keepGoing: @autoclosure () -> Bool = true,
    _ read: (VisorClient) async throws -> Value
  ) async {
    if value == nil { await load(client, read) }

    while keepGoing() {
      do { try await Task.sleep(for: interval) } catch { return }

      await load(client, read)
    }
  }

  /// What the screen changed itself, like a file it saved.
  public func set(_ value: Value) {
    self.value = value
    problem = nil
  }
}
