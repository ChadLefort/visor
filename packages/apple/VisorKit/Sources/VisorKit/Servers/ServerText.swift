import Foundation

// oxlint-disable-next-line visor/comments -- ported from the shared TypeScript rule
/// Beszel formatting and meter tone rules, ported from `packages/shared/src/integrations/beszel-format.ts`.
public enum ServerText {
  public enum Tone: String, Sendable {
    case normal, warning, danger
  }

  public struct SwapMeter: Sendable, Equatable {
    public let percent: Double
    public let detail: String
  }

  public struct ThermalStop: Decodable, Sendable, Equatable {
    public let at: Double
    public let token: String
  }

  public struct ThermalZone: Sendable, Equatable, Identifiable {
    public let name: String
    public let peak: Double
    public let min: Double
    public let count: Int
    public let detail: String?

    public var id: String { name }
  }

  public struct ThermalSummary: Sendable, Equatable {
    public let zones: [ThermalZone]
    public let grouped: Bool
    public let total: Int
  }

  struct Rules: Decodable, Sendable {
    let warnPercent: Double
    let fullPercent: Double
    let tempWarnC: Double
    let tempHotC: Double
    let tempGroupThreshold: Int
    let tempStops: [ThermalStop]
    let statusText: [String: String]
    let containerHealthText: [String: String]
    let niceByteSteps: [Double]
    let busyContainers: Int
    let rangeLabels: [String: String]
    let rangeSpans: [String: String]
    let pollMs: Int
  }

  private static let byteUnits = ["B", "KB", "MB", "GB", "TB"]
  private static let thermalZoneOrder = [
    "CPU Die", "CPU Cores", "GPU", "SoC", "Board PMU", "SSD", "Battery",
  ]
  private static let statusUnits: [(String, Double)] = [
    ("mo", 2_592_000), ("w", 604_800), ("d", 86_400), ("h", 3600), ("mi", 60), ("s", 1),
  ]

  public static var busyContainerLimit: Int { Contract.shared.beszel.busyContainers }
  public static var tempStops: [ThermalStop] { Contract.shared.beszel.tempStops }

  public static func bytes(_ value: Double) -> String {
    let unit = unitFor(value)
    let size = pow(1024.0, Double(unit))

    return "\(amount(value / size)) \(byteUnits[unit])"
  }

  public static func usage(_ value: ServersOverview.Usage) -> String {
    let unit = unitFor(value.total)
    let size = pow(1024.0, Double(unit))

    return "\(amount(value.used / size)) of \(amount(value.total / size)) \(byteUnits[unit])"
  }

  public static func rate(_ bytesPerSecond: Double) -> String { "\(bytes(bytesPerSecond))/s" }

  public static func niceBytes(_ largest: Double) -> Double {
    let unit = unitFor(largest)
    let size = pow(1024.0, Double(unit))
    let step = Contract.shared.beszel.niceByteSteps.first { $0 * size >= largest } ?? 1024

    return step * size
  }

  public static func percent(_ value: Double) -> String { "\(Int(value.rounded()))%" }

  public static func temperature(_ celsius: Double) -> String { "\(Int(celsius.rounded())) °C" }

  public static func containerCPU(_ value: Double) -> String {
    value < 1 ? String(format: "%.1f%%", value) : percent(value)
  }

  public static func containerHealth(_ health: ContainerHealth) -> String {
    Contract.shared.beszel.containerHealthText[health.rawValue] ?? health.rawValue.capitalized
  }

  public static func shortImage(_ image: String) -> String {
    if image.hasPrefix("docker.io/library/") {
      return String(image.dropFirst("docker.io/library/".count))
    }

    if image.hasPrefix("docker.io/") {
      return String(image.dropFirst("docker.io/".count))
    }

    if image.hasPrefix("library/") {
      return String(image.dropFirst("library/".count))
    }

    return image
  }

