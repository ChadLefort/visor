import Foundation
import Observation
import VisorKit

@Observable
final class PickerModels {
  struct Provider: Identifiable {
    let name: String
    let models: [ModelOption]
    let matching: [ModelOption]
    let narrowed: Bool
    let shownCount: Int

    var id: String { name }

    var summary: String { "\(shownCount) of \(models.count) shown" }

    var rule: String {
      narrowed
        ? "New models from \(name) stay hidden until you turn them on."
        : "Every model, including ones \(name) adds later."
    }
  }

  static let note =
    "A chat's current model always stays in its list. Star a model to keep it at the top of the pickers."

  let visibility = Resource<ModelVisibility>()
  var filter = ""

  var providers: [Provider]? {
    guard let shown = visibility.value else { return nil }

    return shown.models.byProvider.compactMap { group in
      let matching = group.models.filter { ModelSearch.matches($0, words: filter) }

      guard !matching.isEmpty else { return nil }

      return Provider(
        name: group.provider, models: group.models, matching: matching, narrowed: shown.chosen[group.provider] != nil,
        shownCount: group.models.filter(shown.shows).count)
    }
  }

  var empty: String {
    filter.trimmingCharacters(in: .whitespaces).isEmpty
      ? "Sign in to a provider to see its models." : "Nothing matches “\(filter)”."
  }

  func load(_ client: VisorClient?) async { await visibility.load(client) { try await $0.modelVisibility() } }

  func shows(_ model: ModelOption) -> Bool { visibility.value?.shows(model) ?? true }

  func narrow(_ provider: Provider, _ only: Bool, app: AppModel) {
    choose(only ? provider.models.map(\.id) : nil, of: provider.name, app: app)
  }

  func show(_ model: ModelOption, _ on: Bool, app: AppModel) {
    guard let shown = visibility.value else { return }

    choose(shown.toggling(model.id, of: model.provider, on), of: model.provider, app: app)
  }

  func star(_ model: ModelOption, app: AppModel) {
    let on = !app.catalog.favorites.contains(ModelReference(model))

    Task {
      _ = await app.attempt("Couldn't change your favorite models") { _ in try await app.catalog.star(model, on) }
    }
  }

  private func choose(_ chosen: [String]?, of provider: String, app: AppModel) {
    Task {
      guard
        let next = await app.attempt(
          "Couldn't change which \(provider) models show", { try await $0.showModels(chosen, of: provider) })
      else { return }

      visibility.set(next)
      await app.catalog.load()
    }
  }
}
