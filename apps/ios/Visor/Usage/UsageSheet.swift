import SwiftUI
import VisorKit

struct UsageSheet: View {
  @Environment(\.dismiss) private var dismiss
  @Environment(AppModel.self) private var app: AppModel?
  @State private var logins = ModelLogins()
  let accounts: [ProviderUsage]
  let busy: Bool
  let refresh: (() async -> Void)?

  init(usage: ProviderUsage?) {
    accounts = usage.map { [$0] } ?? []
    busy = false
    refresh = nil
  }

  init(all: [ProviderUsage], busy: Bool, refresh: @escaping () async -> Void) {
    accounts = all.filter { $0.answered || $0.account?.needsSignIn == true }
    self.busy = busy
    self.refresh = refresh
  }

  var body: some View {
    NavigationStack {
      List {
        ForEach(Array(accounts.enumerated()), id: \.offset) { _, usage in
          if let account = usage.account, Self.reports(account) {
            section(usage, account)
          } else if let account = usage.account, account.needsSignIn, let provider = usage.providerId {
            signInAgain(provider, account)
          }
        }

        if !accounts.contains(where: { usage in
          usage.account.map { Self.reports($0) || ($0.needsSignIn && usage.providerId != nil) } ?? false
        }) {
          Text("Visor can't read this account's limits right now.").foregroundStyle(Palette.muted)
            .listRowBackground(Palette.panel)
        }
      }
      .scrollContentBackground(.hidden)
      .navigationTitle("Account limits")
      .navigationBarTitleDisplayMode(.inline)
      .toolbar {
        ToolbarItem(placement: .topBarLeading) { Button("Close", systemImage: "xmark") { dismiss() } }

        if let refresh {
          ToolbarItem(placement: .topBarTrailing) {
            Button("Refresh usage", systemImage: "arrow.clockwise") { Task { await refresh() } }.disabled(busy)
          }
        }
      }
    }
    .presentationDetents([.medium, .large])
    .sheet(item: $logins.chosen, onDismiss: loginClosed) { provider in
      ModelLoginSheet(logins: logins, provider: provider)
    }
  }

  private static func reports(_ account: ProviderUsage.Account) -> Bool {
    !(account.limits ?? []).isEmpty || !(account.readings ?? []).isEmpty
  }

  private func loginClosed() {
    guard let app else { return }

    Task { await logins.dismissed(app) }
  }

  private func signInAgain(_ provider: String, _ account: ProviderUsage.Account) -> some View {
    Section {
      Text("Sign in again to read this account's usage.").foregroundStyle(Palette.muted)
      Button("Sign in", systemImage: "person.badge.key") { Task { await signIn(provider, account) } }
        .disabled(app == nil || logins.starting)
    } header: {
      HStack(spacing: 6) {
        ProviderMark(provider: provider, size: 13)
        Text(account.label ?? provider.capitalized)
      }
    }
    .listRowBackground(Palette.panel)
  }

  private func signIn(_ id: String, _ account: ProviderUsage.Account) async {
    guard let app else { return }

    await logins.load(app)

    if let problem = logins.status.problem {
      app.failure = problem

      return
    }

    guard let provider = logins.status.value?.shown.first(where: { $0.id == id }), provider.canSignIn else {
      app.failure = "Visor can't sign in to \(account.label ?? id) from here. Sign in to it on the Mac."

      return
    }

    await logins.start(provider, provider.method, app)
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
