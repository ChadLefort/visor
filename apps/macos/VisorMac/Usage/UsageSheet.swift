import SwiftUI
import VisorKit

struct UsageSheet: View {
  @Environment(\.dismiss) private var dismiss
  @Environment(AppModel.self) private var app: AppModel?
  @State private var logins = ModelLogins()
  let usage: ProviderUsage?

  var body: some View {
    PopoverPanel(width: PopoverWidth.rich) {
      heading

      if let usage {
        UsageLimitRows(usage: usage).padding(.horizontal, Space.md).padding(.bottom, Space.sm)

        if let account = usage.account, account.needsSignIn, let provider = usage.providerId {
          PopoverSeparator()
          PopoverRow("Sign in again") {
            guard let app else { return }

            Task { await logins.signInAgain(provider, account, in: app) }
          } lead: {
            Image(systemName: "person.badge.key").foregroundStyle(Palette.muted)
          }
          .disabled(app == nil || logins.starting)
        }
      } else {
        PopoverNote(UsageReadingWords.shared.unread)
      }
    }
    .onExitCommand { dismiss() }
    .sheet(item: $logins.chosen, onDismiss: loginClosed) { provider in
      ModelLoginSheet(logins: logins, provider: provider)
    }
  }

  private var heading: some View {
    HStack(spacing: Space.xs) {
      if let provider = usage?.providerId { ProviderMark(provider: provider, size: 18) }

      Text(usage?.account?.label ?? usage?.providerId.map(ProviderName.of) ?? "Account limits")
        .font(.system(size: 16, weight: .semibold))
        .foregroundStyle(Palette.text)
        .accessibilityAddTraits(.isHeader)

      if let name = usage?.account?.accountName {
        Text(name).font(.system(size: 13)).foregroundStyle(Palette.muted).lineLimit(1).truncationMode(.middle)
      }
    }
    .padding(.horizontal, Space.md)
    .padding(.top, Space.md)
    .padding(.bottom, Space.sm)
  }

  private func loginClosed() {
    guard let app else { return }

    Task { await logins.dismissed(app) }
  }
}
