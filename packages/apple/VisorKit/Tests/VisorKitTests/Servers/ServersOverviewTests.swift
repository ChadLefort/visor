import Testing

@testable import VisorKit

@Test func aContainersOwnIdTellsItFromItsName() throws {
  let container = try decoded(
    #"{"id":"a71a50000002","name":"immich-server","cpu":7.2,"memory":1394606080}"#, as: ServerContainer.self)

  #expect(container.containerId == "a71a50000002")
}

@Test func aServersOwnPageDecodesWithoutTheCardsSpark() throws {
  let detail = try decoded(
    #"""
    {"url":"https://beszel.example.test","readAt":"2026-12-30T12:00:00.000Z","range":"1h",
    "system":{"id":"web1","name":"web-1","status":"up","cpu":12,"memoryPercent":40,"diskPercent":60},
    "series":{"at":[],"cpu":[],"memory":[],"recv":[],"sent":[],"read":[],"write":[]},"containers":[]}
    """#, as: ServerDetail.self)

  #expect(detail.system.name == "web-1")
}
