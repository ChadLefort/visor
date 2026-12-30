import Foundation
import Synchronization
import Testing

@testable import VisorKit

private final class ScriptedTransport: TerminalTransport {
  enum Connection {
    case refused(any Error)
    case outputs([TerminalOutput])
    case silentAfter([TerminalOutput])
  }

  private let script: Mutex<[Connection]>
  let sizes = Mutex<[TerminalSize]>([])
  private let held = Mutex<[AsyncThrowingStream<TerminalOutput, any Error>.Continuation]>([])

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
    case .silentAfter(let outputs):
      return AsyncThrowingStream { continuation in
        held.withLock { $0.append(continuation) }

        for output in outputs { continuation.yield(output) }
      }
    }
  }

  func input(_ text: String) async throws {}

  func keys(_ steps: [TerminalChatKeyStep], message: TerminalChatSent?) async throws {}

  func sendNow() async throws {}

  func resize(_ size: TerminalSize) async throws {}
}

private struct Followed {
  var events: [TerminalLinkEvent] = []
  var waits: [Duration] = []
}

private func follow(
  _ transport: ScriptedTransport, staleAfter: Duration = .seconds(60), cancelAfterWaits: Int = .max
) async -> Followed {
  var followed = Followed()

  await TerminalLink.follow(
    transport, size: { TerminalSize(columns: 80, rows: 24) }, staleAfter: staleAfter,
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
  let opened = ScriptedTransport.Connection.outputs([.opened(directory: "/home")])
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

@Test func connectsAgainOnceAStreamThatPingedFallsSilent() async {
  let transport = ScriptedTransport([.silentAfter([.replay(Data("$ ".utf8)), .ping]), .outputs([.exit])])
  let followed = await follow(transport, staleAfter: .milliseconds(50))

  #expect(
    followed.events == [
      .output(.replay(Data("$ ".utf8))), .output(.ping), .reconnecting(nil), .output(.exit),
    ])
}

@Test func leavesAQuietTerminalThatNeverPingedOpen() async throws {
  let transport = ScriptedTransport([.silentAfter([.replay(Data("$ ".utf8))]), .outputs([.exit])])
  let (events, heard) = AsyncStream.makeStream(of: TerminalLinkEvent.self)

  let following = Task {
    await TerminalLink.follow(
      transport, size: { TerminalSize(columns: 80, rows: 24) }, staleAfter: .milliseconds(20), wait: { _ in },
      receive: { heard.yield($0) })
    heard.finish()
  }

  var event = events.makeAsyncIterator()

  #expect(await event.next() == .output(.replay(Data("$ ".utf8))))

  try await Task.sleep(for: .milliseconds(200))
  following.cancel()

  #expect(await event.next() == nil)
}

@Test func aTerminalIsQuietOnlyOnceTwoPingsDidNotCome() {
  let start = ContinuousClock.now
  let ping = Duration.milliseconds(Contract.shared.eventStream.pingMs)
  var hearing = TerminalHearing()

  hearing.hear(.data(Data()), at: start)
  #expect(!hearing.quiet(at: start + ping * 10))

  hearing.hear(.ping, at: start)
  #expect(!hearing.quiet(at: start + ping * 1.5))
  #expect(hearing.quiet(at: start + ping * 2.5))

  hearing.hear(.data(Data()), at: start + ping * 2)
  #expect(!hearing.quiet(at: start + ping * 2.5))

  hearing.startOver()
  #expect(!hearing.quiet(at: start + ping * 10))
}
