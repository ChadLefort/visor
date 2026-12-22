import SwiftUI
import VisorKit

struct VmsSection: View {
  @Environment(AppModel.self) private var app
  @Environment(PaneStore.self) private var paneStore
  @Environment(\.paneModel) private var paneModel
  @State private var query = ""
  @State private var creating = false
  @State private var newName = ""
  @State private var newNetwork = VmNetwork.allowlist
  @State private var making = false
  @State private var busy: [String: String] = [:]
  @State private var removing: Vm?

  private var vms: Cached<[Vm]> { app.queries[VmsService.list] }

  var body: some View {
    Group {
      if let items = vms.value {
        let shown = filtered(items)

        VStack(alignment: .leading, spacing: Space.md) {
          ServerPanel(title: nil) {
            controls
            VmsTable(
              items: shown, busy: busy,
              openTerminal: { paneStore.openVmTerminal(folder: $0.folder, name: $0.name, from: paneModel?.id) },
              openDesktop: { paneStore.openVmDesktop(folder: $0.folder, name: $0.name, from: paneModel?.id) },
              act: { perform($0, on: $1) },
              askRemove: { removing = $0 }
            )
            .frame(maxHeight: VmsTable.height(rows: shown.count))
          }
        }
        .frame(maxWidth: ServersLook.widest, maxHeight: .infinity, alignment: .top)
        .padding(.horizontal, ServersLook.side)
        .padding(.top, Space.md)
        .padding(.bottom, Space.pageBottom)
        .frame(maxWidth: .infinity)
      } else if vms.loading {
        ContainersGhost()
      } else {
        ResourceStatus(resource: vms, failure: "Can't read the VMs", ghosted: true)
      }
    }
    .task { await vms.watch() }
    .confirmationDialog(
      removing.map { "Remove \($0.name)?" } ?? "Remove VM?",
      isPresented: Binding(get: { removing != nil }, set: { if !$0 { removing = nil } }),
      presenting: removing
    ) { vm in
      Button("Remove", role: .destructive) {
        removing = nil
        perform(.remove, on: vm)
      }
      Button("Cancel", role: .cancel) { removing = nil }
    } message: { vm in
      Text("This removes the VM for \(TerminalPaneModel.short(vm.folder)).")
    }
  }

  static func note(_ items: [Vm]) -> String {
    guard !items.isEmpty else { return "No VMs" }

    let running = items.count(where: \.running)
    let total = "\(items.count) \(items.count == 1 ? "VM" : "VMs")"

    return "\(total) · \(running) running"
  }

  private var controls: some View {
    HStack(spacing: Space.xs) {
      DeskSearchField(prompt: "Filter VMs, images, folders…", text: $query, width: nil)
        .verbatimInput()
        .environment(\.toolbarItemSpaced, true)
        .frame(maxWidth: 340)

      Spacer(minLength: Space.md)

      Button("Refresh", systemImage: "arrow.clockwise") {
        Task { await vms.refresh() }
      }
      .buttonStyle(BoardButtonStyle(height: 30))
      .help("Reload VMs")

      Button("New VM", systemImage: "plus") { creating.toggle() }
        .buttonStyle(BoardButtonStyle(prominent: true, height: 30))
        .anchoredPopover(isPresented: $creating, arrowEdge: .bottom) {
          createPopover
        }
    }
  }

