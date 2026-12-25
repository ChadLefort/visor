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
    content.task(id: project.path) {
      await worktrees.load(app.client) { [path = project.path] in try await $0.worktrees(of: path) }
    }
  }

  #if os(macOS)
    @State private var keyed: NewChatPlace?

    private var content: some View {
      PopoverPanel(width: PopoverWidth.rich) {
        PopoverHeading("Where Visor edits")
        option(.directory)
        option(.newWorktree, detail: "Starts from the default branch on its first edit")

        if worktrees.value?.isEmpty != true {
          PopoverSeparator()
          PopoverHeading("Existing worktrees")
          existing
        }
      }
      .popoverKeys(
        [.directory, .newWorktree] + (worktrees.value ?? []).map(NewChatPlace.existing), highlighted: $keyed,
        choose: choose
      )
      .onAppear { keyed = place }
    }

    @ViewBuilder private var existing: some View {
      if let found = worktrees.value {
        ForEach(found) { worktree in option(.existing(worktree), detail: Self.detail(worktree)) }
      } else if let problem = worktrees.problem {
        PopoverNote("Couldn't list them: \(problem)")
      } else {
        LoadingRing(tint: Palette.dim).frame(maxWidth: .infinity).padding(.vertical, Space.sm)
      }
    }

    private func option(_ option: NewChatPlace, detail: String? = nil) -> some View {
      PopoverRow(option.label, detail: detail, selected: option == place, highlighted: option == keyed) {
        choose(option)
      } lead: {
        Image(systemName: option.symbol).foregroundStyle(Palette.muted)
      }
    }

    private func choose(_ option: NewChatPlace) {
      pick(option)
      dismiss()
    }

  #else
    private var content: some View {
      NavigationStack {
        List {
          Section {
            option(.directory)
            option(.newWorktree, detail: "Starts from the default branch on its first edit")
          }
          .listRowBackground(Palette.panel)

          if worktrees.value?.isEmpty != true {
            Section("Existing worktrees") { existing }.listRowBackground(Palette.panel)
          }
        }
        .scrollContentBackground(.hidden)
        .navigationTitle("Where Visor edits")
        .inlineBarTitle()
      }
      .drawer()
    }

    @ViewBuilder private var existing: some View {
      if let found = worktrees.value {
        ForEach(found) { worktree in option(.existing(worktree), detail: Self.detail(worktree)) }
      } else if let problem = worktrees.problem {
        Text("Couldn't list them: \(problem)").foregroundStyle(Palette.dim)
      } else {
        LoadingRing(tint: Palette.dim).frame(maxWidth: .infinity)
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

          if option == place {
            Image(systemName: "checkmark").foregroundStyle(Palette.accent).accessibilityHidden(true)
          }
        }
      }
      .accessibilityAddTraits(option == place ? .isSelected : [])
    }
  #endif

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
