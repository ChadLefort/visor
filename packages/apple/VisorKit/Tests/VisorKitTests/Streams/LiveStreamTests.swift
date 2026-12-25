import Foundation
import Synchronization
import Testing

@testable import VisorKit

private final class Script: Sendable {
  enum Connection: Sendable {
    case fails(any Error)
    case sends([ServerSentEvent], thenQuiet: Bool = false)
  }

  private let connections: Mutex<[Connection]>
  let opened = Mutex(0)
  let held = Mutex<AsyncThrowingStream<ServerSentEvent, any Error>.Continuation?>(nil)

  init(_ connections: [Connection]) {
    self.connections = Mutex(connections)
  }

  func open() -> AsyncThrowingStream<ServerSentEvent, any Error> {
    opened.withLock { $0 += 1 }

    let next = connections.withLock { $0.isEmpty ? Connection.sends([], thenQuiet: true) : $0.removeFirst() }

    return AsyncThrowingStream { continuation in
      switch next {
      case .fails(let error): continuation.finish(throwing: error)
      case .sends(let events, let quiet):
        for event in events { continuation.yield(event) }

        if quiet {
          self.held.withLock { if $0 == nil { $0 = continuation } }
        } else {
          continuation.finish()
        }
      }
    }
  }
}

private let dropped = URLError(.networkConnectionLost)
private let ping = ServerSentEvent(event: "ping", data: "")
private let dashboard = ServerSentEvent(event: "dashboard", data: "{}")

@Sendable private func waitsForeverAfterTheSecondFailure(_ duration: Duration) async {
  if duration > .seconds(1) { try? await Task.sleep(for: .seconds(3600)) }
}

@Test func stopsAndSaysSoWhenVisorRefusesTheStream() async {
  let script = Script([.fails(dropped), .fails(VisorError(status: 401, message: "Sign in."))])
  let waits = Mutex<[Duration]>([])
  let stream = LiveStream(events: script.open, wait: { duration in waits.withLock { $0.append(duration) } })

  let refusal = await withCheckedContinuation { done in
    stream.start(refused: { done.resume(returning: $0) }, handle: { _ in })
  }

  #expect(refusal == VisorError(status: 401, message: "Sign in."))
  #expect(script.opened.withLock { $0 } == 2)
  #expect(waits.withLock { $0 } == [.seconds(1)])
}

@Test func waitsLongerAfterEachFailureAndStartsOverOnceItHearsSomething() async {
  let script = Script([
    .fails(dropped), .fails(dropped), .sends([dashboard]), .fails(dropped),
    .fails(VisorError(status: 404, message: "Gone.")),
  ])
  let waits = Mutex<[Duration]>([])
  let stream = LiveStream(events: script.open, wait: { duration in waits.withLock { $0.append(duration) } })

  await withCheckedContinuation { done in
    stream.start(refused: { _ in done.resume() }, handle: { _ in })
  }

  #expect(waits.withLock { $0 } == [.seconds(1), .seconds(2), .seconds(1), .seconds(2)])
}

@Test func handsOnEventsButNotPings() async {
  let script = Script([.sends([ping, dashboard, ping]), .fails(VisorError(status: 401, message: "Sign in."))])
  let handled = Mutex<[ServerSentEvent]>([])
  let stream = LiveStream(events: script.open, wait: { _ in })

  await withCheckedContinuation { done in
    stream.start(refused: { _ in done.resume() }, handle: { event in handled.withLock { $0.append(event) } })
  }

  #expect(handled.withLock { $0 } == [dashboard])
}

@Test func dropsAConnectionThatGoesQuiet() async {
  let script = Script([.sends([ping], thenQuiet: true), .fails(VisorError(status: 401, message: "Sign in."))])
  let stream = LiveStream(events: script.open, staleAfter: .milliseconds(20), wait: { _ in })

  await withCheckedContinuation { done in
    stream.start(refused: { _ in done.resume() }, handle: { _ in })
  }

  #expect(script.opened.withLock { $0 } == 2)
}

@Test func aWakeAsksAgainForAStreamVisorRefused() async {
  let script = Script([
    .fails(VisorError(status: 404, message: "Gone.")), .fails(VisorError(status: 401, message: "Sign in.")),
  ])
  let stream = LiveStream(events: script.open, wait: { _ in })
  let refusals = Mutex<[VisorError]>([])

  await withCheckedContinuation { done in
    stream.start(
      refused: { error in
        let count = refusals.withLock {
          $0.append(error)

          return $0.count
        }

        if count == 1 { stream.reconnect() } else { done.resume() }
      }, handle: { _ in })
  }

  #expect(refusals.withLock { $0.map(\.status) } == [404, 401])
}

