import SwiftUI
import VisorKit

/// Account limits, each window with how much is used and when it resets: one provider's, or every
/// provider's from Home.
struct UsageSheet: View {
  @Environment(\.dismiss) private var dismiss
  let accounts: [ProviderUsage]

  init(usage: ProviderUsage?) {
    accounts = usage.map { [$0] } ?? []
  }

  init(all: [ProviderUsage]) {
    accounts = all.filter(\.answered)
  }

  var body: some View {
    NavigationStack {
      List {
        ForEach(Array(accounts.enumerated()), id: \.offset) { _, usage in
          if let account = usage.account, Self.reports(account) {
            section(usage, account)
          }
        }

        if !accounts.contains(where: { $0.account.map(Self.reports) ?? false }) {
          Text("Visor can't read this account's limits right now.").foregroundStyle(Palette.muted)
            .listRowBackground(Palette.panel)
        }
      }
      .scrollContentBackground(.hidden)
      .navigationTitle("Account limits")
      .navigationBarTitleDisplayMode(.inline)
      .toolbar { ToolbarItem(placement: .topBarLeading) { Button("Close", systemImage: "xmark") { dismiss() } } }
    }
    .presentationDetents([.medium, .large])
  }

  private static func reports(_ account: ProviderUsage.Account) -> Bool {
    !(account.limits ?? []).isEmpty || !(account.readings ?? []).isEmpty
  }

  private func section(_ usage: ProviderUsage, _ account: ProviderUsage.Account) -> some View {
    Section {
      ForEach(account.limits ?? []) { limit in
        VStack(alignment: .leading, spacing: 6) {
          HStack {
            Text(limit.label)
            Spacer()
            Text(limit.percentage.map { "\(Int($0.rounded()))% used" } ?? "–")
              .font(.mono(13)).foregroundStyle(RingChip.usage(limit.percentage))
          }

          if let percentage = limit.percentage {
            ProgressView(value: min(percentage, 100), total: 100).tint(RingChip.usage(percentage))
          }

          if let reset = limit.resetLabel {
            Text("Resets \(reset)").font(.caption).foregroundStyle(Palette.dim)
          }

          if let amount = limit.amountLabel {
            Text(amount).font(.caption).foregroundStyle(Palette.muted)
          }
        }
        .padding(.vertical, 4)
      }

      ForEach(Array((account.readings ?? []).enumerated()), id: \.offset) { _, reading in
        LabeledContent(reading.label) {
          Text(reading.valueLabel).font(.mono(13)).foregroundStyle(Palette.text)
        }
      }
    } header: {
      HStack(spacing: 6) {
        if let provider = usage.providerId { ProviderMark(provider: provider, size: 13) }
        Text(account.label ?? usage.providerId?.capitalized ?? "Account")
      }
    }
    .listRowBackground(Palette.panel)
  }
}
