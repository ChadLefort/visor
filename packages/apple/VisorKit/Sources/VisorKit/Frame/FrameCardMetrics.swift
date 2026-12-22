import Foundation

public enum FrameCardLook: String, Sendable, Equatable {
  case climateNumber = "climate-number"
  case climateRow = "climate-row"
  case climateDial = "climate-dial"
  case sensorValue = "sensor-value"
  case sensorGraph = "sensor-graph"
  case lightSlider = "light-slider"
  case lightBar = "light-bar"
  case device
  case weatherTemp = "weather-temp"
  case weatherCondition = "weather-condition"
  case weatherDetails = "weather-details"
  case list
  case calendar
  case cameraEvent = "camera-event"
  case cameraVideo = "camera-video"
  case clock
  case hourly
  case daily
  case serverMeters = "server-meters"
  case serverDetails = "server-details"
}

public struct FrameNowLook: Sendable, Equatable {
  public let pad: Double
  public let temperature: Double
  public let sky: Double
}

public struct FrameDialPlan: Sendable, Equatable {
  public enum Steps: String, Sendable { case gap, sides, below }

  public let diameter: Double
  public let steps: Steps
  public let footer: Bool
}

public struct FrameDialArc: Sendable, Equatable {
  public let share: Double
  public let heat: Bool
  public let cool: Bool
}

public enum FrameCardMetrics {
  public static func cardBox(w: Int, h: Int, chips: Bool = false) -> (width: Double, height: Double) {
    let rules = FrameRules.server
    let cellW = chips ? rules.chipsCell.width : Double(rules.grid.cell)
    let cellH = chips ? rules.chipsCell.height : Double(rules.grid.cell)

    return (Double(w) * cellW - 16, Double(h) * cellH - 16)
  }

  public static func cardLook(_ card: FrameCard) -> FrameCardLook {
    if card.kind == "entity" {
      let domain = FrameEditor.entityDomain(card.entity ?? "")

      if domain == "climate" {
        if card.w >= 5 && card.h >= 4 { return .climateDial }
        return card.w >= 6 ? .climateRow : .climateNumber
      }

      if domain == "sensor" { return card.w >= 5 ? .sensorGraph : .sensorValue }
      if domain == "light" { return card.h >= 4 ? .lightBar : .lightSlider }
      return .device
    }

    switch card.kind {
    case "weather-now":
      if card.w >= 4 && card.h >= 6 { return .weatherDetails }
      return card.w >= 4 && card.h >= 3 ? .weatherCondition : .weatherTemp
    case "camera":
      return card.w >= 4 && card.h >= 3 ? .cameraVideo : .cameraEvent
    case "clock": return .clock
    case "calendar": return .calendar
    case "weather-hourly": return .hourly
    case "weather-daily": return .daily
    case "server": return card.h >= 4 ? .serverDetails : .serverMeters
    default: return .list
    }
  }

  public static func listRows(_ h: Int) -> Int {
    max(1, Int(floor(Double(h * 80 - 48) / 56)))
  }

  public static func busyRows(w: Int, h: Int, chips: Bool = false) -> Int {
    max(1, Int(floor((cardBox(w: w, h: h, chips: chips).height - 76) / 52)))
  }

  public static func stepButtons(w: Int, h: Int) -> Bool { w >= 4 && h >= 3 }

  public static func hoursShown(w: Int, h: Int, chips: Bool = false) -> Int {
    let inner = cardBox(w: w, h: h, chips: chips).width - 40
    return min(12, max(3, Int(floor(inner / 56))))
  }

