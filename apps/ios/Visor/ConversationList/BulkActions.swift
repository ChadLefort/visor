import SwiftUI
import VisorKit

struct PickedRow {
  let item: Ticket
  let actions: [ConversationAction]

  static func all(_ shown: [Ticket], picked: Set<String>, _ app: AppModel) -> [PickedRow] {
    shown.filter { picked.contains($0.key) }.map {
      PickedRow(item: $0, actions: app.actions(for: $0).flatMap { $0 })
    }
  }
}

struct BulkSlot: Identifiable {
  let id: String
  let label: String
  let symbol: String?
  let action: BulkAction?

  static func all(_ rows: [PickedRow], in list: ConversationList, shown: [Ticket], _ app: AppModel) -> [BulkSlot] {
    // oxlint-disable-next-line visor/comments -- SwiftUI toolbar items from a ForEach keep their first content
    // Bar items from a ForEach keep the content they were first built with until their id changes.
    let pickedKeys = rows.map(\.item.key).joined(separator: " ")

    return list.bulk.compactMap { ids in
      if let action = ids.lazy.compactMap({ BulkAction($0, offeredBy: rows) }).first {
        return BulkSlot(
          id: "\(action.id) \(pickedKeys)", label: action.label, symbol: action.symbol, action: action)
      }

      let offered = shown.lazy.compactMap { app.actions(for: $0).flatMap { $0 }.first { ids.contains($0.id) } }.first

      return offered.map { BulkSlot(id: "\($0.id) \(pickedKeys)", label: $0.label, symbol: $0.symbol, action: nil) }
    }
  }
}

struct BulkAction: Identifiable {
  let id: String
  let label: String
  let symbol: String?
  let requests: [(name: String, request: ClientRequest)]
  let choices: [BulkAction]

  init?(_ id: String, offeredBy rows: [PickedRow]) {
    let found = rows.compactMap { row in row.actions.first { $0.id == id }.map { (row, $0) } }

    guard let first = found.first?.1, found.count == rows.count, found.allSatisfy({ $0.1.label == first.label }) else {
      return nil
    }

    self.id = id
    label = first.label
    symbol = first.symbol
    requests = found.compactMap { row, action in action.request.map { (row.item.summary, $0) } }

    let options = found.compactMap { row, action in action.options.map { PickedRow(item: row.item, actions: $0) } }

    choices =
      options.count == rows.count
      ? (options.first?.actions ?? []).compactMap { BulkAction($0.id, offeredBy: options) } : []

    guard requests.count == rows.count || !choices.isEmpty else { return nil }
  }
}

struct BulkButton: View {
  let slot: BulkSlot
  let run: (BulkAction) -> Void

  var body: some View {
    if let action = slot.action, !action.choices.isEmpty {
      Menu {
        ForEach(action.choices) { choice in
          Button(choice.label) { run(choice) }
        }
      } label: {
        label
      }
    } else {
      Button {
        if let action = slot.action { run(action) }
      } label: {
        label
      }
      .disabled(slot.action == nil)
    }
  }

  @ViewBuilder private var label: some View {
    if let symbol = slot.symbol {
      Label(slot.label, systemImage: symbol)
    } else {
      Text(slot.label)
    }
  }
}

struct Removal {
  let requests: [(name: String, request: ClientRequest)]
  let title: String
  let outcome: String
}

struct RemovalPlan {
  enum Step {
    case alone
    case withRuns
    case task(LocalTask)
  }

  let steps: [(item: Ticket, step: Step)]

  init?(_ rows: [PickedRow], dashboard: Dashboard?) {
    var steps: [(item: Ticket, step: Step)] = []

    for row in rows {
      let ids = Set(row.actions.map(\.id))

      if ids.contains(ConversationAction.Ids.remove) {
        let runs = row.item.removeTakesRuns(among: dashboard?.conversations ?? [])

        steps.append((row.item, runs ? .withRuns : .alone))
      } else if ids.contains(ConversationAction.Ids.deleteTask), let task = dashboard?.localTask(row.item.key) {
        steps.append((row.item, .task(task)))
      } else {
        return nil
      }
    }

    guard !steps.isEmpty else { return nil }

    self.steps = steps
  }

  func removal(asking app: AppModel, on client: VisorClient) async -> Removal? {
    var requests: [(name: String, request: ClientRequest)] = []
    var taking = false
    var kept = false

    for (item, step) in steps {
      switch step {
      case .alone: requests.append((item.summary, .remove(item.key)))
      case .task(let task): requests.append((item.summary, .deleteLocalTask(task)))
      case .withRuns:
        guard
          let removable = await app.attempt(
            "Couldn't check its runs", on: client, { try await $0.removableRuns(item.key) })
        else { return nil }

        let ticked = removable.choice?.ticked ?? false

        if removable.choice != nil {
          if ticked { taking = true } else { kept = true }
        }

        requests.append((item.summary, .remove(item.key, runs: ticked, seen: removable.runs.map(\.key))))
      }
    }

    let items = steps.map(\.item)

    return Removal(
      requests: requests, title: RemovalWords.title(items, runs: taking),
      outcome: RemovalWords.outcome(
        count: items.count, runs: taking, kept: kept,
        tasks: steps.contains { if case .task = $0.step { true } else { false } }))
  }
}

extension ConversationAction {
  fileprivate var options: [ConversationAction]? {
    if case .choose(_, let options) = perform { return options }

    return nil
  }
}
