import Charts
import SwiftUI
import VisorKit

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
  @State private var cursor = ChartCursor()

  fileprivate var dates: [Date] { timestamps.map { Date(timeIntervalSince1970: $0 / 1000) } }

  fileprivate var isThermal: Bool { thermal && series.count == 1 }

  private var domainTop: Double { ceiling > 0 ? ceiling : 1 }

  fileprivate func shown(_ value: Double) -> Double { min(domainTop, max(0, value)) }

  private var points: [ChartPoint] {
    series.flatMap { item in
      zip(dates, item.values).enumerated().map { index, pair in
        ChartPoint(
          id: "\(item.name)-\(index)",
          date: pair.0,
          value: shown(pair.1),
          series: item.name,
          color: item.color)
      }
    }
  }

  var body: some View {
    #if DEBUG && os(macOS)
      let _ = HitchMeter.body("ServerLineChart")
    #endif

    VStack(alignment: .leading, spacing: Self.headerGap) {
      ServerChartHeader(chart: self, cursor: cursor)

      if timestamps.isEmpty {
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

  private var thermalRange: (low: Double, high: Double) {
    let clamped = (series.first?.values ?? []).map(shown)

    return (clamped.min() ?? 0, clamped.max() ?? 0)
  }

  private var chartBody: some View {
    let singleSeries = series.count == 1
    let range = thermal ? thermalRange : (low: 0, high: 0)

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
    .chartOverlay { ServerChartSelection(chart: self, cursor: cursor, plot: $0) }
    .chartXSelection(
      value: Binding {
        nil
      } set: {
        cursor.move(to: $0, among: dates)
      })
  }

  private func axisTime(_ date: Date) -> String {
    if shortRange { return date.formatted(.dateTime.hour().minute()) }

    return date.formatted(.dateTime.month(.abbreviated).day())
  }
}

@Observable
private final class ChartCursor {
  private(set) var index: Int?

  func move(to date: Date?, among dates: [Date]) {
    let nearest = date.flatMap { date in
      dates.indices.min { abs(dates[$0].timeIntervalSince(date)) < abs(dates[$1].timeIntervalSince(date)) }
    }

    if nearest != index { index = nearest }
  }
}

private struct ServerChartHeader: View {
  let chart: ServerLineChart
  let cursor: ChartCursor

  #if os(macOS)
    var body: some View {
      let selected = cursor.index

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
      Text(chart.title).font(ServerType.chartTitle).foregroundStyle(Palette.muted)

      if chart.series.count == 1, let item = chart.series.first {
        if let selected, item.values.indices.contains(selected) {
          let value = item.values[selected]

          Text(chart.format(value)).font(ServerType.value).monospacedDigit()
            .foregroundStyle(chart.thermal ? ServerState.temperatureTextColor(value) : Palette.text)
        } else if let now = chart.now {
          Text(now).font(ServerType.value).monospacedDigit().foregroundStyle(chart.nowColor ?? Palette.text)
        }
      }

      if let selected, chart.dates.indices.contains(selected) {
        Text(scrubbedTime(chart.dates[selected])).font(ServerType.note).foregroundStyle(Palette.dim)
      }
    }

    @ViewBuilder
    private func legend(_ selected: Int?, fixed: Bool) -> some View {
      if chart.series.count > 1 {
        let row = HStack(spacing: Space.md) {
          ForEach(chart.series) { item in legendEntry(item, selected: selected).monospacedDigit() }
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
    var body: some View {
      let selected = cursor.index

      VStack(alignment: .leading, spacing: 6) {
        HStack(alignment: .firstTextBaseline) {
          Text(chart.title).font(ServerType.chartTitle).foregroundStyle(Palette.muted)
          Spacer()

          if let selected, chart.dates.indices.contains(selected) {
            Text(scrubbedTime(chart.dates[selected])).font(ServerType.legend).foregroundStyle(Palette.dim)
          } else if chart.series.count == 1, let now = chart.now {
            Text(now).font(ServerType.value).foregroundStyle(chart.nowColor ?? Palette.text)
          }
        }

        if chart.series.count == 1, let selected, let item = chart.series.first, item.values.indices.contains(selected)
        {
          let value = item.values[selected]

          Text(chart.format(value))
            .font(ServerType.value)
            .foregroundStyle(chart.thermal ? ServerState.temperatureTextColor(value) : Palette.text)
        } else if chart.series.count > 1 {
          ScrollView(.horizontal) {
            HStack(spacing: 14) {
              ForEach(chart.series) { item in legendEntry(item, selected: selected).font(ServerType.legend) }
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
      Text("\(item.name) \(chart.format(value))")
        .foregroundStyle(selected != nil ? Palette.text : Palette.muted)
        .lineLimit(1)
    }
  }

  private func scrubbedTime(_ date: Date) -> String {
    if chart.shortRange { return date.formatted(.dateTime.hour().minute()) }

    return date.formatted(.dateTime.month(.abbreviated).day().hour().minute())
  }
}

private struct ServerChartSelection: View {
  let chart: ServerLineChart
  let cursor: ChartCursor
  let plot: ChartProxy

  var body: some View {
    GeometryReader { space in
      if let selected = cursor.index, chart.dates.indices.contains(selected), let anchor = plot.plotFrame,
        let x = plot.position(forX: chart.dates[selected])
      {
        let frame = space[anchor]

        Path { line in
          line.move(to: CGPoint(x: frame.minX + x, y: frame.minY))
          line.addLine(to: CGPoint(x: frame.minX + x, y: frame.maxY))
        }
        .stroke(Palette.border, style: StrokeStyle(lineWidth: 1, dash: [3, 3]))

        ForEach(chart.series) { item in
          if item.values.indices.contains(selected) {
            let value = chart.shown(item.values[selected])

            if let y = plot.position(forY: value) {
              Circle().fill(chart.isThermal ? ServerState.thermalColor(at: value) : item.color)
                .frame(width: 7, height: 7)
                .position(x: frame.minX + x, y: frame.minY + y)
            }
          }
        }
      }
    }
    .allowsHitTesting(false)
  }
}
