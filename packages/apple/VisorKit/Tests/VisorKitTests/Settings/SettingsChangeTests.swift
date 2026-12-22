import Foundation
import Synchronization
import Testing

@testable import VisorKit

@MainActor
struct SettingsChangeTests {
  @Test func savesTwoChangesMadeAtOnce() async throws {
    let server = SettingsServer()
    let queries = try server.queries()

    async let bot: Void = turn("botOff", in: queries)
    async let jira: Void = turn("jiraOff", in: queries)

    _ = try await (bot, jira)

    #expect(server.settings == ["botOff": .bool(true), "jiraOff": .bool(true)])
    #expect(server.refused == 0)
  }

  @Test func putsAChangeOnWhatAnotherDeviceJustSaved() async throws {
    let server = SettingsServer(["theme": .string("dark")])
    let queries = try server.queries()

    server.beforeSaves = [["theme": .string("light"), "fastMode": .bool(true)]]
    try await turn("botOff", in: queries)

    #expect(server.settings == ["theme": .string("light"), "fastMode": .bool(true), "botOff": .bool(true)])
    #expect(server.refused == 1)
    #expect(queries[SettingsService.snapshot].value?.settings == server.settings)
  }

  @Test func reportsASecondConflictInARow() async throws {
    let server = SettingsServer(["theme": .string("dark")])
    let queries = try server.queries()

    server.beforeSaves = [["theme": .string("light")], ["theme": .string("blue")]]

    let failure = await #expect(throws: VisorError.self) { try await turn("botOff", in: queries) }

    #expect(failure?.message == "Settings changed. Reload before saving.")
    #expect(server.settings == ["theme": .string("blue")])
    #expect(server.refused == 2)
  }

  @Test func aRefusedChangeGoesBackAloneAndIsntTriedAgain() async throws {
    let server = SettingsServer(["theme": .string("dark")])
    let queries = try server.queries()
    let shown = queries[SettingsService.snapshot]

    await shown.load()
    server.invalid = "botOff"

    let bot = Task { try await turn("botOff", in: queries) }
    let jira = Task { try await turn("jiraOff", in: queries) }

    try await until { shown.value?.settings["jiraOff"] != nil }

    let failure = await #expect(throws: VisorError.self) { try await bot.value }

    #expect(failure?.message == "Invalid application setting botOff.")
    #expect(shown.value?.settings == ["theme": .string("dark"), "jiraOff": .bool(true)])

    try await jira.value

    #expect(server.settings == ["theme": .string("dark"), "jiraOff": .bool(true)])
    #expect(shown.value?.settings == server.settings)
    #expect(server.refused == 1)
  }

  @Test func keepsShowingAChoiceWhileItWaitsItsTurn() async throws {
    let server = SettingsServer()
    let queries = try server.queries()
    let shown = queries[SettingsService.snapshot]

    await shown.load()

    let bot = Task { try await turn("botOff", in: queries) }
    let jira = Task { try await turn("jiraOff", in: queries) }

    try await until { shown.value?.settings.count == 2 }
    #expect(server.settings.count < 2)

    try await bot.value
    #expect(shown.value?.settings.count == 2)

    await shown.refresh()
    #expect(shown.value?.settings.count == 2)

    try await jira.value
    #expect(server.settings.count == 2)
  }

  @Test func changesOneItemOfAListAndKeepsWhatAnotherDevicePutInIt() async throws {
    let server = SettingsServer(["disabledTools": .array([.string("web_search")])])
    let queries = try server.queries()

    server.beforeSaves = [["disabledTools": .array([.string("web_search"), .string("bash")])]]
    _ = try await queries.mutate(SettingsService.change(.disabledTools, "ask", included: true))

    #expect(server.settings["disabledTools"] == .array([.string("web_search"), .string("bash"), .string("ask")]))

    _ = try await queries.mutate(SettingsService.change(.disabledTools, "ask", included: true))
    _ = try await queries.mutate(SettingsService.change(.disabledTools, "bash", included: false))

    #expect(server.settings["disabledTools"] == .array([.string("web_search"), .string("ask")]))

    _ = try await queries.mutate(SettingsService.change(.disabledTools, "web_search", included: false))
    _ = try await queries.mutate(SettingsService.change(.disabledTools, "ask", included: false))

    #expect(server.settings.isEmpty)
  }

