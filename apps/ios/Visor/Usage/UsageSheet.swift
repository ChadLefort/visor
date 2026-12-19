import SwiftUI
import VisorKit

struct UsageSheet: View {
  @Environment(\.dismiss) private var dismiss
  @Environment(AppModel.self) private var app: AppModel?
  @State private var logins = ModelLogins()
  let accounts: UsageAccounts

  init(usage: ProviderUsage?) { accounts = UsageAccounts(usage: usage) }

  init(_ app: AppModel) { accounts = UsageAccounts(app) }

  var body: some View {
    NavigationStack {
      List {
        ForEach(Array(accounts.all.enumerated()), id: \.offset) { _, usage in
          if let account = usage.account, UsageAccounts.reports(account) {
            section(usage, account)
          } else if let account = usage.account, account.needsSignIn, let provider = usage.providerId {
            signInAgain(provider, account)
          }
        }

        if accounts.reported.isEmpty && accounts.signedOut.isEmpty {
          Text("Visor can't read this account's limits right now.").foregroundStyle(Palette.muted)
            .listRowBackground(Palette.panel)
        }
      }
      .scrollContentBackground(.hidden)
      .navigationTitle("Account limits")
      .inlineBarTitle()
      .toolbar {
        ToolbarItem(placement: .barClose) { Button("Close", systemImage: "xmark") { dismiss() } }

        if let refresh = accounts.refresh {
          ToolbarItem(placement: .barTrailing) {
            Button("Refresh usage", systemImage: "arrow.clockwise") { Task { await refresh() } }
              .disabled(accounts.busy)
          }
        }
      }
    }
    .drawer()
    .sheet(item: $logins.chosen, onDismiss: loginClosed) { provider in
      ModelLoginSheet(logins: logins, provider: provider)
    }
  }

  private func loginClosed() {
    guard let app else { return }

    Task { await logins.dismissed(app) }
  }

  private func signInAgain(_ provider: String, _ account: ProviderUsage.Account) -> some View {
    Section {
      Text("Sign in again to read this account's usage.").foregroundStyle(Palette.muted)
      Button("Sign in", systemImage: "person.badge.key") {
        guard let app else { return }

        Task { await logins.signInAgain(provider, account, in: app) }
      }
      .disabled(app == nil || logins.starting)
    } header: {
      HStack(spacing: 6) {
        ProviderMark(provider: provider, size: 13)
        Text(account.label ?? provider.capitalized)
      }
    }
    .listRowBackground(Palette.panel)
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

          if let reset = limit.resetText {
            Text(reset).font(.caption).foregroundStyle(Palette.dim)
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
