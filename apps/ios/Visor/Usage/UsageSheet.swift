import SwiftUI
import VisorKit

struct UsageSheet: View {
  @Environment(\.dismiss) private var dismiss
  let accounts: UsageAccounts
  let openPage: (() -> Void)?

  init(usage: ProviderUsage?) {
    accounts = UsageAccounts(usage: usage)
    openPage = nil
  }

  init(_ accounts: UsageAccounts, openPage: @escaping () -> Void) {
    self.accounts = accounts
    self.openPage = openPage
  }

  var body: some View {
    NavigationStack {
      List {
        ForEach(Array(accounts.all.enumerated()), id: \.offset) { _, usage in
          if let account = usage.account, UsageAccounts.reports(account) || account.needsSignIn {
            Section {
              UsageAccountRows(usage: usage)
            } header: {
              UsageProviderHeader(
                provider: usage.providerId, label: account.label ?? usage.providerId.map(ProviderName.of) ?? "Account",
                account: account.accountName)
            }
            .listRowBackground(Palette.panel)
          }
        }

        if accounts.loading && accounts.all.isEmpty {
          GhostSections(
            label: "Reading account limits",
            sections: [GhostSection("Limits", [.meter, .meter, .meter]), GhostSection("Spend", [.meter, .meter])])
        } else if accounts.reported.isEmpty && accounts.signedOut.isEmpty {
          Text("Visor can't read this account's limits right now.").foregroundStyle(Palette.muted)
            .listRowBackground(Palette.panel)
        }
      }
      .scrollContentBackground(.hidden)
      .pinnedBar(.bottom) {
        if let openPage {
          Button(action: openPage) { Text("Open Usage").frame(maxWidth: .infinity) }
            .glassButton(prominent: true)
            .controlSize(.large)
        }
      }
      .navigationTitle("Account limits")
      .inlineBarTitle()
      .toolbar {
        ToolbarItem(placement: .barClose) { Button("Close", systemImage: "xmark") { dismiss() } }

        if let refresh = accounts.refresh {
          ToolbarItem(placement: .topBarTrailing) {
            Button("Refresh usage", systemImage: "arrow.clockwise") { Task { await refresh() } }
              .disabled(accounts.busy)
          }
        }
      }
    }
    .drawer()
  }
}
