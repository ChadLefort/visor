import Foundation
import Observation
import VisorKit

/// The models the pickers offer and the one new chats start on, and each provider's account limits
/// for Home's usage ring.
@Observable
final class ModelCatalog {
  private(set) var models: [ModelOption] = []
  private(set) var defaultModel: ModelOption?
  /// Why the model list is empty, when reading it failed.
  private(set) var problem: String?
  private(set) var loading = false
  private(set) var usage: [ProviderUsage] = []
  @ObservationIgnored private var client: VisorClient?

  /// Reads from another Visor, or none, forgetting what the last one offered.
  func attach(_ client: VisorClient?) {
    self.client = client
    models = []
    defaultModel = nil
    problem = nil
    usage = []
  }

  /// The limits of the provider new chats start on.
  var defaultUsage: ProviderUsage? {
    usage.first { $0.providerId == defaultModel?.provider } ?? usage.first { $0.primary != nil }
  }

  func load() async {
    guard let client, !loading else { return }

    nonisolated struct Catalog: Decodable { let models: [ModelOption] }
    nonisolated struct Saved: Decodable {
      struct Values: Decodable {
        let provider: String?
        let model: String?
      }

      let settings: Values
    }

    loading = true

    defer { loading = false }

    let catalog: Catalog

    do {
      catalog = try await client.get("/api/models/available", as: Catalog.self)
      problem = nil
    } catch let error as DecodingError {
      problem = "This version of the app can't read Visor's models (\(error.summary))."

      return
    } catch {
      problem = "Couldn't load models: \(error.localizedDescription)"

      return
    }

    models = catalog.models

    let saved = try? await client.get("/api/settings", as: Saved.self)

    defaultModel =
      catalog.models.first { $0.provider == saved?.settings.provider && $0.id == saved?.settings.model }
      ?? catalog.models.first
  }

  func loadUsage() async {
    usage = (try? await client?.get("/api/usage", as: [ProviderUsage].self)) ?? usage
  }
}
