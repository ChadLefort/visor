import SwiftUI
import VisorKit

struct NewChatWhere: View {
  @Environment(AppModel.self) private var app
  @Environment(\.dismiss) private var dismiss
  let project: Project
  let place: NewChatPlace
  let pick: (NewChatPlace) -> Void
  @State private var worktrees: Resource<[Worktree]>

  init(
    project: Project, place: NewChatPlace, worktrees: Resource<[Worktree]> = Resource(),
    pick: @escaping (NewChatPlace) -> Void
  ) {
    self.project = project
    self.place = place
    self.pick = pick
    _worktrees = State(initialValue: worktrees)
  }

  var body: some View {
    NavigationStack {
      List {
        Section {
          option(.directory)
          option(.newWorktree, detail: "Branches from main on its first edit")
        }
        .listRowBackground(Palette.panel)

        if worktrees.value?.isEmpty != true {
          Section("Existing worktrees") { existing }.listRowBackground(Palette.panel)
        }
      }
      .scrollContentBackground(.hidden)
      .navigationTitle("Where Visor edits")
      .navigationBarTitleDisplayMode(.inline)
      .task(id: project.path) {
        await worktrees.load(app.client) { [path = project.path] in try await $0.worktrees(of: path) }
      }
    }
    .presentationDetents([.medium, .large])
  }

  @ViewBuilder private var existing: some View {
    if let found = worktrees.value {
      ForEach(found) { worktree in option(.existing(worktree), detail: Self.detail(worktree)) }
    } else if let problem = worktrees.problem {
      Text("Couldn't list them: \(problem)").foregroundStyle(Palette.dim)
    } else {
      ProgressView().tint(Palette.dim).frame(maxWidth: .infinity)
    }
  }

  private func option(_ option: NewChatPlace, detail: String? = nil) -> some View {
    Button {
      pick(option)
      dismiss()
    } label: {
      HStack(spacing: 12) {
        Image(systemName: option.symbol).foregroundStyle(Palette.muted).frame(width: 24).accessibilityHidden(true)

        VStack(alignment: .leading, spacing: 2) {
          Text(option.label).font(option.mono ? .mono(14) : .body).foregroundStyle(Palette.text)

          if let detail { Text(detail).font(.caption).foregroundStyle(Palette.dim) }
        }

        Spacer()

        if option == place { Image(systemName: "checkmark").foregroundStyle(Palette.accent).accessibilityHidden(true) }
      }
    }
    .accessibilityAddTraits(option == place ? .isSelected : [])
  }

  private static func detail(_ worktree: Worktree) -> String? {
    let parts = [
      worktree.used?.formatted(.relative(presentation: .named, unitsStyle: .abbreviated)), worktree.ticket,
    ]
    .compactMap { $0 }

    return parts.isEmpty ? nil : parts.joined(separator: " · ")
  }
}

extension NewChatPlace {
  var label: String {
    switch self {
    case .directory: "In the directory"
    case .newWorktree: "New worktree"
    case .existing(let worktree): worktree.branch
    }
  }

  var symbol: String { self == .directory ? "folder" : "arrow.triangle.branch" }

  var mono: Bool { worktree != nil }
}
