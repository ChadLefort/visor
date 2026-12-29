import SwiftUI
import VisorKit

struct PhoneVmSheet: View {
  @Environment(AppModel.self) private var app
  @Environment(\.dismiss) private var dismiss
  let folder: String
  let model: PhoneVms
  @State private var deleting: Vm?
  @State private var rebuilding: Vm?
  @State private var openingShell = false
  @State private var toast: Toast?

  private var vms: Cached<[Vm]> { app.queries[VmsService.list] }
  private var vm: Vm? { vms.value?.first { $0.folder == folder } }

  var body: some View {
    NavigationStack {
      SettingsList {
        if let vm {
          detailsSection(vm)
          actionsSection(vm)
          dangerSection(vm)
        } else if vms.loading {
          GhostSections(
            label: "Loading VM",
            sections: [
              GhostSection("Details", [.value("Status"), .value("Network"), .value("Image"), .value("Folder")]),
              GhostSection("Controls", [.step, .step]),
            ])
        } else {
          Section {
            Text("No VM found for \(shortPath(folder)).")
              .font(.footnote)
              .foregroundStyle(Palette.muted)
          }
          .listRowBackground(Palette.panel)
        }
      }
      .navigationTitle(RunsIn.label(folder))
      .inlineBarTitle()
      .toolbar {
        ToolbarItem(placement: .barClose) {
          Button("Close", systemImage: "xmark") { dismiss() }
        }
      }
      .task(id: folder) { await vms.load() }
      .confirmsDeletion(of: $deleting) { model.perform(.remove, on: $0, app) }
      .confirmsRebuild(of: $rebuilding) { model.perform(.rebuild, on: $0, confirmed: true, app) }
    }
    .toast($toast)
    .drawer()
  }

  private func detailsSection(_ vm: Vm) -> some View {
    Section("Details") {
      LabeledContent("Status") {
        HStack(spacing: 6) {
          Circle().fill(vm.running ? Palette.green : Palette.dim).frame(width: 8, height: 8)
          Text(vm.running ? "Running" : "Stopped")
            .foregroundStyle(vm.running ? Palette.green : Palette.muted)
        }
      }

      LabeledContent("Network", value: vm.networkLabel)

      if !vm.image.isEmpty {
        LabeledContent("Image") {
          Text(vm.shortImage).font(.mono(13)).foregroundStyle(Palette.muted)
        }
      }

      LabeledContent("Folder") {
        Text(shortPath(vm.folder))
          .font(.mono(12))
          .foregroundStyle(Palette.muted)
          .lineLimit(1)
          .truncationMode(.head)
      }

      if vm.clone {
        LabeledContent("Workspace", value: "Clone")
      }
    }
    .listRowBackground(Palette.panel)
  }

  private func actionsSection(_ vm: Vm) -> some View {
    Section("Controls") {
      if let busy = app.work(on: vm)?.pending(vm) {
        HStack(spacing: 10) {
          LoadingRing(size: .small)
          Text(busy).foregroundStyle(Palette.muted)
        }
      } else {
        Button {
          openSsh(vm)
        } label: {
          HStack {
            Label("Open SSH Terminal", systemImage: "apple.terminal")
            Spacer()
            if openingShell { LoadingRing(size: .small) }
          }
        }
        .disabled(!vm.running || openingShell)

        if vm.running {
          Button("Stop", systemImage: "stop.fill") {
            model.perform(.stop, on: vm, app)
          }
          Button("Restart", systemImage: "arrow.clockwise") {
            model.perform(.restart, on: vm, app)
          }
        } else {
          Button("Start", systemImage: "play.fill") {
            model.perform(.start, on: vm, app)
          }
        }

        if vm.clone, vm.running { BringBackButton(vm: vm) { toast = $0 } }

        rebuildButton(vm)
      }
    }
    .listRowBackground(Palette.panel)
  }

  private func rebuildButton(_ vm: Vm) -> some View {
    let rebuild = VmRebuild(of: vm)
    let asks = rebuild.question != nil

    return Button(
      asks ? "\(rebuild.action)..." : rebuild.action, systemImage: "arrow.trianglehead.2.clockwise.rotate.90"
    ) {
      if asks { rebuilding = vm } else { model.perform(.rebuild, on: vm, app) }
    }
  }

  private func dangerSection(_ vm: Vm) -> some View {
    Section {
      Button("Copy name", systemImage: "doc.on.doc") { Clipboard.copy(vm.name) }
      Button("Copy folder", systemImage: "folder") { Clipboard.copy(vm.folder) }
      Button("Delete VM...", systemImage: "trash", role: .destructive) { deleting = vm }
        .disabled(app.work(on: vm) != nil)
    }
    .listRowBackground(Palette.panel)
  }

  private func openSsh(_ vm: Vm) {
    guard let client = app.homeClient, !openingShell else { return }

    openingShell = true

    let navigation = app.navigation

    Task {
      defer { openingShell = false }

      if let id = await app.attempt(
        "Couldn't open SSH terminal", on: client,
        {
          try await ShellConnection.startPaneShell($0, in: .vm(vm.folder), host: PaneInstall.id)
        })
      {
        dismiss()
        app.push(.terminal(id), in: navigation)
      }
    }
  }

  private func shortPath(_ path: String) -> String {
    let parts = path.split(separator: "/")

    guard parts.count > 2 else { return path }

    return ".../" + parts.suffix(2).joined(separator: "/")
  }
}
