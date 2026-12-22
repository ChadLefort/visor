#if os(iOS)
  import SwiftUI
  import VisorKit

  struct UsageScreen: View {
    @Environment(AppModel.self) private var app
    @State private var range = UsageRange.standard
    @State private var history = Resource<UsageHistory>()
    @State private var provider: String?

    var body: some View {
      let allLimits = app.catalog.usage.value ?? []
      let usage = allLimits.filter(\.shownOnUsage)
      let coming = allLimits.filter { $0.isSignedIn && $0.isFirstRead }
      let accounts = UsageAccounts(app)
      let cards = UsageCard.all(
        limits: usage, history: history.value, reading: Set(coming.compactMap(\.providerId)))
      let reading = history.loading && history.value == nil || accounts.loading && usage.isEmpty
      let refreshing = accounts.busy || history.loading || !coming.isEmpty

      List {
        if let value = history.value {
          UsageTotalsGrid(totals: UsageTotal.overview(value, days: range.days))
          UsageChartSection(
            title: "Spend over time", days: value.days, series: UsageSeries.providers(value), look: .bars,
            format: UsageScale.cost)
        } else if let problem = history.problem {
          UsageProblem(text: problem) { Task { await load() } }
        } else {
          UsageTotalsGrid.ghost(["Spend", "Tokens", "Cache hits", "Top model"])
          UsageChartSection.ghost("Spend over time")
        }

        if reading && cards.isEmpty {
          GhostSections(label: "Reading this account's limits", rows: [3, 2])
        } else if cards.isEmpty && coming.isEmpty {
          Text("Visor can't read any account's limits or spend right now.").foregroundStyle(Palette.muted)
            .listRowBackground(Palette.panel)
        } else {
          Section {
            EmptyView()
          } header: {
            Text("Providers")
              .font(.headline)
              .foregroundStyle(Palette.text)
              .textCase(nil)
          }

          ForEach(cards) { card in providerSection(card) }

          if !coming.isEmpty {
            GhostSections(label: "Reading remaining accounts", rows: Array(repeating: 2, count: coming.count))
          }
        }
      }
      .listScreen()
      .pageTitle("Usage", subtitle: UsageCard.detail(cards, accounts) ?? (reading ? "Reading usage" : nil))
      .pinnedBar(.top) { UsageRangePicker(range: $range) }
      .barItems {
        ToolbarItemGroup(placement: .topBarTrailing) {
          Button("Refresh usage", systemImage: "arrow.clockwise") {
            Task {
              await accounts.refresh?()
              await load()
            }
          }
          .disabled(refreshing)

          Menu("More", systemImage: "ellipsis") { HomeUsageCornerPicker() }
        }
      }
      .ringRefreshable {
        await accounts.refresh?()
        await load()
      }
      .navigationDestination(item: $provider) { UsageProviderScreen(provider: $0, range: $range).pushedPage() }
      .task(id: range) { await follow() }
      #if DEBUG
        .task { if let asked = UsageCard.providerAtLaunch { provider = asked } }
      #endif
    }

    private func providerSection(_ card: UsageCard) -> some View {
      Section {
        if let usage = card.usage { UsageAccountRows(usage: usage) }

        Button {
          provider = card.provider
        } label: {
          UsageSpendRow(card: card, days: range.days)
        }
      } header: {
        UsageCardHeader(card: card) { provider = card.provider }
      }
      .listRowBackground(Palette.panel)
    }

    private func load() async {
      let range = range

      await history.load(app.client) { _ in try await app.queries.fetch(UsageService.history(range)) }
    }

    private func follow() async {
      let range = range

      await load()
      await history.poll(app.client, every: .seconds(60)) { _ in
        try await app.queries.fetch(UsageService.history(range))
      }
    }
  }

  struct UsageRangePicker: View {
    @Binding var range: UsageRange

    var body: some View {
      Picker("Range", selection: $range) {
        ForEach(UsageRange.all) { Text("\($0.days) days").tag($0) }
      }
      .segmentedTabs(range)
    }
  }

  private struct UsageSpendRow: View {
    let card: UsageCard
    let days: Int

    var body: some View {
      HStack(spacing: 14) {
        if let spend = card.spend {
          VStack(alignment: .leading, spacing: 2) {
            Text(UsageLabels.cost(spend.spend.cost)).font(.mono(17, weight: .bold)).foregroundStyle(Palette.text)
            Text("\(UsageLabels.tokens(spend.spend.tokens.total)) tokens · \(days) days")
              .font(.caption).foregroundStyle(Palette.dim).lineLimit(1)
          }
          .fixedSize()

          if spend.dailyCost.contains(where: { $0 > 0 }) {
            UsageSparkline(values: spend.dailyCost, tone: card.tone)
          } else {
            Spacer(minLength: 8)
          }
        } else {
          Text("Spend, tokens and models").foregroundStyle(Palette.text)
          Spacer(minLength: 8)
        }

        Image(systemName: "chevron.right").font(.footnote.weight(.semibold)).foregroundStyle(Palette.dim)
      }
      .padding(.vertical, 4)
      .contentShape(.rect)
    }
  }

  private struct UsageCardHeader: View {
    let card: UsageCard
    let open: () -> Void

    var body: some View {
      Button(action: open) {
        HStack(spacing: 8) {
          ProviderMark(provider: card.provider, size: 16)

          VStack(alignment: .leading, spacing: 1) {
            Text(card.label).font(.subheadline.weight(.semibold)).foregroundStyle(Palette.text).lineLimit(1)

            if let account = card.usage?.account?.accountName {
              Text(account).font(.caption).foregroundStyle(Palette.dim).lineLimit(1)
            }
          }

          Spacer(minLength: 8)

          if let tightest = card.usage?.primary, card.usage?.answered == true {
            RingShare(percent: tightest.percentage, color: RingChip.usage(tightest.percentage)).fixedSize()
          }

          HStack(spacing: 2) {
            Text("Details")
            Image(systemName: "chevron.right").font(.caption2.weight(.semibold))
          }
          .font(.footnote.weight(.medium))
          .foregroundStyle(Palette.muted)
          .fixedSize()
        }
        .contentShape(.rect)
      }
      .buttonStyle(.plain)
      .textCase(nil)
      .accessibilityAddTraits(.isHeader)
    }
  }
#endif
