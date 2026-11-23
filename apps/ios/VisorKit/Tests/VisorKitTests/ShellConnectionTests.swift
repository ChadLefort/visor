import Foundation
import Synchronization
import Testing

@testable import VisorKit

@Test func readsAShellsStream() {
  var parser = ServerSentEventParser()
  let events = parser.feed(
    Array("event: data\ndata: \"\\u001b[32mok\\u001b[0m\\r\\n\"\n\n: ping\n\nevent: exit\ndata: {}\n\n".utf8))

  #expect(
    events.compactMap { ShellConnection.output(from: $0, opening: false) } == [
      .data(Data("\u{1B}[32mok\u{1B}[0m\r\n".utf8)), .exit,
    ])
}

@Test func aConnectionOpensWithTheShellsRecentOutput() {
  let event = ServerSentEvent(event: "data", data: #""$ ls""#)

  #expect(ShellConnection.output(from: event, opening: true) == .replay(Data("$ ls".utf8)))
  #expect(ShellConnection.output(from: event, opening: false) == .data(Data("$ ls".utf8)))
}

@Test func skipsWhatItDoesntKnow() {
  #expect(ShellConnection.output(from: ServerSentEvent(event: "message", data: "x"), opening: true) == nil)
  #expect(ShellConnection.output(from: ServerSentEvent(event: "data", data: "not json"), opening: true) == nil)
}

@Test func keepsTheSizeWithinWhatTheServerTakes() throws {
  let limits = Contract.shared.terminal.limits
  let columns = try #require(limits["cols"])
  let rows = try #require(limits["rows"])

  #expect(TerminalSize(columns: 1, rows: 99_999) == TerminalSize(columns: columns.min, rows: rows.max))
  #expect(TerminalSize(columns: 48, rows: 30).cols == 48)
}

@Test func sendsTypingInOrderOneRequestAtATime() async {
  let sent = Mutex<[String]>([])
  let (started, start) = AsyncStream<Void>.makeStream()
  let (held, hold) = AsyncStream<Void>.makeStream()
  let queue = InputQueue { text in
    let first = sent.withLock {
      $0.append(text)

      return $0.count == 1
    }

    // The first request stays out until everything else is typed, which then goes as one.
    if first {
      start.yield()

      for await _ in held {}
    }
  }

  await queue.type("l")

  for await _ in started { break }

  await queue.type("s")
  await queue.type("\r")
  hold.finish()
  await queue.flushed()

  #expect(sent.withLock { $0 } == ["l", "s\r"])
}

@Test func keepsGoingAfterAFailedSend() async {
  let sent = Mutex<[String]>([])
  let failures = Mutex(0)
  let queue = InputQueue(
    send: { text in
      if text == "bad" { throw VisorError(status: 500, message: "no") }

      sent.withLock { $0.append(text) }
    },
    failed: { _ in failures.withLock { $0 += 1 } })

  await queue.type("bad")
  await queue.flushed()
  await queue.type("good")
  await queue.flushed()

  #expect(sent.withLock { $0 } == ["good"])
  #expect(failures.withLock { $0 } == 1)
}
