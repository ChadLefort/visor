import Foundation
import Testing

@testable import VisorKit

private struct RestartCases: Decodable {
  struct Note: Decodable {
    let name: String
    let progress: String?
    let pending: Bool
    let read: BackendRestart.Read
    let backend: BackendStatus?
    let update: BackendRestart.Update?
    let note: String
  }

  struct CanRestart: Decodable {
    let name: String
    let backend: BackendStatus?
    let can: Bool
  }

  struct Skip: Decodable {
    let name: String
    let backend: BackendStatus?
    let skip: String?
  }

  struct Order: Decodable {
    enum CodingKeys: String, CodingKey {
      case name, urls, order
      case selfURL = "self"
    }

    let name: String
    let urls: [String]
    let selfURL: String
    let order: [String]
  }

  struct Boot: Decodable {
    let name: String
    let boot: BackendStatus?
    let before: String
    let state: String
    let error: String?
  }

  let notes: [Note]
  let canRestart: [CanRestart]
  let skips: [Skip]
  let orders: [Order]
  let boots: [Boot]
}

@Test func readsEachMembersBackendIncludingOnesThatDidNotAnswer() throws {
  let backends = try JSONDecoder().decode(
    [LinkedBackend].self,
    from: Data(
      #"[{"url":"https://chell.aperture.example","backend":{"bootId":"boot-1","available":true,"restarting":false,"build":"1.2.0","sharing":"https://chell.aperture.example"}},{"url":"https://glados.aperture.example"},{"url":"https://wheatley.aperture.example","backend":{"bootId":"","available":false,"restarting":false,"error":"Shutdown blocked."}}]"#
        .utf8))

  #expect(backends.map(\.url).last == "https://wheatley.aperture.example")
  #expect(backends[0].backend == BackendStatus(bootId: "boot-1", available: true, restarting: false))
  #expect(backends[1].backend == nil)
  #expect(backends[2].backend?.error == "Shutdown blocked.")
}

@Test func restartsLinkedBackendsLikeTypeScript() throws {
  let cases = try sharedFixture("packages/shared/src/link/backend-restart.fixtures.json", as: RestartCases.self)

  try #require(!cases.notes.isEmpty && !cases.skips.isEmpty && !cases.orders.isEmpty && !cases.boots.isEmpty)

  for item in cases.notes {
    let note = BackendRestart.note(
      progress: item.progress, pending: item.pending, read: item.read, backend: item.backend,
      update: item.update)

    #expect(note == item.note, "\(item.name)")
  }

  for item in cases.canRestart { #expect(BackendRestart.canRestart(item.backend) == item.can, "\(item.name)") }

  for item in cases.skips { #expect(BackendRestart.skip(item.backend) == item.skip, "\(item.name)") }

  for item in cases.orders {
    #expect(BackendRestart.order(item.urls, last: item.selfURL) == item.order, "\(item.name)")
  }

  for item in cases.boots {
    let expected: BackendRestart.Boot =
      switch item.state {
      case "back": .back
      case "failed": .failed(item.error ?? "")
      default: .wait
      }

    #expect(BackendRestart.boot(item.boot, before: item.before) == expected, "\(item.name)")
  }
}

@Test func namesTheBackendInItsConfirmation() {
  #expect(BackendRestart.words.confirm("GLaDOS") == "Restart GLaDOS?")
}
