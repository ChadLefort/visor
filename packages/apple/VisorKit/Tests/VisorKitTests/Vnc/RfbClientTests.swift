import Foundation
import Network
import Testing

@testable import VisorKit

private func ready(_ listener: NWListener) async throws -> Int {
  let states = AsyncStream.makeStream(of: NWListener.State.self)

  listener.stateUpdateHandler = { states.continuation.yield($0) }
  listener.start(queue: .global())

  for await state in states.stream {
    if case .ready = state { break }
    if case .failed(let error) = state { throw error }
  }

  return Int(try #require(listener.port).rawValue)
}

extension NWConnection {
  fileprivate func read(_ count: Int) async throws -> Data {
    try await withCheckedThrowingContinuation { done in
      receive(minimumIncompleteLength: count, maximumLength: count) { data, _, _, error in
        if let data { done.resume(returning: data) } else { done.resume(throwing: error ?? NWError.posix(.ECONNRESET)) }
      }
    }
  }

  fileprivate func write(_ bytes: [UInt8]) { send(content: Data(bytes), completion: .idempotent) }
}

@Test func asksForTheNextPictureOnlyWhileSomeoneWatches() async throws {
  let listener = try NWListener(using: .tcp)
  let accepted = AsyncStream.makeStream(of: NWConnection.self)

  listener.newConnectionHandler = { connection in
    connection.start(queue: .global())
    accepted.continuation.yield(connection)
  }

  let client = RfbClient(host: "127.0.0.1", port: try await ready(listener), password: "aperture")

  defer {
    client.disconnect()
    listener.cancel()
  }

  client.connect()

  var connections = accepted.stream.makeAsyncIterator()
  let server = try #require(await connections.next())
  let request = RfbProtocol.encodeFramebufferUpdateRequest(incremental: true, x: 0, y: 0, width: 1, height: 1)
  let picture: [UInt8] = [0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0, 1, 0, 0, 0, 0, 1, 2, 3, 4]

  server.write(Array("RFB 003.008\n".utf8))
  _ = try await server.read(12)
  server.write([1, 2])
  _ = try await server.read(1)
  server.write([UInt8](repeating: 7, count: 16))
  _ = try await server.read(16)
  server.write([0, 0, 0, 0])
  _ = try await server.read(1)
  server.write([0, 1, 0, 1] + Array(RfbPixelFormat.bgra32.encoded) + [0, 0, 0, 0])
  _ = try await server.read(20 + 16 + request.count)

  server.write(picture)

  var events = client.events.makeAsyncIterator()

  while let event = await events.next() {
    if case .framebufferUpdate = event { break }
  }

  client.sendKey(down: true, keysym: 97)
  #expect(try await server.read(8) == RfbProtocol.encodeKeyEvent(down: true, keysym: 97))

  client.watch(true)
  #expect(try await server.read(request.count) == request)

  server.write(picture)
  #expect(try await server.read(request.count) == request)
}