  public static func statusUptimeSeconds(_ status: String?) -> Double {
    guard let status, status.hasPrefix("Up ") else { return -1 }

    let parts = status.split(separator: " ")

    guard parts.count >= 3 else { return 0 }

    let rawCount = String(parts[1])
    let rawUnit = String(parts[2]).lowercased()

    if rawCount == "Less" { return 30 }

    let count: Double =
      rawCount == "a" || rawCount == "an" ? 1 : (Double(rawCount) ?? 0)

    for (prefix, seconds) in statusUnits where rawUnit.hasPrefix(prefix) {
      return count * seconds
    }

    return 0
  }

  public static func isContainerStopped(_ status: String?) -> Bool {
    guard let status else { return false }

    let lower = status.lowercased()

    return lower.hasPrefix("exited") || lower.hasPrefix("dead")
      || lower.hasPrefix("created") || lower.hasPrefix("paused")
  }

  public static func status(_ status: ServerStatus, uptime: Double?) -> String {
    if status == .up, let uptime { return self.uptime(uptime) }

    return Contract.shared.beszel.statusText[status.rawValue] ?? status.rawValue.capitalized
  }

  static func uptime(_ seconds: Double) -> String {
    let (count, unit) =
      seconds >= 86_400
      ? (Int(seconds / 86_400), "day")
      : seconds >= 3600 ? (Int(seconds / 3600), "hour") : (max(1, Int(seconds / 60)), "minute")

    return "Up \(count) \(unit)\(count == 1 ? "" : "s")"
  }

  public static func tone(_ percent: Double) -> Tone {
    let rules = Contract.shared.beszel

    if percent >= rules.fullPercent { return .danger }

    return percent >= rules.warnPercent ? .warning : .normal
  }

  public static func temperatureTone(_ celsius: Double) -> Tone {
    let rules = Contract.shared.beszel

    if celsius >= rules.tempHotC { return .danger }

    return celsius >= rules.tempWarnC ? .warning : .normal
  }

  public static func temperatureCeiling(_ values: [Double]) -> Double {
    guard let peak = values.max() else { return 100 }

    return max(80, ceil(peak / 10) * 10 + 10)
  }

  public static func summarizeTemperatures(_ sensors: [ServersOverview.Temperature]) -> ThermalSummary {
    let sorted = sensors.sorted { $0.celsius != $1.celsius ? $0.celsius > $1.celsius : $0.name < $1.name }

    if sorted.count <= Contract.shared.beszel.tempGroupThreshold {
      return ThermalSummary(
        zones: sorted.map { ThermalZone(name: $0.name, peak: $0.celsius, min: $0.celsius, count: 1, detail: nil) },
        grouped: false,
        total: sorted.count)
    }

    let primary = sorted.filter { !isCalibrationSensor($0.name) }
    let active = primary.isEmpty ? sorted : primary
    var groups: [String: [ServersOverview.Temperature]] = [:]

    for sensor in active {
      groups[classifyThermalZone(sensor.name), default: []].append(sensor)
    }

    let zones = groups.map { name, members -> ThermalZone in
      let values = members.map(\.celsius)
      let peak = values.max() ?? 0
      let minTemp = values.min() ?? 0

      return ThermalZone(
        name: name, peak: peak, min: minTemp, count: members.count,
        detail: zoneDetail(name: name, members: members, min: minTemp, peak: peak))
    }
    .sorted { lhs, rhs in
      let leftOrder = zoneOrder(lhs.name)
      let rightOrder = zoneOrder(rhs.name)

      if leftOrder != rightOrder { return leftOrder < rightOrder }

      if lhs.peak != rhs.peak { return lhs.peak > rhs.peak }

      return lhs.name < rhs.name
    }

    return ThermalSummary(zones: zones, grouped: true, total: sorted.count)
  }

  private static func isCalibrationSensor(_ name: String) -> Bool {
    let lower = name.lowercased()

    return lower == "pmu tcal" || lower.hasSuffix(" tcal")
  }

  private static func classifyThermalZone(_ name: String) -> String {
    let lower = name.lowercased()

    if lower.hasPrefix("pmu tdie") { return "CPU Die" }

    if lower.hasPrefix("pmu tp"), lower.hasSuffix("g") { return "GPU" }

    if lower.hasPrefix("pmu tp"), lower.hasSuffix("s") { return "SoC" }

    if lower.hasPrefix("pmu tdev") { return "Board PMU" }

    if isCoreSensor(name) { return "CPU Cores" }

    if lower.hasPrefix("nand") || lower.hasPrefix("nvme") || lower == "composite" || lower.contains("ssd") {
      return "SSD"
    }

    if lower.contains("battery") || lower.contains("bat0") { return "Battery" }

    return name
  }

