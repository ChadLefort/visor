import Foundation
import Testing

@testable import VisorKit

@Test func aConnectedJiraShowsItsSiteAndAccount() throws {
  let connection = try fixture("jira-connection.json", as: JiraConnection.self)

  #expect(connection.connected)
  #expect(connection.host == "jira.aperture.example")
  #expect(connection.account?.name.isEmpty == false)
  #expect(connection.text == "Connected")
  #expect(connection.login?.email == "chell@aperture.example")
  #expect(connection.login?.tokenSet == true)
}

@Test func jiraWithoutALoginSaysWhy() throws {
  let connection = try jira(#"{"connected":false,"error":"Jira is not connected."}"#)

  #expect(connection.text == "Not connected")
  #expect(connection.host == nil)
  #expect(connection.error == "Jira is not connected.")
  #expect(!connection.loggedIn)
  #expect(JiraLoginDraft(connection.login) == JiraLoginDraft())
}

@Test func aSuggestedJiraLoginFillsTheFormButNeedsAToken() throws {
  let connection = try jira(
    """
    {"connected":false,"login":{"url":"https://jira.aperture.example","email":"chell@aperture.example",\
    "tokenSet":false}}
    """)
  var draft = JiraLoginDraft(connection.login)

  #expect(!connection.loggedIn)
  #expect(draft.url == "jira.aperture.example")
  #expect(draft.email == "chell@aperture.example")
  #expect(!draft.keepsToken(of: connection.login))
  #expect(!draft.canSave(over: connection))

  draft.token = " \n"
  #expect(!draft.canSave(over: connection))

  draft.token = "fixture"
  #expect(draft.canSave(over: connection))
}

@Test func aSavedJiraLoginKeepsItsTokenUntilTheAccountChanges() throws {
  let connection = try fixture("jira-connection.json", as: JiraConnection.self)
  var draft = JiraLoginDraft(connection.login)

  #expect(draft.token.isEmpty)
  #expect(draft.keepsToken(of: connection.login))
  #expect(!draft.canSave(over: connection))

  draft.email = "wheatley@aperture.example"
  #expect(!draft.keepsToken(of: connection.login))
  #expect(!draft.canSave(over: connection))

  draft.token = "fixture"
  #expect(draft.canSave(over: connection))

  draft = JiraLoginDraft(connection.login)
  draft.url = "https://jira.aperture.example/"
  #expect(draft.keepsToken(of: connection.login))

  for refused in ["http://jira.aperture.example", "jira.aperture.example:8443", "https://me@jira.aperture.example"] {
    draft.url = refused
    #expect(!draft.keepsToken(of: connection.login))
  }
}

@Test func aSavedJiraLoginThatStoppedWorkingCanBeTriedAgain() throws {
  let connection = try jira(
    """
    {"connected":false,"error":"Jira didn't answer.",\
    "login":{"url":"https://jira.aperture.example","email":"chell@aperture.example","tokenSet":true}}
    """)

  #expect(connection.loggedIn)
  #expect(JiraLoginDraft(connection.login).canSave(over: connection))
}

extension StubbedNetworkTests {
  @MainActor @Test func savesAJiraLoginAndReadsJiraAgain() async throws {
    let queries = try jiraQueries()
    let boards = queries[JiraService.boardList]

    StubProtocol.answer = (200, [:], #"{"boards":[],"complete":true,"readAt":"2026-12-29T00:00:00Z"}"#)
    await boards.load()
    #expect(!boards.stale)

    StubProtocol.answer = (200, [:], String(decoding: try fixture("jira-connection.json"), as: UTF8.self))

    var draft = JiraLoginDraft()

    draft.url = " jira.aperture.example "
    draft.email = "chell@aperture.example "
    draft.token = "fixture\n"
    _ = try await queries.mutate(JiraService.save(draft.update))

    #expect(StubProtocol.seen?.httpMethod == "POST")
    #expect(StubProtocol.seen?.url?.path() == "/api/jira/connection")
    #expect(
      try sentToJira() == [
        "url": .string("jira.aperture.example"), "email": .string("chell@aperture.example"),
        "token": .string("fixture"),
      ])
    #expect(queries[JiraService.connection].value?.connected == true)
    #expect(boards.value == nil)
    #expect(boards.stale)

    draft.token = ""
    _ = try await queries.mutate(JiraService.save(draft.update))
    #expect(
      try sentToJira() == ["url": .string("jira.aperture.example"), "email": .string("chell@aperture.example")])
  }

  @MainActor @Test func disconnectsJira() async throws {
    let queries = try jiraQueries()

    StubProtocol.answer = (200, [:], #"{"connected":false}"#)
    _ = try await queries.mutate(JiraService.save(.disconnect))

    #expect(try sentToJira() == ["remove": .bool(true)])
    #expect(queries[JiraService.connection].value?.loggedIn == false)
  }

  @MainActor @Test func aRefusedJiraLoginSaysWhyAndKeepsTheConnection() async throws {
    let queries = try jiraQueries()

    queries.set(JiraService.connection, try fixture("jira-connection.json", as: JiraConnection.self))
    StubProtocol.answer = (400, [:], #"{"error":"jira.aperture.example refused that token."}"#)

    let failure = await #expect(throws: VisorError.self) {
      try await queries.mutate(
        JiraService.save(.connect(url: "jira.aperture.example", email: "chell@aperture.example", token: "fixture")))
    }

    #expect(failure?.message == "jira.aperture.example refused that token.")
    #expect(queries[JiraService.connection].value?.connected == true)
  }
}

private func jira(_ json: String) throws -> JiraConnection {
  try JSONDecoder().decode(JiraConnection.self, from: Data(json.utf8))
}

private func sentToJira() throws -> [String: JSONValue] {
  try JSONDecoder().decode([String: JSONValue].self, from: #require(StubProtocol.seenBody))
}

@MainActor
private func jiraQueries() throws -> QueryStore {
  StubProtocol.handler = nil

  let server = Server(origin: try #require(URL(string: "https://visor.example.com")))

  return QueryStore(
    client: VisorClient(server: server, cookie: nil, configuration: stubConfiguration()), disk: nil)
}
