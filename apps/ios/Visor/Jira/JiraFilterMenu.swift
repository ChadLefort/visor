import SwiftUI
import VisorKit

struct JiraFilterMenu: View {
  let board: JiraBoard?
  @Binding var filter: JiraBoardFilter
  @Binding var column: String?
  @Binding var showsBacklog: Bool
  let backlogCount: Int
  let people: [JiraBoardFilter.Person]
  let types: [FilterOption]
  let onBoards: () -> Void

  var body: some View {
    Menu {
      if let board {
        Picker("Column", selection: $column) {
          Label("All columns", systemImage: "rectangle.split.3x1").tag(String?.none)

          ForEach(board.shownColumns, id: \.name) { item in
            Text(item.name).tag(String?.some(item.name))
          }
        }
        .pickerStyle(.menu)

        Toggle("Assigned to me", systemImage: "person.crop.circle", isOn: $filter.mine)

        if board.backlogColumn != nil {
          Toggle("Show the backlog (\(backlogCount))", systemImage: "tray", isOn: $showsBacklog)
        }

        narrowing
      }

      Button("Switch board", systemImage: "rectangle.stack", action: onBoards)
    } label: {
      Label(
        "Filter",
        systemImage: column != nil || filter.narrows
          ? "line.3.horizontal.decrease.circle.fill" : "line.3.horizontal.decrease.circle")
    }
    .accessibilityIdentifier("jira-filters")
  }

  @ViewBuilder
  private var narrowing: some View {
    if !people.isEmpty {
      Menu("People", systemImage: "person.2") {
        ForEach(people) { item in
          Toggle(item.person?.name ?? "Unassigned", isOn: $filter.people.contains(item.id))
            .menuActionDismissBehavior(.disabled)
        }
      }
    }

    if !types.isEmpty {
      Menu("Issue type", systemImage: "square.stack.3d.up") {
        ForEach(types) { option in
          Toggle("\(option.name) (\(option.count))", isOn: $filter.types.contains(option.name))
            .menuActionDismissBehavior(.disabled)
        }
      }
    }

    if filter.narrows {
      Button("Clear filters", systemImage: "xmark") { filter.clear() }
    }
  }
}
