import SwiftUI
import VisorKit

extension View {
  func conversationSelection(_ list: ConversationList, shown: [Ticket], picked: Binding<Set<String>>) -> some View {
    modifier(ConversationSelection(list: list, shown: shown, picked: picked))
  }
}

private struct ConversationSelection: ViewModifier {
  @Environment(AppModel.self) private var app
  let list: ConversationList
  let shown: [Ticket]
  @Binding var picked: Set<String>
  @State private var mode = EditMode.inactive
  @State private var removal: Removal?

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
        Button("Remove", role: .destructive) { remove(removal) }
      } message: { removal in
        Text(removal.outcome)
      }
  }

  private var bar: some View {
    let items = shown.filter { picked.contains($0.key) }
    let rows = items.map { app.actions(for: $0).flatMap { $0 } }
    let actions = list.bulk.compactMap { slot in slot.lazy.compactMap { BulkAction($0, offeredBy: rows) }.first }
    let removal = Removal(items, rows: rows, dashboard: app.dashboard)

    return HStack(spacing: 10) {
      Button(allPicked ? "Deselect All" : "Select All") { picked = allPicked ? [] : Set(shown.map(\.key)) }

      Spacer(minLength: 0)

      Group {
        ForEach(actions) { BulkButton(action: $0, done: finish) }

        if let removal {
          Button("Remove", systemImage: "trash", role: .destructive) { self.removal = removal }.tint(Palette.red)
        }
      }
      .labelStyle(.iconOnly)
    }
    .buttonStyle(.glass)
    .padding(.horizontal, 16)
    .padding(.vertical, 6)
  }

  private func remove(_ removal: Removal) {
    for key in removal.keys { app.remove(key) }
    for task in removal.tasks { app.deleteLocalTask(task) }
    finish()
  }

  private func finish() {
    withAnimation { mode = .inactive }
  }
}

private struct BulkAction: Identifiable {
  let id: String
  let label: String
  let symbol: String?
  let runs: [() -> Void]
  let choices: [BulkAction]

  init?(_ id: String, offeredBy rows: [[ConversationAction]]) {
    let found = rows.compactMap { row in row.first { $0.id == id } }

    guard let first = found.first, found.count == rows.count, found.allSatisfy({ $0.label == first.label }) else {
      return nil
    }

    self.id = id
    label = first.label
    symbol = first.symbol
    runs = found.compactMap(\.run)

    let options = found.compactMap(\.options)

    choices =
      options.count == rows.count ? (options.first ?? []).compactMap { BulkAction($0.id, offeredBy: options) } : []

    guard runs.count == rows.count || !choices.isEmpty else { return nil }
  }
}

private struct BulkButton: View {
  let action: BulkAction
  let done: () -> Void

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

  private func run(_ chosen: BulkAction) {
    for run in chosen.runs { run() }
    done()
  }
}

private struct Removal {
  let keys: [String]
  let tasks: [LocalTask]
  let title: String
  let outcome: String

  init?(_ items: [Ticket], rows: [[ConversationAction]], dashboard: Dashboard?) {
    var keys: [String] = []
    var tasks: [LocalTask] = []

    for (item, row) in zip(items, rows) {
      if row.contains(where: { $0.id == ConversationAction.Ids.remove }) {
        keys.append(item.key)
      } else if row.contains(where: { $0.id == ConversationAction.Ids.deleteTask }),
        let task = dashboard?.localTask(item.key)
      {
        tasks.append(task)
      } else {
        return nil
      }
    }

    guard !items.isEmpty else { return nil }

    self.keys = keys
    self.tasks = tasks
    title = RemovalWords.title(items)
    outcome = RemovalWords.outcome(
      count: items.count, runs: items.contains { $0.removeTakesRuns(among: dashboard?.conversations ?? []) },
      tasks: !tasks.isEmpty)
  }
}

extension ConversationAction {
  fileprivate var run: (() -> Void)? {
    if case .run(let run) = perform { return run }

    return nil
  }

  fileprivate var options: [ConversationAction]? {
    if case .choose(_, let options) = perform { return options }

    return nil
  }
}