  public static func cardVariant(_ card: FrameCard, chips: Bool = false) -> String? {
    let look = cardLook(card)

    switch look {
    case .climateNumber: return "Number and mode"
    case .climateRow: return "Minus, target, plus"
    case .climateDial: return "Dial and modes"
    case .sensorValue: return "Value"
    case .sensorGraph: return "Value and 24 h graph"
    case .lightSlider: return "Brightness track"
    case .lightBar: return "Brightness bar"
    case .weatherTemp: return "Temperature"
    case .weatherCondition: return "Condition, high, low"
    case .weatherDetails: return "Details too"
    case .calendar: return "Month, week and agenda"
    case .cameraEvent: return "Last event"
    case .cameraVideo: return "Live video"
    case .serverMeters: return "CPU, memory and disk"
    case .serverDetails: return "Meters with sizes and network"
    case .list:
      let rows = card.kind == "containers" ? busyRows(w: card.w, h: card.h, chips: chips) : listRows(card.h)
      return "About \(rows) rows"
    case .device, .clock, .hourly, .daily:
      return nil
    }
  }

  public static func sizeHint(_ card: FrameCard, screen: String) -> String? {
    switch cardLook(card) {
    case .cameraEvent, .cameraVideo:
      return "From 4 by 3 it plays live video while \(screen) is on screen."
    case .climateNumber, .climateRow, .climateDial:
      return "From 6 wide, minus and plus; from 5 by 4, a dial with its modes."
    case .lightSlider, .lightBar:
      return "From 4 tall, a brightness bar beside it."
    case .sensorValue, .sensorGraph:
      return "From 5 wide, a graph of the last day."
    case .weatherTemp, .weatherCondition, .weatherDetails:
      return "From 4 by 3, the condition, high and low; from 6 tall, details."
    case .calendar:
      return "Full month, week and agenda on the Android frame app; best at 16 by 9."
    case .list:
      return "Taller shows more rows."
    default:
      return nil
    }
  }

  public static func nowLook(w: Int, h: Int, chips: Bool = false) -> FrameNowLook {
    let box = cardBox(w: w, h: h, chips: chips)
    let pad = (min(max(0.06 * min(box.width, box.height), 16), 32)).rounded()
    let innerW = box.width - 2 * pad
    let innerH = box.height - 2 * pad
    let full = w >= 4 && h >= 6
    let medium = w >= 4 && h >= 3

    if !medium {
      let temp = floor(min(max(min((innerW - 28) / 2.4, innerH), 40), 200))
      return FrameNowLook(pad: pad, temperature: temp, sky: 0)
    }

    let sky = full ? (box.height * 0.45).rounded() : box.height
    let words = sky - 2 * pad - 31 - 27 - 16
    let label = words - 35 >= 72
    let rain = words - (label ? 35 : 0) - 30 >= 96
    let room = words - (label ? 35 : 0) - (rain ? 30 : 0)
    let temp = floor(min(max(min(innerW / 2.6, room), 40), 200))
    return FrameNowLook(pad: pad, temperature: temp, sky: sky)
  }

  public static func dialPlan(w: Int, h: Int, chips: Bool = false, hasFooter: Bool) -> FrameDialPlan {
    let box = cardBox(w: w, h: h, chips: chips)
    let width = box.width - 36
    let height = box.height - (14 + 12 + 48 + 68)
    let withFooter = planDial(width: width, height: height - 34)

    if !hasFooter {
      let plain = planDial(width: width, height: height)
      return FrameDialPlan(diameter: plain.diameter, steps: plain.steps, footer: false)
    }

    if withFooter.diameter >= 200 { return withFooter }

    let without = planDial(width: width, height: height)
    return without.diameter > withFooter.diameter
      ? FrameDialPlan(diameter: without.diameter, steps: without.steps, footer: false) : withFooter
  }

  private static func planDial(width: Double, height: Double) -> FrameDialPlan {
    let ratio = 181.0 / 200.0
    let gapWidth = (2 * 80 * sqrt(0.5) - 12) / 200.0
    let tall = height / ratio
    let whole = min(width, tall)

    let action = min(max(0.075 * whole, 14), 22)
    let target = 0.28 * whole
    let now = min(max(0.06 * whole, 13), 18)
    let middleH = 1.2 * action + 4 + target + 6 + 1.2 * now
    let gapFits = 2 * 56 + 16 <= gapWidth * whole && whole / 2 + middleH / 2 + 8 <= ratio * whole - 56

    if gapFits { return FrameDialPlan(diameter: whole, steps: .gap, footer: true) }

    let sides = min(width - 2 * (56 + 16), tall)
    let below = min(width, (height - 56 - 16) / ratio)
    return sides >= below
      ? FrameDialPlan(diameter: sides, steps: .sides, footer: true)
      : FrameDialPlan(diameter: below, steps: .below, footer: true)
  }

