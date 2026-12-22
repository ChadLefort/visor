import Foundation

extension WorkflowDraft {
  public mutating func adding() -> String {
    place(name: "New workflow", stages: config.stages, at: named.count)
  }

  public mutating func duplicating(_ workflow: String) -> String {
    let at = named.firstIndex { $0.id == workflow }
    let name = at.map { named[$0].name } ?? Self.defaultName

    return place(name: "\(name) copy", stages: stages(workflow), at: at.map { $0 + 1 } ?? 0)
  }

  public mutating func renaming(_ workflow: String, to name: String) {
    guard let at = named.firstIndex(where: { $0.id == workflow }) else { return }

    named[at].name = name
  }

  public mutating func removing(_ workflow: String) {
    named.removeAll { $0.id == workflow }
  }

  private mutating func place(name: String, stages: [WorkflowStage], at: Int) -> String {
    let taken = Set(([Self.defaultName] + named.map(\.name)).map { $0.lowercased() })
    let free = (1...).lazy.map { $0 == 1 ? name : "\(name) \($0)" }.first { !taken.contains($0.lowercased()) } ?? name
    let ids = Set(named.map(\.id) + [Self.defaultId])
    let base = Self.slug(free)
    let letters = [Character]("abcdefghijklmnopqrstuvwxyz0123456789")
    var id = base

    repeat {
      id = base + "-" + String((0..<8).compactMap { _ in letters.randomElement() })
    } while ids.contains(id)

    named.insert(NamedWorkflow(id: id, name: free, stages: stages), at: Swift.min(at, named.count))

    return id
  }

  private static func slug(_ name: String) -> String {
    let folded = name.folding(options: [.diacriticInsensitive, .caseInsensitive], locale: nil).lowercased()
    let dashed = folded.map { $0.isASCII && ($0.isLetter || $0.isNumber) ? String($0) : "-" }.joined()
    let parts = dashed.split(separator: "-").joined(separator: "-")
    let trimmed = String(parts.drop { !$0.isLetter }.prefix(31))

    return trimmed.isEmpty ? "workflow" : trimmed.trimmingCharacters(in: CharacterSet(charactersIn: "-"))
  }
}
