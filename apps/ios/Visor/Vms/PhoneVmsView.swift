import SwiftUI
import VisorKit

@Observable
final class PhoneVms {
  var query = ""
  var inspecting: Vm?
  var deleting: Vm?
  private(set) var busy: [String: String] = [:]

  func perform(_ action: VmAction, on vm: Vm, _ app: AppModel) {
    guard busy[vm.folder] == nil else { return }

    let label =
      switch action {
      case .start: "Starting..."
      case .stop: "Stopping..."
      case .restart: "Restarting..."
      case .rebuild: "Rebuilding..."
      case .remove: "Deleting..."
      case .fetch: "Fetching..."
      }

    busy[vm.folder] = label

    Task {
      defer { busy[vm.folder] = nil }

      switch action {
      case .start: _ = await app.attempt("Couldn't start \(vm.label)", VmsService.start(vm.folder))
      case .stop: _ = await app.attempt("Couldn't stop \(vm.label)", VmsService.stop(vm.folder))
      case .restart: _ = await app.attempt("Couldn't restart \(vm.label)", VmsService.restart(vm.folder))
      case .rebuild: _ = await app.attempt("Couldn't rebuild \(vm.label)", VmsService.rebuild(vm.folder))
      case .remove:
        let deleted: Void? = await app.attempt("Couldn't delete \(vm.label)", VmsService.remove(vm.folder))

        if deleted != nil, inspecting?.folder == vm.folder { inspecting = nil }
      case .fetch: _ = await app.attempt("Couldn't fetch from \(vm.label)", VmsService.fetch(vm.folder))
      }
    }
  }
}

extension View {
  func presents(_ vms: PhoneVms, in app: AppModel) -> some View {
    @Bindable var vms = vms

    return sheet(item: $vms.inspecting) { PhoneVmSheet(folder: $0.folder, model: vms) }
      .confirmsDeletion(of: $vms.deleting) { vms.perform(.remove, on: $0, app) }
  }
}

struct PhoneVmsSection: View {
  @Environment(AppModel.self) private var app
  @Bindable var model: PhoneVms

  private var vms: Cached<[Vm]> { app.queries[VmsService.list] }

  var body: some View {
    if let items = vms.value {
      let shown = filtered(items)

      if items.isEmpty {
        Section {
          ContentUnavailableView(
            "No VMs", systemImage: "server.rack",
            description: Text("Visor makes one when a chat, ticket or cron runs in a VM.")
          )
          .listRowBackground(Color.clear)
        }
      } else {
        Section {
          SearchField("Filter VMs, images, folders", text: $model.query, identifier: "vm-search")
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
      }
    } else if vms.loading {
      Section {
        SearchField("Filter VMs, images, folders", text: $model.query, identifier: "vm-search").disabled(true)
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
    let working = model.busy[vm.folder]

    return Button {
      model.inspecting = vm
    } label: {
      HStack(spacing: 12) {
        Circle()
          .fill(vm.running ? Palette.green : Palette.dim)
          .frame(width: 9, height: 9)
          .accessibilityLabel(vm.running ? "Running" : "Stopped")

        VStack(alignment: .leading, spacing: 3) {
          HStack(spacing: 6) {
            Text(vm.label).font(.body.weight(.semibold)).foregroundStyle(Palette.text).lineLimit(1)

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

          Text(vm.name)
            .font(.mono(11))
            .foregroundStyle(Palette.dim)
            .lineLimit(1)
            .truncationMode(.middle)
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
        Button("Stop", systemImage: "stop.fill") { model.perform(.stop, on: vm, app) }
          .swipe(.undo)
      } else {
        Button("Start", systemImage: "play.fill") { model.perform(.start, on: vm, app) }
          .swipe(.done)
      }
    }
    .iconSwipeActions(edge: .trailing) {
      Button("Delete", systemImage: "trash", role: .destructive) { model.deleting = vm }
        .swipe(.destroy)
    }
  }

  private func subtitle(_ vm: Vm, working: String?) -> String {
    let state = working ?? (vm.running ? "Running" : "Stopped")

    return "\(state) · \(vm.networkLabel)"
  }

  private func summary(_ items: [Vm]) -> String {
    let running = items.count(where: \.running)
    let total = "\(items.count) \(items.count == 1 ? "VM" : "VMs")"

    return "\(total) · \(running) running"
  }

  private func filtered(_ items: [Vm]) -> [Vm] {
    let needle = model.query.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()

    guard !needle.isEmpty else { return items }

    return items.filter {
      $0.name.lowercased().contains(needle)
        || $0.folder.lowercased().contains(needle)
        || $0.image.lowercased().contains(needle)
        || $0.networkLabel.lowercased().contains(needle)
    }
  }
}
