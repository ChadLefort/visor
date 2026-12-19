import SwiftUI
import VisorKit

enum PaletteFrame {
  static func top(in height: CGFloat) -> CGFloat { height * 0.12 }

  static func height(in height: CGFloat) -> CGFloat { min(520, height * 0.76) + 2 }
}

struct PaletteScopes: View {
  @Binding var scope: PaletteScope
  let shown: [PaletteScope]

  var body: some View {
    HStack(spacing: Space.xxs) {
      ForEach(shown, id: \.self) { choice in
        Button {
          scope = choice
        } label: {
          Text(choice.title).font(.system(size: 14, weight: .medium)).padding(.horizontal, Space.xs).frame(height: 26)
        }
        .buttonStyle(QuietButtonStyle(selected: choice == scope))
        .accessibilityAddTraits(choice == scope ? .isSelected : [])
      }
    }
    .frame(maxWidth: .infinity, alignment: .leading)
    .padding(.horizontal, Space.sm)
    .padding(.top, Space.xs)
    .padding(.bottom, Space.sm)
    .accessibilityElement(children: .contain)
    .accessibilityLabel("Search category")
  }
}

enum PaletteScope: CaseIterable {
  case all, chats, tickets, projects, jira, github, actions

  var title: String {
    switch self {
    case .all: "All"
    case .chats: "Chats"
    case .tickets: "Tickets"
    case .projects: "Projects"
    case .jira: "Jira"
    case .github: "GitHub"
    case .actions: "Actions"
    }
  }

  var place: Place? {
    switch self {
    case .jira: .jira
    case .github: .github
    default: nil
    }
  }

  func shows(_ section: PaletteSection) -> Bool {
    switch self {
    case .all: true
    case .chats: ["Recent chats", "Chats", "This chat", "Linked", "Archived"].contains(section.title)
    case .tickets: ["Tickets", "This conversation", "Archived"].contains(section.title)
    case .projects: section.title == "Projects"
    case .jira: section.title == "Jira"
    case .github: section.title == "GitHub"
    case .actions: ["Actions", "Go to", "Commands"].contains(section.title)
    }
  }
}
