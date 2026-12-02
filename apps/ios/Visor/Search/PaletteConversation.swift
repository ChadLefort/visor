import SwiftUI
import VisorKit

extension CommandPalette {
  static func entries(for item: Ticket, app: AppModel) -> [Entry] {
    let git =
      item.checkout == nil
      ? [] : [Entry(id: "this:git", label: "Git") { ask(.git, of: item, app: app) }]

    return git + app.actions(for: item).flatMap { $0 }.flatMap { entries(for: $0, of: item, under: nil, app: app) }
  }

  private static func entries(
    for action: ConversationAction, of item: Ticket, under parent: String?, app: AppModel
  ) -> [Entry] {
    let label = parent.map { "\($0): \(action.label)" } ?? action.label

    switch action.perform {
    case .run(let run): return [Entry(id: "this:\(action.id)", label: label, run: run)]
    case .ask(let prompt):
      return [Entry(id: "this:\(action.id)", label: label) { ask(.prompt(prompt), of: item, app: app) }]
    case .choose(_, let choices): return choices.flatMap { entries(for: $0, of: item, under: label, app: app) }
    }
  }

  private static func ask(_ what: ConversationAsk.What, of item: Ticket, app: AppModel) {
    app.conversationAsk = ConversationAsk(key: item.key, what: what)
  }
}