  public static func dialArc(target: Double?, unit: String?, state: String) -> FrameDialArc {
    let range = unit == "°C" ? FrameRules.server.dialRanges.celsius : FrameRules.server.dialRanges.fahrenheit
    let span = range.max - range.min
    let raw = ((target ?? range.min) - range.min) / (span == 0 ? 1 : span)
    let share = min(max(raw, 0), 1)

    return FrameDialArc(
      share: share,
      heat: state == "heat" || state == "heat_cool",
      cool: state == "cool" || state == "heat_cool"
    )
  }

  public static func dialFooter(fanMode: String?, preset: String?, humidity: Double?) -> [String] {
    var items: [String] = []
    if let fanMode { items.append("Fan \(humanize(fanMode).lowercased())") }
    if let preset { items.append(humanize(preset)) }
    if let humidity { items.append("\(Int(humidity.rounded()))% humidity") }
    return items
  }

  public static func humanize(_ name: String) -> String {
    if name == "heat_cool" { return "Heat and cool" }

    let withSpaces =
      name
      .replacingOccurrences(of: "([a-z0-9])([A-Z])", with: "$1 $2", options: .regularExpression)
      .replacingOccurrences(of: "([A-Z]+)([A-Z][a-z])", with: "$1 $2", options: .regularExpression)
    let words = withSpaces.split(whereSeparator: { $0 == "_" || $0 == "-" || $0 == " " }).map(String.init)

    guard !words.isEmpty else { return name }

    return words.enumerated().map { index, word in
      let allUpper = word.count > 1 && word.allSatisfy { $0.isUppercase || $0.isNumber }
      let shown = allUpper ? word : word.lowercased()
      return index == 0 ? shown.prefix(1).uppercased() + shown.dropFirst() : shown
    }.joined(separator: " ")
  }

  public static func climateAction(state: String, hvacAction: String?) -> String {
    if state == "off" || hvacAction == "off" { return "Off" }
    if hvacAction == "heating" || hvacAction == "preheating" { return "Heating" }
    if hvacAction == "cooling" { return "Cooling" }
    return hvacAction == nil ? humanize(state) : "Idle"
  }

  public static func climateStatusText(state: String, hvacAction: String?, target: Double?) -> String {
    let action = climateAction(state: state, hvacAction: hvacAction)
    let degrees =
      target.map { value -> String in
        let half = (value * 2).rounded() / 2
        return half.truncatingRemainder(dividingBy: 1) == 0 ? "\(Int(half))°" : "\(half)°"
      } ?? ""

    switch action {
    case "Off": return "Off"
    case "Heating": return degrees.isEmpty ? "Heating" : "Heating to \(degrees)"
    case "Cooling": return degrees.isEmpty ? "Cooling" : "Cooling to \(degrees)"
    default:
      let at = degrees.isEmpty ? "" : " at \(degrees)"
      return action == "Idle" ? "Idle, \(humanize(state).lowercased())\(at)" : "\(action)\(at)"
    }
  }

  public static func readingText(state: String, unit: String?) -> String {
    let trimmed = state.trimmingCharacters(in: .whitespacesAndNewlines)

    guard !trimmed.isEmpty, let value = Double(trimmed), value.isFinite else {
      return unit.map { "\(state) \($0)" } ?? state
    }

    let rounded = (value * 10).rounded() / 10
    let normalized = rounded == 0 ? 0 : rounded
    let shown = normalized.truncatingRemainder(dividingBy: 1) == 0 ? "\(Int(normalized))" : "\(normalized)"

    guard let unit else { return shown }
    if unit.hasPrefix("°") { return "\(shown)°" }
    return unit == "%" ? "\(shown)%" : "\(shown) \(unit)"
  }