  private func turn(_ key: String, in queries: QueryStore) async throws {
    _ = try await queries.mutate(SettingsService.change([key: .bool(true)]))
  }

  private func until(_ done: () -> Bool) async throws {
    for _ in 0..<1000 {
      if done() { return }

      await Task.yield()
    }

    Issue.record("What the test waited for never showed.")
  }
}

private final class SettingsServer: Sendable {
  struct State {
    var settings: [String: JSONValue]
    var revision = 1
    var refused = 0
    var beforeSaves: [[String: JSONValue]] = []
    var invalid: String?
  }

  private let state: Mutex<State>
  private let host = UUID().uuidString.lowercased() + ".aperture.example"

  init(_ settings: [String: JSONValue] = [:]) { state = Mutex(State(settings: settings)) }

  deinit { SettingsAnswers.servers.withLock { $0[host] = nil } }

  var settings: [String: JSONValue] { state.withLock { $0.settings } }
  var refused: Int { state.withLock { $0.refused } }

  var beforeSaves: [[String: JSONValue]] {
    get { state.withLock { $0.beforeSaves } }
    set { state.withLock { $0.beforeSaves = newValue } }
  }

  var invalid: String? {
    get { state.withLock { $0.invalid } }
    set { state.withLock { $0.invalid = newValue } }
  }

  @MainActor
  func queries() throws -> QueryStore {
    let configuration = URLSessionConfiguration.ephemeral

    configuration.protocolClasses = [SettingsAnswers.self]
    SettingsAnswers.servers.withLock { $0[host] = { [weak self] in self?.answer($0) ?? (404, Data()) } }

    let address = try #require(Server.parse("https://\(host)"))

    return QueryStore(
      client: VisorClient(server: address, cookie: nil, configuration: configuration), disk: nil)
  }

  private func answer(_ body: Data?) -> (Int, Data) {
    state.withLock { state in
      guard let body else { return (200, state.sent) }

      struct Update: Decodable {
        let settings: [String: JSONValue]
        let revision: Int
      }

      if !state.beforeSaves.isEmpty {
        state.settings = state.beforeSaves.removeFirst()
        state.revision += 1
      }

      guard let update = try? JSONDecoder().decode(Update.self, from: body) else { return (400, Data()) }

      guard update.revision == state.revision else {
        return state.refuse("settings-conflict", "Settings changed. Reload before saving.")
      }

      if let invalid = state.invalid, update.settings[invalid] != nil {
        return state.refuse("invalid-request", "Invalid application setting \(invalid).")
      }

      state.settings = update.settings
      state.revision += 1

      return (200, state.sent)
    }
  }
}

extension SettingsServer.State {
  fileprivate var sent: Data {
    let answer: JSONValue = .object([
      "settings": .object(settings), "revision": .number(Double(revision)), "restartRequired": .bool(false),
    ])

    return (try? JSONEncoder().encode(answer)) ?? Data()
  }

  fileprivate mutating func refuse(_ code: String, _ message: String) -> (Int, Data) {
    refused += 1

    return (400, (try? JSONEncoder().encode(["code": code, "error": message])) ?? Data())
  }
}

private final class SettingsAnswers: URLProtocol, @unchecked Sendable {
  static let servers = Mutex<[String: @Sendable (Data?) -> (Int, Data)]>([:])

  override class func canInit(with request: URLRequest) -> Bool { true }
  override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }

  override func startLoading() {
    guard let url = request.url, let answer = Self.servers.withLock({ $0[url.host() ?? ""] }) else {
      client?.urlProtocol(self, didFailWithError: URLError(.badURL))

      return
    }

    let (status, data) = answer(request.httpMethod == "PUT" ? body() : nil)

    if let response = HTTPURLResponse(url: url, statusCode: status, httpVersion: "HTTP/1.1", headerFields: nil) {
      client?.urlProtocol(self, didReceive: response, cacheStoragePolicy: .notAllowed)
    }

    client?.urlProtocol(self, didLoad: data)
    client?.urlProtocolDidFinishLoading(self)
  }

  override func stopLoading() {}

  private func body() -> Data {
    guard let stream = request.httpBodyStream else { return request.httpBody ?? Data() }

    var data = Data()
    var buffer = [UInt8](repeating: 0, count: 4096)

    stream.open()

    defer { stream.close() }

    while case let read = stream.read(&buffer, maxLength: buffer.count), read > 0 { data.append(buffer, count: read) }

    return data
  }
}
