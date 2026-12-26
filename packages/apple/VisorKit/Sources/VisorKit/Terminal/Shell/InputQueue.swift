import Foundation

public actor InputQueue {
  private struct Batch {
    var text: String
    let turns: Bool
  }

  private static let turnsAtOnce = 4

  private let send: @Sendable (String) async throws -> Void
  private let failed: @Sendable (any Error) -> Void
  private var pending: [Batch] = []
  private var sending: [Int: Task<Void, Never>] = [:]
  private var sendingTurns = false
  private var started = 0

  public init(
    send: @escaping @Sendable (String) async throws -> Void, failed: @escaping @Sendable (any Error) -> Void = { _ in }
  ) {
    self.send = send
    self.failed = failed
  }

  public func type(_ text: String) { add(text, turns: false) }

  // oxlint-disable-next-line visor/comments -- Wi-Fi can hold one request for 100 ms while the next goes straight through
  /// Sends wheel turns, which scroll just as far in any order, so a slow request doesn't hold up the next ones.
  /// They still wait for what was typed before them, and what's typed after waits for them.
  public func scroll(_ turns: String) { add(turns, turns: true) }

  public func flushed() async {
    while let task = sending.values.first { await task.value }
  }

  private func add(_ text: String, turns: Bool) {
    guard !text.isEmpty else { return }

    if pending.last?.turns == turns {
      pending[pending.count - 1].text += text
    } else {
      pending.append(Batch(text: text, turns: turns))
    }

    sendNext()
  }

  private func sendNext() {
    while let next = pending.first,
      sending.isEmpty || next.turns && sendingTurns && sending.count < Self.turnsAtOnce
    {
      let id = started

      pending.removeFirst()
      started += 1
      sendingTurns = next.turns
      sending[id] = Task { await deliver(next.text, id: id) }
    }
  }

  private func deliver(_ text: String, id: Int) async {
    do {
      try await send(text)
    } catch {
      failed(error)
    }

    sending[id] = nil
    sendNext()
  }
}
