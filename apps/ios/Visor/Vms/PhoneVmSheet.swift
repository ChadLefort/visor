import SwiftUI
import VisorKit

struct PhoneVmChip: View {
  @Environment(AppModel.self) private var app
  let folder: String
  @State private var open = false

  private var vms: Cached<[Vm]> { app.queries[VmsService.list] }
  private var vm: Vm? { vms.value?.first { $0.folder == folder } }

  private var name: String {
    vm?.name ?? folder.split(separator: "/").last.map(String.init) ?? "VM"
  }

  private var running: Bool { vm?.running ?? false }

  var body: some View {
    Button {
      open = true
    } label: {
      HStack(spacing: 6) {
        Image(systemName: "server.rack")
          .font(.caption.weight(.medium))
          .foregroundStyle(Palette.muted)
        Text(name)
          .font(.mono(12, weight: .medium))
          .foregroundStyle(Palette.text)
          .lineLimit(1)
        Circle()
          .fill(running ? Palette.green : Palette.dim)
          .frame(width: 7, height: 7)
      }
      .padding(.horizontal, 10)
      .padding(.vertical, 6)
      .glassEffect(Palette.glass.interactive(), in: .capsule)
    }
    .buttonStyle(.plain)
    .accessibilityLabel("\(name), \(running ? "running" : "stopped")")
    .sheet(isPresented: $open) { PhoneVmSheet(folder: folder) }
    .task(id: folder) { await vms.load() }
  }
}

struct PhoneVmSheet: View {
  @Environment(AppModel.self) private var app
  @Environment(\.dismiss) private var dismiss
  let folder: String
  @State private var busy: String?
  @State private var confirmingRemove = false
  @State private var openingShell = false

  private var vms: Cached<[Vm]> { app.queries[VmsService.list] }
  private var vm: Vm? { vms.value?.first { $0.folder == folder } }

  private var title: String {
    vm?.name ?? folder.split(separator: "/").last.map(String.init) ?? "VM"
  }

  var body: some View {
    NavigationStack {
      SettingsList {
        if let vm {
          detailsSection(vm)
          actionsSection(vm)
          dangerSection(vm)
        } else if vms.loading {
          GhostSections(label: "Loading VM", rows: [3, 2])
        } else {
          Section {
            Text("No VM found for \(shortPath(folder)).")
              .font(.footnote)
              .foregroundStyle(Palette.muted)
          }
          .listRowBackground(Palette.panel)
        }
      }
      .navigationTitle(title)
      .inlineBarTitle()
      .toolbar {
        ToolbarItem(placement: .barClose) {
          Button("Close", systemImage: "xmark") { dismiss() }
        }
      }
      .task(id: folder) { await vms.load() }
      .confirmationDialog(
        "Remove \(vm?.name ?? "VM")?",
        isPresented: $confirmingRemove,
        titleVisibility: .visible
      ) {
        if let vm {
          Button("Remove VM", role: .destructive) {
            run("Removing...", VmsService.remove(vm.folder)) { dismiss() }
          }
        }
      } message: {
        Text("This removes the VM for \(shortPath(folder)).")
      }
    }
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
      if let busy {
        HStack(spacing: 10) {
          ProgressView().controlSize(.small)
          Text(busy).foregroundStyle(Palette.muted)
        }
      } else {
        Button {
          openSsh(vm)
        } label: {
          HStack {
            Label("Open SSH Terminal", systemImage: "apple.terminal")
            Spacer()
            if openingShell { ProgressView().controlSize(.small) }
          }
        }
        .disabled(!vm.running || openingShell)

        if vm.running {
          Button("Stop", systemImage: "stop.fill") {
            run("Stopping...", VmsService.stop(vm.folder))
          }
          Button("Restart", systemImage: "arrow.clockwise") {
            run("Restarting...", VmsService.restart(vm.folder))
          }
        } else {
          Button("Start", systemImage: "play.fill") {
            run("Starting...", VmsService.start(vm.folder))
          }
        }

        Button("Rebuild", systemImage: "arrow.trianglehead.2.clockwise.rotate.90") {
          run("Rebuilding...", VmsService.rebuild(vm.folder))
        }
      }
    }
    .listRowBackground(Palette.panel)
  }

  private func dangerSection(_ vm: Vm) -> some View {
    Section {
      Button("Copy name", systemImage: "doc.on.doc") { Clipboard.copy(vm.name) }
      Button("Copy folder", systemImage: "folder") { Clipboard.copy(vm.folder) }
      Button("Remove VM...", systemImage: "trash", role: .destructive) {
        confirmingRemove = true
      }
      .disabled(busy != nil)
    }
    .listRowBackground(Palette.panel)
  }

  private func openSsh(_ vm: Vm) {
    guard let client = app.homeClient, !openingShell else { return }

    openingShell = true

    Task {
      defer { openingShell = false }

      if let id = await app.attempt(
        "Couldn't open SSH terminal", on: client,
        {
          try await ShellConnection.startPaneShell($0, in: .vm(vm.folder), host: PaneInstall.id)
        })
      {
        dismiss()
        app.path.append(.terminal(id))
      }
    }
  }

  private func run<Value>(_ label: String, _ mutation: Mutation<Value>, onDone: (() -> Void)? = nil) {
    busy = label

    Task {
      defer { busy = nil }

      if await app.attempt("VM action failed", mutation) != nil {
        onDone?()
      }
    }
  }

  private func shortPath(_ path: String) -> String {
    let parts = path.split(separator: "/")

    guard parts.count > 2 else { return path }

    return ".../" + parts.suffix(2).joined(separator: "/")
  }
}
