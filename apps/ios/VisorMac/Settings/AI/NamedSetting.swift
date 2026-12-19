import Foundation
import VisorKit

extension SettingsStore {
  func save(_ client: VisorClient?, named key: String, _ value: JSONValue?) async {
    guard let client, let snapshot = read.value else { return }

    var settings = snapshot.settings

    settings[key] = value
    failure = nil

    do {
      read.set(try await client.save(settings, at: snapshot.revision))
    } catch {
      failure = error.localizedDescription
      await load(client)
    }
  }

  func names(_ key: String) -> [String] { saved[key]?.array?.compactMap(\.string) ?? [] }
}
