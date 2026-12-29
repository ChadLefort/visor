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
          "temperatures": [{"name": "nvme_composite", "celsius": 54.2}],
          "thermal": {
            "zones": [{"name": "NVMe", "peak": 54.2, "detail": "2 sensors"}],
            "grouped": true,
            "total": 2
          },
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
    #expect(detail.system.temperatures?.first?.name == "nvme_composite")
    #expect(detail.system.thermal?.total == 2)
    #expect(detail.system.thermal?.zones.first?.peak == 54.2)
    #expect(detail.system.thermal?.zones.first?.detail == "2 sensors")
    #expect(detail.series.read == [524_288, 1_048_576])
    #expect(detail.series.write == [262_144, 524_288])
    #expect(detail.containers.first?.recv == 102_400)
    #expect(detail.containers.first?.sent == 51_200)
  }

  @Test func decodesContainerFleetDetailLogsAndInspect() throws {
    let fleetJson = #"""
      {
        "connected": true,
        "url": "https://beszel.example.com",
        "systems": [{"id": "atlas1", "name": "atlas", "status": "up"}],
        "containers": [
          {
            "id": "a71a50000002",
            "name": "immich-server",
            "image": "ghcr.io/immich-app/immich-server:release",
            "status": "Up 12 days (healthy)",
            "health": "healthy",
            "ports": "2283",
            "updatable": true,
            "cpu": 7.2,
            "memory": 1394606080,
            "recv": 380000,
            "sent": 210000,
            "systemId": "atlas1",
            "system": "atlas"
          }
        ]
      }
      """#
    let fleet = try JSONDecoder().decode(ContainersOverview.self, from: Data(fleetJson.utf8))
    let first = try #require(fleet.containers.first)

    #expect(first.containerId == "a71a50000002")
    #expect(first.health == .healthy)
    #expect(first.updatable == true)
    #expect(first.systemId == "atlas1")

    let logsJson = #"{"available":true,"logs":"2026-12-14T15:00:00Z INFO ok"}"#
    let logs = try JSONDecoder().decode(ContainerLogs.self, from: Data(logsJson.utf8))

    #expect(logs.available)
    #expect(logs.logs.contains("INFO ok"))

    let inspectJson = #"""
      {
        "available": true,
        "info": {
          "id": "a71a50000002",
          "name": "immich-server",
          "image": "ghcr.io/immich-app/immich-server:release",
          "state": {"status": "running", "running": true, "restartCount": 1, "health": "healthy"},
          "restartPolicy": {"name": "unless-stopped"},
          "compose": {"project": "immich", "service": "immich-server"},
          "networks": [{"name": "immich_default", "ipAddress": "172.20.0.12"}],
          "ports": [{"containerPort": "2283/tcp", "hostPort": "2283"}],
          "mounts": [{"type": "bind", "source": "/srv/immich", "destination": "/config", "rw": true}]
        }
      }
      """#
    let inspect = try JSONDecoder().decode(ContainerInspect.self, from: Data(inspectJson.utf8))
    let info = try #require(inspect.info)

    #expect(info.compose?.project == "immich")
    #expect(info.mounts.first?.destination == "/config")
    #expect(info.ports.first?.hostPort == "2283")
    #expect(info.state?.restartCount == 1)
  }
}
