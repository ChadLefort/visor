import SwiftUI
import VisorKit

struct UsageSheet: View {
  @Environment(\.dismiss) private var dismiss
  @Environment(AppModel.self) private var app: AppModel?
  @State private var logins = ModelLogins()
  let accounts: UsageAccounts
  var openPage: (() -> Void)?

  init(usage: ProviderUsage?) { accounts = UsageAccounts(usage: usage) }

  init(_ app: AppModel, openPage: (() -> Void)? = nil) {
    accounts = UsageAccounts(app)
    self.openPage = openPage
  }

  var body: some View {
    let reported = accounts.reported
    let signedOut = accounts.signedOut

    PopoverPanel(width: PopoverWidth.rich) {
      ForEach(Array(reported.enumerated()), id: \.offset) { index, entry in
        if index > 0 { PopoverSeparator() }
        limits(entry.0, entry.1, first: index == 0)
      }

      if !signedOut.isEmpty {
        if !reported.isEmpty { PopoverSeparator() }

        ForEach(Array(signedOut.enumerated()), id: \.offset) { _, entry in signInAgain(entry.0, entry.1, entry.2) }
      }

      if accounts.loading {
        PopoverHeading("Account limits")

        ForEach(0..<2, id: \.self) { index in
          PopoverMeter(label: "Weekly limit", value: "50%", fraction: 0.5, tint: Palette.border, reset: "Resets Monday")
            .ghostRow(index, label: "Loading the limits")
        }
      } else if reported.isEmpty && signedOut.isEmpty {
        PopoverHeading("Account limits")
        PopoverNote("Visor can't read this account's limits right now.")
      }

      if let refresh = accounts.refresh {
        PopoverSeparator()
        PopoverRow("Refresh usage") {
          Task { await refresh() }
        } lead: {
          Image(systemName: "arrow.clockwise").foregroundStyle(Palette.muted)
        }
        .disabled(accounts.busy)
      }

      if let openPage {
        PopoverRow("Open Usage", action: openPage) {
          Image(systemName: "gauge.with.dots.needle.67percent").foregroundStyle(Palette.muted)
        }
      }
    }
    .onExitCommand { dismiss() }
    .sheet(item: $logins.chosen, onDismiss: loginClosed) { provider in
      ModelLoginSheet(logins: logins, provider: provider)
    }
  }

  private func loginClosed() {
    guard let app else { return }

    Task { await logins.dismissed(app) }
  }

  private func signInAgain(_ usage: ProviderUsage, _ account: ProviderUsage.Account, _ provider: String) -> some View {
    PopoverRow("Sign in again", detail: "\(name(usage, account)) stopped reporting its usage") {
      guard let app else { return }

      Task { await logins.signInAgain(provider, account, in: app) }
    } lead: {
      if let provider = usage.providerId {
        ProviderMark(provider: provider, size: 16)
      } else {
        Image(systemName: "person.badge.key").foregroundStyle(Palette.muted)
      }
    }
    .disabled(app == nil || logins.starting)
  }

  private static func resets(_ text: String) -> String {
    text.hasPrefix("↻ ") ? "Resets \(text.dropFirst(2))" : text
  }

  private func name(_ usage: ProviderUsage, _ account: ProviderUsage.Account) -> String {
    account.label ?? usage.providerId?.capitalized ?? "Account"
  }

  @ViewBuilder private func limits(_ usage: ProviderUsage, _ account: ProviderUsage.Account, first: Bool) -> some View {
    if first {
      PopoverHeading("Account limits", note: name(usage, account))
    } else {
      PopoverHeading(name(usage, account))
    }

    ForEach(account.limits ?? []) { limit in
      let notes = [limit.resetText.map(Self.resets), limit.amountLabel].compactMap { $0 }

      PopoverMeter(
        label: limit.label, value: limit.percentage.map(UsagePercent.text) ?? "Not reported",
        fraction: (limit.percentage ?? 0) / 100, tint: RingChip.usage(limit.percentage),
        reset: notes.isEmpty ? nil : notes.joined(separator: " · "))
    }

    ForEach(Array((account.readings ?? []).enumerated()), id: \.offset) { _, reading in
      HStack(alignment: .firstTextBaseline) {
        Text(reading.label).font(.system(size: 14)).foregroundStyle(Palette.text)
        Spacer(minLength: Space.xs)
        Text(reading.valueLabel).font(.mono(13, weight: .semibold)).foregroundStyle(Palette.muted)
      }
      .padding(.horizontal, Space.sm)
      .frame(minHeight: 40)
    }
  }
}
