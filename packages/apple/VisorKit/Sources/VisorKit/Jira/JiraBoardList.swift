import Foundation

public struct JiraBoardSummary: Decodable, Sendable, Hashable, Identifiable {
  public struct Project: Decodable, Sendable, Hashable {
    public let key: String
    public let name: String
  }

  public let id: Int
  public let name: String
  public let type: String
  public let project: Project?

  public var typeLabel: String { Contract.shared.jiraBoardTypes[type] ?? type }

  public func matches(_ query: String) -> Bool {
    let typed = query.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()

    return typed.isEmpty || "\(name) \(project?.key ?? "") \(project?.name ?? "")".lowercased().contains(typed)
  }
}

public struct JiraBoardList: Decodable, Sendable, Hashable {
  public struct Group: Sendable, Hashable, Identifiable {
    public let key: String
    public let name: String
    public let boards: [JiraBoardSummary]

    public var id: String { key }
  }

  public let boards: [JiraBoardSummary]
  public let complete: Bool
  public let readAt: String?
  public let failed: [String]?

  public var readDate: Date? { readAt.flatMap(ISO8601.date) }

  public static func grouped(_ boards: [JiraBoardSummary]) -> [Group] {
    let groups = boards.grouped { $0.project?.key ?? "" }

    return (groups.filter { !$0.key.isEmpty } + groups.filter(\.key.isEmpty)).map { key, boards in
      Group(key: key, name: boards.first?.project?.name ?? "Other boards", boards: boards)
    }
  }
}
