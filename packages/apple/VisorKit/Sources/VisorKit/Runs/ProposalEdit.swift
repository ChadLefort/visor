import Foundation

public protocol ProposalEdit: Encodable, Hashable, Sendable {
  static var path: String { get }

  init?(proposedIn snapshot: ConversationSnapshot)

  var trimmed: Self { get }
  var problem: String? { get }
}

public struct ProposalDraft<Edit: ProposalEdit>: Sendable {
  private var edit: Edit?
  private var bases: [Edit] = []

  public init() {}

  public func edit(over proposed: Edit) -> Edit {
    guard let edit, bases.contains(proposed) else { return proposed }

    return edit
  }

  public mutating func change(to edit: Edit, over proposed: Edit) {
    if !bases.contains(proposed) { bases = [proposed] }
    self.edit = edit
  }

  public mutating func sends(_ edit: Edit, over proposed: Edit) {
    bases = Array(bases.drop { $0 != proposed }) + [edit.trimmed]
  }
}

extension VisorClient {
  public func save<Edit: ProposalEdit>(_ edit: Edit, in key: String) async throws {
    try await send(Self.conversationPath(key, Edit.path), edit)
  }

  public func start<Edit: ProposalEdit>(_ edit: Edit, in key: String) async throws {
    try await send(Self.conversationPath(key, "\(Edit.path)/start"), edit)
  }
}
