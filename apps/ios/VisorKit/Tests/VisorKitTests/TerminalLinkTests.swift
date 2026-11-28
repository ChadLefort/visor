import Foundation
import Synchronization
import Testing

@testable import VisorKit

/// A transport whose connections go as scripted: each throws, or gives its outputs and then drops.
private final class ScriptedTransport: TerminalTransport {
  enum Connection {
    case refused(any Error)
    case outputs([TerminalOutput])
  }

  private let script: Mutex<[Connection]>
  let sizes = Mutex<[TerminalSize]>([])

  init(_ script: [Connection]) {
    self.script = Mutex(script)
  }

  var mirrored: Bool { false }

  func connect(_ size: TerminalSize) async throws -> AsyncThrowingStream<TerminalOutput, any Error> {
    sizes.withLock { $0.append(size) }

    let next = script.withLock { $0.isEmpty ? Connection.refused(CancellationError()) : $0.removeFirst() }

    switch next {
    case .refused(let error): throw error
    case .outputs(let outputs):
      return AsyncThrowingStream { continuation in
        for output in outputs { continuation.yield(output) }

        continuation.finish()
      }
    }
  }

  func input(_ text: String) async throws {}

  func keys(_ steps: [TerminalChatKeyStep]) async throws {}

  func resize(_ size: TerminalSize) async throws {}
}

private struct Followed {
  var events: [TerminalLinkEvent] = []
  var waits: [Duration] = []
}

private func follow(_ transport: ScriptedTransport, cancelAfterWaits: Int = .max) async -> Followed {
  var followed = Followed()

  await TerminalLink.follow(
    transport, size: { TerminalSize(columns: 80, rows: 24) },
    wait: { duration in
      followed.waits.append(duration)

      if followed.waits.count >= cancelAfterWaits { throw CancellationError() }
    },
    receive: { followed.events.append($0) })

  return followed
}

private let dropped = URLError(.networkConnectionLost)

@Test func reconnectsWaitingLongerEachTimeAndStartsOverOnceOneWorks() async {
  let transport = ScriptedTransport([
    .refused(dropped), .refused(dropped), .outputs([.replay(Data("$ ".utf8))]), .refused(dropped),
    .outputs([.exit]),
  ])
  let followed = await follow(transport)

  #expect(followed.waits == [.seconds(1), .seconds(2), .seconds(1), .seconds(2)])
  #expect(followed.events.last == .output(.exit))
  #expect(followed.events.filter { $0 == .reconnecting(nil) }.count == 4)
}

@Test func waitsLongerWhenAShellOpensButItsStreamSaysNothing() async {
  let opened = ScriptedTransport.Connection.outputs([.opened(folder: "/home")])
  let followed = await follow(ScriptedTransport([opened, opened, opened]), cancelAfterWaits: 3)

  #expect(followed.waits == [.seconds(1), .seconds(2), .seconds(4)])
}

@Test func waitsNoLongerThanHalfAMinute() async {
  let transport = ScriptedTransport(Array(repeating: .refused(dropped), count: 8))
  let followed = await follow(transport, cancelAfterWaits: 8)

  #expect(followed.waits.suffix(3) == [.seconds(30), .seconds(30), .seconds(30)])
}

@Test func stopsWhenVisorRefusesTheTerminal() async {
  for status in [400, 401, 404] {
    let transport = ScriptedTransport([.refused(VisorError(status: status, message: "Unknown terminal."))])
    let followed = await follow(transport)

    #expect(followed.events == [.failed("Unknown terminal.")])
    #expect(followed.waits.isEmpty)
  }
}

@Test func triesAgainWhenVisorIsBusyOrDownAndSaysWhy() async {
  for status in [429, 502, 503] {
    let busy = VisorError(status: status, message: "Busy.")
    let transport = ScriptedTransport([.refused(busy), .outputs([.exit])])
    let followed = await follow(transport)

    #expect(followed.events == [.reconnecting(busy), .output(.exit)])
  }
}

@Test func stopsWithoutAnotherTryWhenTheWaitIsCancelled() async {
  let transport = ScriptedTransport([.refused(dropped), .outputs([.exit])])
  let followed = await follow(transport, cancelAfterWaits: 1)

  #expect(followed.events == [.reconnecting(nil)])
  #expect(transport.sizes.withLock { $0.count } == 1)
}

@Test func opensEachConnectionAtTheSizeAskedThen() async {
  let transport = ScriptedTransport([.refused(dropped), .outputs([.exit])])
  var columns = 80

  await TerminalLink.follow(
    transport, size: { TerminalSize(columns: columns, rows: 24) }, wait: { _ in columns = 48 }, receive: { _ in })

  #expect(transport.sizes.withLock { $0.map(\.cols) } == [80, 48])
}
