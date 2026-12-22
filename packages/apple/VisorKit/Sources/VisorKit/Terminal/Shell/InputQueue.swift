import Foundation

public actor InputQueue {
  private let send: @Sendable (String) async throws -> Void
  private let failed: @Sendable (any Error) -> Void
  private var pending = ""
  private var draining: Task<Void, Never>?

  public init(
    send: @escaping @Sendable (String) async throws -> Void, failed: @escaping @Sendable (any Error) -> Void = { _ in }
  ) {
    self.send = send
    self.failed = failed
  }

  public func type(_ text: String) {
    guard !text.isEmpty else { return }

    pending += text

    if draining == nil { draining = Task { await drain() } }
  }

  public func flushed() async { await draining?.value }

  private func drain() async {
    while !pending.isEmpty {
      let batch = pending

      pending = ""

      do {
        try await send(batch)
      } catch {
        failed(error)
      }
    }

    draining = nil
  }
}
