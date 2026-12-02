import Foundation

public enum TodoRunsAs: Sendable, Hashable {
  case auto, chat
  case workflow(String)

  public init(_ start: JSONValue?, autoIsChat: Bool) {
    if start?["chat"]?.bool == true, !autoIsChat {
      self = .chat
    } else if let workflow = start?["workflow"]?.string {
      self = .workflow(workflow)
    } else {
      self = .auto
    }
  }

  public func applied(to start: JSONValue?) -> JSONValue? {
    var fields = start?.object ?? [:]

    fields["chat"] = self == .chat ? .bool(true) : nil
    fields["workflow"] = if case .workflow(let id) = self { .string(id) } else { nil }

    return fields.isEmpty ? nil : .object(fields)
  }
}

public enum TodoStartModel {
  public static func of(_ start: JSONValue?) -> ModelReference? {
    guard let provider = start?["model"]?["provider"]?.string, let id = start?["model"]?["modelId"]?.string else {
      return nil
    }

    return ModelReference(provider: provider, modelId: id)
  }

  public static func applied(_ model: ModelReference?, to start: JSONValue?) -> JSONValue? {
    var fields = start?.object ?? [:]

    fields["model"] = model.map { .object(["provider": .string($0.provider), "modelId": .string($0.modelId)]) }

    return fields.isEmpty ? nil : .object(fields)
  }
}

public struct WorkflowName: Sendable, Hashable, Identifiable {
  public let id: String
  public let name: String

  public static func all(_ settings: [String: JSONValue]) -> [WorkflowName] {
    let named = (settings["workflows"]?.array ?? []).compactMap { item -> WorkflowName? in
      guard let id = item["id"]?.string, let name = item["name"]?.string else { return nil }

      return WorkflowName(id: id, name: name)
    }

    return [WorkflowName(id: "default", name: "Default")] + named
  }
}
