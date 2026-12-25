import Foundation
import Observation
import VisorKit

@Observable
final class ModelCatalog {
  private struct Snapshot {
    let models: [ModelOption]
    let hidden: [ModelOption]
    let defaultModel: ModelOption?
    let favorites: Set<ModelReference>
    let runnable: Set<String>?
    let usage: [ProviderUsage]?
  }

  private(set) var models: [ModelOption] = []
  private(set) var hidden: [ModelOption] = []
  private(set) var defaultModel: ModelOption?
  private(set) var favorites: Set<ModelReference> = []
  private(set) var runnable: Set<String>?
  private(set) var problem: String?
  var signedOut: Bool { runnable?.isEmpty == true }
  var whyEmpty: String {
    let words = Sentences.shared

    return problem
      ?? (signedOut ? "\(words.noModelAccount) \(words.providerSignIn)" : "Visor didn't list any models.")
  }
  private(set) var loading = false
  private(set) var usage = Resource<[ProviderUsage]>()
  private(set) var refreshingUsage = false
  @ObservationIgnored private var client: VisorClient?
  @ObservationIgnored private var cache: [URL: Snapshot] = [:]

  func attach(_ client: VisorClient?) {
    if let previous = self.client, previous.server.origin != client?.server.origin,
      !models.isEmpty || usage.value != nil
    {
      cache[previous.server.origin] = Snapshot(
        models: models, hidden: hidden, defaultModel: defaultModel, favorites: favorites,
        runnable: runnable, usage: usage.value)
    }

    self.client = client
    problem = nil
    loading = false

    guard let client else {
      cache = [:]
      models = []
      hidden = []
      defaultModel = nil
      favorites = []
      runnable = nil
      usage = Resource()

      return
    }

    if let cached = cache[client.server.origin] {
      models = cached.models
      hidden = cached.hidden
      defaultModel = cached.defaultModel
      favorites = cached.favorites
      runnable = cached.runnable
      usage = Resource()
      if let cachedUsage = cached.usage { usage.set(cachedUsage) }
    } else {
      models = []
      hidden = []
      defaultModel = nil
      favorites = []
      runnable = nil
      usage = Resource()
    }
  }

  func load() async {
    guard let client, !loading else { return }

    loading = true

    defer { if self.client === client { loading = false } }

    let choice: ModelChoice

    do {
      choice = try await ModelChoice.load(client)
      guard self.client === client else { return }

      problem = nil
    } catch let error as DecodingError {
      if self.client === client {
        problem = "This version of the app can't read Visor's models (\(error.summary))."
      }

      return
    } catch {
      if self.client === client {
        problem = "Couldn't load models: \(error.localizedDescription)"
      }

      return
    }

    models = choice.models
    hidden = choice.hidden
    defaultModel = choice.defaultModel
    favorites = Set(choice.favorites)
    runnable = choice.runnable
  }

  func option(for reference: ModelReference?) -> ModelOption? {
    guard let reference else { return nil }

    return models.first { ModelReference($0) == reference } ?? hidden.first { ModelReference($0) == reference }
  }

  func star(_ model: ModelOption, _ favorite: Bool) async throws {
    guard let client else { return }

    let reference = ModelReference(model)
    let before = favorites

    if favorite { favorites.insert(reference) } else { favorites.remove(reference) }

    do {
      let next = Set(try await client.favor(reference, favorite))

      if self.client === client { favorites = next }
    } catch {
      if self.client === client { favorites = before }

      throw error
    }
  }

  func loadUsage() async { await usage.load(client) { try await $0.usage() } }

  // oxlint-disable-next-line visor/comments -- the server answers usage refresh before provider reads finish
  /// The refresh answers before the provider reads finish, so this asks again until none is loading or a read fails.
  func refreshUsage() async throws {
    guard let client, !refreshingUsage else { return }

    refreshingUsage = true

    defer { refreshingUsage = false }

    usage.set(try await client.refreshUsage())
    await usage.poll(
      client, every: ProviderUsage.loadingPoll,
      while: usage.problem == nil && usage.value?.contains(where: \.loading) == true
    ) { try await $0.usage() }
  }
}
