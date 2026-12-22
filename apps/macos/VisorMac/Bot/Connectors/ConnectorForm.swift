import Observation
import VisorKit

@Observable
final class ConnectorForm: Identifiable {
  let connector: Connector
  let read = Resource<Connector.Settings>()
  var draft: Connector.Draft?
  private(set) var busy = false

  init(_ connector: Connector) { self.connector = connector }

  var id: Connector { connector }
  var changes: Int { read.value.flatMap { saved in draft.map { connector.changes($0, from: saved) } } ?? 0 }

  func reset() { draft = read.value.map { Connector.Draft(connector, $0) } }

  func load(_ app: AppModel) async {
    await read.load(app.client) {
      let answer = try await $0.settings(of: connector)

      if changes == 0 { draft = Connector.Draft(connector, answer) }

      return answer
    }
  }

  func save(_ app: AppModel) async -> Bool {
    guard let draft else { return false }

    busy = true
    defer { busy = false }

    guard
      let answer = await app.attempt(
        "Couldn't save \(connector.name)", { try await $0.save(connector, connector.update(draft)) })
    else { return false }

    read.set(answer)
    reset()

    switch connector {
    case .beszel: await app.homeSources.loadServers()
    case .discord, .homeAssistant: await app.refresh()
    case .google, .immich, .vault: break
    }

    return true
  }
}
