import SwiftUI
import VisorKit

struct JiraConnectionSection: View {
  let connection: JiraConnection?
  let problem: String?

  var body: some View {
    Section {
      if let problem, connection == nil {
        JiraSettingsNotice(text: problem, isError: true)
      } else if let connection {
        LabeledContent("Site") {
          Text(connection.host ?? "Not set")
            .font(.mono(13))
            .foregroundStyle(Palette.text)
        }

        LabeledContent("Account") {
          accountContent(connection)
        }

        if let error = connection.error, !error.isEmpty {
          JiraSettingsNotice(text: error)
        }
      } else {
        loadingRows
      }
    } header: {
      HStack(spacing: Space.xs) {
        Image("Brand-Jira")
          .renderingMode(.template)
          .resizable()
          .scaledToFit()
          .frame(width: 16, height: 16)
          .foregroundStyle(Palette.text)
        Text("Connection")
      }
    } footer: {
      Text("Change the site and login in the jira CLI.")
    }
  }

  @ViewBuilder
  private func accountContent(_ connection: JiraConnection) -> some View {
    HStack(spacing: Space.md) {
      if let account = connection.account {
        HStack(spacing: Space.sm) {
          PersonPhoto(name: account.name, photo: account.avatar, source: .jira, size: 36)
          VStack(alignment: .leading, spacing: 2) {
            Text(account.name)
              .font(.system(size: 14, weight: .semibold))
              .foregroundStyle(Palette.text)
            if let email = account.email, !email.isEmpty {
              Text(email)
                .font(.system(size: 12.5))
                .foregroundStyle(Palette.dim)
            }
          }
        }
      }

      HStack(spacing: 6) {
        Circle()
          .fill(connection.connected ? Palette.green : Palette.dim)
          .frame(width: 8, height: 8)
        Text(connection.text)
          .font(.system(size: 13, weight: .medium))
          .foregroundStyle(connection.connected ? Palette.green.mix(with: Palette.text, by: 0.3) : Palette.muted)
      }
    }
  }

  @ViewBuilder
  private var loadingRows: some View {
    LabeledContent("Site") {
      Text("jira.aperture.example")
        .font(.mono(13))
        .ghost(label: "Loading the Jira site")
    }
    LabeledContent("Account") {
      Text("Connected")
        .ghost(label: "Loading the Jira account")
    }
  }
}

struct JiraSettingsNotice: View {
  let text: String
  var isError = false
  var actionTitle: String?
  var action: (() -> Void)?

  var body: some View {
    let tint = isError ? Palette.red : Palette.yellow

    HStack(alignment: .center, spacing: Space.sm) {
      Image(systemName: "exclamationmark.triangle.fill")
        .font(.system(size: 13))
        .foregroundStyle(tint)
      Text(text)
        .font(.system(size: 13))
        .foregroundStyle(Palette.text)
        .fixedSize(horizontal: false, vertical: true)
      Spacer(minLength: 0)
      if let actionTitle, let action {
        Button(actionTitle, action: action)
          .buttonStyle(.bordered)
          .controlSize(.small)
      }
    }
    .padding(.horizontal, Space.md)
    .padding(.vertical, Space.sm)
    .background(tint.opacity(0.12), in: .rect(cornerRadius: 10))
    .overlay(RoundedRectangle(cornerRadius: 10).strokeBorder(tint.opacity(0.28), lineWidth: 1))
  }
}
