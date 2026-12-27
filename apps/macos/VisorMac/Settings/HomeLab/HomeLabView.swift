import SwiftUI
import VisorKit

struct HomeLabView: View {
  @State private var opened: Connector?

  var body: some View {
    SettingsList {
      ConnectorProblems(connectors: Connector.homeLab) { opened = $0 }
      Section { ConnectorRows(connectors: Connector.homeLab) { opened = $0 } }.settingsBare()
    }
    .readsConnectors(Connector.homeLab)
    .sheet(item: $opened) { ConnectorSheet(connector: $0) }
  }
}
