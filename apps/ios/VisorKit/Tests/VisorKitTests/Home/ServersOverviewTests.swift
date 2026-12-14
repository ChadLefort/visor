import Foundation
import Testing

@testable import VisorKit

struct ServersOverviewTests {
  @Test func decodesTheServerWordedNotices() throws {
    let json =
      #"{"connected":true,"range":"1h","systems":[],"notices":[{"system":"at1as0000000002","name":"atlas","text":"atlas's disk is 81% full: 206 of 254 GB."}]}"#
    let overview = try JSONDecoder().decode(ServersOverview.self, from: Data(json.utf8))

    let notice = try #require(overview.notices?.first)

    #expect(overview.notices?.count == 1)
    #expect(notice.system == "at1as0000000002")
    #expect(notice.name == "atlas")
    #expect(notice.text == "atlas's disk is 81% full: 206 of 254 GB.")
  }

  @Test func anOlderVisorSendsNoNotices() throws {
    let json = #"{"connected":true,"range":"1h","systems":[]}"#
    let overview = try JSONDecoder().decode(ServersOverview.self, from: Data(json.utf8))

    #expect(overview.notices == nil)
  }

  @Test func decodesRichServerDetailsAndContainers() throws {
    let json = #"""
      {
        "url": "https://beszel.example.com",
        "readAt": "2026-12-14T15:00:00Z",
        "range": "24h",
        "system": {
          "id": "atlas1",
          "name": "atlas",
          "status": "up",
          "uptime": 3542405,
          "cpu": 18.4,
          "load": [0.8, 0.7, 0.6],
          "cores": 8,
          "memoryPercent": 72,
          "memory": {"used": 12348030976, "total": 17179869184},
          "swap": {"used": 1073741824, "total": 4294967296},
          "diskPercent": 81,
          "disk": {"used": 220546570649.6, "total": 272730423296},
          "disks": [{"name": "/mnt/media", "percent": 92}],
          "network": {"recv": 1468006.4, "sent": 380000},
          "temperature": 54.2,
          "containers": 12,
          "os": "Ubuntu 24.04",
          "agent": "0.10.2"
        },
        "series": {
          "at": [1700000000000, 1700000060000],
          "cpu": [14, 18.4],
          "memory": [12000000000, 12348030976],
          "recv": [1000000, 1468006.4],
          "sent": [300000, 380000],
          "read": [524288, 1048576],
          "write": [262144, 524288]
        },
        "containers": [
          {"name": "immich-server", "cpu": 4.2, "memory": 536870912, "recv": 102400, "sent": 51200}
        ]
      }
      """#
    let detail = try JSONDecoder().decode(ServerDetail.self, from: Data(json.utf8))

    #expect(detail.range == "24h")
    #expect(detail.system.cores == 8)
    #expect(detail.system.os == "Ubuntu 24.04")
    #expect(detail.system.agent == "0.10.2")
    #expect(detail.system.disks?.first?.name == "/mnt/media")
    #expect(detail.system.swap?.total == 4_294_967_296)
    #expect(detail.system.temperature == 54.2)
    #expect(detail.series.read == [524_288, 1_048_576])
    #expect(detail.series.write == [262_144, 524_288])
    #expect(detail.containers.first?.recv == 102_400)
    #expect(detail.containers.first?.sent == 51_200)
  }
}
