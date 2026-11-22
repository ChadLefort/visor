import Testing

@testable import VisorKit

private struct AdvertCase: Decodable {
  struct Found: Decodable {
    let id: String
    let name: String
    let url: String
    let color: String?
    let icon: String?
    let ca: String?
  }

  let name: String
  let service: String
  let txt: [String: String]
  let found: Found?
}

@Test func readsNearbyAdvertsAsTheServerDoes() throws {
  let cases = try sharedFixture("apps/app/src/server/sharing/adverts.fixtures.json", as: [AdvertCase].self)

  try #require(!cases.isEmpty)

  for item in cases {
    let found = NearbyVisor(service: item.service, txt: item.txt)

    #expect(found?.id == item.found?.id, "\(item.name)")
    #expect(found?.name == item.found?.name, "\(item.name)")
    #expect(found?.url.absoluteString == item.found?.url, "\(item.name)")
    #expect(found?.color == item.found?.color, "\(item.name)")
    #expect(found?.icon == item.found?.icon, "\(item.name)")
    #expect(found?.caHash == item.found?.ca, "\(item.name)")
  }
}
