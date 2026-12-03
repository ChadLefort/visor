import Network
import Testing
import dnssd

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

@Test func listsAdvertsThatClaimOneIdAsAConflict() throws {
  let advert = { (id: String, name: String, host: String) in
    try #require(NearbyVisor(service: name, txt: ["id": id, "v": "1", "name": name, "url": "https://\(host)"]))
  }
  let real = try advert("0123456789abcdef", "Studio", "studio.local")
  let lookalike = try advert("0123456789abcdef", "Studio", "studio-2.local")
  let other = try advert("fedcba9876543210", "Attic", "attic.local")
  let grouped = NearbyVisor.grouped([real, other, lookalike, real])

  #expect(grouped.visors == [other])
  #expect(grouped.conflicts.map(Set.init) == [[real, lookalike]])
}

@Test func readsNearbyAdvertsAsTheServerDoes() throws {
  let cases = try sharedFixture("packages/shared/src/sharing/sharing-adverts.fixtures.json", as: [AdvertCase].self)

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

@Test func startsOverOnlyWhenBonjourDropsTheApp() {
  #expect(BrowseTrouble(.dns(DNSServiceErrorType(kDNSServiceErr_DefunctConnection))) == .defunct)
  #expect(BrowseTrouble(.dns(DNSServiceErrorType(kDNSServiceErr_PolicyDenied))) == .denied)
  #expect(BrowseTrouble(.dns(DNSServiceErrorType(kDNSServiceErr_NoAuth))) == .denied)
  #expect(BrowseTrouble(.posix(.ENETDOWN)) != .denied)
  #expect(BrowseTrouble(.posix(.ENETDOWN)) != .defunct)
}

@Test func asksForLocalNetworkOnlyWhenItIsOff() {
  #expect(BrowseTrouble.denied.problem.contains("Allow Local Network"))
  #expect(!BrowseTrouble(.posix(.ENETDOWN)).problem.contains("Allow Local Network"))
}
