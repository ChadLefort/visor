import SwiftUI

enum RexHostFilter: String, CaseIterable {
  case shownOnly
  case online
  case sessions

  var label: String {
    switch self {
    case .shownOnly: "Only this instance"
    case .online: "Online"
    case .sessions: "Has sessions"
    }
  }

  func keeps(online: Bool, sessions: Int) -> Bool {
    switch self {
    case .shownOnly: false
    case .online: online
    case .sessions: sessions > 0
    }
  }
}

struct RexHostFilterMenu: View {
  @Binding var chosen: Set<RexHostFilter>

  var body: some View {
    Menu {
      ForEach(RexHostFilter.allCases, id: \.self) { filter in
        Toggle(filter.label, isOn: $chosen.contains(filter)).menuActionDismissBehavior(.disabled)
      }

      if !chosen.isEmpty {
        Button("Clear filters", systemImage: "xmark") { chosen = [] }
      }
    } label: {
      Label("Filter machines", systemImage: "line.3.horizontal.decrease")
        .foregroundStyle(chosen.isEmpty ? Palette.text : Palette.accent)
    }
  }
}
