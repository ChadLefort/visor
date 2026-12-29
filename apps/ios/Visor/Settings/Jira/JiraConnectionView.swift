import SwiftUI
import VisorKit

struct JiraConnectionView: View {
  @Environment(AppModel.self) private var app

  private var connection: Cached<JiraConnection> { app.queries[JiraService.connection] }

  var body: some View {
    SettingsList { JiraConnectionSections() }
      .pageTitle("Jira")
      .task { await connection.load() }
      .ringRefreshable { await connection.refresh() }
  }
}

struct JiraConnectionSections: View {
  @Environment(AppModel.self) private var app

  private var read: Cached<JiraConnection> { app.queries[JiraService.connection] }

  var body: some View {
    Section {
      if let connection = read.value {
        if connection.loggedIn { rows(connection) } else { status(connection) }
      } else if let problem = read.problem {
        VStack(alignment: .leading, spacing: 6) {
          Text(problem).font(.footnote).foregroundStyle(Palette.red)
          Button("Try again") { Task { await read.refresh() } }
        }
      } else {
        GhostRows(label: "Checking Jira connection", count: 2)
      }
    } header: {
      Label("Connection", mark: .jira)
    }
    .listRowBackground(Palette.panel)

    if let connection = read.value { JiraLoginFields(connection: connection) }
  }

  @ViewBuilder
  private func rows(_ connection: JiraConnection) -> some View {
    if let host = connection.host {
      LabeledContent("Site") {
        Text(host).font(.mono(14)).foregroundStyle(Palette.text)
      }
    }

    if let account = connection.account {
      HStack(spacing: 12) {
        PersonPhoto(name: account.name, photo: account.avatar, source: .jira, size: 32)
        VStack(alignment: .leading, spacing: 2) {
          Text(account.name).foregroundStyle(Palette.text)
          if let email = account.email {
            Text(email).font(.footnote).foregroundStyle(Palette.muted)
          }
        }
      }
    }

    status(connection)

    if let error = connection.error {
      Text(error).font(.footnote).foregroundStyle(Palette.red)
    }
  }

  private func status(_ connection: JiraConnection) -> some View {
    let tint = connection.connected ? Palette.green : connection.loggedIn ? Palette.red : Palette.muted

    return HStack(spacing: 8) {
      Circle().fill(tint).frame(width: 8, height: 8)
      Text(connection.text).foregroundStyle(tint)
    }
  }
}
