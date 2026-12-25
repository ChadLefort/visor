import Charts
import SwiftUI
import VisorKit

enum ServerState {
  static var seriesFirst: Color { Palette.blue }
  static var seriesSecond: Color { Palette.orange }
  static var seriesColors: [Color] { [Palette.blue, Palette.orange, Palette.teal, Palette.purple, Palette.yellow] }

  static func color(_ status: ServerStatus) -> Color {
    switch status {
    case .up: Palette.teal
    case .down: Palette.red
    case .paused, .pending: Palette.dim
    }
  }

  static func pillBackground(_ status: ServerStatus) -> Color {
    switch status {
    case .up: Palette.teal.opacity(0.14)
    case .down: Palette.red.opacity(0.16)
    case .paused, .pending: Palette.borderSubtle
    }
  }

  static func healthColor(_ health: ContainerHealth) -> Color {
    switch health {
    case .healthy: Palette.teal
    case .starting: Palette.yellow
    case .unhealthy: Palette.red
    case .none: Palette.dim
    }
  }

  static func healthPillBackground(_ health: ContainerHealth) -> Color {
    switch health {
    case .healthy: Palette.teal.opacity(0.14)
    case .starting: Palette.yellow.opacity(0.16)
    case .unhealthy: Palette.red.opacity(0.16)
    case .none: Palette.borderSubtle
    }
  }

  static func toneColor(_ percent: Double) -> Color {
    switch ServerText.tone(percent) {
    case .normal: Palette.teal
    case .warning: Palette.yellow
    case .danger: Palette.red
    }
  }

  static func temperatureColor(_ celsius: Double) -> Color {
    switch ServerText.temperatureTone(celsius) {
    case .normal: Palette.teal
    case .warning: Palette.yellow
    case .danger: Palette.red
    }
  }

  static func temperatureTextColor(_ celsius: Double) -> Color {
    switch ServerText.temperatureTone(celsius) {
    case .normal: Palette.text
    case .warning: Palette.yellow
    case .danger: Palette.red
    }
  }

  static func thermalStopColor(_ token: String) -> Color {
    switch token {
    case "warning": Palette.yellow
    case "orange": Palette.orange
    case "danger", "red": Palette.red
    default: seriesFirst
    }
  }

  static func thermalColor(at value: Double) -> Color {
    let stops = ServerText.tempStops

    guard let first = stops.first, let last = stops.last else { return seriesFirst }

    if value <= first.at { return thermalStopColor(first.token) }

    if value >= last.at { return thermalStopColor(last.token) }

    for index in 1..<stops.count {
      let prev = stops[index - 1]
      let next = stops[index]

      if value <= next.at {
        let span = next.at - prev.at
        let share = span > 0 ? (value - prev.at) / span : 1

        return thermalStopColor(prev.token).mix(with: thermalStopColor(next.token), by: share)
      }
    }

    return thermalStopColor(last.token)
  }

  static func thermalGradient(
    low: Double, high: Double, bottomOpacity: Double = 1, topOpacity: Double = 1
  ) -> LinearGradient {
    let span = max(0.001, high - low)

    func opacity(at offset: Double) -> Double {
      bottomOpacity + (topOpacity - bottomOpacity) * offset
    }

    var stops = [Gradient.Stop(color: thermalColor(at: low).opacity(opacity(at: 0)), location: 0)]

    for stop in ServerText.tempStops where stop.at > low && stop.at < high {
      let location = (stop.at - low) / span
      stops.append(
        Gradient.Stop(color: thermalStopColor(stop.token).opacity(opacity(at: location)), location: location))
    }

    stops.append(Gradient.Stop(color: thermalColor(at: high).opacity(opacity(at: 1)), location: 1))

    return LinearGradient(stops: stops, startPoint: .bottom, endPoint: .top)
  }
}

struct ServerMeterBar: View {
  #if os(macOS)
    private static let detailGap: CGFloat = 2
  #else
    private static let detailGap: CGFloat = 3
  #endif

  let label: String
  let percent: Double
  var detail: String?

  var body: some View {
    VStack(alignment: .leading, spacing: Self.detailGap) {
      HStack(spacing: 10) {
        Text(label)
          .font(ServerType.label)
          .foregroundStyle(Palette.muted)
          .lineLimit(1)
          .frame(width: 64, alignment: .leading)

        SegmentedBar(fraction: percent / 100, tint: ServerState.toneColor(percent))

        Text(ServerText.percent(percent))
          .font(ServerType.value)
          .foregroundStyle(Palette.text)
          .monospacedDigit()
          .frame(width: 42, alignment: .trailing)
      }
      #if os(macOS)
        .frame(minHeight: 25)
      #endif

      if let detail, !detail.isEmpty {
        Text(detail)
          .font(ServerType.detail)
          .foregroundStyle(Palette.dim)
          .padding(.leading, 74)
      }
    }
    .accessibilityElement(children: .ignore)
    .accessibilityLabel(label)
    .accessibilityValue(detail.map { "\(ServerText.percent(percent)), \($0)" } ?? ServerText.percent(percent))
  }
}

struct Spark: View {
  let points: [[Double]]

  var body: some View {
    let pairs = points.compactMap { point -> (Date, Double)? in
      guard point.count == 2 else { return nil }

      return (Date(timeIntervalSince1970: point[0] / 1000), min(100, max(0, point[1])))
    }

    Chart(pairs, id: \.0) { point in
      AreaMark(x: .value("Time", point.0), y: .value("CPU", point.1))
        .foregroundStyle(
          LinearGradient(
            colors: [ServerState.seriesFirst.opacity(0.24), .clear],
            startPoint: .top, endPoint: .bottom))
      LineMark(x: .value("Time", point.0), y: .value("CPU", point.1))
        .foregroundStyle(ServerState.seriesFirst)
        .lineStyle(StrokeStyle(lineWidth: 1.75))
    }
    .chartXAxis(.hidden)
    .chartYAxis(.hidden)
    .chartYScale(domain: 0...100)
  }
}