@Test func saysWhyItCantConnectAndWhenItTriesAgain() async {
  let script = Script([
    .fails(VisorError.offline), .fails(VisorError.offline), .fails(dropped), .sends([dashboard]),
    .fails(VisorError(status: 401, message: "Sign in.")),
  ])
  let seen = Mutex<[String]>([])
  let stream = LiveStream(events: script.open, host: "mac.local", wait: { _ in })

  await withCheckedContinuation { done in
    stream.start(
      status: { status in
        let line =
          switch status {
          case .connecting: "connecting"
          case .connected: "connected"
          case .failing(let trouble):
            "\(trouble.problem.message) \(trouble.retry == nil ? "trying" : "waiting") \(trouble.heard == nil ? "" : "heard")"
          }

        seen.withLock { $0.append(line) }
      }, refused: { _ in done.resume() }, handle: { _ in })
  }

  let unreachable = "Can't reach mac.local. If you reach it over a VPN, check the VPN is connected."

  #expect(
    seen.withLock { $0 } == [
      "connecting", "connecting", "connecting", "This phone is offline. waiting ", "This phone is offline. trying ",
      "\(unreachable) waiting ",
      "\(unreachable) trying ", "connected", "connecting", "connecting",
    ])
}

@Test func tryNowMidTryStartsAFreshOneAtOnce() async {
  let script = Script([
    .fails(dropped), .sends([], thenQuiet: true), .fails(VisorError(status: 401, message: "Sign in.")),
  ])
  let waits = Mutex<[Duration]>([])
  let stream = LiveStream(events: script.open, wait: { duration in waits.withLock { $0.append(duration) } })

  await withCheckedContinuation { done in
    stream.start(refused: { _ in done.resume() }, handle: { _ in })

    Task {
      while script.opened.withLock({ $0 }) < 3 {
        if script.opened.withLock({ $0 }) == 2 { stream.reconnect() }

        try? await Task.sleep(for: .milliseconds(10))
      }
    }
  }

  #expect(script.opened.withLock { $0 } == 3)
  #expect(waits.withLock { $0 } == [.seconds(1)])
}

@Test func aWakeLeavesAnOpenStreamAlone() async {
  let later = ServerSentEvent(event: "dashboard", data: "later")
  let reopened = ServerSentEvent(event: "dashboard", data: "reopened")
  let script = Script([.sends([dashboard], thenQuiet: true), .sends([reopened], thenQuiet: true)])
  let stream = LiveStream(events: script.open, wait: { _ in })
  let (heard, hear) = AsyncStream.makeStream(of: ServerSentEvent.self)
  var events = heard.makeAsyncIterator()

  stream.start(handle: { hear.yield($0) })
  #expect(await events.next() == dashboard)

  stream.reconnect()
  script.held.withLock { _ = $0?.yield(later) }
  #expect(await events.next() == later)
  stream.stop()

  #expect(script.opened.withLock { $0 } == 1)
}

@Test func aWakeRetriesWithoutWaitingOutTheBackoff() async {
  let script = Script([
    .fails(dropped), .fails(dropped), .fails(VisorError(status: 401, message: "Sign in.")),
  ])
  let stream = LiveStream(events: script.open, wait: waitsForeverAfterTheSecondFailure)

  await withCheckedContinuation { done in
    stream.start(
      status: { status in if status.trouble?.retry != nil { stream.reconnect() } },
      refused: { _ in done.resume() }, handle: { _ in })
  }

  #expect(script.opened.withLock { $0 } == 3)
}

@Test func aWakeForgetsWhatFailedWhileTheAppWasAway() async {
  let script = Script([
    .fails(dropped), .fails(dropped), .fails(dropped), .fails(VisorError(status: 401, message: "Sign in.")),
  ])
  let stream = LiveStream(events: script.open, wait: waitsForeverAfterTheSecondFailure)
  let seen = Mutex<[Bool]>([])

  await withCheckedContinuation { done in
    stream.start(
      status: { status in
        seen.withLock { $0.append(status.trouble != nil) }

        if status.trouble != nil { stream.wake() }
      },
      refused: { _ in done.resume() }, handle: { _ in })
  }

  #expect(script.opened.withLock { $0 } == 4)
  #expect(seen.withLock { $0 } == [false, false, false, true, false, false, false])
}

@Test func aTryThatMeetsOnlySilenceIsTroubleAtOnce() async {
  let script = Script([.sends([], thenQuiet: true), .fails(VisorError(status: 401, message: "Sign in."))])
  let stream = LiveStream(events: script.open, staleAfter: .milliseconds(20), wait: { _ in })
  let seen = Mutex<[Bool]>([])

  await withCheckedContinuation { done in
    stream.start(
      status: { status in seen.withLock { $0.append(status.trouble != nil) } },
      refused: { _ in done.resume() }, handle: { _ in })
  }

  #expect(seen.withLock { $0 } == [false, true, true])
}

@Test func aChangedFileIsHeardAndSoIsWhateverADroppedStreamMissed() async {
  let change = ServerSentEvent(event: "change", data: #"{"changed":["a.ts"],"removed":[]}"#)
  let script = Script([.sends([ping, change], thenQuiet: true), .sends([ping], thenQuiet: true)])
  let stream = LiveStream(events: script.open, wait: { _ in })
  var heard = stream.fileChanges().makeAsyncIterator()

  #expect(await heard.next() != nil)
  #expect(script.opened.withLock { $0 } == 1)

  script.held.withLock { $0?.finish() }

  #expect(await heard.next() != nil)
  #expect(script.opened.withLock { $0 } == 2)
}
