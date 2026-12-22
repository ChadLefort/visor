#if os(iOS)
  import SwiftUI
  import VisorKit

  struct UsageTotalsGrid: View {
    let totals: [UsageTotal]

    var body: some View {
      Grid(horizontalSpacing: 12, verticalSpacing: 12) {
        ForEach(Array(stride(from: 0, to: totals.count, by: 2)), id: \.self) { start in
          GridRow {
            ForEach(totals[start..<min(start + 2, totals.count)]) { tile($0) }
          }
        }
      }
      .listRowInsets(EdgeInsets())
      .listRowBackground(Color.clear)
    }

    private func tile(_ total: UsageTotal) -> some View {
      VStack(alignment: .leading, spacing: 4) {
        Text(total.label).font(.footnote.weight(.medium)).foregroundStyle(Palette.muted)

        Text(total.value)
          .font(total.words ? .headline : .mono(22, weight: .bold))
          .foregroundStyle(Palette.text)
          .lineLimit(1)
          .minimumScaleFactor(0.6)
          .frame(minHeight: 28, alignment: .leading)

        Text(total.detail ?? " ").font(.caption).foregroundStyle(total.tone.color)
          .lineLimit(2)
          .fixedSize(horizontal: false, vertical: true)
      }
      .padding(14)
      .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
      .panel()
      .accessibilityElement(children: .combine)
    }

    static func ghost(_ labels: [String]) -> some View {
      UsageTotalsGrid(
        totals: labels.map { UsageTotal(label: $0, value: "$000.00", detail: "+00% on the 30 days before") }
      )
      .ghost(label: "Reading usage")
    }
  }

  struct UsageChartSection: View {
    let title: String
    let days: [String]
    let series: [UsageSeries]
    let look: UsageChartLook
    let format: (Double) -> String
    var height: CGFloat = 180

    var body: some View {
      Section {
        VStack(alignment: .leading, spacing: 12) {
          if series.count > 1 { legend }

          UsageChart(title: title, days: days, series: series, look: look, format: format)
            .frame(height: height)
        }
        .padding(.vertical, 8)
      } header: {
        Text(title)
      }
      .listRowBackground(Palette.panel)
    }

    static func ghost(_ title: String, height: CGFloat = 180) -> some View {
      Section {
        RoundedRectangle(cornerRadius: 8).fill(Palette.text.opacity(0.06)).frame(height: height)
          .padding(.vertical, 8)
          .ghost(1)
      } header: {
        Text(title)
      }
      .listRowBackground(Palette.panel)
    }

    private var legend: some View {
      WrappingRow(spacing: 12) {
        ForEach(series) { UsageLegendItem(series: $0).padding(.trailing, 4) }
      }
      .accessibilityElement(children: .combine)
    }
  }

  struct UsageProblem: View {
    let text: String
    let retry: () -> Void

    var body: some View {
      VStack(alignment: .leading, spacing: 8) {
        Label(text, systemImage: "exclamationmark.circle").foregroundStyle(Palette.red)
        Button("Try again", action: retry).foregroundStyle(Palette.accent)
      }
      .font(.subheadline)
      .listRowBackground(Palette.panel)
    }
  }
#endif
