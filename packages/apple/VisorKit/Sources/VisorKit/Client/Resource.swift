import Foundation
import Observation

@MainActor
@Observable
public final class Resource<Value>: Fetching {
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

  public func load(after pause: Duration, _ client: VisorClient?, _ read: (VisorClient) async throws -> Value) async {
    do { try await Task.sleep(for: pause) } catch { return }

    await load(client, read)
  }

  public func poll(
    _ client: VisorClient?, every interval: Duration, while keepGoing: @autoclosure () -> Bool = true,
    seen: @MainActor () async -> Void = {}, _ read: (VisorClient) async throws -> Value
  ) async {
    if value == nil { await load(client, read) }

    while keepGoing() {
      do { try await Task.sleep(for: interval) } catch { return }

      await seen()
      if !Task.isCancelled { await load(client, read) }
    }
  }

  public func set(_ value: Value) {
    self.value = value
    problem = nil
  }
}
