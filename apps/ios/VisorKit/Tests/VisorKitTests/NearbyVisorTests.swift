import Testing

@testable import VisorKit

@Test func readsANearbyVisorsAdvertAsTheServerDoes() {
  let found = NearbyVisor(
    service: "Studio",
    txt: [
      "id": "4f1c2a9e7b3d5a60", "v": "1", "url": "https://visor-studio.example.com", "name": "Studio",
      "color": "#6b6b6b", "icon": "apple", "ca": String(repeating: "8a", count: 32),
    ])

  #expect(found?.name == "Studio")
  #expect(found?.url.host() == "visor-studio.example.com")
  #expect(found?.caHash?.count == 64)
}

@Test func leavesOutAdvertsItCantTrustTheShapeOf() {
  #expect(NearbyVisor(service: "x", txt: ["id": "nothex", "v": "1", "url": "https://a.local"]) == nil)
  #expect(NearbyVisor(service: "x", txt: ["id": "4f1c2a9e7b3d5a60", "v": "1", "url": "ftp://a.local"]) == nil)
  #expect(NearbyVisor(service: "x", txt: ["id": "4f1c2a9e7b3d5a60", "url": "https://a.local"]) == nil)
}

@Test func namesAnAdvertWithoutANameByItsService() {
  let found = NearbyVisor(
    service: "Desk", txt: ["id": "4f1c2a9e7b3d5a60", "v": "1", "url": "https://desk.local", "color": "red"])

  #expect(found?.name == "Desk")
  #expect(found?.color == nil)
}
