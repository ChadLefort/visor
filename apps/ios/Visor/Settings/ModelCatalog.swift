import Foundation
import Observation
import VisorKit

@Observable
final class ModelCatalog {
  private(set) var models: [ModelOption] = []
  private(set) var defaultModel: ModelOption?
  private(set) var favorites: Set<ModelReference> = []
  private(set) var problem: String?
  private(set) var loading = false
  private(set) var usage = Resource<[ProviderUsage]>()
  @ObservationIgnored private var client: VisorClient?

  func attach(_ client: VisorClient?) {
    self.client = client
    models = []
    defaultModel = nil
    favorites = []
    problem = nil
    usage = Resource()
  }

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
    favorites = Set(choice.favorites)
  }

  func star(_ model: ModelOption, _ favorite: Bool) async throws {
    guard let client else { return }

    let reference = ModelReference(model)
    let before = favorites

    if favorite { favorites.insert(reference) } else { favorites.remove(reference) }

    do {
      favorites = Set(try await client.favor(reference, favorite))
    } catch {
      favorites = before

      throw error
    }
  }

  func loadUsage() async { await usage.load(client) { try await $0.usage() } }
}
