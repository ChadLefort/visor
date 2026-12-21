import SwiftUI
import VisorKit

struct UsageSheet: View {
  @Environment(\.dismiss) private var dismiss
  let accounts: UsageAccounts

  init(usage: ProviderUsage?) { accounts = UsageAccounts(usage: usage) }

  var body: some View {
    NavigationStack {
      List {
        ForEach(Array(accounts.all.enumerated()), id: \.offset) { _, usage in
          if let account = usage.account, UsageAccounts.reports(account) || account.needsSignIn {
            Section {
              UsageAccountRows(usage: usage)
            } header: {
              UsageProviderHeader(
                provider: usage.providerId, label: account.label ?? usage.providerId?.capitalized ?? "Account",
                account: account.accountName)
            }
            .listRowBackground(Palette.panel)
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
      }
    }
    .drawer()
  }
}