  public static func stateWords(
    kind: String, state: String, unit: String? = nil, brightness: Double? = nil,
    mediaTitle: String? = nil, hvacAction: String? = nil, target: Double? = nil
  ) -> String {
    if state == "unavailable" || state == "unknown" { return "Unavailable" }

    switch kind {
    case "light":
      guard state == "on" else { return "Off" }
      return brightness.map { "On, \(Int($0.rounded()))%" } ?? "On"
    case "switch": return state == "on" ? "On" : "Off"
    case "binary_sensor": return state == "on" ? "Open" : "Closed"
    case "climate": return climateStatusText(state: state, hvacAction: hvacAction, target: target)
    case "media": return [humanize(state), mediaTitle].compactMap { $0 }.filter { !$0.isEmpty }.joined(separator: ", ")
    case "person": return state == "home" ? "Home" : state == "not_home" ? "Away" : state
    default: return unit.map { readingText(state: state, unit: $0) } ?? humanize(state)
    }
  }

  public static func dimmable(_ entity: FrameEntity) -> Bool {
    guard entity.kind == "light" else { return false }

    return entity.dimmable
      ?? (entity.brightness != nil || entity.colorTemp != nil || entity.minColorTemp != nil || entity.rgb != nil)
  }

  public static func bulbColorHex(_ entity: FrameEntity?) -> String {
    if let rgb = entity?.rgb, rgb.count >= 3 {
      let hex = rgb.prefix(3).map { value in
        String(format: "%02x", min(max(Int(value.rounded()), 0), 255))
      }.joined()
      return "#\(hex)"
    }

    let whites = FrameRules.server.lightWhites
    guard let kelvin = entity?.colorTemp, !whites.isEmpty else {
      return whites.count > 1 ? whites[1].color : "#ffd9a8"
    }

    let best = whites.min { abs(Double($0.kelvin) - kelvin) < abs(Double($1.kelvin) - kelvin) }
    return best?.color ?? "#ffd9a8"
  }

  public static func conditionSpec(_ name: String) -> FrameWeatherConditionSpec {
    FrameRules.server.weatherConditions[name] ?? FrameRules.server.otherCondition
  }

  public static func sunDown(sunrise: String?, sunset: String?, now: Date = .now) -> Bool {
    let parser = ISO8601DateFormatter()
    parser.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
    let fallback = ISO8601DateFormatter()

    func parse(_ text: String?) -> Date? {
      guard let text else { return nil }
      return parser.date(from: text) ?? fallback.date(from: text)
    }

    guard let rise = parse(sunrise), let set = parse(sunset) else { return false }

    let coming = [rise, set].filter { $0 > now }
    if coming.count == 2 { return rise < set }
    if coming.count == 1 { return coming[0] == rise }
    return set > rise
  }

  public static func backdropSpec(condition: String, night: Bool) -> FrameBackdropSpec? {
    let base = conditionSpec(condition).backdrop
    let key = (night ? FrameRules.server.weatherNightBackdrops[base] : nil) ?? base
    return FrameRules.server.weatherBackdrops[key]
  }

  public static func dueLabel(due: String?, overdue: Bool, now: Date = .now) -> String? {
    if overdue { return "Overdue" }
    guard let due else { return nil }

    let parts = due.split(separator: "-").compactMap { Int($0) }
    guard parts.count == 3 else { return due }

    var components = DateComponents()
    components.year = parts[0]
    components.month = parts[1]
    components.day = parts[2]
    guard let target = Calendar.current.date(from: components) else { return due }

    let today = Calendar.current.startOfDay(for: now)
    let days = Calendar.current.dateComponents([.day], from: today, to: target).day ?? 0

    if days <= 0 { return "Today" }
    if days == 1 { return "Tomorrow" }
    if days < 7 { return target.formatted(.dateTime.weekday(.abbreviated)) }
    return target.formatted(.dateTime.month(.abbreviated).day())
  }
}