  private var createPopover: some View {
    PopoverPanel(width: PopoverWidth.short) {
      PopoverHeading("New VM")

      VStack(alignment: .leading, spacing: Space.sm) {
        TextField("vm-name", text: $newName)
          .textFieldStyle(.plain)
          .font(.mono(13))
          .padding(.horizontal, Space.sm)
          .frame(height: 32)
          .background(Palette.text.opacity(0.05), in: RoundedRectangle(cornerRadius: 8, style: .continuous))
          .disabled(making)
          .onSubmit { createVm() }

        HStack {
          Text("Network").font(.system(size: 12.5)).foregroundStyle(Palette.muted)
          Spacer()
          BoardPicker(
            title: "Network",
            selection: $newNetwork,
            choices: VmNetwork.allCases.map { ($0, $0.label) }
          )
          .disabled(making)
        }

        HStack {
          Spacer()
          Button("Cancel") { creating = false }
            .buttonStyle(BoardButtonStyle(height: 28))
            .disabled(making)
          Button(making ? "Creating…" : "Create") { createVm() }
            .buttonStyle(BoardButtonStyle(prominent: true, height: 28))
            .disabled(making || newName.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
        }
      }
      .padding(.horizontal, Space.sm)
      .padding(.vertical, Space.xs)
    }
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

  private func createVm() {
    let trimmed = newName.trimmingCharacters(in: .whitespacesAndNewlines)

    guard !trimmed.isEmpty, !making else { return }

    making = true

    Task {
      defer { making = false }

      if await app.attempt("Couldn't create the VM", VmsService.create(name: trimmed, network: newNetwork)) != nil {
        newName = ""
        creating = false
      }
    }
  }

  private func perform(_ action: VmAction, on vm: Vm) {
    guard busy[vm.folder] == nil else { return }

    let label =
      switch action {
      case .start: "Starting…"
      case .stop: "Stopping…"
      case .restart: "Restarting…"
      case .rebuild: "Rebuilding…"
      case .remove: "Removing…"
      case .fetch: "Fetching…"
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

private struct VmsTable: View {
  private static let cell: CGFloat = 36
  private static let row: CGFloat = 44
  private static let head: CGFloat = 32
  private static let rebuildStep: CGFloat = 80
  private static let detailRoom: CGFloat = 720
  private static let imageRoom: CGFloat = 920
  private static let actionRoom: CGFloat = 540

  let items: [Vm]
  let busy: [String: String]
  let openTerminal: (Vm) -> Void
  let openDesktop: (Vm) -> Void
  let act: (VmAction, Vm) -> Void
  let askRemove: (Vm) -> Void
  // swiftlint:disable:next unused_declaration - read only through its $ binding, which the analyzer misses
  @State private var selected: Vm.ID?
  @State private var width: CGFloat = 0

  static func height(rows: Int) -> CGFloat { head + CGFloat(max(rows, 2)) * row }

  private var compact: Bool { width > 0 && width < Self.actionRoom }

  var body: some View {
    Table(items, selection: $selected) {
      TableColumn("Name") { vm in
        HStack(spacing: Space.xs) {
          Circle().fill(vm.running ? Palette.green : Palette.dim).frame(width: 8, height: 8)
            .accessibilityLabel(vm.running ? "Running" : "Stopped")
          Text(vm.name).font(.mono(12.5)).foregroundStyle(Palette.text)

          if vm.clone {
            Text("clone")
              .font(.system(size: 10.5, weight: .medium))
              .foregroundStyle(Palette.accent)
              .padding(.horizontal, 6)
              .padding(.vertical, 2)
              .background(Palette.accent.opacity(0.12), in: Capsule())
          }
        }
        .frame(minHeight: Self.cell)
      }
      .width(min: 150, ideal: compact ? 150 : 200)

      TableColumn("Status") { vm in
        if let state = busy[vm.folder] {
          HStack(spacing: Space.xs) {
            LoadingRing(size: .mini)
            Text(state).foregroundStyle(Palette.muted)
          }
        } else {
          Text(vm.running ? "Running" : "Stopped")
            .foregroundStyle(vm.running ? Palette.green : Palette.muted)
        }
      }
      .width(compact ? 90 : 108)

      if width == 0 || width >= Self.detailRoom {
        TableColumn("Network") { vm in
          Text(vm.networkLabel).foregroundStyle(Palette.muted)
        }
        .width(96)
      }

      if width == 0 || width >= Self.imageRoom {
        TableColumn("Image") { vm in
          Text(vm.shortImage)
            .font(.mono(12.5))
            .foregroundStyle(Palette.dim)
            .truncationMode(.middle)
            .help(vm.image)
        }
        .width(min: 100, ideal: 150)
      }

      if width == 0 || width >= Self.detailRoom {
        TableColumn("Folder") { vm in
          Text(TerminalPaneModel.short(vm.folder))
            .font(.mono(12.5))
            .foregroundStyle(Palette.dim)
            .truncationMode(.head)
            .help(vm.folder)
        }
        .width(min: 120, ideal: 200)
      }

      TableColumn("Actions") { vm in
        let working = busy[vm.folder] != nil

        HStack(spacing: Space.xxs) {
          if vm.desktop, !compact {
            actionButton("Desktop", symbol: "desktopcomputer", disabled: working) { openDesktop(vm) }
          }

          if vm.running {
            actionButton("SSH", symbol: "apple.terminal", disabled: working) { openTerminal(vm) }

            if !compact {
              actionButton("Stop", symbol: "stop.fill", disabled: working) { act(.stop, vm) }
              actionButton("Restart", symbol: "arrow.clockwise", disabled: working) { act(.restart, vm) }
            }
          } else {
            actionButton("Start", symbol: "play.fill", disabled: working) { act(.start, vm) }
          }

          if compact {
            Menu("More", systemImage: "ellipsis") { menu(vm) }
              .labelStyle(.iconOnly)
              .menuStyle(.button)
              .menuIndicator(.hidden)
              .buttonStyle(HoverRowStyle(radius: 6))
              .foregroundStyle(Palette.muted)
              .frame(width: 24, height: 24)
              .disabled(working)
              .hint("More")
          } else {
            actionButton("Rebuild", symbol: "arrow.trianglehead.2.clockwise.rotate.90", disabled: working) {
              act(.rebuild, vm)
            }
            actionButton("Remove", symbol: "trash", tint: Palette.red, disabled: working) { askRemove(vm) }
          }
        }
        .frame(maxWidth: .infinity, alignment: .trailing)
      }
      .width(compact ? 72 : 184)
    }
    // oxlint-disable-next-line visor/comments -- NSTableView grows columns to fill when made but never shrinks them back
    .id(Int(width / Self.rebuildStep))
    .font(.system(size: 13))
    .lineLimit(1)
    .tableStyle(.inset(alternatesRowBackgrounds: false))
    .scrollContentBackground(.hidden)
    .scrollEdgeFades()
    .onGeometryChange(for: CGFloat.self) {
      $0.size.width
    } action: {
      width = $0
    }
    .contextMenu(forSelectionType: Vm.ID.self) { ids in
      if let vm = items.first(where: { ids.contains($0.id) }) {
        menu(vm).disabled(busy[vm.folder] != nil)
      }
    } primaryAction: { ids in
      if let vm = items.first(where: { ids.contains($0.id) }), vm.running { openTerminal(vm) }
    }
    .overlay {
      if items.isEmpty {
        Text("No matching VMs.").font(.system(size: 13)).foregroundStyle(Palette.dim)
      }
    }
  }

  @ViewBuilder private func menu(_ vm: Vm) -> some View {
    if vm.desktop {
      Button("Open desktop", systemImage: "desktopcomputer") { openDesktop(vm) }
    }

    if vm.running {
      Button("Open SSH terminal", systemImage: "apple.terminal") { openTerminal(vm) }
      Divider()
      Button("Stop", systemImage: "stop.fill") { act(.stop, vm) }
      Button("Restart", systemImage: "arrow.clockwise") { act(.restart, vm) }
    } else {
      if vm.desktop { Divider() }
      Button("Start", systemImage: "play.fill") { act(.start, vm) }
    }

    Button("Rebuild", systemImage: "arrow.trianglehead.2.clockwise.rotate.90") { act(.rebuild, vm) }
    Divider()
    Button("Copy name", systemImage: "doc.on.doc") { Clipboard.copy(vm.name) }
    Button("Copy folder", systemImage: "doc.on.doc") { Clipboard.copy(vm.folder) }
    Divider()
    Button("Remove VM…", systemImage: "trash", role: .destructive) { askRemove(vm) }
  }

  private func actionButton(
    _ title: String, symbol: String, tint: Color = Palette.muted, disabled: Bool, action: @escaping () -> Void
  ) -> some View {
    Button(title, systemImage: symbol, action: action)
      .labelStyle(.iconOnly)
      .font(.system(size: 12))
      .foregroundStyle(tint)
      .buttonStyle(HoverRowStyle(radius: 6))
      .frame(width: 24, height: 24)
      .disabled(disabled)
      .help(title)
  }
}
