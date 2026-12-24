import SwiftUI
import VisorKit

struct ProjectRemoval {
  let path: String
  let name: String
  let chats: Int

  var note: String {
    let gone = chats == 0 ? "" : chats == 1 ? "Its chat is deleted too. " : "Its \(chats) chats are deleted too. "

    return gone + "The directory and any worktrees stay on disk."
  }
}

extension AppModel {
  func removal(of path: String, named name: String) async -> ProjectRemoval? {
    let chats = await attempt("Couldn't read \(name)") { try await $0.projectChats(path) }

    return chats.map { ProjectRemoval(path: path, name: name, chats: $0) }
  }

  fileprivate func remove(_ project: ProjectRemoval) async {
    await attempt("Couldn't remove \(project.name)") { try await $0.removeProject(project.path) }
    await refresh()
  }
}

private struct ProjectRemovalDialog: ViewModifier {
  @Environment(AppModel.self) private var app
  @Binding var removing: ProjectRemoval?

  func body(content: Content) -> some View {
    content.confirmationDialog(
      "Remove \(removing?.name ?? "project")?",
      isPresented: Binding {
        removing != nil
      } set: {
        if !$0 { removing = nil }
      },
      titleVisibility: .visible, presenting: removing
    ) { project in
      Button("Remove", role: .destructive) { Task { await app.remove(project) } }
    } message: {
      Text($0.note)
    }
  }
}

extension View {
  func asksBeforeRemoving(_ project: Binding<ProjectRemoval?>) -> some View {
    modifier(ProjectRemovalDialog(removing: project))
  }
}
