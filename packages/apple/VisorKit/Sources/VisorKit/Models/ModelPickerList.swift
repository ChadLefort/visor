import Foundation

public struct ModelPickerSection: Sendable, Hashable, Identifiable {
  public let id: String
  public let title: String
  public let models: [ModelOption]

  public init(id: String, title: String, models: [ModelOption]) {
    self.id = id
    self.title = title
    self.models = models
  }
}

public struct ModelPickerList: Sendable {
  public let models: [ModelOption]
  public let hiddenReference: ModelReference?
  public let providers: [String]
  public let filtered: [ModelOption]
  public let sections: [ModelPickerSection]

  public init(
    models: [ModelOption],
    hidden: [ModelOption] = [],
    selected: ModelReference? = nil,
    favorites: Set<ModelReference> = [],
    query: String = "",
    favoritesOnly: Bool = false,
    provider: String? = nil
  ) {
    let hiddenCurrent: ModelOption? =
      if let selected, !models.contains(where: { ModelReference($0) == selected }) {
        hidden.first { ModelReference($0) == selected }
      } else {
        nil
      }

    let combined = hiddenCurrent.map { models + [$0] } ?? models

    self.models = combined
    hiddenReference = hiddenCurrent.map(ModelReference.init)
    providers = Array(Set(combined.map(\.provider))).sorted {
      $0.localizedStandardCompare($1) == .orderedAscending
    }
    filtered = Self.filter(
      combined, favorites: favorites, query: query, favoritesOnly: favoritesOnly, provider: provider)
    sections = Self.group(filtered, favorites: favorites)
  }

  public func distinction(for model: ModelOption) -> String? {
    let target = ModelReference(model)
    let mark = ProviderMarkRule.image(for: model.provider)

    guard
      let twin = models.first(where: { option in
        option.name == model.name && ModelReference(option) != target
          && ProviderMarkRule.image(for: option.provider) == mark
      })
    else { return nil }

    return twin.provider == model.provider ? model.id : model.provider
  }

  public static func filter(
    _ models: [ModelOption],
    favorites: Set<ModelReference>,
    query: String,
    favoritesOnly: Bool = false,
    provider: String? = nil
  ) -> [ModelOption] {
    models
      .filter { model in
        if favoritesOnly, !favorites.contains(ModelReference(model)) { return false }

        if let provider, !provider.isEmpty, model.provider != provider { return false }

        return ModelSearch.matches(model, words: query)
      }
      .sorted { first, second in
        let firstFav = favorites.contains(ModelReference(first))
        let secondFav = favorites.contains(ModelReference(second))

        if firstFav != secondFav { return firstFav }

        if first.provider != second.provider {
          return first.provider.localizedStandardCompare(second.provider) == .orderedAscending
        }

        if first.name != second.name {
          return first.name.localizedStandardCompare(second.name) == .orderedAscending
        }

        return first.id.localizedStandardCompare(second.id) == .orderedAscending
      }
  }

  public static func group(_ models: [ModelOption], favorites: Set<ModelReference>) -> [ModelPickerSection] {
    var sections: [ModelPickerSection] = []
    let pinned = models.filter { favorites.contains(ModelReference($0)) }

    if !pinned.isEmpty {
      sections.append(ModelPickerSection(id: "favorites", title: "Favorites", models: pinned))
    }

    var byProvider: [String: [ModelOption]] = [:]
    var order: [String] = []

    for model in models where !favorites.contains(ModelReference(model)) {
      if byProvider[model.provider] == nil { order.append(model.provider) }

      byProvider[model.provider, default: []].append(model)
    }

    for provider in order {
      sections.append(
        ModelPickerSection(
          id: "provider:\(provider)", title: ProviderName.of(provider), models: byProvider[provider] ?? []))
    }

    return sections
  }
}

public enum ProviderName {
  /// A provider Visor has no name for goes by its id.
  public static func of(_ id: String) -> String { Contract.shared.providerNames[id] ?? id }
}

public struct ProviderMarkRule: Decodable, Sendable {
  public let pattern: String
  public let name: String

  public static func image(for provider: String) -> String? {
    Contract.shared.providerMarks.first { provider.range(of: $0.pattern, options: .regularExpression) != nil }
      .map { "Provider-\($0.name)" }
  }
}
