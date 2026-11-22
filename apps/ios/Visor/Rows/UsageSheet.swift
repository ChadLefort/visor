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
          if let limits = usage.account?.limits, !limits.isEmpty {
            section(usage, limits)
          }
        }

        if accounts.allSatisfy({ ($0.account?.limits ?? []).isEmpty }) {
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

  private func section(_ usage: ProviderUsage, _ limits: [ProviderUsage.Limit]) -> some View {
    Section {
      ForEach(limits) { limit in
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
        }
        .padding(.vertical, 4)
      }
    } header: {
      HStack(spacing: 6) {
        if let provider = usage.providerId { ProviderMark(provider: provider, size: 13) }
        Text(usage.account?.label ?? usage.providerId?.capitalized ?? "Account")
      }
    }
    .listRowBackground(Palette.panel)
  }
}
