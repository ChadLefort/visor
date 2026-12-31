import SwiftUI
import VisorKit

struct UsageDailyChart: View {
  let title: String
  let days: [String]
  let series: [UsageSeries]
  let look: UsageChartLook
  let format: (Double) -> String
  var height: CGFloat = 220

  static func ghost(title: String, height: CGFloat = 220) -> some View {
    VStack(alignment: .leading, spacing: Space.md) {
      Text(title).font(.desk(.heading, weight: .semibold)).foregroundStyle(Palette.text)
      RoundedRectangle(cornerRadius: 6).fill(Palette.text.opacity(0.06)).frame(height: height)
    }
    .padding(.horizontal, Space.lg)
    .padding(.vertical, 18)
    .frame(maxWidth: .infinity, alignment: .leading)
    .boardCard()
    .ghost(1)
  }

  var body: some View {
    VStack(alignment: .leading, spacing: Space.md) {
      ViewThatFits(in: .horizontal) {
        HStack(alignment: .firstTextBaseline, spacing: Space.md) {
          heading
          Spacer(minLength: Space.md)
          if series.count > 1 { legend.fixedSize() }
        }

        VStack(alignment: .leading, spacing: Space.xs) {
          heading
          legend
        }
      }

      UsageChart(title: title, days: days, series: series, look: look, format: format)
        .frame(height: height)
    }
    .padding(.horizontal, Space.lg)
    .padding(.vertical, 18)
    .boardCard()
  }

  private var heading: some View {
    Text(title).font(.desk(.heading, weight: .semibold)).foregroundStyle(Palette.text)
      .accessibilityAddTraits(.isHeader)
  }

  private var legend: some View {
    WrappingRow(spacing: Space.md, lineSpacing: Space.xs) {
      ForEach(series) { UsageLegendItem(series: $0) }
    }
    .accessibilityElement(children: .combine)
  }
}
