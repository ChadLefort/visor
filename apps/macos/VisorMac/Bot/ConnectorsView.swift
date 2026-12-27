import SwiftUI
import VisorKit

struct ConnectorsView: View {
  @Environment(AppModel.self) private var app
  let open: (Connector) -> Void

  var body: some View {
    SettingsList {
      ConnectorProblems(connectors: BotPage.connectors, open: open)

      ForEach(Connector.bot) { group in
        Section { ConnectorRows(title: group.title, connectors: group.connectors, open: open) }.settingsBare()
      }
    }
    .ringRefreshable {
      for connector in BotPage.connectors { await app.read(connector).refresh() }
    }
  }
}
