import SwiftUI
import VisorKit

extension AppModel {
  func read(_ connector: Connector) -> Cached<Connector.Settings> { queries[ConnectorService.settings(connector)] }

  func problems(_ connectors: [Connector]) -> [Connector] { connectors.filter { read($0).value?.problem != nil } }
}

extension View {
  func readsConnectors(_ connectors: [Connector]) -> some View {
    background { ForEach(connectors) { ConnectorRead(connector: $0) } }
  }
}

private struct ConnectorRead: View {
  @Environment(AppModel.self) private var app
  @Environment(\.windowVisibility) private var window
  let connector: Connector

  var body: some View {
    let read = app.read(connector)
    let connecting = read.value?.connection.state == .connecting

    Color.clear
      .task(id: ObjectIdentifier(read)) { await read.watch(seen: window.seen) }
      .task(id: connecting) {
        guard connecting else { return }

        await read.poll(
          every: ConnectorService.connectingPoll, while: read.value?.connection.state == .connecting,
          seen: window.seen)
      }
  }
}
