import SwiftUI
import VisorKit

struct WhereSection: View {
  @Environment(AppModel.self) private var app
  @Environment(ConversationModel.self) private var model
  let ticket: Ticket
  let git: GitModel
  @State private var editorFailure: String?
  @State private var showsVm = false

  private var vm: String? { model.instance == nil ? ticket.vm : nil }

  var body: some View {
    DetailsSection("Where") {
      VStack(alignment: .leading, spacing: 0) {
        place

        if let branch = ticket.branch { branchRow(branch) }

        if let vm { BlockedHosts(folder: vm).padding(.vertical, Space.xs) }

        if ticket.isChat { StartedLine(ticket: ticket).padding(.top, Space.xs) }
      }
    }
    .task(id: ticket.updatedAt) { if let vm { await app.queries[VmsService.blocked(vm)].watch() } }
    .editorFailureAlert($editorFailure)
  }

  private var place: some View {
    HStack(spacing: Space.sm) {
      Group {
        if let project = app.project(at: ticket.repository) {
          ProjectIcon(project: project, size: 15)
        } else {
          RowSymbol("folder")
        }
      }
      .frame(width: 20)

      VStack(alignment: .leading, spacing: 2) {
        Text(app.project(at: ticket.repository)?.name ?? "No project").foregroundStyle(Palette.text)

        if ticket.isChat, ticket.repository != nil {
          Text(ticket.workspaceMode == "worktree" ? "In its own worktree" : "In the directory")
            .font(.desk(.caption)).foregroundStyle(Palette.dim)
        }
      }

      Spacer(minLength: Space.xs)

      if let folder = ticket.vmFolder, model.instance == nil {
        Button(ticket.runsInLabel) { showsVm = true }
          .foregroundStyle(Palette.green)
          .help("The VM this works in")
          .anchoredPopover(isPresented: $showsVm, arrowEdge: .leading) { VmPanel(folder: folder) { showsVm = false } }
      } else {
        Text(model.instance?.name ?? ticket.runsInLabel).foregroundStyle(Palette.muted)
      }
    }
    .lineLimit(1)
    .frame(minHeight: 40)
    .help(ticket.shownWorkspace ?? "")
    .itemActions { copyPath }
  }

  private func branchRow(_ branch: String) -> some View {
    let status = git.status.value
    let remote = status?.remotes.contains("origin") == true ? "origin" : status?.remotes.first

    return HStack(spacing: Space.sm) {
      Image.gitBranch.font(.system(size: 13)).foregroundStyle(Palette.muted).frame(width: 20)
      Text(branch).font(.mono(.caption)).foregroundStyle(Palette.text).truncationMode(.middle).textSelection(.enabled)
      Spacer(minLength: 0)
      HeaderButton(title: "Copy branch", symbol: "doc.on.doc") { Clipboard.copy(branch) }
    }
    .lineLimit(1)
    .frame(minHeight: 40)
    .itemActions {
      if let folder = ticket.workspace ?? ticket.checkout, ExternalEditor.reaches(folder), let client = model.client,
        model.instance == nil
      {
        Button("Open in editor", systemImage: "square.and.pencil") {
          ExternalEditor.open(client: client, folder: folder, failure: $editorFailure)
        }
      }

      if let remote, status?.upstream?.ahead != 0 {
        Button("Push to \(remote)", systemImage: "arrow.up") {
          Task { await git.ask(.push(branch, to: remote), model.client) }
        }
      }

      Button("Copy branch", systemImage: "doc.on.doc") { Clipboard.copy(branch) }
      copyPath
    }
  }

  @ViewBuilder private var copyPath: some View {
    if let workspace = ticket.shownWorkspace {
      Button(
        ticket.workspaceMode == "worktree" || !ticket.isChat ? "Copy worktree path" : "Copy folder path",
        systemImage: "folder"
      ) {
        Clipboard.copy(workspace)
      }
    }
  }
}