  private static func isCoreSensor(_ name: String) -> Bool {
    let trimmed = name.trimmingCharacters(in: .whitespaces)
    let parts = trimmed.split(whereSeparator: \.isWhitespace)

    return parts.count == 2 && parts[0].lowercased() == "core" && parts[1].allSatisfy(\.isASCII)
      && parts[1].allSatisfy(\.isNumber)
  }

  private static func zoneDetail(
    name: String, members: [ServersOverview.Temperature], min: Double, peak: Double
  ) -> String? {
    if members.count > 1 {
      let low = Int(min.rounded())
      let high = Int(peak.rounded())

      return low == high
        ? "\(members.count) sensors · \(high) °C"
        : "\(members.count) sensors · \(low)–\(high) °C"
    }

    guard let only = members.first?.name, only != name else { return nil }

    return only
  }

  private static func zoneOrder(_ name: String) -> Int {
    thermalZoneOrder.firstIndex(of: name) ?? thermalZoneOrder.count
  }

  public static func cpuDetail(cores: Int?, load: [Double]?) -> String? {
    var parts: [String] = []

    if let cores, cores > 0 { parts.append(formatCores(cores)) }

    if let oneMinute = load?.first { parts.append(formatLoad(oneMinute)) }

    return parts.isEmpty ? nil : parts.joined(separator: " · ")
  }

  public static func swapMeter(_ swap: ServersOverview.Usage?) -> SwapMeter? {
    guard let swap, swap.total > 0 else { return nil }

    return SwapMeter(percent: (swap.used / swap.total) * 100, detail: usage(swap))
  }

  public static func facts(
    os: String?, cores: Int?, memory: ServersOverview.Usage?, agent: String?
  ) -> String? {
    var parts: [String] = []

    if let os, !os.isEmpty { parts.append(os) }

    if let cores, cores > 0 { parts.append(formatCores(cores)) }

    if let memory { parts.append(bytes(memory.total)) }

    if let agent, !agent.isEmpty { parts.append("Beszel agent \(agent)") }

    return parts.isEmpty ? nil : parts.joined(separator: " · ")
  }

  public static func footerFacts(
    temperature: Double?, containers: Int?, load: [Double]?, unhealthyContainers: Int? = nil
  ) -> [String] {
    var parts: [String] = []

    if let temperature { parts.append(self.temperature(temperature)) }

    if let containers {
      parts.append("\(containers) \(containers == 1 ? "container" : "containers")")
    } else if let oneMinute = load?.first {
      parts.append(formatLoad(oneMinute))
    }

    if let unhealthyContainers, unhealthyContainers > 0 {
      parts.append("\(unhealthyContainers) unhealthy")
    }

    return parts
  }

  public static func sparkPeak(_ points: [[Double]]?) -> Double {
    points?.compactMap { $0.count == 2 ? $0[1] : nil }.max() ?? 0
  }

  private static func formatCores(_ cores: Int) -> String {
    "\(cores) \(cores == 1 ? "core" : "cores")"
  }

  private static func formatLoad(_ oneMinute: Double) -> String {
    String(format: "load %.1f", oneMinute)
  }

  private static func unitFor(_ value: Double) -> Int {
    var unit = 0

    while unit < byteUnits.count - 1 && value / pow(1024.0, Double(unit)) >= 1000 { unit += 1 }

    return unit
  }

  private static func amount(_ value: Double) -> String {
    let clamped = max(0, value)

    guard clamped < 100 else { return String(Int((clamped + 0.5).rounded(.down))) }

    let tenths = Int((clamped * 10 + 0.5).rounded(.down))

    return tenths.isMultiple(of: 10) ? "\(tenths / 10)" : "\(tenths / 10).\(tenths % 10)"
  }
}
