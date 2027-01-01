import SwiftUI
import VisorKit

struct ProjectBar<Name: View>: View {
  @Environment(AppModel.self) private var app
  let project: Project
  let known: Bool
  var tally: SidebarGroup.Tally?
  let steps: [RowStep]
  @ViewBuilder let name: Name
  @State private var editing = false
  @State private var removing: ProjectRemoval?

  var body: some View {
    HStack(spacing: Space.xs) {
      name

      Spacer(minLength: 0)

      if let tally { TallyBadges(tally: tally) }

      HStack(spacing: Space.xs) {
        HeaderButton(title: "New chat in \(project.name)", symbol: "plus", size: ControlHeight.regular, action: start)

        if known {
          MoreMenu("More for \(project.name)") { items }
            .headerButton(size: ControlHeight.regular)
            .anchoredPopover(isPresented: $editing, arrowEdge: .trailing) { ProjectSheet(project: project) }
        }
      }
    }
    .contentShape(.rect)
    .contextMenu { items }
    .asksBeforeRemoving($removing)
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
        Button("Remove project…", systemImage: "trash", role: .destructive) {
          Task { removing = await app.removal(of: project.path, named: project.name) }
        }
      }
    }
  }

  private func start() { app.newChat(NewChatRequest(directory: project)) }
}

struct TallyBadges: View {
  let tally: SidebarGroup.Tally

  var body: some View {
    HStack(spacing: Space.xs) {
      badge(tally.waiting, "waiting on you") { StatusIcon(status: .waiting, question: true) }
      badge(tally.working, "working") { StatusIcon(status: .running) }
      badge(tally.finished, "finished") { StatusIcon(status: .waiting, unseen: true) }
    }
  }

  @ViewBuilder
  private func badge(_ count: Int, _ what: String, @ViewBuilder icon: () -> some View) -> some View {
    if count > 0 {
      HStack(spacing: 2) {
        icon().scaleEffect(0.85)
        Text(count, format: .number).font(.mono(.note, weight: .medium)).foregroundStyle(Palette.muted)
      }
      .accessibilityElement(children: .ignore)
      .hint(count == 1 ? "1 chat \(what)" : "\(count) chats \(what)")
    }
  }
}
