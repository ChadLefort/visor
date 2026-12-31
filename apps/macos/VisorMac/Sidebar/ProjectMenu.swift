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
  @State private var removing: ProjectRemoval?

  var body: some View {
    HStack(spacing: Space.xs) {
      name

      Spacer(minLength: 0)

      if working > 0 { WorkingBadge(count: working) }

      HStack(spacing: Space.xs) {
        HeaderButton(title: "New chat in \(project.name)", symbol: "plus", size: ControlHeight.regular, action: start)

        if known {
          Menu {
            items
          } label: {
            Image(systemName: "ellipsis").font(.system(size: 13, weight: .medium))
              .frame(width: ControlHeight.regular, height: ControlHeight.regular)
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

private struct WorkingBadge: View {
  let count: Int

  var body: some View {
    let label = count == 1 ? "1 chat working" : "\(count) chats working"

    HStack(spacing: Space.xxs) {
      LoadingRing(size: .small)
      Text(count, format: .number).font(.mono(.note, weight: .medium)).foregroundStyle(Palette.muted)
    }
    .accessibilityElement(children: .ignore)
    .hint(label)
  }
}
