import SwiftUI
import VisorKit

struct UsageProviderPage: View {
  @Environment(AppModel.self) private var app
  let provider: String
  @Binding var range: UsageRange
  let back: () -> Void
  @State private var history = Resource<UsageProviderHistory>()

  var body: some View {
    let accounts = UsageAccounts(app)
    let usage = app.catalog.usage.value?.first { $0.providerId == provider && $0.shownOnUsage }

    ScrollView {
      VStack(alignment: .leading, spacing: Space.lg) {
        crumbs(label(usage))

        UsageHeader(
          title: label(usage), detail: usage?.detail, range: $range,
          refresh: UsageHeader.Refresh(busy: accounts.busy) {
            await accounts.refresh?()
            await load()
          }
        ) {
          UsageProviderTile(provider: provider, size: 44)
        }

        if let usage { UsageLimitsCard(usage: usage) }

        if let value = history.value {
          UsageProviderHistoryView(history: value, days: range.days)
        } else if let problem = history.problem, !history.loading {
          UsageProblem(text: problem) { Task { await load() } }
        } else {
          UsageTotals.ghost(["Spend", "Tokens", "Cache hits", "Per day"])
          UsageDailyChart.ghost(title: "Spend by model")
          UsageDailyChart.ghost(title: "Tokens over time", height: 180)
        }
      }
      .usagePage(top: Space.lg)
    }
    .task(id: range) { await follow() }
  }

  private func load() async {
    let range = range

    await history.load(app.client) { try await $0.usageHistory(of: provider, range) }
  }

  private func follow() async {
    let range = range

    await load()
    await history.poll(app.client, every: .seconds(60)) { try await $0.usageHistory(of: provider, range) }
  }

  private func label(_ usage: ProviderUsage?) -> String {
    history.value?.label ?? usage?.account?.label ?? provider.capitalized
  }

  private func crumbs(_ label: String) -> some View {
    HStack(spacing: 6) {
      Button("Usage", action: back).buttonStyle(.plain).foregroundStyle(Palette.muted).pointerStyle(.link)
        .help("Back to Usage (Esc)")
      Image(systemName: "chevron.right").font(.system(size: 10, weight: .semibold))
      Text(label).foregroundStyle(Palette.text)
    }
    .font(.system(size: 14))
    .foregroundStyle(Palette.dim)
    .accessibilityElement(children: .contain)
    .accessibilityLabel("Breadcrumb")
  }
}

private struct UsageLimitsCard: View {
  let usage: ProviderUsage

  var body: some View {
    VStack(alignment: .leading, spacing: Space.md) {
      HStack(alignment: .firstTextBaseline) {
        Text("Limits").font(.system(size: 16, weight: .semibold)).foregroundStyle(Palette.text)
          .accessibilityAddTraits(.isHeader)
        Spacer(minLength: Space.md)
        TimelineView(.periodic(from: .now, by: 30)) { context in
          if let pace = usage.account?.pace(now: context.date) {
            Text(pace).font(.system(size: 13)).foregroundStyle(Palette.yellow)
          }
        }
      }

      UsageLimitRows(usage: usage, large: true)
    }
    .padding(.horizontal, Space.lg)
    .padding(.vertical, 18)
    .boardCard()
  }
}
