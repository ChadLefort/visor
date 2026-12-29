import Foundation
import Testing

@testable import VisorKit

extension StubbedNetworkTests {
  @MainActor @Test func removingArchivedChatsNamesTheOnesShownAndWaitsForAllOfThem() async throws {
    let left = #"{"used":10,"spare":0,"diskFree":20,"parts":[],"largest":[],"files":[]}"#

    StubProtocol.handler = { _ in (200, ["Content-Type": "application/json"], #"{"view":\#(left),"kept":[]}"#) }
    defer { StubProtocol.handler = nil }

    let store = QueryStore(
      client: VisorClient(
        server: Server(origin: try #require(URL(string: "https://glados.aperture.example"))), cookie: nil,
        configuration: stubConfiguration()), disk: nil)

    _ = try await store.mutate(StorageService.remove("archived", from: ["chat-a", "chat-b"]))

    let body = try JSONDecoder().decode([String: [String]].self, from: try #require(StubProtocol.seenBody))

    #expect(body == ["keys": ["chat-a", "chat-b"]])
    #expect(StubProtocol.seen?.url?.path == "/api/storage/archived/remove")
    #expect(
      try #require(StubProtocol.seen).timeoutInterval > Contract.shared.vms.limitsMs.remove / 1000)
    #expect(store[StorageService.view].value?.used == 10)
  }
}
