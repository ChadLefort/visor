import Foundation
import Testing

@testable import VisorKit

extension StubbedNetworkTests {
  @Test func readsTheAssignedTicketsWithNoQuery() async throws {
    StubProtocol.handler = nil

    let client = VisorClient(
      server: Server(origin: try #require(URL(string: "https://visor.example.com"))), cookie: nil,
      configuration: stubConfiguration())

    StubProtocol.answer = (200, [:], String(decoding: try fixture("jira-assigned.json"), as: UTF8.self))

    let candidates = try await JiraService.assigned.run(on: client)

    #expect(StubProtocol.seen?.httpMethod == "GET")
    #expect(StubProtocol.seen?.url?.absoluteString == "https://visor.example.com/api/jira/assigned")
    #expect(candidates.map(\.key).contains("TEST-415"))
  }
}
