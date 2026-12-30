import Foundation

extension Dashboard {
  // oxlint-disable-next-line visor/comments -- every open row that lives here, in the server's order, even those a view shows above it, so a view leaves those out
  public struct Section: Decodable, Sendable, Hashable {
    public let id: String
    public let keys: [String]

    public init(id: String, keys: [String]) {
      self.id = id
      self.keys = keys
    }

    public static var chats: String { Contract.shared.sections.chats }

    public static var unsorted: String { Contract.shared.sections.unsorted }

    public var project: String? {
      let prefix = Contract.shared.sections.projectPrefix

      return id.hasPrefix(prefix) ? String(id.dropFirst(prefix.count)) : nil
    }
  }

  public func section(_ id: String) -> [String] {
    sections?.first { $0.id == id }?.keys ?? []
  }

  public var projectSections: [(path: String, keys: [String])] {
    (sections ?? []).compactMap { section in section.project.map { ($0, section.keys) } }
  }
}

extension Ticket {
  public var section: String {
    let ids = Contract.shared.sections

    return repository.map { ids.projectPrefix + $0 } ?? (isChat ? ids.chats : ids.unsorted)
  }
}

struct SectionIds: Decodable, Sendable {
  let chats: String
  let unsorted: String
  let projectPrefix: String
}
