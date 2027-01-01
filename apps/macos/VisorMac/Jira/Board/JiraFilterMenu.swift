import SwiftUI
import VisorKit

struct JiraFilterMenu: View {
  let board: JiraBoard?
  @Binding var filter: JiraBoardFilter
  @Binding var showsBacklog: Bool
  let backlogCount: Int
  let types: [FilterOption]

  var body: some View {
    let active = filter.narrows || showsBacklog

    if active || !groups.isEmpty {
      FilterButton(active: active, groups: groups) {
        filter.clear()
        showsBacklog = false
      }
      .accessibilityIdentifier("jira-filters")
    }
  }

  private var groups: [FilterGroup] {
    let backlog = FilterRow(
      id: "backlog", title: "Backlog", count: backlogCount, symbol: "tray", selected: showsBacklog
    ) { showsBacklog.toggle() }

    return (board?.backlogColumn == nil ? [] : [FilterGroup(title: nil, rows: [backlog])])
      + (types.isEmpty ? [] : [typesGroup])
  }

  private var typesGroup: FilterGroup {
    FilterGroup(
      title: "Types",
      rows: types.map { option in
        let on = $filter.types.contains(option.name)

        return FilterRow(
          id: "type:\(option.name)", title: option.name, count: option.count, selected: on.wrappedValue
        ) { on.wrappedValue.toggle() }
      })
  }
}
