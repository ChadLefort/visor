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

@Test func readsWhatTheShellHasInFront() {
  let event = ServerSentEvent(
    event: "foreground", data: #"{"program":"vim","folder":"/Users/owner/notes","label":"~/notes","busy":true}"#)

  #expect(
    ShellConnection.output(from: event, opening: false)
      == .foreground(TerminalForeground(program: "vim", folder: "/Users/owner/notes", label: "~/notes", busy: true)))
  #expect(ShellConnection.output(from: ServerSentEvent(event: "foreground", data: "{}"), opening: false) == nil)
}

private struct PaneShellFixtures: Decodable {
  let places: [[String: String]]
  let shells: [PaneShell]
}

@Test func aPaneShellsPlaceGoesOutAsTheServerReadsIt() throws {
  let fixtures: PaneShellFixtures = try sharedFixture("packages/shared/src/terminal/pane-shells.fixtures.json")
  let places: [PaneShellPlace] = [
    .home, .folder("work"), .conversation("TEST-1"), .here(from: "pane-00000000000000aa"),
  ]

  #expect(
    try places.map { try JSONDecoder().decode([String: String].self, from: JSONEncoder().encode($0)) }
      == fixtures.places)
}

@Test func aChatInAVmOpensItsTerminalInThatVm() throws {
  let working = try demoTicket(["workspace": "/in-vm/work/shop.worktrees/fix", "workspaceRuntime": "vm"])
  let starting = try demoTicket(["key": "chat-1", "kind": "chat", "repository": "/work/shop", "workspaceRuntime": "vm"])
  let here = try demoTicket(["workspace": "/work/shop.worktrees/fix"])

  #expect(working.shellPlace == .folder("/in-vm/work/shop.worktrees/fix"))
  #expect(working.shellPlace.vmFolder == "/work/shop.worktrees/fix")
  #expect(starting.shellPlace == .conversation("chat-1"))
  #expect(here.shellPlace == .folder("/work/shop.worktrees/fix"))
  #expect(here.shellPlace.vmFolder == nil)
}

@Test func readsThePaneShellsTheServerLists() throws {
  let fixtures: PaneShellFixtures = try sharedFixture("packages/shared/src/terminal/pane-shells.fixtures.json")

  #expect(fixtures.shells.map(\.id) == ["pane-00000000000000aa", "pane-00000000000000bb"])
  #expect(fixtures.shells.map(\.busy) == [true, false])
  #expect(fixtures.shells.map(\.attached) == [false, true])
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

@Test func scrollsPastASlowRequestAndTypesOnlyAfterIt() async {
  let sent = Mutex<[String]>([])
  let (arrived, arrive) = AsyncStream<String>.makeStream()
  let (held, hold) = AsyncStream<Void>.makeStream()
  let queue = InputQueue { text in
    sent.withLock { $0.append(text) }
    arrive.yield(text)

    if text == "slow" { for await _ in held {} }
  }

  await queue.scroll("slow")
  await queue.scroll("next")

  for await text in arrived where text == "next" { break }

  await queue.type("q")
  await queue.scroll("last")

  #expect(sent.withLock { Set($0) } == ["slow", "next"])

  hold.finish()
  await queue.flushed()

  #expect(sent.withLock { Array($0.suffix(2)) } == ["q", "last"])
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
