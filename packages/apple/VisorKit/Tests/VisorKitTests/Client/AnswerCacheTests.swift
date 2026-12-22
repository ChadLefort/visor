import Foundation
import Network
import Testing

@testable import VisorKit

struct AnswerCacheTests {
  @Test func forgetsAMissingAnswerOnceThePathAnswersAgain() async throws {
    let site = try await CachedSite()
    let folder = FileManager.default.temporaryDirectory.appending(path: UUID().uuidString)
    defer { try? FileManager.default.removeItem(at: folder) }

    let client = site.client(keeping: folder)
    let first = try #require(try await client.conditional("/api/settings", tag: nil))

    site.missing = true
    await #expect(throws: VisorError.self) { try await client.conditional("/api/settings", tag: first.tag) }
    try await Task.sleep(for: .milliseconds(200))
    site.missing = false

    #expect(try await client.conditional("/api/settings", tag: first.tag) == nil)
    #expect(try await client.download("/api/settings") == CachedSite.answer)
    #expect(try await site.client(keeping: folder).download("/api/settings") == CachedSite.answer)
  }

  @Test func leavesAMissingAnswerAnOlderVersionKept() async throws {
    let site = try await CachedSite()
    let folder = FileManager.default.temporaryDirectory.appending(path: UUID().uuidString)
    defer { try? FileManager.default.removeItem(at: folder) }

    let configuration = URLSessionConfiguration.default
    configuration.urlCache = CachedSite.cache(in: folder)
    let older = URLSession(configuration: configuration)

    site.missing = true
    _ = try await older.data(from: site.origin.appending(path: "api/settings"))
    try await site.waitUntilKept("api/settings", in: folder)
    site.missing = false

    var tagged = URLRequest(url: site.origin.appending(path: "api/settings"))
    tagged.setValue(CachedSite.tag, forHTTPHeaderField: "If-None-Match")
    let stuck = try await older.data(for: tagged).1 as? HTTPURLResponse
    try #require(stuck?.statusCode == 404)

    let client = site.client(keeping: folder)

    #expect(try await client.conditional("/api/settings", tag: CachedSite.tag) == nil)
    #expect(try await client.download("/api/settings") == CachedSite.answer)
  }

  @Test func asksOnceForAPictureThatMayBeKept() async throws {
    let site = try await CachedSite()
    let folder = FileManager.default.temporaryDirectory.appending(path: UUID().uuidString)
    defer { try? FileManager.default.removeItem(at: folder) }

    let client = site.client(keeping: folder)
    let picture = try await client.download("/picture")
    try await site.waitUntilKept("picture", in: folder)

    #expect(try await client.download("/picture") == picture)
    #expect(try await site.client(keeping: folder).download("/picture") == picture)
    #expect(site.asked("/picture") == 1)
  }
}

private final class CachedSite: @unchecked Sendable {
  static let answer = Data("good".utf8)
  static let tag = "\"one\""

  private let listener: NWListener
  private let lock = NSLock()
  private var gone = false
  private var counts: [String: Int] = [:]
  let origin: URL

  var missing: Bool {
    get { lock.withLock { gone } }
    set { lock.withLock { gone = newValue } }
  }

  init() async throws {
    let parameters = NWParameters.tcp
    parameters.requiredLocalEndpoint = .hostPort(host: "127.0.0.1", port: .any)
    let listener = try NWListener(using: parameters)
    let ready = AsyncStream.makeStream(of: NWListener.State.self)
    let connections = AsyncStream.makeStream(of: NWConnection.self)

    listener.stateUpdateHandler = { ready.continuation.yield($0) }
    listener.newConnectionHandler = { connections.continuation.yield($0) }
    listener.start(queue: .global())

    for await state in ready.stream {
      if case .ready = state { break }
      if case .failed(let error) = state { throw error }
    }

    self.listener = listener
    let port = try #require(listener.port).rawValue
    origin = try #require(URL(string: "http://127.0.0.1:\(port)"))

    Task { [weak self] in
      for await connection in connections.stream {
        connection.start(queue: .global())
        self?.serve(connection)
      }
    }
  }

  deinit { listener.cancel() }

  static func cache(in folder: URL) -> URLCache {
    URLCache(memoryCapacity: 1 << 20, diskCapacity: 32 << 20, directory: folder)
  }

  func client(keeping folder: URL) -> VisorClient {
    let configuration = URLSessionConfiguration.default

    configuration.urlCache = Self.cache(in: folder)

    return VisorClient(server: Server(origin: origin), cookie: nil, configuration: configuration)
  }

  func asked(_ path: String) -> Int { lock.withLock { counts[path] ?? 0 } }

  // URLSession answers before its cache is on disk, and tells nobody once it is.
  func waitUntilKept(_ path: String, in folder: URL) async throws {
    let request = URLRequest(url: origin.appending(path: path))
    let deadline = ContinuousClock.now + .seconds(10)

    while Self.cache(in: folder).cachedResponse(for: request) == nil {
      try #require(ContinuousClock.now < deadline, "\(path) was never kept")
      try await Task.sleep(for: .milliseconds(20))
    }
  }

  private func serve(_ connection: NWConnection) {
    connection.receive(minimumIncompleteLength: 1, maximumLength: 64 << 10) { [weak self] data, _, _, _ in
      guard let self, let data, let request = String(data: data, encoding: .utf8) else { return connection.cancel() }

      connection.send(content: reply(to: request), completion: .contentProcessed { _ in connection.cancel() })
    }
  }

  private func reply(to request: String) -> Data {
    let path = request.split(separator: " ").dropFirst().first.map(String.init) ?? ""

    lock.withLock { counts[path, default: 0] += 1 }

    if path == "/picture" {
      return Self.http(
        "200 OK", ["Cache-Control: public, max-age=31536000, immutable"], Data(repeating: 80, count: 3000))
    }

    if missing { return Self.http("404 Not Found", [], Data("bad".utf8)) }

    let headers = ["Cache-Control: no-store", "ETag: \(Self.tag)"]

    return request.lowercased().contains("if-none-match: \(Self.tag)")
      ? Self.http("304 Not Modified", headers, Data()) : Self.http("200 OK", headers, Self.answer)
  }

  private static func http(_ status: String, _ headers: [String], _ body: Data) -> Data {
    let lines = [
      "HTTP/1.1 \(status)", "Content-Type: application/json", "Content-Length: \(body.count)", "Connection: close",
    ]

    return Data(((lines + headers).joined(separator: "\r\n") + "\r\n\r\n").utf8) + body
  }
}
