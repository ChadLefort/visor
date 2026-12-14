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
    case .normal: seriesFirst
    case .warning: Palette.yellow
    case .danger: Palette.red
    }
  }
}

struct ServerMeterBar: View {
  let label: String
  let percent: Double
  var detail: String?

  private var clamped: Double { min(100, max(0, percent)) }

  var body: some View {
    VStack(alignment: .leading, spacing: 3) {
      HStack(spacing: 10) {
        Text(label)
          .font(.subheadline)
          .foregroundStyle(Palette.muted)
          .lineLimit(1)
          .frame(width: 64, alignment: .leading)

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

        Text(ServerText.percent(percent))
          .font(.mono(13, weight: .medium))
          .foregroundStyle(Palette.text)
          .monospacedDigit()
          .frame(width: 42, alignment: .trailing)
      }

      if let detail, !detail.isEmpty {
        Text(detail)
          .font(.caption)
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
  let title: String
  var now: String?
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
    VStack(alignment: .leading, spacing: 10) {
      header

      if dates.isEmpty {
        Text("No readings yet")
          .font(.footnote)
          .foregroundStyle(Palette.dim)
          .frame(maxWidth: .infinity, minHeight: 150)
      } else {
        chartBody.frame(height: 160)
      }
    }
    .padding(.vertical, 4)
  }

  @ViewBuilder
  private var header: some View {
    let selected = snappedIndex

    VStack(alignment: .leading, spacing: 6) {
      HStack(alignment: .firstTextBaseline) {
        Text(title).font(.subheadline.weight(.semibold)).foregroundStyle(Palette.muted)
        Spacer()

        if let selected, dates.indices.contains(selected) {
          Text(scrubbedTime(dates[selected])).font(.mono(12)).foregroundStyle(Palette.dim)
        } else if series.count == 1, let now {
          Text(now).font(.mono(13, weight: .medium)).foregroundStyle(Palette.text)
        }
      }

      if series.count == 1, let selected, let item = series.first, item.values.indices.contains(selected) {
        Text(format(item.values[selected]))
          .font(.mono(13, weight: .medium))
          .foregroundStyle(Palette.text)
      } else if series.count > 1 {
        ScrollView(.horizontal) {
          HStack(spacing: 14) {
            ForEach(series) { item in
              let value =
                selected.flatMap { item.values.indices.contains($0) ? item.values[$0] : nil }
                ?? item.values.last ?? 0

              HStack(spacing: 6) {
                Circle().fill(item.color).frame(width: 8, height: 8)
                Text("\(item.name) \(format(value))")
                  .font(.mono(12))
                  .foregroundStyle(selected != nil ? Palette.text : Palette.muted)
                  .lineLimit(1)
              }
            }
          }
        }
        .scrollIndicators(.hidden)
      }
    }
  }

  private var chartBody: some View {
    let selected = snappedIndex
    let singleSeries = series.count == 1

    return Chart {
      ForEach(points) { point in
        if singleSeries {
          AreaMark(x: .value("Time", point.date), y: .value(point.series, point.value))
            .foregroundStyle(
              LinearGradient(
                colors: [point.color.opacity(0.18), .clear],
                startPoint: .top, endPoint: .bottom))
        }

        LineMark(
          x: .value("Time", point.date),
          y: .value(point.series, point.value),
          series: .value("Series", point.series)
        )
        .foregroundStyle(point.color)
        .lineStyle(StrokeStyle(lineWidth: 2))
      }

      if let selected, dates.indices.contains(selected) {
        let at = dates[selected]

        RuleMark(x: .value("Selected", at))
          .foregroundStyle(Palette.border)
          .lineStyle(StrokeStyle(lineWidth: 1, dash: [3, 3]))

        ForEach(series) { item in
          if item.values.indices.contains(selected) {
            PointMark(
              x: .value("Selected", at),
              y: .value(item.name, min(domainTop, max(0, item.values[selected])))
            )
            .foregroundStyle(item.color)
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
            Text(format(number)).font(.mono(10)).foregroundStyle(Palette.dim)
          }
        }
      }
    }
    .chartXAxis {
      AxisMarks(values: .automatic(desiredCount: 4)) { value in
        AxisValueLabel {
          if let date = value.as(Date.self) {
            Text(axisTime(date)).font(.mono(10)).foregroundStyle(Palette.dim)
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
