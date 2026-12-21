import Charts
import SwiftUI
import VisorKit

struct UsageSeries: Identifiable {
  let name: String
  let tone: Color
  let values: [Double]

  var id: String { name }

  func value(at index: Int) -> Double { values.indices.contains(index) ? values[index] : 0 }
}

enum UsageChartLook {
  case bars, lines
}

struct UsageChart: View {
  let title: String
  let series: [UsageSeries]
  let look: UsageChartLook
  let format: (Double) -> String
  private let dates: [Date]
  @State private var picked: Date?

  init(title: String, days: [String], series: [UsageSeries], look: UsageChartLook, format: @escaping (Double) -> String)
  {
    self.title = title
    self.series = series
    self.look = look
    self.format = format
    dates = days.map { ISO8601.day($0) ?? .distantPast }
  }

  private var ceiling: Double {
    let peaks = dates.indices.map { index in
      let values = series.map { $0.value(at: index) }

      return look == .bars ? values.reduce(0, +) : (values.max() ?? 0)
    }

    return UsageScale.ceiling(peaks.max() ?? 0)
  }

  var body: some View {
    let top = ceiling

    Chart {
      ForEach(series) { item in
        ForEach(Array(dates.enumerated()), id: \.offset) { index, day in
          let value = item.value(at: index)

          switch look {
          case .bars:
            BarMark(x: .value("Day", day, unit: .day), y: .value("Amount", value), width: .ratio(0.7))
              .foregroundStyle(by: .value("Series", item.name))
              .cornerRadius(2)
          case .lines:
            LineMark(x: .value("Day", day, unit: .day), y: .value("Amount", value))
              .foregroundStyle(by: .value("Series", item.name))
              .lineStyle(StrokeStyle(lineWidth: 2))

            if let picked, Calendar.current.isDate(day, inSameDayAs: picked) {
              PointMark(x: .value("Day", day, unit: .day), y: .value("Amount", value))
                .foregroundStyle(by: .value("Series", item.name))
                .symbolSize(36)
            }
          }
        }
      }

      if let picked { RuleMark(x: .value("Day", picked, unit: .day)).foregroundStyle(Palette.text.opacity(0.25)) }
    }
    .chartForegroundStyleScale(domain: series.map(\.name), range: series.map(\.tone))
    .chartLegend(.hidden)
    .chartYScale(domain: 0...top)
    .chartYAxis {
      AxisMarks(position: .leading, values: [0, top / 2, top]) { mark in
        AxisGridLine().foregroundStyle(Palette.borderSubtle)
        AxisValueLabel { Text(mark.as(Double.self).map(format) ?? "").font(.mono(11)).foregroundStyle(Palette.dim) }
      }
    }
    .chartXAxis {
      AxisMarks(values: UsageScale.ticks(dates)) { _ in
        AxisValueLabel(format: .dateTime.month(.abbreviated).day())
          .font(.mono(11))
          .foregroundStyle(Palette.dim)
      }
    }
    #if os(iOS)
      // oxlint-disable-next-line visor/comments -- Swift Charts drops an axis label that overhangs the plot
      // Charts drops a centred label that would overhang the plot's edge, as the last day's does on a phone.
      .chartXScale(range: .plotDimension(endPadding: 24))
    #endif
    .chartXSelection(value: $picked)
    .chartOverlay(alignment: .topLeading) { proxy in
      GeometryReader { area in
        if let picked, let index = dates.firstIndex(where: { Calendar.current.isDate($0, inSameDayAs: picked) }),
          let plot = proxy.plotFrame, let x = proxy.position(forX: dates[index])
        {
          let frame = area[plot]
          let left = frame.minX + x > frame.midX

          UsageChartNote(day: dates[index], series: series, index: index, format: format)
            .fixedSize()
            .alignmentGuide(.leading) { note in left ? note.width + 12 : -12 }
            .offset(x: frame.minX + x, y: frame.minY)
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
            .allowsHitTesting(false)
        }
      }
    }
    .accessibilityLabel(title)
  }
}

