import SwiftUI
import VisorKit

extension View {
  func conversationSelection(_ list: ConversationList, shown: [Ticket], picked: Binding<Set<String>>) -> some View {
    modifier(ConversationSelection(list: list, shown: shown, picked: picked))
  }
}

private struct PickedRow {
  let item: Ticket
  let actions: [ConversationAction]
}

private struct ConversationSelection: ViewModifier {
  @Environment(AppModel.self) private var app
  let list: ConversationList
  let shown: [Ticket]
  @Binding var picked: Set<String>
  @State private var mode = EditMode.inactive
  @State private var removal: Removal?
  @State private var preparing = false

  private var allPicked: Bool { !shown.isEmpty && shown.allSatisfy { picked.contains($0.key) } }

  func body(content: Content) -> some View {
    content
      .environment(\.editMode, $mode)
      .toolbar {
        ToolbarItem(placement: .topBarTrailing) {
          Button(mode.isEditing ? "Done" : "Select") { withAnimation { mode = mode.isEditing ? .inactive : .active } }
            .disabled(shown.isEmpty && !mode.isEditing)
        }
      }
      .safeAreaBar(edge: .bottom) {
        if mode.isEditing { bar }
      }
      .onChange(of: mode.isEditing) { _, editing in
        if !editing { picked = [] }
      }
      .confirmationDialog(
        removal?.title ?? "", isPresented: Binding(get: { removal != nil }, set: { if !$0 { removal = nil } }),
        titleVisibility: .visible, presenting: removal
      ) { removal in
        Button("Remove", role: .destructive) {
          app.performEach(removal.requests)
          finish()
        }
      } message: { removal in
        Text(removal.outcome)
      }
  }

  private var bar: some View {
    let rows = shown.filter { picked.contains($0.key) }.map {
      PickedRow(item: $0, actions: app.actions(for: $0).flatMap { $0 })
    }
    let actions = list.bulk.compactMap { slot in slot.lazy.compactMap { BulkAction($0, offeredBy: rows) }.first }
    let plan = RemovalPlan(rows, dashboard: app.dashboard)

    return HStack(spacing: 10) {
      Button(allPicked ? "Deselect All" : "Select All") { picked = allPicked ? [] : Set(shown.map(\.key)) }

      Spacer(minLength: 0)

      Group {
        ForEach(actions) { action in
          BulkButton(action: action) {
            app.performEach($0.requests)
            finish()
          }
        }

        if let plan {
          Button("Remove", systemImage: "trash", role: .destructive) { prepare(plan) }
            .tint(Palette.red)
            .disabled(preparing)
        }
      }
      .labelStyle(.iconOnly)
    }
    .buttonStyle(.glass)
    .padding(.horizontal, 16)
    .padding(.vertical, 6)
  }

  private func prepare(_ plan: RemovalPlan) {
    guard let client = app.client else { return }

    preparing = true

    Task {
      removal = await plan.removal(asking: app, on: client)
      preparing = false
    }
  }

  private func finish() {
    withAnimation { mode = .inactive }
  }
}

private struct BulkAction: Identifiable {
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

private struct BulkButton: View {
  let action: BulkAction
  let run: (BulkAction) -> Void

  var body: some View {
    if action.choices.isEmpty {
      Button {
        run(action)
      } label: {
        label
      }
    } else {
      Menu {
        ForEach(action.choices) { choice in
          Button(choice.label) { run(choice) }
        }
      } label: {
        label
      }
    }
  }

  @ViewBuilder private var label: some View {
    if let symbol = action.symbol {
      Label(action.label, systemImage: symbol)
    } else {
      Text(action.label)
    }
  }
}

private struct Removal {
  let requests: [(name: String, request: ClientRequest)]
  let title: String
  let outcome: String
}

private struct RemovalPlan {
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
