import SwiftUI
import VisorKit

extension PaletteEntry {
  static func actions(for item: Ticket, app: AppModel) -> [PaletteEntry] {
    let git =
      item.checkout == nil
      ? []
      : [
        PaletteEntry(id: "this:git", label: "Git", mark: .symbol("arrow.triangle.branch")) {
          ask(.git, of: item, app: app)
        }
      ]

    return git + app.actions(for: item).flatMap { $0 }.flatMap { entries(for: $0, of: item, under: nil, app: app) }
  }

  private static func entries(
    for action: ConversationAction, of item: Ticket, under parent: ConversationAction?, app: AppModel
  ) -> [PaletteEntry] {
    let label = parent.map { "\($0.label): \(action.label)" } ?? action.label
    let mark = (action.symbol ?? parent?.symbol).map(PaletteMark.symbol)

    switch action.perform {
    case .run(let run): return [PaletteEntry(id: "this:\(action.id)", label: label, mark: mark, run: run)]
    case .ask(let prompt):
      return [
        PaletteEntry(id: "this:\(action.id)", label: label, mark: mark) { ask(.prompt(prompt), of: item, app: app) }
      ]
    case .choose(_, let choices): return choices.flatMap { entries(for: $0, of: item, under: action, app: app) }
    }
  }

  private static func ask(_ what: ConversationAsk.What, of item: Ticket, app: AppModel) {
    app.conversationAsk = ConversationAsk(key: item.key, what: what)
  }
}
