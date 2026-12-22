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

  private var clamped: Double { min(100, max(0, percent)) }

  var body: some View {
    VStack(alignment: .leading, spacing: Self.detailGap) {
      HStack(spacing: 10) {
        Text(label)
          .font(ServerType.label)
          .foregroundStyle(Palette.muted)
          .lineLimit(1)
          .frame(width: 64, alignment: .leading)

        #if os(macOS)
          SegmentedBar(fraction: clamped / 100, tint: ServerState.toneColor(percent))
        #else
          GeometryReader { geometry in
            ZStack(alignment: .leading) {
              RoundedRectangle(cornerRadius: 4, style: .continuous)
                .fill(Palette.borderSubtle)

              RoundedRectangle(cornerRadius: 4, style: .continuous)
                .fill(ServerState.toneColor(percent))
                .frame(width: max(clamped > 0 ? 3 : 0, geometry.size.width * clamped / 100))
            }
          }
          .frame(height: 8)
        #endif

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

struct ServerChartSeries: Identifiable {
  let name: String
  let color: Color
  let values: [Double]

  var id: String { name }
}

private struct ChartPoint: Identifiable {
  let id: String
  let date: Date
  let value: Double
  let series: String
  let color: Color
}

struct ServerLineChart: View {
  #if os(macOS)
    private static let height: CGFloat = 220
    private static let axisWidth: CGFloat = 52
    private static let headerGap: CGFloat = 20
  #else
    private static let headerGap: CGFloat = 10
    private static let height: CGFloat = 160
  #endif

  let title: String
  var now: String?
  var nowColor: Color?
  var thermal = false
  let timestamps: [Double]
  let series: [ServerChartSeries]
  let ceiling: Double
  let shortRange: Bool
  let format: (Double) -> String
  @State private var selectedDate: Date?

  private var dates: [Date] { timestamps.map { Date(timeIntervalSince1970: $0 / 1000) } }

  private var domainTop: Double { ceiling > 0 ? ceiling : 1 }

  private var snappedIndex: Int? {
    guard let selectedDate, !dates.isEmpty else { return nil }

    return dates.indices.min {
      abs(dates[$0].timeIntervalSince(selectedDate)) < abs(dates[$1].timeIntervalSince(selectedDate))
    }
  }

  private var points: [ChartPoint] {
    series.flatMap { item in
      zip(dates, item.values).enumerated().map { index, pair in
        ChartPoint(
          id: "\(item.name)-\(index)",
          date: pair.0,
          value: min(domainTop, max(0, pair.1)),
          series: item.name,
          color: item.color)
      }
    }
  }

  var body: some View {
    VStack(alignment: .leading, spacing: Self.headerGap) {
      header

      if dates.isEmpty {
        Text("No readings yet")
          .font(ServerType.note)
          .foregroundStyle(Palette.dim)
          .frame(maxWidth: .infinity, minHeight: 150)
      } else {
        chartBody.frame(height: Self.height)
      }
    }
    .padding(.vertical, 4)
  }

  #if os(macOS)
    private var header: some View {
      let selected = snappedIndex

      return ViewThatFits(in: .horizontal) {
        HStack(alignment: .firstTextBaseline, spacing: Space.sm) {
          heading(selected)
          Spacer(minLength: Space.md)
          legend(selected, fixed: true)
        }

        VStack(alignment: .leading, spacing: Space.xxs) {
          HStack(alignment: .firstTextBaseline, spacing: Space.sm) { heading(selected) }
          legend(selected, fixed: false)
        }
      }
    }

    @ViewBuilder
    private func heading(_ selected: Int?) -> some View {
      Text(title).font(ServerType.chartTitle).foregroundStyle(Palette.muted)

      if series.count == 1, let item = series.first {
        if let selected, item.values.indices.contains(selected) {
          let value = item.values[selected]

          Text(format(value)).font(ServerType.value).monospacedDigit()
            .foregroundStyle(thermal ? ServerState.temperatureTextColor(value) : Palette.text)
        } else if let now {
          Text(now).font(ServerType.value).monospacedDigit().foregroundStyle(nowColor ?? Palette.text)
        }
      }

      if let selected, dates.indices.contains(selected) {
        Text(scrubbedTime(dates[selected])).font(ServerType.note).foregroundStyle(Palette.dim)
      }
    }

    @ViewBuilder
    private func legend(_ selected: Int?, fixed: Bool) -> some View {
      if series.count > 1 {
        let row = HStack(spacing: Space.md) {
          ForEach(series) { item in legendEntry(item, selected: selected).monospacedDigit() }
        }
        .font(ServerType.note)

        if fixed {
          row.fixedSize()
        } else {
          ScrollView(.horizontal) { row }.scrollIndicators(.hidden).scrollEdgeFades(.horizontal)
        }
      }
    }
  #else
    @ViewBuilder
    private var header: some View {
      let selected = snappedIndex

      VStack(alignment: .leading, spacing: 6) {
        HStack(alignment: .firstTextBaseline) {
          Text(title).font(ServerType.chartTitle).foregroundStyle(Palette.muted)
          Spacer()

          if let selected, dates.indices.contains(selected) {
            Text(scrubbedTime(dates[selected])).font(ServerType.legend).foregroundStyle(Palette.dim)
          } else if series.count == 1, let now {
            Text(now).font(ServerType.value).foregroundStyle(nowColor ?? Palette.text)
          }
        }

        if series.count == 1, let selected, let item = series.first, item.values.indices.contains(selected) {
          let value = item.values[selected]

          Text(format(value))
            .font(ServerType.value)
            .foregroundStyle(thermal ? ServerState.temperatureTextColor(value) : Palette.text)
        } else if series.count > 1 {
          ScrollView(.horizontal) {
            HStack(spacing: 14) {
              ForEach(series) { item in legendEntry(item, selected: selected).font(ServerType.legend) }
            }
          }
          .scrollIndicators(.hidden)
          .scrollEdgeFades(.horizontal)
        }
      }
    }
  #endif

  private func legendEntry(_ item: ServerChartSeries, selected: Int?) -> some View {
    let value = selected.flatMap { item.values.indices.contains($0) ? item.values[$0] : nil } ?? item.values.last ?? 0

    return HStack(spacing: 6) {
      Circle().fill(item.color).frame(width: 8, height: 8)
      Text("\(item.name) \(format(value))")
        .foregroundStyle(selected != nil ? Palette.text : Palette.muted)
        .lineLimit(1)
    }
  }

  private var thermalRange: (low: Double, high: Double) {
    let clamped = (series.first?.values ?? []).map { min(domainTop, max(0, $0)) }

    return (clamped.min() ?? 0, clamped.max() ?? 0)
  }

  private var chartBody: some View {
    let selected = snappedIndex
    let singleSeries = series.count == 1
    let range = thermal ? thermalRange : (low: 0, high: 0)
    let isThermal = thermal && singleSeries

    return Chart {
      ForEach(points) { point in
        if singleSeries {
          AreaMark(x: .value("Time", point.date), y: .value(point.series, point.value))
            .foregroundStyle(
              isThermal
                ? ServerState.thermalGradient(
                  low: 0, high: max(0.01, range.high), bottomOpacity: 0.02, topOpacity: 0.22)
                : LinearGradient(
                  colors: [point.color.opacity(0.18), .clear],
                  startPoint: .top, endPoint: .bottom))
        }

        LineMark(
          x: .value("Time", point.date),
          y: .value(point.series, point.value),
          series: .value("Series", point.series)
        )
        .foregroundStyle(
          isThermal
            ? AnyShapeStyle(
              range.high - range.low >= 0.01
                ? AnyShapeStyle(ServerState.thermalGradient(low: range.low, high: range.high))
                : AnyShapeStyle(ServerState.thermalColor(at: range.high)))
            : AnyShapeStyle(point.color)
        )
        .lineStyle(StrokeStyle(lineWidth: 2))
      }

      if let selected, dates.indices.contains(selected) {
        let at = dates[selected]

        RuleMark(x: .value("Selected", at))
          .foregroundStyle(Palette.border)
          .lineStyle(StrokeStyle(lineWidth: 1, dash: [3, 3]))

        ForEach(series) { item in
          if item.values.indices.contains(selected) {
            let value = min(domainTop, max(0, item.values[selected]))

            PointMark(x: .value("Selected", at), y: .value(item.name, value))
              .foregroundStyle(isThermal ? ServerState.thermalColor(at: value) : item.color)
              .symbolSize(36)
          }
        }
      }
    }
    .chartYScale(domain: 0...domainTop)
    .chartYAxis {
      AxisMarks(position: .leading, values: [0, domainTop / 2, domainTop]) { value in
        AxisGridLine(stroke: StrokeStyle(lineWidth: 0.5)).foregroundStyle(Palette.borderSubtle)
        AxisValueLabel {
          if let number = value.as(Double.self) {
            Text(format(number)).font(ServerType.axis).foregroundStyle(Palette.dim)
              #if os(macOS)
                .frame(minWidth: Self.axisWidth, alignment: .trailing)
              #endif
          }
        }
      }
    }
    .chartXAxis {
      AxisMarks(values: .automatic(desiredCount: 4)) { value in
        AxisValueLabel {
          if let date = value.as(Date.self) {
            Text(axisTime(date)).font(ServerType.axis).foregroundStyle(Palette.dim)
          }
        }
      }
    }
    .chartXSelection(value: $selectedDate)
  }

  private func axisTime(_ date: Date) -> String {
    if shortRange { return date.formatted(.dateTime.hour().minute()) }

    return date.formatted(.dateTime.month(.abbreviated).day())
  }

  private func scrubbedTime(_ date: Date) -> String {
    if shortRange { return date.formatted(.dateTime.hour().minute()) }

    return date.formatted(.dateTime.month(.abbreviated).day().hour().minute())
  }
}
