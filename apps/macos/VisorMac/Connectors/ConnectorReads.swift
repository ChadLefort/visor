import SwiftUI
import VisorKit

extension EnvironmentValues {
  // oxlint-disable-next-line visor/comments -- the wall frame belongs to this Mac's own Visor, not the one being viewed
  /// Whose connectors a view shows, when it isn't the Visor on screen.
  @Entry var connectorStore: QueryStore?
}

extension AppModel {
  func read(_ connector: Connector, in store: QueryStore? = nil) -> Cached<Connector.Settings> {
    (store ?? queries)[ConnectorService.settings(connector)]
  }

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
  @Environment(\.connectorStore) private var store
  let connector: Connector

  var body: some View {
    let read = app.read(connector, in: store)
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
