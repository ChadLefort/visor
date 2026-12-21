import Foundation
import VisorKit

extension SettingsStore {
  func save(_ queries: QueryStore, named key: String, _ value: JSONValue?) async {
    failure = nil

    do {
      _ = try await queries.mutate(SettingsService.change([key: value]))
    } catch {
      failure = error.localizedDescription
    }
  }

  func names(_ key: String) -> [String] { saved[key]?.array?.compactMap(\.string) ?? [] }
}
