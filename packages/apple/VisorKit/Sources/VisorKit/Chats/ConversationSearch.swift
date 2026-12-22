import Foundation

extension Ticket {
  public func matches(_ query: String, projectName: (String) -> String?) -> Bool {
    let text = query.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()

    guard !text.isEmpty else { return true }

    let linked: [String?] = chatTickets.flatMap { [$0.key, $0.summary] }
    let fields = [summary, key, repository, repository.flatMap(projectName), branch] + linked

    return fields.contains { $0?.lowercased().contains(text) == true }
  }
}
