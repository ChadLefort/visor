import Foundation

public struct ChosenModel: Codable, Sendable, Hashable {
  public let provider: String
  public let modelId: String
  public let thinkingLevel: String?

  public init?(_ option: ModelOption, wanting level: ThinkingLevel) {
    self.init(option, thinking: option.thinkingLevels.contains(level) ? level : Contract.shared.cronThinkingLevel)
  }

  public init?(_ option: ModelOption, thinking: ThinkingLevel) {
    guard let settings = option.settings(thinking: thinking) else { return nil }

    provider = settings.provider
    modelId = settings.modelId
    thinkingLevel = settings.thinkingLevel.rawValue
  }

  public init?(_ json: JSONValue?) {
    guard let provider = json?["provider"]?.string, let modelId = json?["modelId"]?.string else { return nil }

    self.provider = provider
    self.modelId = modelId
    thinkingLevel = json?["thinkingLevel"]?.string
  }

  public var reference: ModelReference { ModelReference(provider: provider, modelId: modelId) }

  public var thinking: ThinkingLevel? { thinkingLevel.map { ThinkingLevel(rawValue: $0) ?? .other($0) } }

  public var json: JSONValue {
    var fields: [String: JSONValue] = ["provider": .string(provider), "modelId": .string(modelId)]

    fields["thinkingLevel"] = thinkingLevel.map(JSONValue.string)

    return .object(fields)
  }
}
