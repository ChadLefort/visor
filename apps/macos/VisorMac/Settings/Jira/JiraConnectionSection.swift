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
            connectionRows(connection)

            if let error = connection.error, !error.isEmpty {
              JiraSettingsNotice(text: error)
                .padding(.top, Space.xxs)
            }
          } else {
            Text(Sentences.shared.jiraDisconnected.title)
              .font(.desk(.row, weight: .medium))
              .foregroundStyle(Palette.muted)
          }

          JiraLoginFields(connection: connection)
            .padding(.top, Space.sm)
        } else {
          loadingRows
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
  private func connectionRows(_ connection: JiraConnection) -> some View {
    HStack(alignment: .center, spacing: Space.sm) {
      Text("Site")
        .font(.desk(.row, weight: .medium))
        .foregroundStyle(Palette.text)
        .frame(width: Self.labelWidth, alignment: .leading)

      Text(connection.host ?? "Not set")
        .font(.mono(.body))
        .foregroundStyle(Palette.text)
        .textSelection(.enabled)

      Spacer(minLength: 0)
    }
    .frame(minHeight: 28)

    HStack(alignment: .center, spacing: Space.sm) {
      Text("Account")
        .font(.desk(.row, weight: .medium))
        .foregroundStyle(Palette.text)
        .frame(width: Self.labelWidth, alignment: .leading)

      if let account = connection.account {
        HStack(spacing: Space.sm) {
          PersonPhoto(name: account.name, photo: account.avatar, source: .jira, size: 36)

          VStack(alignment: .leading, spacing: 2) {
            Text(account.name)
              .font(.desk(.row, weight: .semibold))
              .foregroundStyle(Palette.text)

            if let email = account.email, !email.isEmpty {
              Text(email)
                .font(.desk(.body))
                .foregroundStyle(Palette.muted)
                .textSelection(.enabled)
            }
          }
        }
      }

      Spacer(minLength: Space.sm)

      HStack(spacing: 6) {
        Circle()
          .fill(connection.connected ? Palette.green : Palette.dim)
          .frame(width: 8, height: 8)
        Text(connection.text)
          .font(.desk(.row, weight: .medium))
          .foregroundStyle(
            connection.connected ? Palette.green.mix(with: Palette.text, by: 0.3) : Palette.muted
          )
      }
    }
    .frame(minHeight: 36)
  }

  @ViewBuilder
  private var loadingRows: some View {
    HStack(alignment: .center, spacing: Space.sm) {
      Text("Site")
        .font(.desk(.row, weight: .medium))
        .foregroundStyle(Palette.text)
        .frame(width: Self.labelWidth, alignment: .leading)

      Text("jira.aperture.example")
        .font(.mono(.body))
        .ghost(0, label: "Loading the Jira connection")

      Spacer(minLength: 0)
    }
    .frame(minHeight: 28)

    HStack(alignment: .center, spacing: Space.sm) {
      Text("Account")
        .font(.desk(.row, weight: .medium))
        .foregroundStyle(Palette.text)
        .frame(width: Self.labelWidth, alignment: .leading)

      HStack(spacing: Space.sm) {
        Circle()
          .fill(Palette.border)
          .frame(width: 36, height: 36)
          .ghost(1)

        VStack(alignment: .leading, spacing: 2) {
          Text("Chell Johnson")
            .font(.desk(.row, weight: .semibold))
            .ghost(1)
          Text("chell@aperture.example")
            .font(.desk(.body))
            .ghost(2)
        }
      }

      Spacer(minLength: Space.sm)

      HStack(spacing: 6) {
        Circle()
          .fill(Palette.dim)
          .frame(width: 8, height: 8)
          .ghost(2)
        Text("Connected")
          .font(.desk(.row, weight: .medium))
          .ghost(2)
      }
    }
    .frame(minHeight: 36)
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
        .font(.desk(.row))
        .foregroundStyle(Palette.text)
        .fixedSize(horizontal: false, vertical: true)

      Spacer(minLength: Space.xs)

      if let actionTitle, let action {
        Button(actionTitle, action: action)
          .font(.desk(.body, weight: .medium))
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
