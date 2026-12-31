import SwiftUI
import VisorKit

struct JiraConnectionSection: View {
  let connection: JiraConnection?
  let problem: String?
  let onRetry: () -> Void

  private static let labelWidth: CGFloat = 128

  var body: some View {
    Section {
      VStack(alignment: .leading, spacing: Space.sm) {
        if let problem, connection == nil {
          JiraSettingsNotice(text: problem, isError: true, actionTitle: "Try again", action: onRetry)
        } else if let connection {
          if connection.loggedIn {
            rows(
              site: connection.host ?? "Not set", name: connection.account?.name, email: connection.account?.email,
              status: connection.text, connected: connection.connected
            ) {
              if let account = connection.account {
                PersonPhoto(name: account.name, photo: account.avatar, source: .jira, size: 36)
              }
            }

            if let error = connection.error, !error.isEmpty {
              JiraSettingsNotice(text: error)
                .padding(.top, Space.xxs)
            }
          } else {
            Text(Sentences.shared.jiraDisconnected.title)
              .font(.desk(.body, weight: .medium))
              .foregroundStyle(Palette.muted)
          }

          JiraLoginFields(connection: connection)
            .padding(.top, Space.sm)
        } else {
          VStack(alignment: .leading, spacing: Space.sm) {
            rows(
              site: "jira.aperture.example", name: "Chell Johnson", email: "chell@aperture.example",
              status: "Connected", connected: false, selectable: false
            ) {
              AvatarBone(size: 36)
            }
          }
          .ghost(0, label: "Loading the Jira connection")
        }
      }
      .padding(.vertical, Space.xxs)
      .settingsSpan()
      .settingsRowHeight(0)
    } header: {
      HStack(spacing: Space.xs) {
        BrandMark.jira.image
          .renderingMode(.template)
          .resizable()
          .scaledToFit()
          .frame(width: 17, height: 17)
          .foregroundStyle(Palette.blue)
          .accessibilityHidden(true)
        Text("Connection")
      }
    }
  }

  @ViewBuilder
  private func rows(
    site: String, name: String?, email: String?, status: String, connected: Bool, selectable: Bool = true,
    @ViewBuilder avatar: () -> some View
  ) -> some View {
    HStack(alignment: .center, spacing: Space.sm) {
      label("Site")

      Text(site)
        .font(.mono(.note))
        .foregroundStyle(Palette.text)
        .selectable(selectable)

      Spacer(minLength: 0)
    }
    .frame(minHeight: 28)

    HStack(alignment: .center, spacing: Space.sm) {
      label("Account")

      if let name {
        HStack(spacing: Space.sm) {
          avatar()

          VStack(alignment: .leading, spacing: 2) {
            Text(name)
              .font(.desk(.body, weight: .semibold))
              .foregroundStyle(Palette.text)

            if let email, !email.isEmpty {
              Text(email)
                .font(.desk(.note))
                .foregroundStyle(Palette.muted)
                .selectable(selectable)
            }
          }
        }
      }

      Spacer(minLength: Space.sm)

      HStack(spacing: 6) {
        Circle()
          .fill(connected ? Palette.green : Palette.dim)
          .frame(width: 8, height: 8)
        Text(status)
          .font(.desk(.body, weight: .medium))
          .foregroundStyle(connected ? Palette.green.mix(with: Palette.text, by: 0.3) : Palette.muted)
      }
    }
    .frame(minHeight: 36)
  }

  private func label(_ text: String) -> some View {
    Text(text)
      .font(.desk(.body, weight: .medium))
      .foregroundStyle(Palette.text)
      .frame(width: Self.labelWidth, alignment: .leading)
  }
}

extension View {
  @ViewBuilder
  fileprivate func selectable(_ on: Bool) -> some View {
    if on { textSelection(.enabled) } else { self }
  }
}

struct JiraSettingsNotice: View {
  let text: String
  var isError = false
  var actionTitle: String?
  var action: (() -> Void)?
  var onDismiss: (() -> Void)?

  var body: some View {
    let tint = isError ? Palette.red : Palette.yellow

    HStack(alignment: .center, spacing: Space.sm) {
      Image(systemName: "exclamationmark.triangle.fill")
        .font(.system(size: 13))
        .foregroundStyle(tint)

      Text(text)
        .font(.desk(.body))
        .foregroundStyle(Palette.text)
        .fixedSize(horizontal: false, vertical: true)

      Spacer(minLength: Space.xs)

      if let actionTitle, let action {
        Button(actionTitle, action: action)
          .font(.desk(.note, weight: .medium))
          .foregroundStyle(Palette.accent)
          .buttonStyle(.plain)
          .pointerStyle(.link)
      }

      if let onDismiss {
        Button("Dismiss", systemImage: "xmark", action: onDismiss)
          .labelStyle(.iconOnly)
          .font(.system(size: 11, weight: .semibold))
          .frame(width: 22, height: 22)
          .buttonStyle(QuietButtonStyle())
          .hint("Dismiss")
      }
    }
    .padding(.horizontal, Space.md)
    .padding(.vertical, 10)
    .frame(maxWidth: .infinity, alignment: .leading)
    .background(tint.opacity(0.11), in: .rect(cornerRadius: 10))
    .overlay(RoundedRectangle(cornerRadius: 10).strokeBorder(tint.opacity(0.32), lineWidth: 1))
  }
}
