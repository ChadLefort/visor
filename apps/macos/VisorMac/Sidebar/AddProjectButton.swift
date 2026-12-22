import AppKit
import SwiftUI
import VisorKit

struct AddProjectButton: View {
  @Environment(AppModel.self) private var app
  @State private var open = false
  @State private var step = AddProjectStep.start
  var labeled = false

  var body: some View {
    Group {
      if labeled {
        Button("Add a project", systemImage: "folder.badge.plus", action: start).buttonStyle(BoardButtonStyle())
      } else {
        HeaderButton(title: "Add a project", symbol: "folder.badge.plus", action: start)
      }
    }
    .anchoredPopover(isPresented: $open, arrowEdge: .bottom) {
      AddProjectPanel(step: $step, choose: choose) { open = false }
    }
  }

  private func start() {
    step = .start
    open = true
  }

  /// A backend on this Mac takes a directory from the system's own panel; one elsewhere has its path typed.
  private func choose(scan: Bool) {
    guard app.client?.server.isLoopback == true else {
      step = .type(scan: scan)
      return
    }

    let panel = NSOpenPanel()

    panel.canChooseFiles = false
    panel.canChooseDirectories = true
    panel.prompt = scan ? "Look here" : "Add"
    panel.message = scan ? "Choose the directory your repositories are in." : "Choose a Git repository."
    open = false

    Task {
      guard await panel.begin() == .OK, let path = panel.url?.path(percentEncoded: false) else { return }

      if scan {
        step = .pick(directory: path)
        open = true
      } else {
        await app.attempt("Couldn't add it") { try await $0.addProjects([path]) }
        await app.refresh()
      }
    }
  }
}

private enum AddProjectStep: Hashable {
  case start
  case type(scan: Bool)
  case pick(directory: String)
}

extension AppModel {
  fileprivate func addProjects(_ paths: [String], done: () -> Void) async throws {
    guard let client else { return }

    try await client.addProjects(paths)
    done()
    await refresh()
  }
}

private struct AddProjectPanel: View {
  @Binding var step: AddProjectStep
  let choose: (_ scan: Bool) -> Void
  let close: () -> Void

  var body: some View {
    PopoverPanel(width: PopoverWidth.rich) {
      switch step {
      case .start: start
      case .type(let scan): AddProjectPath(scan: scan, step: $step, close: close)
      case .pick(let directory): AddProjectPicks(directory: directory, close: close)
      }
    }
  }

  @ViewBuilder private var start: some View {
    PopoverHeading("Add a project")
    PopoverNote("A project is a Git repository anywhere on Visor's computer.")

    PopoverRow("Choose a repository", detail: "Its directory, picked or typed.") {
      choose(false)
    } lead: {
      Image(systemName: "folder").foregroundStyle(Palette.muted)
    }

    PopoverRow("Add repositories from a directory", detail: "Offers every repository directly inside it.") {
      choose(true)
    } lead: {
      Image(systemName: "folder.badge.questionmark").foregroundStyle(Palette.muted)
    }
  }
}

private struct AddProjectPath: View {
  @Environment(AppModel.self) private var app
  let scan: Bool
  @Binding var step: AddProjectStep
  let close: () -> Void
  @State private var path = ""
  @State private var submission = Submission()
  @FocusState private var typing: Bool

  var body: some View {
    PopoverHeading(scan ? "Directory to look in" : "Repository directory")

    TextField(scan ? "~/development" : "~/development/visor", text: $path)
      .focused($typing)
      .onSubmit(submit)
      .boardField()
      .padding(.horizontal, Space.sm)
      .task { typing = true }

    AddProjectFooter(
      label: scan ? "Look" : "Add project", problem: submission.problem,
      ready: !path.trimmingCharacters(in: .whitespaces).isEmpty && !submission.sending, close: close, action: submit)
  }

  private func submit() {
    let path = path.trimmingCharacters(in: .whitespaces)

    guard !path.isEmpty, !submission.sending else { return }

    if scan {
      step = .pick(directory: path)
    } else {
      submission.run { try await app.addProjects([path], done: close) }
    }
  }
}

private struct AddProjectPicks: View {
  @Environment(AppModel.self) private var app
  let directory: String
  let close: () -> Void
  @State private var found = Resource<[FoundRepository]>()
  @State private var chosen: Set<String> = []
  @State private var submission = Submission()

  private var fresh: [FoundRepository] {
    let known = Set((app.dashboard?.projects ?? []).map(\.path))

    return (found.value ?? []).filter { !known.contains($0.path) }
  }

  var body: some View {
    let most = ProjectRules.server.addedAtOnce

    PopoverHeading("Repositories in \(URL(filePath: directory).lastPathComponent)")
      .task {
        await found.load(app.client) { try await $0.repositories(in: directory) }
        chosen = Set(fresh.prefix(most).map(\.path))
      }

    if let all = found.value {
      if fresh.isEmpty {
        PopoverNote(
          all.isEmpty
            ? "No Git repositories directly inside \(directory)."
            : "Every Git repository in \(directory) is already a project.")
      } else {
        ForEach(fresh) { repository in
          PopoverRow(repository.name, detail: repository.path, selected: chosen.contains(repository.path)) {
            chosen.formSymmetricDifference([repository.path])
          } lead: {
            Image(systemName: "folder").foregroundStyle(Palette.muted)
          }
        }

        if fresh.count > most {
          PopoverNote("Visor adds up to \(most) projects at once. Add the rest from this directory again after.")
        }

        AddProjectFooter(
          label: chosen.count == 1 ? "Add 1 project" : "Add \(chosen.count) projects", problem: submission.problem,
          ready: !chosen.isEmpty && chosen.count <= most && !submission.sending, close: close
        ) {
          submission.run { try await app.addProjects(fresh.map(\.path).filter(chosen.contains), done: close) }
        }
      }
    } else if let problem = found.problem {
      PopoverNote(problem)
    } else {
      LoadingRing(size: .small).frame(maxWidth: .infinity).padding(Space.lg)
    }
  }
}

private struct AddProjectFooter: View {
  let label: String
  let problem: String?
  let ready: Bool
  let close: () -> Void
  let action: () -> Void

  var body: some View {
    if let problem {
      Text(problem).font(.system(size: 12)).foregroundStyle(Palette.red).fixedSize(horizontal: false, vertical: true)
        .padding(.horizontal, Space.md)
        .padding(.top, Space.xs)
    }

    HStack(spacing: Space.xs) {
      Spacer()

      Button("Cancel", action: close).keyboardShortcut(.cancelAction).buttonStyle(BoardButtonStyle())

      Button(label, action: action)
        .keyboardShortcut(.defaultAction)
        .buttonStyle(BoardButtonStyle(prominent: true))
        .disabled(!ready)
    }
    .padding(Space.sm)
  }
}
