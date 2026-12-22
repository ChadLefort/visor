#if os(iOS)
  import SwiftUI
  import VisorKit

  struct UsageProviderScreen: View {
    @Environment(AppModel.self) private var app
    let provider: String
    @Binding var range: UsageRange
    @State private var history = Resource<UsageProviderHistory>()
    @State private var conversation: String?

    var body: some View {
      let accounts = UsageAccounts(app)
      let usage = app.catalog.usage.value?.first { $0.providerId == provider && $0.shownOnUsage }

      List {
        if let usage { limits(usage) }

        if let value = history.value {
          spending(value)
        } else if let problem = history.problem {
          UsageProblem(text: problem) { Task { await load() } }
        } else {
          UsageTotalsGrid.ghost(["Spend", "Tokens", "Cache hits", "Per day"])
          UsageChartSection.ghost("Spend by model")
          UsageChartSection.ghost("Tokens over time", height: 150)
        }
      }
      .listScreen()
      .pageTitle(
        history.value?.label ?? usage?.account?.label ?? provider.capitalized,
        subtitle: usage?.detail
      )
      .pinnedBar(.top) { UsageRangePicker(range: $range) }
      .toolbar {
        ToolbarItem(placement: .topBarTrailing) {
          Button("Refresh usage", systemImage: "arrow.clockwise") {
            Task {
              await accounts.refresh?()
              await load()
            }
          }
          .disabled(accounts.busy || history.loading || usage?.loading == true)
        }
      }
      .ringRefreshable {
        await accounts.refresh?()
        await load()
      }
      .task(id: range) { await follow() }
      .navigationDestination(item: $conversation) {
        RouteScreen(route: .conversation($0)).toolbarTitleDisplayMode(.inline)
      }
    }

    private func limits(_ usage: ProviderUsage) -> some View {
      Section {
        UsageAccountRows(usage: usage)
      } header: {
        Text("Limits")
      } footer: {
        TimelineView(.periodic(from: .now, by: 30)) { context in
          if let pace = usage.account?.pace(now: context.date) {
            Label(pace, systemImage: "exclamationmark.triangle").foregroundStyle(Palette.yellow)
          }
        }
      }
      .listRowBackground(Palette.panel)
    }

    @ViewBuilder private func spending(_ value: UsageProviderHistory) -> some View {
      if value.models.isEmpty {
        Text("Nothing spent through \(value.label) in these \(range.days) days").font(.subheadline)
          .foregroundStyle(Palette.muted)
          .listRowBackground(Palette.panel)
      } else {
        UsageTotalsGrid(totals: UsageTotal.provider(value, days: range.days))
        UsageChartSection(
          title: "Spend by model", days: value.days, series: UsageSeries.models(value), look: .lines,
          format: UsageScale.cost)
        UsageChartSection(
          title: "Tokens over time", days: value.days, series: UsageSeries.tokens(value), look: .bars,
          format: UsageLabels.tokens, height: 150)
        UsageModelsSection(models: value.models)

        if !value.places.isEmpty { UsagePlacesSection(places: value.places) { conversation = $0 } }
      }
    }

    private func load() async {
      let range = range

      await history.load(app.client) { _ in try await app.queries.fetch(UsageService.history(of: provider, range)) }
    }

    private func follow() async {
      let range = range

      await load()
      await history.poll(app.client, every: .seconds(60)) { _ in
        try await app.queries.fetch(UsageService.history(of: provider, range))
      }
    }
  }

  private struct UsageModelsSection: View {
    let models: [UsageModel]

    var body: some View {
      Section("Models") {
        ForEach(Array(models.enumerated()), id: \.element.id) { index, model in
          let tone = UsageTone.at(index)

          VStack(alignment: .leading, spacing: 8) {
            HStack(alignment: .firstTextBaseline, spacing: 8) {
              Circle().fill(tone).frame(width: 8, height: 8)

              VStack(alignment: .leading, spacing: 2) {
                Text(model.name).foregroundStyle(Palette.text).lineLimit(1)
                Text(details(model)).font(.caption).foregroundStyle(Palette.dim).lineLimit(1)
              }

              Spacer(minLength: 8)

              Text(UsageLabels.cost(model.cost)).font(.mono(14, weight: .semibold)).foregroundStyle(Palette.text)
            }

            HStack(spacing: 10) {
              SegmentedBar(fraction: model.share / 100, tint: tone)
              Text("\(Int(model.share.rounded()))%").font(.mono(12)).foregroundStyle(Palette.muted)
                .frame(width: 36, alignment: .trailing)
            }
            .padding(.leading, 16)
          }
          .padding(.vertical, 4)
          .accessibilityElement(children: .combine)
        }
      }
      .listRowBackground(Palette.panel)
    }

    private func details(_ model: UsageModel) -> String {
      var parts = [
        UsageWords.conversations(model.conversations),
        "\(UsageLabels.tokens(model.tokens.total)) tokens",
      ]

      if let cache = model.cacheHitPercent { parts.append("\(Int(cache.rounded()))% cache") }

      return parts.joined(separator: " · ")
    }
  }

  private struct UsagePlacesSection: View {
    let places: [UsageProviderHistory.Place]
    let open: (String) -> Void

    var body: some View {
      let most = places.map(\.cost).max() ?? 0

      Section("Where it went") {
        ForEach(places) { place in
          Button {
            if let key = place.key { open(key) }
          } label: {
            row(place, most: most)
          }
          .disabled(place.key == nil)
        }
      }
      .listRowBackground(Palette.panel)
    }

    private func row(_ place: UsageProviderHistory.Place, most: Double) -> some View {
      HStack(spacing: 12) {
        VStack(alignment: .leading, spacing: 8) {
          HStack(alignment: .firstTextBaseline) {
            Text(place.name).foregroundStyle(Palette.text).lineLimit(1)
            Spacer(minLength: 8)
            Text(UsageLabels.cost(place.cost)).font(.mono(14, weight: .semibold)).foregroundStyle(Palette.text)
          }

          HStack(spacing: 10) {
            SegmentedBar(fraction: most > 0 ? place.cost / most : 0, tint: Palette.teal)
            Text(place.isProject ? "Project" : "Conversation").font(.caption).foregroundStyle(Palette.muted)
          }
        }

        Image(systemName: "chevron.right").font(.footnote.weight(.semibold)).foregroundStyle(Palette.dim)
          .opacity(place.key == nil ? 0 : 1)
      }
      .padding(.vertical, 4)
      .contentShape(.rect)
      .accessibilityElement(children: .combine)
    }
  }
#endif
