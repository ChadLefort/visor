import SwiftUI
import VisorKit

struct UsagePage: View {
  private static let column: CGFloat = 1080

  @Environment(AppModel.self) private var app

  var body: some View {
    let accounts = UsageAccounts(app)
    let reported = accounts.reported.sorted { Self.peak($0.account) > Self.peak($1.account) }

    ScrollView {
      VStack(alignment: .leading, spacing: Space.md) {
        if let watched = Self.watched(reported) { UsageHeadline(usage: watched.usage, limit: watched.limit) }

        if reported.isEmpty {
          if accounts.loading { UsageGhost() } else { empty }
        } else {
          VStack(spacing: 0) {
            ForEach(Array(reported.enumerated()), id: \.offset) { index, entry in
              UsageProvider(usage: entry.usage, account: entry.account).cardHairline(index > 0)
            }
          }
          .boardCard()
        }
      }
      .frame(maxWidth: Self.column)
      .padding(.horizontal, Space.lg)
      .padding(.top, Space.xl)
      .padding(.bottom, Space.xxl)
      .frame(maxWidth: .infinity)
    }
    .pageTitle("Usage")
    .toolbar {
      ToolbarSpacer(.flexible)

      if let refresh = accounts.refresh {
        ToolbarItem(placement: .primaryAction) {
          Button("Refresh Usage", systemImage: "arrow.clockwise") { Task { await refresh() } }
            .buttonStyle(ToolbarButtonStyle(iconOnly: true))
            .disabled(accounts.busy)
            .help("Read the limits again")
        }
        .sharedBackgroundVisibility(.hidden)
      }
    }
  }

  private var empty: some View {
    Text("Visor can't read this account's limits right now.")
      .font(.system(size: 14))
      .foregroundStyle(Palette.muted)
      .padding(Space.lg)
      .frame(maxWidth: .infinity, alignment: .leading)
      .boardCard()
  }

  private static func peak(_ account: ProviderUsage.Account) -> Double {
    (account.limits ?? []).compactMap(\.percentage).max() ?? -1
  }

  private static func watched(
    _ reported: [(usage: ProviderUsage, account: ProviderUsage.Account)]
  ) -> (usage: ProviderUsage, limit: ProviderUsage.Limit)? {
    let candidates = reported.compactMap { entry -> (ProviderUsage, ProviderUsage.Limit)? in
      guard let primary = entry.usage.primary,
        let limit = entry.account.limits?.first(where: { $0.label == primary.label })
      else { return nil }

      return (entry.usage, limit)
    }

    return candidates.max { ($0.1.percentage ?? -1) < ($1.1.percentage ?? -1) }
  }
}

private struct UsageHeadline: View {
  let usage: ProviderUsage
  let limit: ProviderUsage.Limit

  var body: some View {
    let percent = limit.percentage ?? 0
    let tint = RingChip.usage(percent)

    VStack(alignment: .leading, spacing: Space.sm) {
      HStack(spacing: Space.xs) {
        if let provider = usage.providerId { ProviderMark(provider: provider, size: 18) }

        Text("\(usage.account?.label ?? "Account") · \(limit.label)")
          .font(.system(size: 16, weight: .medium))
          .foregroundStyle(Palette.text)
          .lineLimit(1)

        Spacer(minLength: Space.sm)

        if let reset = limit.resetText {
          Text(reset).font(.mono(14)).foregroundStyle(Palette.muted)
        }
      }

      HStack(spacing: Space.lg) {
        Text(UsagePercent.text(percent)).font(.mono(44, weight: .bold)).foregroundStyle(tint)
        UsageTrack(percent: percent, tint: tint, height: 20)
      }
    }
    .padding(Space.lg)
    .boardCard()
    .overlay {
      RoundedRectangle(cornerRadius: CardLook.radius, style: .continuous).strokeBorder(tint.opacity(0.45))
    }
    .accessibilityElement(children: .combine)
    .accessibilityLabel("Limit to watch, \(usage.account?.label ?? "") \(limit.label)")
  }
}

private struct UsageProvider: View {
  let usage: ProviderUsage
  let account: ProviderUsage.Account

  var body: some View {
    let limits = (account.limits ?? []).sorted { ($0.percentage ?? -1) > ($1.percentage ?? -1) }

    VStack(alignment: .leading, spacing: Space.xs) {
      HStack(spacing: Space.xs) {
        if let provider = usage.providerId { ProviderMark(provider: provider, size: 18) }

        Text(account.label ?? usage.providerId?.capitalized ?? "Account")
          .font(.system(size: 16, weight: .medium))
          .foregroundStyle(Palette.text)
          .accessibilityAddTraits(.isHeader)

        Spacer(minLength: Space.sm)

        if let primary = usage.primary { UsageRing(percent: primary.percentage) }
      }

      VStack(spacing: 0) {
        ForEach(limits) { UsageWindow(limit: $0) }

        ForEach(Array((account.readings ?? []).enumerated()), id: \.offset) { _, reading in
          HStack {
            Text(reading.label).font(.system(size: 14)).foregroundStyle(Palette.muted)
            Spacer(minLength: Space.md)
            Text(reading.valueLabel).font(.mono(14, weight: .bold)).foregroundStyle(Palette.text)
          }
          .frame(minHeight: UsageWindow.height)
        }
      }
    }
    .padding(.horizontal, Space.lg)
    .padding(.vertical, Space.md)
  }
}

private struct UsageWindow: View {
  static let height: CGFloat = 36

  let limit: ProviderUsage.Limit

  var body: some View {
    let tint = RingChip.usage(limit.percentage)

    VStack(alignment: .leading, spacing: 0) {
      HStack(spacing: Space.md) {
        Text(limit.label).font(.system(size: 14)).foregroundStyle(Palette.muted).lineLimit(1)
          .frame(width: 172, alignment: .leading)

        UsageTrack(percent: limit.percentage ?? 0, tint: tint)

        Text(limit.percentage.map(UsagePercent.text) ?? "Not reported")
          .font(.mono(14, weight: .bold)).foregroundStyle(tint)
          .frame(width: 60, alignment: .trailing)

        Text(limit.resetText ?? "").font(.mono(14)).foregroundStyle(Palette.muted).lineLimit(1)
          .frame(width: 176, alignment: .leading)
      }
      .frame(minHeight: Self.height)

      if let amount = limit.amountLabel {
        Text(amount).font(.mono(12)).foregroundStyle(Palette.muted)
          .padding(.leading, 172 + Space.md)
          .padding(.bottom, Space.xs)
      }
    }
    .accessibilityElement(children: .combine)
  }
}

private struct UsageGhost: View {
  var body: some View {
    VStack(alignment: .leading, spacing: Space.xs) {
      Text("Anthropic").font(.system(size: 16, weight: .medium)).ghost(0, label: "Reading usage")

      ForEach(0..<2, id: \.self) { index in
        UsageTrack(percent: 0, tint: Palette.border).frame(minHeight: UsageWindow.height).ghost(index + 1)
      }
    }
    .padding(.horizontal, Space.lg)
    .padding(.vertical, Space.md)
    .boardCard()
  }
}

enum UsagePercent {
  static func text(_ percent: Double) -> String {
    percent.formatted(.number.precision(.fractionLength(0...1))) + "%"
  }
}
