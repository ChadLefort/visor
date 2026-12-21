import Testing

@testable import VisorKit

private struct ServerTextCases: Decodable {
  struct Usage: Decodable {
    let used: Double
    let total: Double
    let text: String
  }

  struct Bytes: Decodable {
    let bytes: Double
    let text: String
  }

  struct Uptime: Decodable {
    let seconds: Double
    let text: String
  }

  struct Status: Decodable {
    let status: String
    let uptime: Double?
    let text: String
  }

  struct Tone: Decodable {
    let percent: Double
    let tone: String
  }

  struct TempTone: Decodable {
    let celsius: Double
    let tone: String
  }

  struct TempCeiling: Decodable {
    let values: [Double]
    let ceiling: Double
  }

  struct SensorCase: Decodable {
    let name: String
    let celsius: Double
  }

  struct ZoneCase: Decodable {
    let name: String
    let peak: Double
    let min: Double
    let count: Int
    let detail: String?
  }

  struct ThermalZonesCase: Decodable {
    let name: String
    let sensors: [SensorCase]
    let grouped: Bool
    let total: Int
    let zones: [ZoneCase]
  }

  let usage: [Usage]
  let bytes: [Bytes]
  let rate: [Bytes]
  let niceRate: [Bytes]
  let uptime: [Uptime]
  let status: [Status]
  let tone: [Tone]
  let temperatureTone: [TempTone]
  let temperatureCeiling: [TempCeiling]
  let thermalZones: [ThermalZonesCase]
}

@Test func readsServersLikeTypeScript() throws {
  let cases = try sharedFixture(
    "packages/shared/src/integrations/beszel-format.fixtures.json", as: ServerTextCases.self)

  try #require(
    !cases.usage.isEmpty && !cases.bytes.isEmpty && !cases.rate.isEmpty && !cases.niceRate.isEmpty
      && !cases.uptime.isEmpty && !cases.status.isEmpty && !cases.tone.isEmpty)

  for item in cases.usage {
    #expect(ServerText.usage(.init(used: item.used, total: item.total)) == item.text, "\(item.used)/\(item.total)")
  }

  for item in cases.bytes { #expect(ServerText.bytes(item.bytes) == item.text, "\(item.bytes)") }

  for item in cases.rate { #expect(ServerText.rate(item.bytes) == item.text, "\(item.bytes)") }

  for item in cases.niceRate {
    #expect(ServerText.rate(ServerText.niceBytes(item.bytes)) == item.text, "\(item.bytes)")
  }

  for item in cases.uptime { #expect(ServerText.uptime(item.seconds) == item.text, "\(item.seconds)") }

  for item in cases.status {
    let status = try #require(ServerStatus(rawValue: item.status))

    #expect(ServerText.status(status, uptime: item.uptime) == item.text, "\(item.status)")
  }

  for item in cases.tone { #expect(ServerText.tone(item.percent).rawValue == item.tone, "\(item.percent)") }

  for item in cases.temperatureTone {
    #expect(ServerText.temperatureTone(item.celsius).rawValue == item.tone, "\(item.celsius)")
  }

  for item in cases.temperatureCeiling {
    #expect(ServerText.temperatureCeiling(item.values) == item.ceiling, "\(item.values)")
  }

  for item in cases.thermalZones {
    let summary = ServerText.summarizeTemperatures(
      item.sensors.map { ServersOverview.Temperature(name: $0.name, celsius: $0.celsius) })

    #expect(summary.grouped == item.grouped, "\(item.name)")
    #expect(summary.total == item.total, "\(item.name)")
    #expect(
      summary.zones
        == item.zones.map {
          ServerText.ThermalZone(name: $0.name, peak: $0.peak, min: $0.min, count: $0.count, detail: $0.detail)
        },
      "\(item.name)")
  }
}

@Test func formatsServerDetailsAndSwapLikeWeb() {
  #expect(ServerText.cpuDetail(cores: 1, load: [0.42, 0.3, 0.2]) == "1 core · load 0.4")
  #expect(ServerText.cpuDetail(cores: 4, load: nil) == "4 cores")
  #expect(ServerText.cpuDetail(cores: nil, load: nil) == nil)
  #expect(
    ServerText.facts(
      os: "Ubuntu 24.04", cores: 4, memory: .init(used: 0, total: 1000), agent: "0.21.1")
      == "Ubuntu 24.04 · 4 cores · 1 KB · Beszel agent 0.21.1")
  #expect(
    ServerText.swapMeter(.init(used: 1024, total: 4096))
      == ServerText.SwapMeter(percent: 25, detail: "1 of 4 KB"))
  #expect(ServerText.swapMeter(.init(used: 0, total: 0)) == nil)
  #expect(ServerText.swapMeter(nil) == nil)
  #expect(ServerText.containerCPU(0.42) == "0.4%")
  #expect(ServerText.containerCPU(12.4) == "12%")
  #expect(ServerText.footerFacts(temperature: 54.4, containers: 1, load: [1.2, 0.8, 0.5]) == ["54 °C", "1 container"])
  #expect(ServerText.footerFacts(temperature: nil, containers: nil, load: [1.24, 0.8, 0.5]) == ["load 1.2"])
  #expect(ServerText.sparkPeak([[1, 12], [2, 64.2], [3, 21]]) == 64.2)
  #expect(ServerRanges.isShort("1h") == true)
  #expect(ServerRanges.isShort("24h") == true)
  #expect(ServerRanges.isShort("1w") == false)
  #expect(ServerRanges.isShort("30d") == false)
  #expect(ServerText.temperature(54.4) == "54 °C")
  #expect(ServerText.containerHealth(.unhealthy) == "Unhealthy")
  #expect(ServerText.shortImage("docker.io/library/postgres:16") == "postgres:16")
  #expect(
    ServerText.shortImage("ghcr.io/immich-app/immich-server:release") == "ghcr.io/immich-app/immich-server:release")
  #expect(ServerText.statusUptimeSeconds("Up 12 days (healthy)") == 12 * 86_400)
  #expect(ServerText.statusUptimeSeconds("Up an hour") == 3600)
  #expect(ServerText.statusUptimeSeconds("Exited (1) 2 hours ago") == -1)
  #expect(ServerText.isContainerStopped("Exited (0) 3 days ago") == true)
  #expect(ServerText.isContainerStopped("Up 4 hours (healthy)") == false)
  #expect(
    ServerText.footerFacts(temperature: 52, containers: 9, load: nil, unhealthyContainers: 1)
      == ["52 °C", "9 containers", "1 unhealthy"])
}
