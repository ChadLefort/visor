import SwiftUI
import VisorKit

struct UsageProviderPage: View {
  @Environment(AppModel.self) private var app
  @Environment(\.windowVisibility) private var window
  let provider: String
  @Binding var range: UsageRange
  let back: () -> Void
  private var history: Cached<UsageProviderHistory> { app.queries[UsageService.history(of: provider, range)] }

  var body: some View {
    let accounts = UsageAccounts(app)
    let usage = app.catalog.usage.value?.first { $0.providerId == provider && $0.shownOnUsage }

    ScrollView {
      VStack(alignment: .leading, spacing: Space.lg) {
        UsageCrumbs(label: label(usage), back: back)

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
          UsageHistoryGhost()
        }
      }
      .usagePage(top: Space.lg)
    }
    .scrollEdgeFades()
    .ringRefreshable {
      await accounts.refresh?()
      await load()
    }
    .task(id: range) { await follow() }
  }

  private func load() async { await history.refresh() }

  private func follow() async { await history.watch(seen: window.seen) }

  private func label(_ usage: ProviderUsage?) -> String {
    history.value?.label ?? usage?.account?.label ?? ProviderName.of(provider)
  }
}

struct UsageProviderGhost: View {
  @Environment(AppModel.self) private var app
  let provider: String
  let range: UsageRange

  var body: some View {
    let usage = app.catalog.usage.value?.first { $0.providerId == provider && $0.shownOnUsage }
    let label = usage?.account?.label ?? ProviderName.of(provider)

    ScrollView {
      VStack(alignment: .leading, spacing: Space.lg) {
        UsageCrumbs(label: label) {}

        UsageHeader(
          title: label, detail: usage?.detail, range: .constant(range), refresh: UsageHeader.Refresh(busy: false) {}
        ) {
          UsageProviderTile(provider: provider, size: 44)
        }

        if let usage { UsageLimitsCard(usage: usage) }

        UsageHistoryGhost(
          totals: app.queries[UsageService.history(of: provider, range)].value.map {
            UsageTotal.provider($0, days: range.days)
          })
      }
      .usagePage(top: Space.lg)
    }
    .scrollEdgeFades()
  }
}

private struct UsageHistoryGhost: View {
  var totals: [UsageTotal]?

  var body: some View {
    if let totals {
      UsageTotals(totals: totals)
    } else {
      UsageTotals.ghost(["Spend", "Tokens", "Cache hits", "Per day"])
    }

    UsageDailyChart.ghost(title: "Spend by model")
    UsageDailyChart.ghost(title: "Tokens over time", height: 180)
  }
}

private struct UsageCrumbs: View {
  let label: String
  let back: () -> Void

  var body: some View {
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
