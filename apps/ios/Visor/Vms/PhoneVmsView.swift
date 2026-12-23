import SwiftUI
import VisorKit

struct PhoneVmsSection: View {
  @Environment(AppModel.self) private var app
  @Binding var query: String
  @State private var inspecting: Vm?
  @State private var busy: [String: String] = [:]
  @State private var removing: Vm?

  private var vms: Cached<[Vm]> { app.queries[VmsService.list] }

  var body: some View {
    if let items = vms.value {
      let shown = filtered(items)

      if items.isEmpty {
        Section {
          ContentUnavailableView(
            "No VMs", systemImage: "server.rack",
            description: Text("Create a VM to run isolated workspaces or development shells.")
          )
          .listRowBackground(Color.clear)
        }
      } else {
        Section {
          SearchField("Filter VMs, images, folders", text: $query, identifier: "vm-search")
        } header: {
          Text(summary(items))
        }
        .listRowBackground(Palette.panel)

        Section {
          if shown.isEmpty {
            Text("No matching VMs.").font(.footnote).foregroundStyle(Palette.dim)
          } else {
            ForEach(shown) { vm in
              row(vm)
            }
          }
        }
        .listRowBackground(Palette.panel)
        .sheet(item: $inspecting) { vm in
          PhoneVmSheet(folder: vm.folder)
        }
        .confirmationDialog(
          removing.map { "Remove \($0.name)?" } ?? "Remove VM?",
          isPresented: Binding(get: { removing != nil }, set: { if !$0 { removing = nil } }),
          titleVisibility: .visible, presenting: removing
        ) { vm in
          Button("Remove VM", role: .destructive) {
            removing = nil
            perform(.remove, on: vm)
          }
        } message: { vm in
          Text("This removes the VM for \(vm.folderName).")
        }
      }
    } else if vms.loading {
      Section {
        SearchField("Filter VMs, images, folders", text: $query, identifier: "vm-search").disabled(true)
      } header: {
        GhostTitle(section: 0, wave: 0)
      }
      .listRowBackground(Palette.panel)

      Section {
        ForEach(0..<3, id: \.self) { index in
          row(
            Vm(
              name: "ghost-\(index)", folder: "ghost-\(index)", running: true, clone: false, network: "open",
              image: "ghcr.io/visor/devvm:latest")
          )
          .ghostRow(index, label: "Loading the VMs")
        }
      }
      .listRowBackground(Palette.panel)
    }
  }

  private func row(_ vm: Vm) -> some View {
    let working = busy[vm.folder]

    return Button {
      inspecting = vm
    } label: {
      HStack(spacing: 12) {
        Circle()
          .fill(vm.running ? Palette.green : Palette.dim)
          .frame(width: 9, height: 9)
          .accessibilityLabel(vm.running ? "Running" : "Stopped")

        VStack(alignment: .leading, spacing: 3) {
          HStack(spacing: 6) {
            Text(vm.name).font(.mono(14, weight: .semibold)).foregroundStyle(Palette.text).lineLimit(1)

            if vm.clone {
              Text("clone")
                .font(.caption2.weight(.semibold))
                .foregroundStyle(Palette.accent)
                .padding(.horizontal, 6)
                .padding(.vertical, 1)
                .background(Palette.accent.opacity(0.14), in: .capsule)
            }
          }

          Text(subtitle(vm, working: working))
            .font(.footnote)
            .foregroundStyle(Palette.muted)
            .lineLimit(1)

          if !vm.image.isEmpty {
            Text(vm.shortImage)
              .font(.mono(11))
              .foregroundStyle(Palette.dim)
              .lineLimit(1)
              .truncationMode(.middle)
          }
        }

        Spacer(minLength: 4)

        if working != nil {
          ProgressView().controlSize(.small)
        } else {
          Image(systemName: "chevron.right").font(.footnote.weight(.semibold)).foregroundStyle(Palette.dim)
        }
      }
    }
    .iconSwipeActions(edge: .leading) {
      if vm.running {
        Button("Stop", systemImage: "stop.fill") { perform(.stop, on: vm) }
          .swipe(.undo)
      } else {
        Button("Start", systemImage: "play.fill") { perform(.start, on: vm) }
          .swipe(.done)
      }
    }
    .iconSwipeActions(edge: .trailing) {
      Button("Remove", systemImage: "trash", role: .destructive) { removing = vm }
        .swipe(.destroy)
    }
  }

