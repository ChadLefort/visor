import Foundation
import Testing

@testable import VisorKit

struct ModelPickerListTests {
  private func decode(_ json: String) throws -> [ModelOption] {
    try JSONDecoder().decode([ModelOption].self, from: Data(json.utf8))
  }

  private let sampleJSON = """
    [
      {"provider": "openai-codex", "id": "gpt-5.5", "name": "GPT-5.5 Codex", "contextWindow": 400000, "thinkingLevels": ["off", "low", "medium", "high"], "fast": true},
      {"provider": "anthropic", "id": "claude-sonnet-5-5", "name": "Claude Sonnet 5.5", "contextWindow": 1000000, "thinkingLevels": ["off", "medium", "high"]},
      {"provider": "anthropic", "id": "claude-haiku-5-5", "name": "Claude Haiku 5.5", "contextWindow": 200000, "thinkingLevels": ["off", "low"]},
      {"provider": "ollama", "id": "qwen3-30b", "name": "Qwen3 Coder 30B", "contextWindow": 128000, "thinkingLevels": ["off"]}
    ]
    """

  @Test func groupsFavoritesFirstThenProvidersSortedByProviderAndName() throws {
    let models = try decode(sampleJSON)
    let favorites: Set<ModelReference> = [ModelReference(provider: "openai-codex", modelId: "gpt-5.5")]

    let list = ModelPickerList(models: models, favorites: favorites)

    #expect(list.sections.map(\.title) == ["Favorites", "Anthropic", "Ollama"])
    #expect(list.sections[0].models.map(\.id) == ["gpt-5.5"])
    #expect(list.sections[1].models.map(\.id) == ["claude-haiku-5-5", "claude-sonnet-5-5"])
    #expect(list.sections[2].models.map(\.id) == ["qwen3-30b"])
    #expect(list.providers == ["anthropic", "ollama", "openai-codex"])
  }

  @Test func filtersByWordsProviderAndFavoritesOnly() throws {
    let models = try decode(sampleJSON)
    let favorites: Set<ModelReference> = [ModelReference(provider: "anthropic", modelId: "claude-sonnet-5-5")]

    let byWords = ModelPickerList(models: models, favorites: favorites, query: "claude sonnet")
    #expect(byWords.filtered.map(\.id) == ["claude-sonnet-5-5"])

    let byProvider = ModelPickerList(models: models, favorites: favorites, provider: "ollama")
    #expect(byProvider.filtered.map(\.id) == ["qwen3-30b"])

    let onlyFav = ModelPickerList(models: models, favorites: favorites, favoritesOnly: true)
    #expect(onlyFav.filtered.map(\.id) == ["claude-sonnet-5-5"])
  }

  @Test func includesHiddenCurrentModelAndMarksIt() throws {
    let models = try decode(sampleJSON)
    let hidden = try decode(
      """
      [{"provider": "anthropic", "id": "claude-opus-5-5", "name": "Claude Opus 5.5", "contextWindow": 1000000, "thinkingLevels": ["off", "high"]}]
      """)
    let selected = ModelReference(provider: "anthropic", modelId: "claude-opus-5-5")

    let list = ModelPickerList(models: models, hidden: hidden, selected: selected)

    #expect(list.hiddenReference == selected)
    #expect(list.models.contains { ModelReference($0) == selected })
    #expect(
      list.sections.first { $0.title == "Anthropic" }?.models.map(\.id) == [
        "claude-haiku-5-5", "claude-opus-5-5", "claude-sonnet-5-5",
      ])
  }

  @Test func distinguishesTwinNamesSharingProviderIconOnly() throws {
    let models = try decode(
      """
      [
        {"provider": "openai", "id": "gpt-5.5", "name": "GPT-5.5", "contextWindow": 400000, "thinkingLevels": ["off"]},
        {"provider": "openai-codex", "id": "gpt-5.5", "name": "GPT-5.5", "contextWindow": 400000, "thinkingLevels": ["off"]},
        {"provider": "anthropic", "id": "claude-opus-5-5", "name": "Claude Opus 5.5", "contextWindow": 1000000, "thinkingLevels": ["off", "high"]},
        {"provider": "claude-code", "id": "claude-opus-5-5", "name": "Claude Opus 5.5", "contextWindow": 1000000, "thinkingLevels": ["off", "high"]}
      ]
      """)

    let list = ModelPickerList(models: models)

    #expect(list.distinction(for: models[0]) == "openai")
    #expect(list.distinction(for: models[1]) == "openai-codex")
    #expect(list.distinction(for: models[2]) == nil)
    #expect(list.distinction(for: models[3]) == nil)
  }

  @Test func decodesContextWindowAndReasoningCapability() throws {
    let models = try decode(sampleJSON)

    #expect(models[0].supportsReasoning == true)
    #expect(models[0].contextWindowLabel == "400K")
    #expect(models[1].contextWindowLabel == "1M")
    #expect(models[3].supportsReasoning == false)
    #expect(models[3].contextWindowLabel == "128K")
  }
}
