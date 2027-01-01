import SwiftUI
import VisorKit

struct UsageCard: Identifiable {
  let provider: String
  let usage: ProviderUsage?
  let spend: UsageHistory.Provider?
  let tone: Color

  var id: String { provider }

  var label: String { spend?.label ?? usage?.account?.label ?? ProviderName.of(provider) }

  static func all(limits: [ProviderUsage], history: UsageHistory?, reading: Set<String> = []) -> [UsageCard] {
    let spending = (history?.providers ?? []).filter { !reading.contains($0.provider) }
    var order = spending.map(\.provider)

    for id in limits.compactMap(\.providerId) where !order.contains(id) { order.append(id) }

    return order.map { id in
      let spent = spending.firstIndex { $0.provider == id }

      return UsageCard(
        provider: id, usage: limits.first { $0.providerId == id }, spend: spent.map { spending[$0] },
        tone: UsageTone.of(id))
    }
  }

  static func detail(_ cards: [UsageCard], _ accounts: UsageAccounts) -> String? {
    guard !cards.isEmpty else { return nil }

    let count = cards.count == 1 ? "1 provider" : "\(cards.count) providers"

    return accounts.observed.map { "\(count), updated \($0.formatted(ago))" } ?? count
  }

  #if os(macOS)
    static let ago = Date.RelativeFormatStyle(presentation: .named)
  #else
    static let ago = Date.RelativeFormatStyle(presentation: .named, unitsStyle: .abbreviated)
  #endif
}

extension ProviderUsage {
  var detail: String? {
    let updated = observedAt.flatMap(ISO8601.date)?.formatted(UsageCard.ago)

    guard let name = account?.accountName else { return updated.map { "Updated \($0)" } }

    return [name, updated.map { "updated \($0)" }].compactMap { $0 }.joined(separator: " · ")
  }
}

enum UsageTone {
  static func of(_ provider: String) -> Color {
    switch ProviderMarkRule.tone(for: provider) {
    case .orange: Palette.orange
    case .yellow: Palette.yellow
    case .green: Palette.green
    case .purple: Palette.purple
    case .blue: Palette.blue
    case .cyan: Palette.cyan
    case .teal: Palette.teal
    case .red: Palette.red
    case nil: Palette.dim
    }
  }

  static func at(_ index: Int) -> Color {
    let tones = [
      Palette.orange, Palette.green, Palette.purple, Palette.blue, Palette.teal, Palette.yellow, Palette.cyan,
      Palette.red,
    ]

    return tones[max(0, index) % tones.count]
  }
}

struct UsageTotal: Identifiable {
  enum Tone {
    case plain, up, good

    var color: Color {
      switch self {
      case .plain: Palette.dim
      case .up: Palette.yellow
      case .good: Palette.green
      }
    }
  }

  let label: String
  let value: String
  var words = false
  var detail: String?
  var tone = Tone.plain

  var id: String { label }

  static func overview(_ history: UsageHistory, days: Int) -> [UsageTotal] {
    let totals = history.totals
    let tokens = totals.tokens.total
    let fromCache = tokens > 0 ? Int((totals.tokens.cacheRead / tokens * 100).rounded()) : 0
    let top = history.topModel

    return [
      .spend(totals, days: days),
      UsageTotal(
        label: "Tokens", value: UsageLabels.tokens(tokens),
        detail: tokens > 0 ? "\(fromCache)% of them read from cache" : nil),
      UsageTotal(
        label: "Cache hits", value: totals.cacheHits,
        detail: totals.tokens.cacheRead > 0 ? "Cache read \(UsageLabels.tokens(totals.tokens.cacheRead))" : nil,
        tone: .good),
      UsageTotal(
        label: "Top model", value: top?.name ?? "None", words: true,
        detail: top.map { "\(Int($0.share.rounded()))% of spend, \(UsageWords.conversations($0.conversations))" }),
    ]
  }

