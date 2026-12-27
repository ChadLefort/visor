import SwiftUI
import VisorKit

struct UsageProviderHistoryView: View {
  let history: UsageProviderHistory
  let days: Int

  var body: some View {
    if history.models.isEmpty {
      UsageNote(text: "Nothing spent through \(history.label) in these \(days) days")
    } else {
      UsageTotals(totals: UsageTotal.provider(history, days: days))

      UsageDailyChart(
        title: "Spend by model", days: history.days, series: UsageSeries.models(history), look: .lines,
        format: UsageScale.cost)

      UsageDailyChart(
        title: "Tokens over time", days: history.days, series: UsageSeries.tokens(history), look: .bars,
        format: UsageLabels.tokens, height: 180)

      UsagePanels(side: !history.places.isEmpty) {
        UsageModelsCard(models: history.models)
      } aside: {
        UsagePlacesCard(places: history.places)
      }

      UsageSource(note: history.note)
    }
  }
}

private struct UsageModelsCard: View {
  let models: [UsageModel]

  var body: some View {
    VStack(alignment: .leading, spacing: 0) {
      Text("Models").font(.desk(.title, weight: .semibold)).foregroundStyle(Palette.text)
        .accessibilityAddTraits(.isHeader)
        .padding(.horizontal, Space.lg)
        .padding(.top, 18)
        .padding(.bottom, Space.sm)

      ViewThatFits(in: .horizontal) {
        table(full: true)
        table(full: false)
      }
      .padding(.horizontal, Space.lg)
      .padding(.bottom, Space.sm)
    }
    .frame(maxWidth: .infinity, alignment: .leading)
    .boardCard()
  }

  private func table(full: Bool) -> some View {
    Grid(alignment: .trailing, horizontalSpacing: Space.md, verticalSpacing: 0) {
      GridRow {
        Text("Model").gridColumnAlignment(.leading).frame(maxWidth: .infinity, alignment: .leading)
        Text("Spend").frame(minWidth: 72, alignment: .trailing)
        if full {
          Text("Tokens").frame(minWidth: 72, alignment: .trailing)
          Text("Cache").frame(minWidth: 56, alignment: .trailing)
        }
        Text("Share").frame(minWidth: 112, alignment: .trailing)
      }
      .font(.desk(.row, weight: .medium))
      .foregroundStyle(Palette.dim)
      .padding(.bottom, Space.xs)

      ForEach(Array(models.enumerated()), id: \.element.id) { index, model in
        Divider().overlay(CardLook.hairline).gridCellUnsizedAxes(.horizontal)
        row(model, tone: UsageTone.at(index), full: full)
      }
    }
  }

  private func row(_ model: UsageModel, tone: Color, full: Bool) -> some View {
    GridRow {
      HStack(alignment: .firstTextBaseline, spacing: Space.xs) {
        Circle().fill(tone).frame(width: 8, height: 8)
        VStack(alignment: .leading, spacing: 2) {
          Text(model.name).font(.desk(.row)).foregroundStyle(Palette.text).lineLimit(1)
          Text(UsageWords.conversations(model.conversations)).font(.desk(.caption)).foregroundStyle(Palette.dim)
        }
      }
      .frame(maxWidth: .infinity, alignment: .leading)
      Text(UsageLabels.cost(model.cost))
      if full {
        Text(UsageLabels.tokens(model.tokens.total))
        Text(model.cacheHitPercent.map { "\(Int($0.rounded()))%" } ?? "None")
      }
      HStack(spacing: Space.xs) {
        SegmentedBar(fraction: model.share / 100, tint: tone).frame(width: 64)
        Text("\(Int(model.share.rounded()))%").frame(width: 40, alignment: .trailing)
      }
    }
    .font(.mono(.body))
    .foregroundStyle(Palette.text)
    .padding(.vertical, Space.sm)
    .accessibilityElement(children: .combine)
  }
}

private struct UsagePlacesCard: View {
  @Environment(AppModel.self) private var app
  let places: [UsageProviderHistory.Place]

  var body: some View {
    let most = places.map(\.cost).max() ?? 0

    VStack(alignment: .leading, spacing: 0) {
      Text("Where it went").font(.desk(.title, weight: .semibold)).foregroundStyle(Palette.text)
        .accessibilityAddTraits(.isHeader)
        .padding(.horizontal, Space.lg)
        .padding(.top, 18)
        .padding(.bottom, Space.xs)

      ForEach(Array(places.enumerated()), id: \.offset) { _, place in
        Button {
          if let key = place.key { app.showConversation(key) }
        } label: {
          VStack(alignment: .leading, spacing: 6) {
            HStack(alignment: .firstTextBaseline) {
              Text(place.name).font(.desk(.row)).foregroundStyle(Palette.text).lineLimit(1)
              Spacer(minLength: Space.md)
              Text(UsageLabels.cost(place.cost)).font(.mono(.body, weight: .semibold)).foregroundStyle(Palette.text)
            }

            HStack(spacing: Space.md) {
              SegmentedBar(fraction: most > 0 ? place.cost / most : 0, tint: Palette.orange)
              Text(place.kindLabel).font(.desk(.caption)).foregroundStyle(Palette.muted)
            }
          }
          .padding(.horizontal, Space.lg)
          .padding(.vertical, Space.sm)
          .contentShape(.rect)
        }
        .buttonStyle(HoverRowStyle(radius: 0))
        .disabled(place.key == nil)
        .cardHairline()
      }
    }
    .frame(maxWidth: .infinity, alignment: .leading)
    .boardCard()
  }
}

private struct UsagePanels<Main: View, Aside: View>: View {
  let side: Bool
  @ViewBuilder let main: Main
  @ViewBuilder let aside: Aside
  @State private var width: CGFloat = 0

  var body: some View {
    let gap = Space.md
    let share = (width - gap) / 5

    Group {
      if !side {
        main
      } else if share * 2 < 300 {
        VStack(spacing: gap) {
          main
          aside
        }
      } else {
        HStack(alignment: .top, spacing: gap) {
          main.frame(width: share * 3)
          aside.frame(width: share * 2)
        }
      }
    }
    .frame(maxWidth: .infinity, alignment: .leading)
    .onGeometryChange(for: CGFloat.self) {
      $0.size.width
    } action: {
      width = $0
    }
  }
}