enum UsageChartType {
  #if os(macOS)
    static let legend = Font.system(size: 13)
    static let legendSwatch: CGFloat = 10
    static let note = Font.system(size: 12)
    static let noteSwatch: CGFloat = 8
    static let noteGap: CGFloat = 16
    static let notePadding: CGFloat = 12
    static let noteWidth: CGFloat = 180
  #else
    static let legend = Font.caption
    static let legendSwatch: CGFloat = 9
    static let note = Font.caption
    static let noteSwatch: CGFloat = 7
    static let noteGap: CGFloat = 12
    static let notePadding: CGFloat = 10
    static let noteWidth: CGFloat = 150
  #endif
}

struct UsageLegendItem: View {
  let series: UsageSeries

  var body: some View {
    HStack(spacing: 6) {
      RoundedRectangle(cornerRadius: 2).fill(series.tone)
        .frame(width: UsageChartType.legendSwatch, height: UsageChartType.legendSwatch)
      Text(series.name).font(UsageChartType.legend).foregroundStyle(Palette.muted).lineLimit(1)
    }
  }
}

private struct UsageChartNote: View {
  let day: Date
  let series: [UsageSeries]
  let index: Int
  let format: (Double) -> String

  var body: some View {
    let note = VStack(alignment: .leading, spacing: 4) {
      Text(day.formatted(.dateTime.weekday(.abbreviated).month(.abbreviated).day()))
        .font(UsageChartType.note.weight(.semibold)).foregroundStyle(Palette.text)

      ForEach(series) { item in
        HStack(spacing: 6) {
          RoundedRectangle(cornerRadius: 2).fill(item.tone)
            .frame(width: UsageChartType.noteSwatch, height: UsageChartType.noteSwatch)
          Text(item.name).font(UsageChartType.note).foregroundStyle(Palette.muted)
          Spacer(minLength: UsageChartType.noteGap)
          Text(format(item.value(at: index))).font(.mono(12)).foregroundStyle(Palette.text)
        }
      }
    }
    .padding(UsageChartType.notePadding)
    .frame(minWidth: UsageChartType.noteWidth)

    #if os(macOS)
      note.deskPanel(radius: Space.rowRadius)
    #else
      note
        .background(Palette.panelLight, in: .rect(cornerRadius: 10))
        .overlay { RoundedRectangle(cornerRadius: 10).strokeBorder(Palette.border) }
    #endif
  }
}

struct UsageSparkline: View {
  let values: [Double]
  let tone: Color

  var body: some View {
    Chart {
      ForEach(Array(values.enumerated()), id: \.offset) { index, value in
        AreaMark(x: .value("Day", index), y: .value("Spend", value))
          .foregroundStyle(tone.opacity(0.22))
        LineMark(x: .value("Day", index), y: .value("Spend", value))
          .foregroundStyle(tone)
          .lineStyle(StrokeStyle(lineWidth: 1.5))
      }
    }
    .chartXAxis(.hidden)
    .chartYAxis(.hidden)
    .chartLegend(.hidden)
    .chartYScale(domain: 0...max(values.max() ?? 0, 0.0001))
    .chartXScale(domain: 0...max(values.count - 1, 1))
    .frame(height: 40)
    .accessibilityHidden(true)
  }
}

enum UsageScale {
  static func ceiling(_ value: Double) -> Double {
    guard value > 0 else { return 1 }

    let power = pow(10, floor(log10(value)))

    return ([1, 2, 4, 5, 10].first { $0 * power >= value } ?? 10) * power
  }

  static func ticks(_ days: [Date]) -> [Date] {
    let last = days.count - 1

    guard last > 0 else { return days }

    let step = max(1, Int((Double(last) / 4).rounded()))

    return days.indices.filter { $0 == last || ($0 % step == 0 && Double(last - $0) >= Double(step) / 2) }.map {
      days[$0]
    }
  }

  static func cost(_ value: Double) -> String {
    value > 0 && value < 10
      ? UsageLabels.cost(value) : value.formatted(.currency(code: "USD").precision(.fractionLength(0)))
  }
}