  private func subtitle(_ vm: Vm, working: String?) -> String {
    let state = working ?? (vm.running ? "Running" : "Stopped")

    return "\(state) · \(vm.networkLabel) · \(vm.folderName)"
  }

  private func summary(_ items: [Vm]) -> String {
    let running = items.count(where: \.running)
    let total = "\(items.count) \(items.count == 1 ? "VM" : "VMs")"

    return "\(total) · \(running) running"
  }

  private func filtered(_ items: [Vm]) -> [Vm] {
    let needle = query.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()

    guard !needle.isEmpty else { return items }

    return items.filter {
      $0.name.lowercased().contains(needle)
        || $0.folder.lowercased().contains(needle)
        || $0.image.lowercased().contains(needle)
        || $0.networkLabel.lowercased().contains(needle)
    }
  }

  private func perform(_ action: VmAction, on vm: Vm) {
    guard busy[vm.folder] == nil else { return }

    let label =
      switch action {
      case .start: "Starting..."
      case .stop: "Stopping..."
      case .restart: "Restarting..."
      case .rebuild: "Rebuilding..."
      case .remove: "Removing..."
      case .fetch: "Fetching..."
      }

    busy[vm.folder] = label

    Task {
      defer { busy[vm.folder] = nil }

      switch action {
      case .start: _ = await app.attempt("Couldn't start \(vm.name)", VmsService.start(vm.folder))
      case .stop: _ = await app.attempt("Couldn't stop \(vm.name)", VmsService.stop(vm.folder))
      case .restart: _ = await app.attempt("Couldn't restart \(vm.name)", VmsService.restart(vm.folder))
      case .rebuild: _ = await app.attempt("Couldn't rebuild \(vm.name)", VmsService.rebuild(vm.folder))
      case .remove: _ = await app.attempt("Couldn't remove \(vm.name)", VmsService.remove(vm.folder))
      case .fetch: _ = await app.attempt("Couldn't fetch from \(vm.name)", VmsService.fetch(vm.folder))
      }
    }
  }
}

struct PhoneCreateVmSheet: View {
  @Environment(AppModel.self) private var app
  @Environment(\.dismiss) private var dismiss
  @State private var name = ""
  @State private var network = VmNetwork.allowlist
  @State private var creating = false

  var body: some View {
    NavigationStack {
      SettingsList {
        Section {
          TextField("vm-name", text: $name)
            .font(.mono(15))
            .textInputAutocapitalization(.never)
            .autocorrectionDisabled()
            .disabled(creating)
            .onSubmit { create() }

          Picker("Network", selection: $network) {
            ForEach(VmNetwork.allCases, id: \.self) { choice in
              Text(choice.label).tag(choice)
            }
          }
          .disabled(creating)
        }
        .listRowBackground(Palette.panel)
      }
      .navigationTitle("New VM")
      .inlineBarTitle()
      .toolbar {
        ToolbarItem(placement: .cancellationAction) {
          Button("Cancel") { dismiss() }.disabled(creating)
        }
        ToolbarItem(placement: .confirmationAction) {
          Button(creating ? "Creating..." : "Create") { create() }
            .disabled(creating || name.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
        }
      }
    }
    .drawer()
  }

  private func create() {
    let trimmed = name.trimmingCharacters(in: .whitespacesAndNewlines)

    guard !trimmed.isEmpty, !creating else { return }

    creating = true

    Task {
      defer { creating = false }

      if await app.attempt("Couldn't create the VM", VmsService.create(name: trimmed, network: network)) != nil {
        dismiss()
      }
    }
  }
}
