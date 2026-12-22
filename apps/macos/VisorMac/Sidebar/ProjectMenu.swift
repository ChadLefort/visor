import SwiftUI
import VisorKit

struct ProjectBar<Name: View>: View {
  @Environment(AppModel.self) private var app
  let project: Project
  let known: Bool
  var working = 0
  let steps: [RowStep]
  @ViewBuilder let name: Name
  @State private var editing = false
  @State private var removing: Removal?

  private struct Removal {
    let chats: Int

    var note: String {
      let gone = chats == 0 ? "" : chats == 1 ? "Its chat is deleted too. " : "Its \(chats) chats are deleted too. "

      return gone + "The directory and any worktrees stay on disk."
    }
  }

  var body: some View {
    HStack(spacing: Space.xs) {
      name

      Spacer(minLength: 0)

      if working > 0 { WorkingBadge(count: working) }

      HStack(spacing: 0) {
        HeaderButton(title: "New chat in \(project.name)", symbol: "plus", action: start)

        if known {
          Menu {
            items
          } label: {
            Image(systemName: "ellipsis").font(.system(size: 13, weight: .medium)).frame(width: 22, height: 22)
          }
          .menuStyle(.button)
          .buttonStyle(HoverRowStyle(radius: 6))
          .menuIndicator(.hidden)
          .foregroundStyle(Palette.muted)
          .fixedSize()
          .hint("More for \(project.name)")
          .anchoredPopover(isPresented: $editing, arrowEdge: .trailing) { ProjectSheet(project: project) }
        }
      }
    }
    .contentShape(.rect)
    .contextMenu { items }
    .confirmationDialog(
      "Remove \(project.name)?",
      isPresented: Binding {
        removing != nil
      } set: {
        if !$0 { removing = nil }
      },
      titleVisibility: .visible, presenting: removing
    ) { _ in
      Button("Remove", role: .destructive) { Task { await remove() } }
    } message: {
      Text($0.note)
    }
  }

  @ViewBuilder private var items: some View {
    let pin = Dashboard.Pin.id(ofProject: project.path)
    let pinned = app.dashboard?.pinnedProjects.contains(project.path) == true

    Section { Button("New chat", systemImage: "plus", action: start) }

    if known {
      Section {
        Button("Edit project…", systemImage: "pencil") { editing = true }
        Button(pinned ? "Unpin" : "Pin", systemImage: pinned ? "pin.slash" : "pin") {
          app.perform(.pin(pin, !pinned))
        }
        ForEach(steps) { Button($0.label, systemImage: $0.symbol, action: $0.run) }
      }

      Section {
        Button("Remove project…", systemImage: "trash", role: .destructive) { Task { await askToRemove() } }
      }
    }
  }

  private func start() { app.compose = NewChatRequest(directory: project) }

  private func askToRemove() async {
    let chats = await app.attempt("Couldn't read \(project.name)") { try await $0.projectChats(project.path) }

    removing = chats.map(Removal.init)
  }

  private func remove() async {
    await app.attempt("Couldn't remove \(project.name)") { try await $0.removeProject(project.path) }
    await app.refresh()
  }
}

private struct WorkingBadge: View {
  let count: Int

  var body: some View {
    let label = count == 1 ? "1 chat working" : "\(count) chats working"

    HStack(spacing: Space.xxs) {
      LoadingRing(size: .small)
      Text(count, format: .number).font(.mono(12, weight: .medium)).foregroundStyle(Palette.muted)
    }
    .accessibilityElement(children: .ignore)
    .hint(label)
  }
}
