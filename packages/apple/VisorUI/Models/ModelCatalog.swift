import Foundation
import Observation
import VisorKit

@Observable
final class ModelCatalog {
  private struct Snapshot {
    let choice: ModelChoice?
    let usage: [ProviderUsage]?
  }

  private var choice: ModelChoice?
  var models: [ModelOption] { choice?.models ?? [] }
  var hidden: [ModelOption] { choice?.hidden ?? [] }
  var defaultModel: ModelOption? { choice?.defaultModel }
  var favorites: Set<ModelReference> { choice?.favorites ?? [] }
  var runnable: Set<String>? { choice?.runnable }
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
  @ObservationIgnored private var settling: Task<Void, Never>?

  func attach(_ client: VisorClient?) {
    if let previous = self.client, previous.server.origin != client?.server.origin {
      cache[previous.server.origin] = Snapshot(choice: choice, usage: usage.value)
    }

    settling?.cancel()
    self.client = client
    problem = nil
    loading = false

    if client == nil { cache = [:] }

    let kept = client.flatMap { cache[$0.server.origin] }

    choice = kept?.choice
    usage = Resource()

    if let known = kept?.usage { usage.set(known) }
  }

  func load() async {
    guard let client, !loading else { return }

    loading = true

    defer { if self.client === client { loading = false } }

    do {
      let loaded = try await ModelChoice.load(client)

      guard self.client === client else { return }

      choice = loaded
      problem = nil
    } catch let error as DecodingError {
      if self.client === client {
        problem = "This version of the app can't read Visor's models (\(error.summary))."
      }
    } catch {
      if self.client === client {
        problem = "Couldn't load models: \(error.localizedDescription)"
      }
    }
  }

  func option(for reference: ModelReference?) -> ModelOption? {
    guard let reference else { return nil }

    return models.first { ModelReference($0) == reference } ?? hidden.first { ModelReference($0) == reference }
  }

  func star(_ model: ModelOption, _ favorite: Bool) async throws {
    guard let client else { return }

    let reference = ModelReference(model)
    let before = favorites

    if favorite { choice?.favorites.insert(reference) } else { choice?.favorites.remove(reference) }

    do {
      let next = try await client.favor(reference, favorite)

      if self.client === client { choice?.favorites = next }
    } catch {
      if self.client === client { choice?.favorites = before }

      throw error
    }
  }

  func loadUsage() async {
    await usage.load(client) { try await $0.usage() }
    settling?.cancel()
    settling = refreshingUsage ? nil : Task { await settleUsage() }
  }

  func refreshUsage() async throws {
    guard let client, !refreshingUsage else { return }

    settling?.cancel()
    refreshingUsage = true

    defer { refreshingUsage = false }

    usage.set(try await client.refreshUsage())
    await settleUsage()
  }

  // oxlint-disable-next-line visor/comments -- the server answers before the provider reads finish, so this asks again until none is loading or a read fails
  private func settleUsage() async {
    await usage.poll(
      client, every: ProviderUsage.loadingPoll,
      while: usage.problem == nil && usage.value?.contains(where: \.loading) == true
    ) { try await $0.usage() }
  }
}