  private static func spend(_ totals: UsageSpend, days: Int) -> UsageTotal {
    if let outside = totals.outsideCost, outside > 0 {
      return UsageTotal(
        label: "Spend", value: UsageLabels.cost(totals.cost),
        detail: "\(UsageLabels.cost(outside)) outside Visor")
    }

    return UsageTotal(
      label: "Spend", value: UsageLabels.cost(totals.cost), detail: totals.change(over: days),
      tone: (totals.changePercent ?? 0) > 0 ? .up : .plain)
  }

  static func provider(_ history: UsageProviderHistory, days: Int) -> [UsageTotal] {
    let totals = history.totals
    let tokens = totals.tokens

    return [
      .spend(totals, days: days),
      UsageTotal(
        label: "Tokens", value: UsageLabels.tokens(tokens.total),
        detail: "Input \(UsageLabels.tokens(tokens.input)) · output \(UsageLabels.tokens(tokens.output))"),
      UsageTotal(
        label: "Cache hits", value: totals.cacheHits,
        detail: "Cache read \(UsageLabels.tokens(tokens.cacheRead)) · write \(UsageLabels.tokens(tokens.cacheWrite))",
        tone: tokens.cacheRead > 0 ? .good : .plain),
      UsageTotal(
        label: "Per day", value: UsageLabels.cost(totals.cost / Double(max(days, 1))),
        detail: history.busiest.map { busiest in
          let day = ISO8601.day(busiest.day)?.formatted(.dateTime.weekday(.abbreviated).month(.abbreviated).day())

          return "Busiest: \(day ?? busiest.day), \(UsageLabels.cost(busiest.cost))"
        }),
    ]
  }
}

extension UsageSeries {
  private static var tokenKinds: [(key: String, name: String, tone: Color)] {
    [
      ("cacheRead", "Cache read", Palette.teal), ("input", "Input", Palette.blue), ("output", "Output", Palette.purple),
      ("cacheWrite", "Cache write", Palette.yellow),
    ]
  }

  static func providers(_ history: UsageHistory) -> [UsageSeries] {
    guard let series = history.series else {
      return history.providers.map {
        UsageSeries(name: $0.label, tone: UsageTone.of($0.provider), values: $0.dailyCost)
      }
    }

    return series.map { item in
      let tone = UsageTone.of(item.provider)

      return UsageSeries(name: item.name, tone: item.outside ? tone.opacity(0.45) : tone, values: item.dailyCost)
    }
  }

  static func models(_ history: UsageProviderHistory) -> [UsageSeries] {
    history.models.enumerated().map { index, model in
      UsageSeries(name: model.name, tone: UsageTone.at(index), values: model.dailyCost)
    }
  }

  static func tokens(_ history: UsageProviderHistory) -> [UsageSeries] {
    tokenKinds.map { UsageSeries(name: $0.name, tone: $0.tone, values: history.dailyTokens[$0.key] ?? []) }
  }
}

struct HomeUsageLimit: Identifiable {
  let provider: String
  let label: String
  let limit: ProviderUsage.Limit
  let percent: Double

  var id: String { provider }

  static func tightest(_ app: AppModel) -> [HomeUsageLimit] {
    (app.catalog.usage.value ?? []).compactMap { usage -> HomeUsageLimit? in
      guard let provider = usage.providerId, let account = usage.account, account.status == "success",
        let primary = usage.primary,
        let limit = account.limits.first(where: { $0.label == primary.label && $0.percentage == primary.percentage })
      else { return nil }

      return HomeUsageLimit(provider: provider, label: account.label, limit: limit, percent: primary.percentage)
    }
    .sorted { $0.percent > $1.percent }
  }

  static func summary(_ limits: [HomeUsageLimit]) -> String {
    limits.map { "\($0.label) \(UsagePercent.text($0.percent))" }.joined(separator: ", ")
  }
}
