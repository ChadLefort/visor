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
  private(set) var usage = Resource<[ProviderUsage]>()
  @ObservationIgnored private var client: VisorClient?

  /// Reads from another Visor, or none, forgetting what the last one offered.
  func attach(_ client: VisorClient?) {
    self.client = client
    models = []
    defaultModel = nil
    problem = nil
    usage = Resource()
  }

  /// The limits of the provider new chats start on.
  var defaultUsage: ProviderUsage? {
    let usage = usage.value ?? []

    return usage.first { $0.providerId == defaultModel?.provider } ?? usage.first { $0.primary != nil }
  }

  func load() async {
    guard let client, !loading else { return }

    loading = true

    defer { loading = false }

    let choice: ModelChoice

    do {
      choice = try await ModelChoice.load(client)
      problem = nil
    } catch let error as DecodingError {
      problem = "This version of the app can't read Visor's models (\(error.summary))."

      return
    } catch {
      problem = "Couldn't load models: \(error.localizedDescription)"

      return
    }

    models = choice.models
    defaultModel = choice.defaultModel
  }

  func loadUsage() async { await usage.load(client) { try await $0.usage() } }
}
