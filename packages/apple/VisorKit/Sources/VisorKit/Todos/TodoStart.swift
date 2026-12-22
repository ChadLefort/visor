import Foundation

public enum RunsAs: Sendable, Hashable {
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

public enum TodoStartInstance {
  public static func of(_ start: JSONValue?) -> String? { start?["instance"]?.string }

  public static func applied(_ url: String?, to start: JSONValue?) -> JSONValue? {
    var fields = start?.object ?? [:]

    fields["instance"] = url.map(JSONValue.string)

    return fields.isEmpty ? nil : .object(fields)
  }
}

public struct TodoInstanceChoice: Sendable, Hashable, Identifiable {
  public let url: String
  public let name: String
  public let status: String
  public let pickable: Bool
  public let linked: Bool

  public var id: String { url }

  public static func all(link: LinkView?, answers: [RunInstances.Instance]?, chosen: String?) -> [TodoInstanceChoice] {
    guard let link, link.linked else { return [] }

    let syncs = link.sync?.todos == true
    let offered = link.others.map { member in
      let verdict = answers?.first { $0.url == member.url }?.todo ?? .unasked

      return TodoInstanceChoice(
        url: member.url, name: member.name, status: verdict.status, pickable: syncs && verdict.pickable, linked: true)
    }

    guard let chosen, chosen != link.selfURL, !link.others.contains(where: { $0.url == chosen }) else {
      return offered
    }

    let name = URL(string: chosen)?.host() ?? chosen

    return offered + [TodoInstanceChoice(url: chosen, name: name, status: "Not linked", pickable: false, linked: false)]
  }
}

public struct WorkflowName: Decodable, Sendable, Hashable, Identifiable {
  public let id: String
  public let name: String

  public static func all(_ settings: [String: JSONValue]) -> [WorkflowName] {
    let named = Self.named(settings).compactMap { item -> WorkflowName? in
      guard let id = item["id"]?.string, let name = item["name"]?.string else { return nil }

      return WorkflowName(id: id, name: name)
    }

    return [Contract.shared.defaultWorkflow] + named
  }

  static func named(_ settings: [String: JSONValue]) -> [JSONValue] {
    settings[SettingKey.workflows.rawValue]?.array ?? Contract.shared.shippedWorkflows
  }
}
